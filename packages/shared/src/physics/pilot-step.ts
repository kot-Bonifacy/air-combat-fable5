import { Vector3 } from 'three';
import type { PilotDemands } from '../instructor/instructor';
import {
  computeDamageModifiers,
  NO_DAMAGE_MODIFIERS,
  type DamageModifiers,
} from '../combat/damage-model';
import { staticThrustFactor } from '../aero/thrust';
import { GRAVITY_MS2 } from '../constants';
import { idlePropDragCd, stepFuelFeed } from './engine-feed';
import { stepEngineHeat } from './engine-heat';
import { effectiveFlapIndex } from './flaps';
import { propEffectRates, type PropRates } from './prop-effect';
import { getRight } from '../math/frame';
import type { PlaneConfig } from '../planes/loader';
import { airDensityKgM3, dynamicPressurePa } from './atmosphere';
import {
  clampLoadFactorG,
  dampSideslip,
  sideslipFrac,
  maxRollRateRadS,
  maxYawRateRadS,
  nAvailG,
  peakRollRateRadS,
  pitchAuthorityFrac,
  weathervaneRates,
} from './envelope';
import { GLoadMachine, createGLoadEffects, type GLoadEffects } from './g-load';
import { nDemandForPitchRate, pitchRateForLoadFactor, stepPlane, type PlaneTickResult } from './plane-step';
import { StallMachine, createStallEffects, wingDropDirection, type StallEffects } from './stall';
import { createPlaneState, type AngularRates, type PlaneState } from './state';

// Pełny tick "pilot → samolot" (fizyka-lotu.md rozdz. 6–8): żądania pilota
// (z instruktora LUB klawiatury) przechodzą przez kopertę i maszynę
// przeciągnięcia, stają się kinematycznymi prędkościami kątowymi
// (+ weathervaning), po czym działa fizyka translacji i koordynacja yaw.
// Klient, serwer i harness używają TEGO wejścia — nie składają pipeline'u sami.

/** Samolot jako jednostka symulacji: stan + maszyny + bufory. */
export interface SimPlane {
  state: PlaneState;
  stallMachine: StallMachine;
  stallEffects: StallEffects;
  /** Tolerancja przeciążenia pilota (G-LOC i redout) — granice n + efekty obrazu. */
  gLoadMachine: GLoadMachine;
  gLoadEffects: GLoadEffects;
  /** Bufor poprawek weathervane (bez alokacji per tick). */
  weathervane: AngularRates;
  /**
   * Poziomy uszkodzeń stref (faza 22; indeks = ZONE_ROLES, 0..3) albo null = sprawny.
   * Modyfikatory lotu (moc/clMax/cd0/ściąganie/korkociąg/autorytet ogona/wyciek) liczone TYLKO z poziomów,
   * bo klient zna ze snapshotu tylko poziomy (2 bity/strefa) — serwer i predykcja klienta liczą
   * to samo (spójny reconcile). null → modyfikatory neutralne (złote testy nietknięte).
   */
  damageLevels: number[] | null;
  /** Bufor policzonych modyfikatorów uszkodzeń (no-alloc per tick). */
  damageMods: DamageModifiers;
}

export function createSimPlane(): SimPlane {
  return {
    state: createPlaneState(),
    stallMachine: new StallMachine(),
    stallEffects: createStallEffects(),
    gLoadMachine: new GLoadMachine(),
    gLoadEffects: createGLoadEffects(),
    weathervane: { pitch: 0, roll: 0, yaw: 0 },
    damageLevels: null,
    damageMods: { ...NO_DAMAGE_MODIFIERS },
  };
}

