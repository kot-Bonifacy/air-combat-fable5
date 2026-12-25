import { Vector3 } from 'three';
import { GEAR_RETRACT_MIN_AGL_M, WEP_MIN_THROTTLE } from '../constants';
import { keyboardDemands, type ControlDeflections } from '../input/pilot-control';
import {
  Instructor,
  createInstructorState,
  type InstructorState,
  type PilotDemands,
} from '../instructor/instructor';
import { validatePlaneState } from '../physics/nan-guard';
import { pilotStep, stepWreck, type SimPlane } from '../physics/pilot-step';
import { createStallEffects, createStallState, type StallState } from '../physics/stall';
import { engineHeatEquilibrium } from '../physics/engine-heat';
import { createGLoadEffects } from '../physics/g-load';
import { stepGear } from '../physics/gear';
import { groundStep } from '../physics/ground-step';
import type { PlaneConfig } from '../planes/loader';
import { wrapToArena } from './arena';
import { surfaceHeightM, updateLifecycle, type LifeEvent } from './lifecycle';
import type { Terrain } from './terrain';

// Autorytatywny tick JEDNEGO sterowanego samolotu (faza 9). Wyciągnięty z serwera
// (GameRoom.stepPlayer) do `shared`, bo używają go OBA autorytety: serwer (symulacja
// pokoju) i klient (predykcja własnego samolotu). Trzymanie tej ścieżki w jednym
// miejscu jest niezmiennikiem reconciliation: replay inputów po stronie klienta MUSI
// przechodzić DOKŁADNIE tym samym kodem co serwer (faza-09.md: krok fizyki = czysta
// funkcja (stan, input) → stan; rozjazd kodu = wieczne drganie korekty).

/**
 * Komendy sterowania jednym samolotem — podzbiór `InputFrame` (te same pola sterujące,
 * bez metadanych sieciowych: sequence/clientTimeMs/fire). `InputFrame` spełnia ten
 * interfejs strukturalnie, więc serwer podaje zdekodowaną ramkę wprost.
 */
export interface PilotCommand {
  /** Przepustnica 0..1. */
  throttle: number;
  /** Wychylenie steru wysokości −1..1 (+ = nos w górę). */
  pitchUp: number;
  /** Wychylenie lotek −1..1 (+ = w prawo). */
  rollRight: number;
  /** Wychylenie steru kierunku −1..1 (+ = nos w prawo). */
  yawRight: number;
  /** WEP / boost (fizyka v2 R2, §6.3) — kop mocy + agresywne grzanie; stosowany tylko przy pełnym
   *  gazie i gdy samolot ma WEP (wepBoostFrac>0). InputFrame spełnia to strukturalnie (pole `wep`). */
  wep: boolean;
  /** Żądany indeks pozycji klap (fizyka v2 R3, §6.4): 0 = schowane, 1..3 wysunięte (per samolot).
   *  Echo 2 bitów INPUT; pilotStep liczy z niego aero (efektywna pozycja po urwaniu = 0). */
  flaps: number;
  /** Żądane podwozie: true = wysunięte (protokół v12, klawisz G). */
  gear: boolean;
  /** Kierunek celu instruktora w świecie (jednostkowy, renormalizowany u źródła). */
  aimX: number;
  aimY: number;
  aimZ: number;
}

/**
 * Ukryty stan sterowanego samolotu: wszystko, co przechodzi z ticku na tick, a czego NIE ma w snapshocie.
 * Klient zapisuje go po każdym kroku i przed odtworzeniem niepotwierdzonych inputów przywraca stan z chwili
 * potwierdzonego inputu. Bez tego każdy snapshot liczyłby te same ticki od nowa (szybsze zmęczenie pilota,
 * dopalanie temperatury). **Każdy nowy akumulator w fizyce musi trafić także tutaj.**
 */
export interface HiddenPilotState {
  gReserve: number;
  negativeGReserve: number;
  fuelFeedFrac: number;
  engineHeatFrac: number;
  pullResponseG: number;
  rollResponseRadS: number;
  gearFrac: number;
  stall: StallState;
  instructor: InstructorState;
}

export function createHiddenPilotState(): HiddenPilotState {
  return {
    gReserve: 1,
    negativeGReserve: 1,
    fuelFeedFrac: 1,
    engineHeatFrac: 0,
    pullResponseG: 0,
    rollResponseRadS: 0,
    gearFrac: 0,
    stall: createStallState(),
    instructor: createInstructorState(),
  };
}

