import { Quaternion, Vector3 } from 'three';
import { liftDirection } from '../aero/lift';
import { thrustForce } from '../aero/thrust';
import { FIXED_DT_S, GRAVITY_MS2, MS_TO_KMH, PHYSICS_HZ } from '../constants';
import { PhysicsError } from '../errors';
import { keyboardDemands, type ControlDeflections } from '../input/pilot-control';
import { Instructor, createPilotDemands } from '../instructor/instructor';
import { getForward, getRight } from '../math/frame';
import { airDensityKgM3, dynamicPressurePa } from '../physics/atmosphere';
import { nAvailG } from '../physics/envelope';
import { validatePlaneState } from '../physics/nan-guard';
import { createSimPlane, pilotStep, stepWreck, type PilotTickResult, type SimPlane } from '../physics/pilot-step';
import { createPlaneState } from '../physics/state';
import type { PlaneConfig } from '../planes/loader';
import { tasForIasMs } from './combat-maneuvers';
import { withoutInertia } from './fixtures';

// Sondy fizyki v3 (docs/fizyka-v3-poprawki.md §10): zachowanie na SKRAJACH koperty, którego nie
// widzą złote testy osiągów. Każda sonda mierzy, niczego nie ocenia; zamrożone wartości i cele
// etapów są w v3-probes.test.ts. Zgodność klient–serwer (U1) mierzy client/net, pojedynki asów
// (U5) — server/ace-duels-*.test.ts.

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

const clampUnit = (v: number): number => Math.min(1, Math.max(-1, v));

/** Lot poziomy na +Z z zadaną IAS. */
function levelSim(plane: PlaneConfig, iasKmh: number, altitudeM: number, throttle: number): SimPlane {
  const sim = createSimPlane();
  const iasMs = iasKmh / MS_TO_KMH;
  sim.state.position.set(0, altitudeM, 0);
  sim.state.velocity.set(0, 0, tasForIasMs(iasMs, altitudeM));
  sim.state.iasMs = iasMs;
  sim.state.throttle = throttle;
  return sim;
}

function energyHeightM(sim: SimPlane): number {
  return sim.state.position.y + sim.state.velocity.lengthSq() / (2 * GRAVITY_MS2);
}

function pathAngleRad(sim: SimPlane): number {
  return Math.asin(clampUnit(sim.state.velocity.y / sim.state.velocity.length()));
}

// --- U2: przeciągnięcie -----------------------------------------------------------------------

export interface HardTurnResult {
  timeS: number;
  exitIasKmh: number;
  /** Strata wysokości energetycznej h + V²/2g [m]. */
  energyLossM: number;
  /** Ułamek czasu manewru w fazie 'stalled'. */
  stalledFrac: number;
}

/**
 * Zawrót 180° na pełnym gazie. `pull` = ułamek dostępnego G albo `'full'` = klawisz S do oporu.
 * Przechył równoważy ciężar przy nośnej, którą dana technika naprawdę daje; S włączane po osiągnięciu
 * 80 % docelowego przechyłu (wcześniej ciągnięcie zamieniałoby zawrót w świecę).
 */