/**
 * Efektywna konfiguracja po uszkodzeniach, klapach (R3, §6.4) i podwoziu: klon bazy z nadpisanymi polami
 * AERO/silnika (moc, ciąg statyczny, clMax, cd0). Uszkodzenia skrzydeł skalują clMax (mnożnik) i dodają
 * cd0; klapy DODAJĄ clMax i cd0 (addytywnie — pozycja schowana ma oba 0), podwozie samo cd0. Pozostałe pola współdzielone
 * przez referencję. Alokuje TYLKO gdy któreś pole faktycznie zmienione — sprawny samolot z klapami
 * schowanymi zwraca bazę (zero kosztu, ścieżka złotych testów bez zmian). Roll bias / autorytet ogona /
 * wyciek paliwa NIE są tu — aplikowane osobno na poziomie rate'ów/paliwa w pilotStep.
 */
function effectivePlaneConfig(
  base: PlaneConfig,
  mods: DamageModifiers | null,
  flapClMaxAdd: number,
  flapCd0Add: number,
  gearCd0Add: number,
): PlaneConfig {
  const engF = mods ? mods.enginePowerFactor : 1;
  const clF = mods ? mods.clMaxFactor : 1;
  const cd0A = mods ? mods.cd0Add : 0;
  if (engF === 1 && clF === 1 && cd0A === 0 && flapClMaxAdd === 0 && flapCd0Add === 0 && gearCd0Add === 0) {
    return base;
  }
  return {
    ...base,
    enginePowerW: base.enginePowerW * engF,
    // thrustForce skaluje limit ciągu względem mocy TEGO configu, więc spadek mocy od uszkodzeń by się
    // w nim skrócił; dokładamy go tu tym samym prawem P^(2/3) (nie liniowo, jak przed fizyką v3 L2)
    staticThrustN: base.staticThrustN * staticThrustFactor(engF, 1),
    clMax: base.clMax * clF + flapClMaxAdd,
    cd0: base.cd0 + cd0A + flapCd0Add + gearCd0Add,
  };
}

/**
 * Konfiguracja samolotu w tym ticku (uszkodzenia, klapy, podwozie) i modyfikatory uszkodzeń, wspólna dla lotu
 * i ruchu po ziemi. Sprawny samolot ze schowanymi klapami i podwoziem dostaje bazę.
 */
export function currentPlaneConfig(
  sim: SimPlane,
  plane: PlaneConfig,
): { effPlane: PlaneConfig; mods: DamageModifiers | null } {
  const { state, damageLevels } = sim;
  const mods = damageLevels ? computeDamageModifiers(damageLevels, plane.damage, sim.damageMods) : null;
  // efektywna pozycja klap: żądany indeks, chyba że urwane (skrzydło uszkodzone) → 0
  const flapPos = plane.flaps.positions[effectiveFlapIndex(state.flapIndex, damageLevels, plane)];
  const effPlane = effectivePlaneConfig(
    plane,
    mods,
    flapPos ? flapPos.clMaxAdd : 0,
    flapPos ? flapPos.cd0Add : 0,
    state.gearFrac * plane.gear.cd0Add,
  );
  return { effPlane, mods };
}

/**
 * Paliwo: spala się proporcjonalnie do gazu (pełny bak przy 100% starcza na fuelEnduranceFullThrottleS sekund).
 * Po wyczerpaniu silnik gaśnie — thrustForce daje T=0 przy fuelFrac=0. Wyciek z przebitego zbiornika
 * (`drainFactor` > 1) przyspiesza deplecję.
 */
export function burnFuel(state: PlaneState, plane: PlaneConfig, drainFactor: number, dtS: number): void {
  if (state.fuelFrac > 0) {
    state.fuelFrac = Math.max(
      0,
      state.fuelFrac - (state.throttle * dtS * drainFactor) / plane.fuelEnduranceFullThrottleS,
    );
  }
}

const DEG_TO_RAD = Math.PI / 180;

const scratchRightCoord = new Vector3();
const scratchProp: PropRates = { yaw: 0, roll: 0 };

export interface PilotTickResult extends PlaneTickResult {
  stall: StallEffects;
  /** Tolerancja przeciążenia pilota (G-LOC): sufit n, rezerwa, zaciemnienie. */
  gLoad: GLoadEffects;
  /** n po kopercie ORAZ po limicie pilota [G] — to poleciało do siły nośnej. */
  nClampedG: number;
  /** Fizycznie dostępne n przy bieżącym q [G]. */
  nAvailG: number;
}