/** Zapis ukrytego stanu do `out` (bez alokacji — wołane co tick predykcji). */
export function saveHiddenPilotState(sim: SimPlane, instructor: Instructor, out: HiddenPilotState): void {
  sim.gLoadMachine.saveState(out);
  out.fuelFeedFrac = sim.state.fuelFeedFrac;
  out.engineHeatFrac = sim.state.engineHeatFrac;
  out.pullResponseG = sim.state.pullResponseG;
  out.rollResponseRadS = sim.state.rollResponseRadS;
  out.gearFrac = sim.state.gearFrac;
  sim.stallMachine.saveState(out.stall);
  instructor.saveState(out.instructor);
}

export function restoreHiddenPilotState(sim: SimPlane, instructor: Instructor, from: HiddenPilotState): void {
  sim.gLoadMachine.restoreState(from);
  sim.state.fuelFeedFrac = from.fuelFeedFrac;
  sim.state.engineHeatFrac = from.engineHeatFrac;
  sim.state.pullResponseG = from.pullResponseG;
  sim.state.rollResponseRadS = from.rollResponseRadS;
  sim.state.gearFrac = from.gearFrac;
  sim.stallMachine.restoreState(from.stall);
  instructor.restoreState(from.instructor);
}

/**
 * Nowe życie: świeży pilot, przyklejony opływ, wyzerowane filtry i silnik w temperaturze ustalonej dla
 * bieżącego gazu i prędkości (ciepły start). Wołane przy spawnie na serwerze i przy pierwszym stanie
 * nowego życia u klienta, więc obie strony startują tak samo. Wymaga ustawionych `throttle`, `iasMs` i `gearDown`
 * (klient po powrocie do meczu może zastać samolot na ziemi albo w podejściu).
 */
export function resetHiddenPilotState(sim: SimPlane, instructor: Instructor, plane: PlaneConfig): void {
  sim.gLoadMachine.reset();
  Object.assign(sim.gLoadEffects, createGLoadEffects());
  sim.stallMachine.reset();
  Object.assign(sim.stallEffects, createStallEffects());
  sim.state.fuelFeedFrac = 1;
  sim.state.pullResponseG = 0;
  sim.state.rollResponseRadS = 0;
  sim.state.gearFrac = sim.state.gearDown ? 1 : 0;
  sim.state.engineHeatFrac = engineHeatEquilibrium(sim.state.throttle, sim.state.iasMs, plane);
  instructor.reset();
}

const scratchAim = new Vector3();
const scratchWrap = new Vector3();
const scratchWreckDefl: ControlDeflections = { pitchUp: 0, rollRight: 0, yawRight: 0 };

/**
 * Jeden autorytatywny krok ŻYWEGO samolotu: arbitraż wejścia (klawiatura omija
 * instruktora, mysz prowadzi nos na cel) → `pilotStep` (koperta + fizyka) →
 * zawinięcie torusa → strażnik NaN → cykl życia. Na kołach (`state.onGround`) zamiast
 * `pilotStep` działa `groundStep`. `command === null` (chwila po
 * spawnie, zanim przyjdzie input) trzyma lot prosto neutralnymi żądaniami.
 * Mutuje `sim`, `instructor`, `demands`. Zwraca zdarzenie cyklu życia.
 *
 * Kontrakt jest IDENTYCZNY po obu stronach sieci — kolejność operacji to część
 * umowy (jak w pilotStep). Caller (serwer/predykcja) sam decyduje, co zrobić ze
 * zwróconym `LifeEvent` (serwer: respawn; klient: przerwij replay przy kolizji).
 */