export function hardTurnProbe(
  plane: PlaneConfig,
  entryIasKmh: number,
  pull: number | 'full',
  altitudeM = 1000,
): HardTurnResult {
  const sim = levelSim(plane, entryIasKmh, altitudeM, 1);
  const { state } = sim;
  const demands = createPilotDemands();
  const liftDir = new Vector3();
  const energyStartM = energyHeightM(sim);
  let headingPrevRad = 0;
  let turnedRad = 0;
  let stalledTicks = 0;

  for (let i = 1; i <= 60 * PHYSICS_HZ; i++) {
    const qPa = dynamicPressurePa(airDensityKgM3(state.position.y), state.velocity.length());
    const margin = pull === 'full' ? 1 : pull;
    const nTarget = Math.min(
      sim.gLoadMachine.limitG(plane),
      Math.max(1.05, margin * nAvailG(qPa, plane)),
    );
    const bankTargetRad = Math.acos(1 / nTarget);
    if (!liftDirection(state, liftDir)) {
      throw new PhysicsError('hardTurnProbe: zdegenerowany kierunek nośnej');
    }
    const bankRad = Math.acos(clampUnit(liftDir.y));
    const progress = Math.min(1, bankRad / Math.max(0.05, bankTargetRad));
    // duże wzmocnienie: pilot kontruje zwał lotkami, a nie leci z przechyłem przesuniętym o jego tempo
    demands.rollRateRadS = 8 * (bankTargetRad - bankRad);
    demands.nDemandG =
      pull === 'full' && progress >= 0.8 ? plane.nMaxG : 1 + (nTarget - 1) * progress;
    const tick = pilotStep(sim, plane, demands, FIXED_DT_S);
    validatePlaneState(state, 'hardTurnProbe');
    if (tick.stall.phase === 'stalled') stalledTicks++;

    const headingRad = Math.atan2(state.velocity.x, state.velocity.z);
    const delta = headingRad - headingPrevRad;
    turnedRad += Math.atan2(Math.sin(delta), Math.cos(delta));
    headingPrevRad = headingRad;
    if (Math.abs(turnedRad) >= Math.PI) {
      return {
        timeS: i * FIXED_DT_S,
        exitIasKmh: state.iasMs * MS_TO_KMH,
        energyLossM: energyStartM - energyHeightM(sim),
        stalledFrac: stalledTicks / i,
      };
    }
  }
  throw new PhysicsError(`hardTurnProbe(${plane.name}): brak zawrotu 180° w 60 s`);
}

export interface HeldStallResult {
  startIasKmh: number;
  endIasKmh: number;
  /** Największe faktyczne przeciążenie w trakcie [G]. */
  maxG: number;
  /** Ticki od oddania steru do wyjścia z fazy 'stalled'. */
  recoveryTicks: number;
}

/** S do oporu przy zgaszonym silniku, start tuż przy prędkości przeciągnięcia; potem oddanie steru. */
export function heldStallProbe(
  plane: PlaneConfig,
  startIasKmh: number,
  altitudeM = 1500,
  holdS = 20,
): HeldStallResult {
  const sim = levelSim(plane, startIasKmh, altitudeM, 0);
  const { state } = sim;
  const demands = createPilotDemands();
  const defl: ControlDeflections = { pitchUp: 1, rollRight: 0, yawRight: 0 };
  let maxG = 0;
  for (let i = 0; i < holdS * PHYSICS_HZ; i++) {
    keyboardDemands(state, plane, defl, demands);
    pilotStep(sim, plane, demands, FIXED_DT_S);
    validatePlaneState(state, 'heldStallProbe');
    maxG = Math.max(maxG, state.loadFactor);
  }
  const endIasKmh = state.iasMs * MS_TO_KMH;
  defl.pitchUp = 0;
  let recoveryTicks = 0;
  while (state.stalled) {
    keyboardDemands(state, plane, defl, demands);
    pilotStep(sim, plane, demands, FIXED_DT_S);
    if (++recoveryTicks > 10 * PHYSICS_HZ) break;
  }
  return { startIasKmh, endIasKmh, maxG, recoveryTicks };
}

// --- U3: ciąg ---------------------------------------------------------------------------------

/** Ciąg [N] przy zadanej TAS, gazie i WEP. */
export function thrustProbe(
  plane: PlaneConfig,
  tasKmh: number,
  throttle: number,
  wep = false,
  altitudeM = 100,
): number {
  const state = createPlaneState();
  state.position.set(0, altitudeM, 0);
  state.velocity.set(0, 0, tasKmh / MS_TO_KMH);
  state.throttle = throttle;
  state.wepActive = wep;
  return thrustForce(state, plane).force.length();
}

// --- U4: instruktor ---------------------------------------------------------------------------

export interface AimStepResult {
  /** Czas do TRWAŁEGO zejścia błędu poniżej 0,5° [s]; Infinity, gdy nie w `windowS`. */
  settleS: number;
  /** Największe przejście nosa ZA cel, wzdłuż kierunku skoku [°]. */
  overshootDeg: number;
  maxBankDeg: number;
}