/**
 * Jeden tick z pełnym pipeline'em sterowania. Kolejność jest częścią kontraktu:
 * 1. maszyna przeciągnięcia na surowym żądaniu (clRatio = n_demand/n_avail) → jej głębokość
 *    dodaje opór i osłabia lotki
 * 2. koperta: clamp n (struktura + n_avail), bezwładność ciągnięcia, limit pilota (G-LOC);
 *    clamp roll z krzywej IAS i bezwładność beczki
 * 3. rates: pitch z n (nos podąża za torem) + weathervane — przeciągnięcie NIE
 *    wymusza nosa, tor sam opada przy obciętym Cl (gracz wyprowadza nurkując);
 *    roll po kopercie × sterowność lotek + wing drop; yaw + weathervane
 * 4. stepPlane (siły + integracja) — state.stalled pochodzi z maszyny stanów
 * 5. dampSideslip (koordynacja yaw na nowym wektorze prędkości)
 * `propWindmills` = false we wraku: śmigło stoi, więc nie hamuje jak obracane przez opływ (v3 L6).
 */
export function pilotStep(
  sim: SimPlane,
  plane: PlaneConfig,
  demands: PilotDemands,
  dtS: number,
  applyPropEffect = false,
  propWindmills = true,
): PilotTickResult {
  const { state } = sim;

  // (0) uszkodzenia, klapy i podwozie → efektywna konfiguracja AERO/silnika + osobne skutki uszkodzeń
  // na rate'y/paliwo
  const { effPlane, mods } = currentPlaneConfig(sim, plane);
  const pitchAuth = mods ? mods.pitchAuthorityFactor : 1;
  const yawAuth = mods ? mods.yawAuthorityFactor : 1;
  const rollBiasFrac = mods ? mods.rollBiasFrac : 0;
  const spinDirection = mods ? mods.spinDirection : 0;
  const fuelDrainFactor = mods ? mods.fuelDrainFactor : 1;
  // autorytet ogona osłabia odchylenie od lotu PO PROSTEJ, nie od 1 G: w przechyle i na plecach
  // lot po prostej wymaga innego n i puszczone stery zaginałyby tor (fizyka v3 L5)
  const nStraightG = nDemandForPitchRate(state, 0);
  const nDemandAdj = nStraightG + (demands.nDemandG - nStraightG) * pitchAuth;
  const enginePowerFrac = mods ? mods.enginePowerFactor : 1;
  const maxYaw = maxYawRateRadS(state, plane, enginePowerFrac);
  const yawClamped = Math.min(maxYaw, Math.max(-maxYaw, demands.yawRateRadS));

  // paliwo liczone przed siłami, by ciąg tego ticku znał już pusty bak.
  // stepWreck wymusza throttle=0 PRZED pilotStep, więc wrak nie pali paliwa.
  burnFuel(state, plane, fuelDrainFactor, dtS);

  // temperatura silnika: rośnie z gazem (∝ gaz²), spada z opływem chłodnicy (∝ IAS). Po obu stronach
  // identycznie (spójny reconcile); przegrzanie (heat>1) serwer karze obrażeniami strefy 'silnik'.
  // Bazowy `plane` (nie effPlane) — kalibracja termiczna jest niezależna od bieżących uszkodzeń.
  stepEngineHeat(state, plane, dtS);

  const tasMs = state.velocity.length();
  const qPa = dynamicPressurePa(airDensityKgM3(state.position.y), tasMs);

  // (0b) autorytet steru wysokości vs IAS (fizyka v2 R1, §6.2): przy dużej prędkości
  // ster fizycznie nie wychyli się do pełna → cap na ŻĄDANIE, PRZED kopertą i maszyną
  // przeciągnięcia (over-pull @ 700 km/h nie sięga nawet buffetu — realistyczne).
  // Strażniki max(1,·)/min(−1,·) gwarantują lot poziomy normalny i odwrócony przy
  // każdym IAS (bez nich frac < 1/nMaxG odbierałby możliwość utrzymania wysokości).
  const pitchAuthIas = pitchAuthorityFrac(state.iasMs, plane);
  const nCapHi = Math.max(1, effPlane.nMaxG * pitchAuthIas);
  const nCapLo = Math.min(-1, effPlane.nMinG * pitchAuthIas);
  const nDemandCapped = Math.min(nCapHi, Math.max(nCapLo, nDemandAdj));

  // (1) przeciągnięcie — próg na ŻĄDANIU obciętym strukturalnie I autorytetem steru
  // (R1: ster, który fizycznie nie da rady, nie wciąga w buffet — over-pull przy
  // dużej IAS jest ograniczony siłą na drążku, nie aerodynamiką skrzydła):
  // koperta n_avail z definicji nie pozwala przekroczyć clMax, a maszyna
  // ma wykrywać właśnie "chcę więcej, niż fizyka daje". Żądanie ogranicza
  // też tolerancja pilota (v3 L4): zmęczony, który ciągnie 5 G tam, gdzie skrzydło daje 8, nie przeciąga.
  // clRatio liczymy ze znakiem tylko po to, by przy q→0 (nAvail=0) ±Infinity
  // zachowało sens dla obu kierunków
  const nAvail = nAvailG(qPa, effPlane);
  const nPulledG = Math.min(
    effPlane.nMaxG,
    sim.gLoadMachine.limitG(plane),
    Math.max(effPlane.nMinG, sim.gLoadMachine.negativeLimitG(plane), nDemandCapped),
  );
  const clRatio =
    nAvail > 0
      ? nPulledG / nAvail
      : nPulledG === 0
        ? 0
        : Infinity * Math.sign(nPulledG);
  sim.stallMachine.update(clRatio, wingDropDirection(state, plane), plane, dtS, sim.stallEffects);
  const stall = sim.stallEffects;

  // (2) koperta — clMax (a więc nAvail) i clamp n liczone na EFEKTYWNYM configu (uszkodzone
  // skrzydło → mniejsze clMax → mniejsze dostępne n). Krzywa roll rate nie jest modyfikowana.
  const nEnvelopeG = clampLoadFactorG(nDemandCapped, qPa, effPlane);
  const maxRoll = maxRollRateRadS(state.iasMs, plane);
  // bez skrzydła zostaje najwyżej jedna lotka: nie zatrzyma autorotacji
  const aileronAuth = spinDirection === 0 ? 1 : plane.wreck.spinAileronAuthority;
  const rollClamped = Math.min(maxRoll, Math.max(-maxRoll, demands.rollRateRadS)) * aileronAuth;

  // (2a) opór manewrowy sterów (fizyka v2 R1, §6.1): Cd_ctrl = k_ail·δa + k_rud·δr + k_ślizg·(ślizg)².
  // δa = REALNE wychylenie lotek: |roll żądany po kopercie| / SZCZYT krzywej rolla —
  // powyżej szczytu sztywnienie samo redukuje wychylenie (rollClamped ≤ maxRoll(IAS)),
  // więc Zero z betonem lotek przy 400+ km/h nie płaci oporem za pełny drążek.
  // Z rollClamped, NIE z state.angularRates.roll (tam siedzi wing drop i damage
  // rollBias — to nie jest wychylenie pilota). δr tak samo: tempo po sztywnieniu / pełne tempo.
  const peakRoll = peakRollRateRadS(plane);
  const aileronFrac = peakRoll > 0 ? Math.abs(rollClamped) / peakRoll : 0;
  const maxYawRadS = plane.instructor.maxYawRateDegS * DEG_TO_RAD;
  const rudderFrac = maxYawRadS > 0 ? Math.abs(yawClamped) / maxYawRadS : 0;
  const slipFrac = sideslipFrac(state);
  const ctrlCd =
    plane.ctrlDragK.aileron * aileronFrac +
    plane.ctrlDragK.rudder * rudderFrac +
    plane.ctrlDragK.slip * slipFrac * slipFrac;

  // (2b) bezwładność ciągnięcia (fizyka v3 L4): nadwyżka ponad lot po prostej narasta ze stałą czasową.
  // Filtrujemy nadwyżkę, nie całe n: składowa równoważąca grawitację zmienia się z przechyłem i jej
  // opóźnienie zaginałoby tor w każdej beczce. Koperta obowiązuje także PO filtrze.
  const pullG =
    state.pullResponseG +
    (nEnvelopeG - nStraightG - state.pullResponseG) * -Math.expm1(-dtS / plane.pitchResponseTauS);
  const nResponseG = clampLoadFactorG(nStraightG + pullG, qPa, effPlane);

  // (2c) tolerancja przeciążenia pilota (G-LOC, redout): dostępne n maleje w obie strony przy
  // UTRZYMYWANIU dużego G — chwilowe szarpnięcie do nMaxG przechodzi, ale
  // wieczny max zakręt nie (decyzja 2026-06-14). Maszyna zużywa rezerwę z n PO
  // limicie i zwraca nLimitedG; od tej pory to ono jest "n po kopercie".
  const gLoad = sim.gLoadMachine.update(nResponseG, plane, dtS, sim.gLoadEffects);
  const nClampedG = gLoad.nLimitedG;
  state.pullResponseG = nClampedG - nStraightG;
  // ujemne G opróżnia gaźnik pływakowy; ciąg tego ticku (stepPlane) widzi już nowy zapas
  stepFuelFeed(state, plane, nClampedG, dtS);

  // (2d) bezwładność beczki: lotki (słabsze w przeciągnięciu) i zwał rozpędzają samolot stopniowo;
  // po utracie skrzydła zamiast zwału działa autorotacja w jego stronę (fizyka v3 L5)
  const autorotationRadS =
    spinDirection === 0
      ? stall.rollRateOffsetRadS
      : spinDirection * plane.wreck.spinRateDegS * DEG_TO_RAD;
  state.rollResponseRadS +=
    (rollClamped * stall.aileronFactor + autorotationRadS - state.rollResponseRadS) *
    -Math.expm1(-dtS / plane.rollResponseTauS);

  // (3) kinematyczne prędkości kątowe; α_implied liczona z n PO kopercie
  // (ten sam wzór co w lift.ts — tu potrzebna PRZED stepPlane dla weathervane)
  const qS = qPa * effPlane.wingAreaM2;
  const clNow =
    qS > 0
      ? Math.min(effPlane.clMax, Math.max(-effPlane.clMax, (nClampedG * effPlane.massKg * GRAVITY_MS2) / qS))
      : 0;
  const alphaImpliedRad = clNow / effPlane.clAlphaPerRad;
  const pathPitchRate = pitchRateForLoadFactor(state, nClampedG);
  weathervaneRates(state, alphaImpliedRad, plane, sim.weathervane);
  state.angularRates.pitch = pathPitchRate + sim.weathervane.pitch;
  // ściąganie od uszkodzonego skrzydła: gracz MUSI je kontrować. Jest częścią lotek dostępnych przy tej
  // prędkości, więc zawsze się da (stałe tempo z fazy 22 przerastało sztywne lotki Zero)
  state.angularRates.roll = state.rollResponseRadS + rollBiasFrac * maxRoll;
  state.angularRates.yaw = yawClamped * yawAuth + sim.weathervane.yaw;

  // (4) fizyka translacji
  // koordynacja zakrętu (feed-forward, nie regulator): w przechyleniu grawitacja
  // zagina tor BOKIEM względem płaszczyzny symetrii z przyspieszeniem g·sinφ
  // (= −g·right.y); nos musi yaw-ować w tym samym tempie, inaczej powstaje
  // trwały ślizg, którego tłumik kadłuba nie ma prawa nadgonić
  if (tasMs > 1) {
    getRight(state.orientation, scratchRightCoord);
    state.angularRates.yaw += (-GRAVITY_MS2 * scratchRightCoord.y) / tasMs;
  }

  // szczątkowe efekty śmigła (R3, §6.5): moment/P-factor ściągający nos przy MAŁEJ prędkości i dużym
  // gazie — dodawany do yaw/roll PO koordynacji, jako czysta funkcja (throttle, IAS) → reconcile-safe.
  // applyPropEffect=false dla botów (kompensacja aim) i harnessu/złotych (pomiar czystego płatowca);
  // stepPilotedPlane (gracz, obie strony sieci) podaje true — gracz musi kontrować sam (instruktor nie).
  if (applyPropEffect) {
    propEffectRates(state, plane, scratchProp);
    state.angularRates.yaw += scratchProp.yaw;
    state.angularRates.roll += scratchProp.roll;
  }

  // siły (nośna/opór/ciąg) na EFEKTYWNYM configu — degradacja silnika i skrzydeł działa tu;
  // do biegunowej dochodzi opór wychylonych sterów (R1 §6.1), oderwanych strug (v3 L4)
  // i śmigła bez mocy (v3 L6)
  const separationCd = plane.stall.postStallCdAdd * stall.depth;
  const propCd = propWindmills ? idlePropDragCd(state, plane, enginePowerFrac) : 0;
  const tick = stepPlane(state, effPlane, nClampedG, dtS, ctrlCd + separationCd + propCd);
  state.stalled = stall.phase === 'stalled';

  // (5) koordynacja yaw
  dampSideslip(state, plane, dtS);

  return { ...tick, stall, gLoad, nClampedG, nAvailG: nAvail };
}