export function stepPilotedPlane(
  sim: SimPlane,
  instructor: Instructor,
  plane: PlaneConfig,
  demands: PilotDemands,
  command: PilotCommand | null,
  terrain: Terrain,
  dtS: number,
  context: string,
): LifeEvent {
  const { state } = sim;

  if (command) {
    state.throttle = command.throttle;
    // WEP (fizyka v2 R2): efektywny tylko przy pełnym gazie i na samolocie z WEP (wepBoostFrac>0).
    // Echo inputu → wpływa na moc (thrustForce) i grzanie (engine-heat) w tym ticku; reconcile-safe
    // (per-tick input, replay deterministyczny — bez ukrytego akumulatora). Zero (wepBoostFrac=0) →
    // klawisz WEP jest no-opem (brak mocy i grzania).
    state.wepActive =
      command.wep && command.throttle >= WEP_MIN_THROTTLE && plane.wepBoostFrac > 0;
    // klapy (R3, §6.4): echo żądanego indeksu (pilotStep liczy efektywną pozycję po urwaniu).
    // Niezależne od myszy/klawiatury — wysunięcie klap działa w obu trybach sterowania.
    state.flapIndex = command.flaps;
    const hasKeyboard =
      command.pitchUp !== 0 || command.rollRight !== 0 || command.yawRight !== 0;
    if (state.onGround) {
      instructor.reset(); // sterowaniem na kołach zajmuje się groundStep
    } else if (hasKeyboard) {
      // niezerowe wychylenia omijają instruktora (bezpośrednie żądania przez kopertę);
      // instruktor zresetowany, by po powrocie myszy nie strzelił starym stanem filtra
      instructor.reset();
      keyboardDemands(
        state,
        plane,
        { pitchUp: command.pitchUp, rollRight: command.rollRight, yawRight: command.yawRight },
        demands,
      );
    } else {
      // mysz: instruktor prowadzi nos na kierunek celu (jednostkowy w świecie)
      scratchAim.set(command.aimX, command.aimY, command.aimZ).normalize();
      instructor.update(state, plane, scratchAim, dtS, demands);
    }
  } else {
    // brak inputu: trzymaj lot prosto, neutralne żądania
    instructor.reset();
    demands.nDemandG = 1;
    demands.rollRateRadS = 0;
    demands.yawRateRadS = 0;
    state.wepActive = false;
    state.flapIndex = 0;
  }

  const { x, y, z } = state.position;
  const weightOnWheels = state.onGround || y - surfaceHeightM(terrain, x, z) < GEAR_RETRACT_MIN_AGL_M;
  stepGear(state, plane, command ? command.gear : state.gearDown, weightOnWheels, dtS);

  // applyPropEffect=true: gracz (obie strony sieci) czuje moment śmigła na małej prędkości i musi go
  // kontrować (instruktor NIE kontruje — §6.5). Boty (stepBot woła pilotStep wprost) mają go wyłączony.
  if (state.onGround) groundStep(sim, plane, command, terrain, dtS);
  else pilotStep(sim, plane, demands, dtS, true);
  wrapToArena(state.position, scratchWrap);
  validatePlaneState(state, context);
  return updateLifecycle(state, terrain, dtS, plane);
}

/**
 * Jeden autorytatywny krok SPADAJĄCEGO WRAKU (life 'dying') — wspólny dla serwera
 * (GameRoom.stepPlayer/stepBot) i predykcji klienta (faza 16), ten sam niezmiennik
 * reconciliation co stepPilotedPlane. Wrak nie ma instruktora ani myszy: gracz steruje
 * nim wprost wychyleniami z klawiatury (`command` niezerowe), bot leci neutralnie
 * (`command === null` → czysty opad balistyczny). `stepWreck` wymusza throttle 0 (silnik
 * martwy) i ogranicza ster (applyWreckControl: pełne lotki, nikły pitch, brak yaw). Sekwencja
 * operacji jest IDENTYCZNA po obu stronach sieci — żądania → stepWreck → zawinięcie torusa →
 * strażnik NaN → cykl życia. Zwraca `wreckImpact`, gdy wrak dotknął ziemi (→ 'dead'). Mutuje
 * `sim`, `demands`. Caller (serwer) sam koryguje `prevPos` po zawinięciu (fixWrapPrev) — to
 * jego stan, niezależny od `state` i nieważny dla reconciliation.
 */
export function stepWreckPiloted(
  sim: SimPlane,
  plane: PlaneConfig,
  demands: PilotDemands,
  command: PilotCommand | null,
  terrain: Terrain,
  dtS: number,
  context: string,
): LifeEvent {
  const { state } = sim;
  state.wepActive = false; // wrak: silnik martwy — WEP bez znaczenia (throttle wymuszony na 0)
  state.flapIndex = 0; // wrak: klapy schowane (nie ma czym sterować mechanizacją)
  state.onGround = false; // zniszczony na ziemi: uderza w nią od razu
  if (command) {
    scratchWreckDefl.pitchUp = command.pitchUp;
    scratchWreckDefl.rollRight = command.rollRight;
    scratchWreckDefl.yawRight = command.yawRight;
    keyboardDemands(state, plane, scratchWreckDefl, demands);
  } else {
    demands.nDemandG = 1;
    demands.rollRateRadS = 0;
    demands.yawRateRadS = 0;
  }
  stepWreck(sim, plane, demands, dtS);
  wrapToArena(state.position, scratchWrap);
  validatePlaneState(state, context);
  return updateLifecycle(state, terrain, dtS, plane);
}