/** Skok nieruchomego celu o `offsetDeg` w bok albo w górę po 2 s lotu na wprost; steruje instruktor. */
export function aimStepProbe(
  plane: PlaneConfig,
  iasKmh: number,
  axis: 'bok' | 'góra',
  offsetDeg: number,
  windowS = 10,
): AimStepResult {
  const sim = levelSim(plane, iasKmh, 2500, 0.8);
  const { state } = sim;
  const instructor = new Instructor();
  const demands = createPilotDemands();
  const aim = new Vector3(0, 0, 1);
  const fwd = new Vector3();
  const right = new Vector3();
  const tick = (): void => {
    instructor.update(state, plane, aim, FIXED_DT_S, demands);
    pilotStep(sim, plane, demands, FIXED_DT_S);
    validatePlaneState(state, 'aimStepProbe');
  };
  for (let i = 0; i < 2 * PHYSICS_HZ; i++) tick();

  const offsetRad = offsetDeg * DEG_TO_RAD;
  if (axis === 'bok') aim.set(Math.sin(offsetRad), 0, Math.cos(offsetRad));
  else aim.set(0, Math.sin(offsetRad), Math.cos(offsetRad));

  let lastOutsideTick = 0;
  let overshootRad = 0;
  let maxBankRad = 0;
  const ticks = windowS * PHYSICS_HZ;
  for (let i = 1; i <= ticks; i++) {
    tick();
    getForward(state.orientation, fwd);
    if (fwd.angleTo(aim) >= 0.5 * DEG_TO_RAD) lastOutsideTick = i;
    const alongRad = axis === 'bok' ? Math.atan2(fwd.x, fwd.z) : Math.asin(clampUnit(fwd.y));
    overshootRad = Math.max(overshootRad, alongRad - offsetRad);
    getRight(state.orientation, right);
    maxBankRad = Math.max(maxBankRad, Math.abs(Math.asin(clampUnit(right.y))));
  }
  return {
    settleS: lastOutsideTick === ticks ? Infinity : lastOutsideTick * FIXED_DT_S,
    overshootDeg: overshootRad * RAD_TO_DEG,
    maxBankDeg: maxBankRad * RAD_TO_DEG,
  };
}

// --- U6: bezwładność --------------------------------------------------------------------------

export interface ControlOnsetResult {
  /** Przeciążenie w pierwszym ticku pełnego S [G]. */
  firstTickG: number;
  /** Ticki od wciśnięcia S do 4 G. */
  ticksTo4G: number;
  /** Przeciążenie w pierwszym ticku po przerzuceniu S na W [G]. */
  reversalG: number;
  /** Tempo beczki w pierwszym ticku pełnych lotek i ustalone po sekundzie [°/s]. */
  rollFirstTickDegS: number;
  rollSteadyDegS: number;
  /** Czas od wychylenia lotek do 90 % ustalonego tempa [s]. */
  rollTo90S: number;
}

/** Skokowe wychylenia z klawiatury w locie poziomym. */
export function controlOnsetProbe(plane: PlaneConfig, iasKmh = 400): ControlOnsetResult {
  const demands = createPilotDemands();
  const run = (sim: SimPlane, pitchUp: number, rollRight: number): void => {
    keyboardDemands(sim.state, plane, { pitchUp, rollRight, yawRight: 0 }, demands);
    pilotStep(sim, plane, demands, FIXED_DT_S);
  };

  const pitchSim = levelSim(plane, iasKmh, 1000, 0.8);
  run(pitchSim, 1, 0);
  const firstTickG = pitchSim.state.loadFactor;
  let ticksTo4G = 1;
  while (pitchSim.state.loadFactor < 4 && ticksTo4G < PHYSICS_HZ) {
    run(pitchSim, 1, 0);
    ticksTo4G++;
  }
  run(pitchSim, -1, 0);

  const rollSim = levelSim(plane, iasKmh, 1000, 0.8);
  run(rollSim, 0, 1);
  const rollRates = [rollSim.state.angularRates.roll];
  while (rollRates.length < PHYSICS_HZ) {
    run(rollSim, 0, 1);
    rollRates.push(rollSim.state.angularRates.roll);
  }
  const rollFirst = rollRates[0]!;
  const rollSteady = rollRates.at(-1)!;
  return {
    firstTickG,
    ticksTo4G,
    reversalG: pitchSim.state.loadFactor,
    rollFirstTickDegS: rollFirst * RAD_TO_DEG,
    rollSteadyDegS: rollSteady * RAD_TO_DEG,
    rollTo90S: (rollRates.findIndex((r) => r >= 0.9 * rollSteady) + 1) * FIXED_DT_S,
  };
}