// Bufor żądań wraku — stepWreck nie alokuje per tick (jeden wątek, sekwencyjnie).
const wreckDemands: PilotDemands = { nDemandG: 1, rollRateRadS: 0, yawRateRadS: 0 };

/**
 * Ogranicza żądania pilota do możliwości ZESTRZELONEGO wraku (zniszczenie w
 * powietrzu): lotki działają w pełni (poza wrakiem bez skrzydła, który wiruje: pilotStep),
 * ster wysokości tylko częściowo. Bazą jest
 * wreck.baseLoadG (< 1 G → wrak opada, nie utrzymuje wysokości); input pitch gracza
 * dodaje wokół niej ułamek (wreck.pitchAuthority). Ster kierunku martwy. Mutuje `out`.
 * Dla bota podaj neutralne żądania (nDemandG=1) → czysty opad bez prób wyprowadzania.
 */
export function applyWreckControl(demands: PilotDemands, plane: PlaneConfig, out: PilotDemands): void {
  out.rollRateRadS = demands.rollRateRadS; // lotki pełne — wrakiem da się przechylać
  // pitch: baza opadania + ułamek nadwyżki żądania ponad neutralne 1 G (gracz „macha", nie ratuje)
  out.nDemandG = plane.wreck.baseLoadG + (demands.nDemandG - 1) * plane.wreck.pitchAuthority;
  out.yawRateRadS = 0; // ster kierunku nie działa
}

/**
 * Jeden tick SPADAJĄCEGO WRAKU (life 'dying'). Silnik martwy → throttle wymuszony
 * na 0 (model ciągu skaluje się gazem, więc T = 0), sterowanie ograniczone przez
 * applyWreckControl. Reszta to zwykła fizyka (opór, grawitacja, weathervaning) —
 * wrak traci energię i opada, ale gracz może nim częściowo kierować (lotki + nikły
 * pitch). `demands` to surowe żądania (gracza z klawiatury albo zera dla bota).
 */
export function stepWreck(
  sim: SimPlane,
  plane: PlaneConfig,
  demands: PilotDemands,
  dtS: number,
): PilotTickResult {
  applyWreckControl(demands, plane, wreckDemands);
  sim.state.throttle = 0; // silnik stoi — brak ciągu (śmigło wytraca obroty po stronie wizualnej)
  return pilotStep(sim, plane, wreckDemands, dtS, false, false); // śmigło stoi, nie wiatrakuje
}
