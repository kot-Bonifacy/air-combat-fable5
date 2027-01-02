import { Vector3 } from 'three';
import {
  BRAKE_MAX_THROTTLE,
  getForward,
  inLandingArea,
  inServiceArea,
  landingFault,
  MS_TO_KMH,
  TAKEOFF_MIN_THROTTLE,
  TAKEOFF_STALL_SPEED_RATIO,
  worldToAirfield,
  type GameMap,
  type LandingFault,
  type PlaneConfig,
  type PlaneState,
} from '@air-combat/shared';
import { LOW_AMMO_RATIO, LOW_FUEL_RATIO } from './hud';
import { t, type MessageKey } from './i18n';

// Prowadzenie gracza na lotnisko (docs/lotnisko.md, N4): po co lądować, co poprawić w podejściu, co zrobić na ziemi
// i dlaczego lądowanie się nie udało. Sprawny samolot ze schowanym podwoziem nie dostaje żadnej podpowiedzi.

/** Stan własnego samolotu ze snapshotu: ułamki 0..1 i poziomy stref. */
export interface PlaneCondition {
  fuelFrac: number;
  ammoFrac: number;
  /** Druga grupa broni (działka); 1, gdy samolot jej nie ma. */
  secondaryAmmoFrac: number;
  healthFrac: number;
  zoneLevels: readonly number[];
}

/** Poniżej tej wytrzymałości warto wracać na naprawę, nawet gdy żadna część nie jest ciężko uszkodzona. */
const LOW_HEALTH_FRAC = 0.4;
/** Od tego poziomu część jest ciężko uszkodzona (jak `isCriticalDamage`). */
const HEAVY_DAMAGE_LEVEL = 2;
/** Tyle paliwa wystarcza obsłudze (server/airfield-service.ts). */
const FUEL_FULL_FRAC = 0.98;

/** Powody, dla których warto teraz wylądować; pusto = samolot nadaje się do walki. */
export function landingReasons(c: PlaneCondition): MessageKey[] {
  const reasons: MessageKey[] = [];
  if (c.ammoFrac <= LOW_AMMO_RATIO || c.secondaryAmmoFrac === 0) reasons.push('airfield.ammo');
  if (c.fuelFrac <= LOW_FUEL_RATIO) reasons.push('airfield.fuel');
  if (c.healthFrac <= LOW_HEALTH_FRAC || c.zoneLevels.some((l) => l >= HEAVY_DAMAGE_LEVEL)) reasons.push('airfield.repair');
  return reasons;
}

/** Czy obsługa ma co robić. Części draśniętej na poziomie 0 klient nie widzi; wtedy decyduje bit obsługi. */
function lacksAnything(c: PlaneCondition): boolean {
  return (
    c.fuelFrac < FUEL_FULL_FRAC ||
    c.ammoFrac < 1 ||
    c.secondaryAmmoFrac < 1 ||
    c.healthFrac < 1 ||
    c.zoneLevels.some((l) => l > 0)
  );
}

export function airfieldCaption(reasons: readonly MessageKey[]): string {
  const name = t('airfield.name');
  return reasons.length > 0 ? `${name}: ${reasons.map((r) => t(r)).join(', ')}` : name;
}

/** Podejście: tak blisko pasa i tak nisko zaczynają się podpowiedzi [m]. */
const APPROACH_RANGE_M = 2500;
const APPROACH_AGL_M = 200;
/** Lot w stronę pasa: najmniejszy cosinus kąta między torem a kierunkiem do pasa. */
const INBOUND_MIN_COS = 0.8;
/** Tor odchylony od osi pasa bardziej niż o ok. 30° tuż przed lotniskiem to podejście w poprzek. */
const ALIGNED_MIN_COS = 0.86;
const ALIGN_RANGE_M = 700;
const ALIGN_AGL_M = 100;
/** Średnie hamowanie od podejścia do zatrzymania [m/s²]: tyle wychodzi w sondzie lądowania, z zapasem na gorszego pilota. */
const STOP_DECEL_MS2 = 2.5;
/** Dostępne przeciążenie, poniżej którego samolot jest już wolny: gdy brakuje pasa, trzeba odejść, a nie zwalniać. */
const SLOW_N_AVAIL_G = 2.5;
/** Za szybkie opadanie zgłaszamy, gdy do ziemi zostało tyle [s]. */
const SINK_WARNING_S = 5;
/** Od tej wysokości postawa samolotu musi już pasować do przyziemienia [m]. */
const FLARE_AGL_M = 12;
/** Zapas ponad `maxExtendKmh`, przy którym warto już przypomnieć o podwoziu [km/h]. */
const GEAR_HINT_MARGIN_KMH = 30;
/** Szybsze wznoszenie to odejście albo start, a nie podejście [m/s]. */
const CLIMB_MS = 1;