// --- U7: uszkodzenia i wraki ------------------------------------------------------------------

/** Poziomy uszkodzeń stref w kolejności ZONE_ROLES. */
export function damageLevels(
  over: Partial<Record<'engine' | 'cockpit' | 'tank' | 'wingL' | 'wingR' | 'tail', number>>,
): number[] {
  return [
    over.engine ?? 0,
    over.cockpit ?? 0,
    over.tank ?? 0,
    over.wingL ?? 0,
    over.wingR ?? 0,
    over.tail ?? 0,
  ];
}

export interface InvertedFlightResult {
  /** Przeciążenie w pierwszym ticku [G]; lot po prostej na plecach wymaga −1. */
  firstTickG: number;
  /** Odchylenie toru od poziomu po `seconds` [°]. */
  pathDeviationDeg: number;
}

/** Lot odwrócony bez dotykania sterów (klawiatura na zero trzyma tor prosty). Bez bezwładności: mierzymy żądanie. */
export function invertedHandsOffProbe(
  realPlane: PlaneConfig,
  levels: number[] | null,
  iasKmh = 350,
  seconds = 3,
): InvertedFlightResult {
  const plane = withoutInertia(realPlane);
  const sim = levelSim(plane, iasKmh, 3000, 0.8);
  sim.state.orientation.copy(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI));
  sim.damageLevels = levels;
  const demands = createPilotDemands();
  const defl: ControlDeflections = { pitchUp: 0, rollRight: 0, yawRight: 0 };
  let firstTickG = 0;
  for (let i = 0; i < seconds * PHYSICS_HZ; i++) {
    keyboardDemands(sim.state, plane, defl, demands);
    pilotStep(sim, plane, demands, FIXED_DT_S);
    validatePlaneState(sim.state, 'invertedHandsOffProbe');
    if (i === 0) firstTickG = sim.state.loadFactor;
  }
  return { firstTickG, pathDeviationDeg: Math.abs(pathAngleRad(sim)) * RAD_TO_DEG };
}

export interface WreckFallResult {
  /** Czas upadku z `altitudeM` na poziom 0 [s]; Infinity, gdy nie spadł w `maxS`. */
  fallS: number;
  /** Średnie opadanie w ostatnich 20 s [m/s] (bez świecy z prędkości wejściowej). */
  finalSinkMs: number;
  /** Średnie tempo obrotu wokół osi podłużnej [°/s] (bezwzględne). */
  meanRollDegS: number;
}

/**
 * Spadający wrak (domyślnie bez lewego skrzydła) ze sterami trzymanymi w jednym położeniu albo z `'kontra'`:
 * lotki do poziomu i trzymane S.
 */
export function wreckFallProbe(
  plane: PlaneConfig,
  stick: Partial<ControlDeflections> | 'kontra',
  levels = damageLevels({ wingL: 3 }),
  altitudeM = 2000,
  iasKmh = 350,
  maxS = 60,
): WreckFallResult {
  const sim = levelSim(plane, iasKmh, altitudeM, 0);
  sim.damageLevels = levels;
  const { state } = sim;
  const demands = createPilotDemands();
  const defl: ControlDeflections = { pitchUp: 0, rollRight: 0, yawRight: 0 };
  if (stick === 'kontra') defl.pitchUp = 1;
  else Object.assign(defl, stick);
  const right = new Vector3();
  const altitudesM: number[] = [];
  let rolledRad = 0;
  let ticks = 0;
  while (state.position.y > 0 && ticks < maxS * PHYSICS_HZ) {
    if (stick === 'kontra') {
      // right.y > 0 = prawe skrzydło w górze (przechył w lewo) → lotki w prawo
      defl.rollRight = clampUnit(4 * getRight(state.orientation, right).y);
    }
    keyboardDemands(state, plane, defl, demands);
    stepWreck(sim, plane, demands, FIXED_DT_S);
    validatePlaneState(state, 'wreckFallProbe');
    rolledRad += Math.abs(state.angularRates.roll) * FIXED_DT_S;
    altitudesM.push(state.position.y);
    ticks++;
  }
  const timeS = ticks * FIXED_DT_S;
  const windowTicks = Math.min(ticks - 1, 20 * PHYSICS_HZ);
  const windowStartM = altitudesM[ticks - 1 - windowTicks] ?? altitudeM;
  return {
    fallS: state.position.y > 0 ? Infinity : timeS,
    finalSinkMs: (windowStartM - state.position.y) / (windowTicks * FIXED_DT_S),
    meanRollDegS: (rolledRad / timeS) * RAD_TO_DEG,
  };
}

// --- U9: skuteczność sterów -------------------------------------------------------------------

export interface ControlRatesResult {
  rollDegS: number;
  yawDegS: number;
}

/** Tempo obrotu od pełnych lotek i pełnego steru kierunku przy zadanej IAS (jeden tick bez bezwładności i zwału). */
export function controlRatesProbe(
  realPlane: PlaneConfig,
  iasKmh: number,
  throttle = 0,
  levels: number[] | null = null,
): ControlRatesResult {
  const plane = withoutInertia(realPlane);
  const demands = createPilotDemands();
  const rates = (rollRight: number, yawRight: number): ControlRatesResult => {
    const sim = levelSim(plane, iasKmh, 1000, throttle);
    sim.damageLevels = levels;
    keyboardDemands(sim.state, plane, { pitchUp: 0, rollRight, yawRight }, demands);
    // 0 G, bo poniżej prędkości przeciągnięcia każde inne żądanie wpada w zwał i osłabia lotki
    demands.nDemandG = 0;
    pilotStep(sim, plane, demands, FIXED_DT_S);
    return {
      rollDegS: sim.state.angularRates.roll * RAD_TO_DEG,
      yawDegS: sim.state.angularRates.yaw * RAD_TO_DEG,
    };
  };
  const neutral = rates(0, 0);
  const full = rates(1, 1);
  return {
    rollDegS: full.rollDegS - neutral.rollDegS,
    yawDegS: full.yawDegS - neutral.yawDegS,
  };
}

/** Ściąganie od uszkodzonego skrzydła wobec pełnych lotek przy tej samej IAS [°/s]. */
export function wingDamageRollProbe(
  plane: PlaneConfig,
  iasKmh: number,
  wingLevel: number,
): { biasDegS: number; aileronDegS: number } {
  const sim = levelSim(plane, iasKmh, 1000, 0.8);
  sim.damageLevels = damageLevels({ wingL: wingLevel });
  const demands = createPilotDemands();
  pilotStep(sim, plane, demands, FIXED_DT_S);
  return {
    biasDegS: Math.abs(sim.state.angularRates.roll) * RAD_TO_DEG,
    aileronDegS: controlRatesProbe(plane, iasKmh).rollDegS,
  };
}

export interface LevelHoldResult {
  /** Największe odchylenie toru od poziomu w drugiej połowie próby [°]. */
  maxPathDeg: number;
  /** Największy przechył w drugiej połowie próby [°]. */
  maxBankDeg: number;
}

/** Utrzymanie lotu poziomego uszkodzonym samolotem na pełnym gazie: mysz celuje przed siebie i podnosi cel, gdy tor opada. */
export function levelHoldProbe(
  plane: PlaneConfig,
  iasKmh: number,
  levels: number[],
  seconds = 6,
): LevelHoldResult {
  const sim = levelSim(plane, iasKmh, 2000, 1);
  sim.damageLevels = levels;
  const { state } = sim;
  const instructor = new Instructor();
  const demands = createPilotDemands();
  const aim = new Vector3(0, 0, 1);
  const right = new Vector3();
  let maxPathRad = 0;
  let maxBankRad = 0;
  let aimPitchRad = 0;
  const ticks = seconds * PHYSICS_HZ;
  for (let i = 1; i <= ticks; i++) {
    aimPitchRad -= 2 * pathAngleRad(sim) * FIXED_DT_S;
    aim.set(0, Math.sin(aimPitchRad), Math.cos(aimPitchRad));
    instructor.update(state, plane, aim, FIXED_DT_S, demands);
    pilotStep(sim, plane, demands, FIXED_DT_S);
    validatePlaneState(state, 'levelHoldProbe');
    if (i <= ticks / 2) continue;
    maxPathRad = Math.max(maxPathRad, Math.abs(pathAngleRad(sim)));
    maxBankRad = Math.max(maxBankRad, Math.abs(Math.asin(clampUnit(getRight(state.orientation, right).y))));
  }
  return { maxPathDeg: maxPathRad * RAD_TO_DEG, maxBankDeg: maxBankRad * RAD_TO_DEG };
}