const FAULT_HINTS: Partial<Record<LandingFault, MessageKey>> = {
  gear: 'landing.hint.gearNotDown',
  bank: 'landing.hint.bank',
  drift: 'landing.hint.drift',
};

/** Szybsze opadanie bez podwozia to upadek, a nie zapomniane podwozie [m/s]. */
const BELLY_MAX_SINK_MS = 10;
const CRASH_REASONS: Record<'gear' | 'area' | 'bank' | 'drift', MessageKey> = {
  gear: 'landing.crash.gearMoving',
  area: 'landing.crash.area',
  bank: 'landing.crash.bank',
  drift: 'landing.crash.drift',
};

const scratchPos = { along: 0, across: 0 };
const scratchNext = { along: 0, across: 0 };
const scratchNose = new Vector3();

/** Podpowiedź w podejściu albo null. `needsLanding` = znacznik wskazuje lotnisko z powodu braków. */
function approachHint(
  map: GameMap,
  state: PlaneState,
  plane: PlaneConfig,
  surfaceM: number,
  wantDown: boolean,
  needsLanding: boolean,
  nAvailG: number,
): MessageKey | null {
  if (!wantDown && !needsLanding) return null;
  const { position: p, velocity: v } = state;
  const aglM = p.y - surfaceM;
  if (aglM > APPROACH_AGL_M || v.y > CLIMB_MS || (v.y > 0 && state.throttle >= TAKEOFF_MIN_THROTTLE)) return null;

  const { along, across } = worldToAirfield(map, p.x, p.z, scratchPos);
  const next = worldToAirfield(map, p.x + v.x, p.z + v.z, scratchNext);
  const vAlong = next.along - along;
  const vAcross = next.across - across;
  const speedMs = Math.hypot(vAlong, vAcross);
  const { runwayHalfLengthM } = map.airfield;
  const toRunwayAlong = Math.min(runwayHalfLengthM, Math.max(-runwayHalfLengthM, along)) - along;
  const distM = Math.hypot(toRunwayAlong, across);
  const overField = inLandingArea(map, p.x, p.z);
  const closing = toRunwayAlong * vAlong - across * vAcross >= INBOUND_MIN_COS * distM * speedMs;
  if (speedMs === 0 || distM > APPROACH_RANGE_M || (!overField && !closing)) return null;

  if (!wantDown) {
    return state.iasMs * MS_TO_KMH <= plane.gear.maxExtendKmh + GEAR_HINT_MARGIN_KMH ? 'landing.hint.gear' : null;
  }
  const sinkMs = -v.y;
  if (sinkMs > plane.gear.maxSinkMs && aglM < sinkMs * SINK_WARNING_S) return 'landing.hint.sink';
  if (overField && aglM < FLARE_AGL_M) {
    const fault = landingFault(state, plane, map);
    if (fault === 'pitch') {
      return getForward(state.orientation, scratchNose).y > 0 ? 'landing.hint.noseHigh' : 'landing.hint.noseLow';
    }
    const hint = fault && FAULT_HINTS[fault];
    if (hint) return hint;
  }
  if (Math.abs(vAlong) < ALIGNED_MIN_COS * speedMs) {
    return distM < ALIGN_RANGE_M && aglM < ALIGN_AGL_M ? 'landing.hint.align' : null;
  }
  const runwayLeftM = runwayHalfLengthM - along * Math.sign(vAlong);
  if (speedMs * speedMs <= 2 * STOP_DECEL_MS2 * runwayLeftM) return null;
  return nAvailG < SLOW_N_AVAIL_G ? 'landing.hint.tooFar' : 'landing.hint.tooFast';
}