// --- U10: ujemne przeciążenie -----------------------------------------------------------------

export interface NegativeGResult {
  /** Największe i średnie z ostatniej sekundy wypchnięcie [G, wartości ujemne]. */
  peakG: number;
  heldG: number;
  /** Czas [s] od pierwszego ujemnego G do początku czerwienienia obrazu; Infinity = brak. */
  redoutS: number;
  maxRedout: number;
  /** Czas [s] od pierwszego ujemnego G do utraty całej mocy; Infinity = silnik pracuje. */
  cutoutS: number;
  /** Czas [s] od ściągnięcia drążka do powrotu pełnej mocy; 0 = moc nie zniknęła. */
  recoveryS: number;
}

/** Pełne wypchnięcie drążka z klawiatury przez `seconds`, potem ściągnięty do połowy. */
export function negativeGProbe(plane: PlaneConfig, iasKmh = 400, seconds = 10): NegativeGResult {
  const sim = levelSim(plane, iasKmh, 5000, 1);
  const { state } = sim;
  const demands = createPilotDemands();
  const defl: ControlDeflections = { pitchUp: -1, rollRight: 0, yawRight: 0 };
  let firstNegativeS = NaN;
  let peakG = Infinity;
  let heldSumG = 0;
  let redoutS = Infinity;
  let maxRedout = 0;
  let cutoutS = Infinity;
  const ticks = seconds * PHYSICS_HZ;
  const thrustRatio = (tick: PilotTickResult): number => {
    const expectedN = thrustProbe(
      plane,
      tick.tasMs * MS_TO_KMH,
      state.throttle,
      false,
      altitudeBeforeM,
    );
    return (tick.contributions.find((c) => c.name === 'ciąg')?.force.length() ?? 0) / expectedN;
  };
  let altitudeBeforeM = state.position.y;
  const step = (): PilotTickResult => {
    altitudeBeforeM = state.position.y;
    keyboardDemands(state, plane, defl, demands);
    const tick = pilotStep(sim, plane, demands, FIXED_DT_S);
    validatePlaneState(state, 'negativeGProbe');
    return tick;
  };
  for (let i = 0; i < ticks; i++) {
    const tick = step();
    const timeS = i * FIXED_DT_S;
    if (Number.isNaN(firstNegativeS) && state.loadFactor < 0) firstNegativeS = timeS;
    peakG = Math.min(peakG, state.loadFactor);
    if (i >= ticks - PHYSICS_HZ) heldSumG += state.loadFactor;
    maxRedout = Math.max(maxRedout, tick.gLoad.redoutFactor);
    if (redoutS === Infinity && tick.gLoad.redoutFactor > 0) redoutS = timeS - firstNegativeS;
    if (cutoutS === Infinity && thrustRatio(tick) < 1e-6) cutoutS = timeS - firstNegativeS;
  }
  defl.pitchUp = 0.5; // po 10 s samolot bywa na plecach: puszczone stery dawałyby dalej ujemne G
  let recoveryS = 0;
  for (let i = 1; i <= 10 * PHYSICS_HZ && thrustRatio(step()) < 1 - 1e-6; i++) recoveryS = i * FIXED_DT_S;
  return { peakG, heldG: heldSumG / PHYSICS_HZ, redoutS, maxRedout, cutoutS, recoveryS };
}

// --- U11: hamowanie ---------------------------------------------------------------------------

/** Czas wytracenia prędkości w locie poziomym ze zdjętym gazem [s]. */
export function idleDecelProbe(
  plane: PlaneConfig,
  fromIasKmh = 450,
  toIasKmh = 250,
  altitudeM = 1000,
): number {
  const sim = levelSim(plane, fromIasKmh, altitudeM, 0);
  const { state } = sim;
  const demands = createPilotDemands();
  for (let i = 1; i <= 300 * PHYSICS_HZ; i++) {
    demands.nDemandG = 1;
    pilotStep(sim, plane, demands, FIXED_DT_S);
    validatePlaneState(state, 'idleDecelProbe');
    if (state.iasMs * MS_TO_KMH <= toIasKmh) return i * FIXED_DT_S;
  }
  throw new PhysicsError(`idleDecelProbe(${plane.name}): brak wytracenia prędkości w 300 s`);
}