/** Po tylu sekundach postoju bez bitu obsługi wiadomo, że serwer nie ma już nic do zrobienia. */
const READY_AFTER_S = 0.5;

/** Podpowiedź dla samolotu na kołach albo null. */
function groundHint(
  map: GameMap,
  state: PlaneState,
  lacks: boolean,
  servicing: boolean,
  onFire: boolean,
  standingS: number,
  nAvailG: number,
): MessageKey | null {
  if (state.throttle >= TAKEOFF_MIN_THROTTLE) {
    // samolot mógłby już lecieć, ale nos jest za nisko: bez podpowiedzi gracz wyjeżdża poza pas
    return nAvailG >= TAKEOFF_STALL_SPEED_RATIO * TAKEOFF_STALL_SPEED_RATIO ? 'landing.hint.pullUp' : null;
  }
  if (servicing) return null; // odliczanie pokazuje HUD
  if (lacks) {
    if (!inServiceArea(map, state.position.x, state.position.z)) return 'landing.hint.taxi';
    if (state.throttle > BRAKE_MAX_THROTTLE) return 'landing.hint.stop';
    return standingS > 0 && onFire ? 'landing.hint.fire' : null;
  }
  return standingS >= READY_AFTER_S ? 'landing.hint.ready' : null;
}

export interface GuideInput {
  map: GameMap;
  state: PlaneState;
  plane: PlaneConfig;
  condition: PlaneCondition;
  /** Wysokość gruntu albo wody pod samolotem [m]. */
  surfaceM: number;
  /** Klawisz G: gracz chce mieć podwozie wysunięte. */
  wantDown: boolean;
  servicing: boolean;
  onFire: boolean;
  /** Od kiedy samolot stoi bez ruchu [s]; 0 = jedzie albo leci. */
  standingS: number;
  /** Dostępne przeciążenie, czyli (V/przeciągnięcie)². */
  nAvailG: number;
}

/** Jedna podpowiedź na środek ekranu, najpilniejsza; null = nie ma czego podpowiadać. */
export function landingHint(g: GuideInput): MessageKey | null {
  return g.state.onGround
    ? groundHint(g.map, g.state, lacksAnything(g.condition), g.servicing, g.onFire, g.standingS, g.nAvailG)
    : approachHint(g.map, g.state, g.plane, g.surfaceM, g.wantDown, landingReasons(g.condition).length > 0, g.nAvailG);
}

/**
 * Przyczyna nieudanego lądowania do komunikatu o rozbiciu; null = to nie było lądowanie. Liczona ze stanu, w którym
 * samolot dotknął ziemi. `wasOnGround`: tuż przed rozbiciem jechał na kołach.
 */
export function landingCrashReason(
  state: PlaneState,
  plane: PlaneConfig,
  map: GameMap,
  wasOnGround: boolean,
): string | null {
  const overField = inLandingArea(map, state.position.x, state.position.z);
  if (wasOnGround) return overField ? null : t('landing.crash.leftField');
  const fault = landingFault(state, plane, map);
  if (fault === null) return null;
  if (!state.gearDown) {
    // schowane albo właśnie chowane; bez podwozia o lądowaniu świadczy tylko spokojny lot nad lotniskiem; reszta to zwykłe rozbicie
    const calm = state.iasMs * MS_TO_KMH <= plane.gear.maxExtendKmh && -state.velocity.y <= BELLY_MAX_SINK_MS;
    return overField && calm ? t('landing.crash.gearUp') : null;
  }
  if (!overField) return t('landing.crash.area');
  if (fault === 'sink') {
    const [ms, max] = [-state.velocity.y, plane.gear.maxSinkMs].map((x) => x.toFixed(1).replace('.', t('number.decimal')));
    return t('landing.crash.sink', { ms: ms!, max: max! });
  }
  if (fault === 'pitch') {
    return t(getForward(state.orientation, scratchNose).y > 0 ? 'landing.crash.noseHigh' : 'landing.crash.noseLow');
  }
  return t(CRASH_REASONS[fault]);
}
