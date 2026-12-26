import { Vector3 } from 'three';
import { getForward } from '../math/frame';
import type { PlaneState } from '../physics/state';
import { nearestToroidalImage } from '../world/arena';
import { angleBetweenRad } from './geometry';

// Ocena zagrożeń asa (docs/bot-as-v2.md, A1): każdy wróg w zasięgu, z dowolnej strony, bez martwego pola
// i bez opóźnienia (decyzja D1). Zagraża ten, kto w ciągu kilku sekund może mieć pozycję do strzału.

/** Skąd grozi: z przodu as i tak walczy, z boku skręca na napastnika, z tyłu zrywa. */
export type ThreatSector = 'front' | 'side' | 'rear';

export interface Threat {
  /** Najgroźniejszy wróg albo null. */
  enemy: PlaneState | null;
  sector: ThreatSector;
}

export function createThreat(): Threat {
  return { enemy: null, sector: 'front' };
}

/** Zagrożeniem jest wróg, który wyceluje w ciągu tego czasu [s]; trwające kończy się dopiero przy dłuższym. */
const AIM_TIME_ENTER_S = 3;
const AIM_TIME_EXIT_S = 4;
/** Tempo, w jakim wróg obraca nos na cel [rad/s] (ok. 20°/s, zakręt chwilowy z zapasem). */
const NOSE_RATE_RADS = 0.35;
/** Z tej odległości wróg strzela skutecznie [m]; dalszy potrzebuje jeszcze czasu na dojście. */
const SHOT_RANGE_M = 550;
/** Najmniejsza prędkość zbliżania w rachunku dojścia [m/s]: napastnik może jeszcze przyspieszyć. */
const MIN_CLOSURE_MS = 40;
/** Dotychczasowy napastnik zostaje najgroźniejszy, dopóki inny nie wyceluje szybciej o tyle [s]. */
const SWITCH_MARGIN_S = 0.7;
/** Waga odległości w porównaniu zagrożeń: przy tym samym celowaniu bliższy jest groźniejszy [s/m]. */
const RANGE_WEIGHT_S_PER_M = 0.001;

/** Granice sektorów (kąt od nosa asa) z histerezą przy wyjściu z tylnego. */
const SIDE_FROM_RAD = (60 * Math.PI) / 180;
const REAR_FROM_RAD = (120 * Math.PI) / 180;
const REAR_KEEP_RAD = (105 * Math.PI) / 180;
/** Wróg wyraźnie niżej (od ok. 20° pod horyzontem): skręt na niego zaczynałby się od obrotu na plecy i nurkowania,
 *  więc as zrywa w poziomie. */
const STEEP_BELOW_SIN = -0.35;

const scratchPos = new Vector3();
const scratchLos = new Vector3();
const scratchToSelf = new Vector3();
const scratchFwd = new Vector3();
const scratchRelVel = new Vector3();

/**
 * Wybiera najgroźniejszego wroga do `rangeM` i zapisuje w `threat`, który niesie też stan z poprzedniej decyzji
 * (histereza). `selfFwd` = nos asa, jednostkowy.
 */
export function assessThreat(
  self: PlaneState,
  selfFwd: Vector3,
  enemies: readonly PlaneState[],
  rangeM: number,
  threat: Threat,
): Threat {
  const previous = threat.enemy;
  const previousSector = threat.sector;
  threat.enemy = null;
  threat.sector = 'front';
  let bestScore = Infinity;
  for (const e of enemies) {
    if (e.life !== 'alive') continue;
    nearestToroidalImage(e.position, self.position, scratchPos);
    scratchLos.subVectors(scratchPos, self.position);
    const distM = scratchLos.length();
    if (distM < 1e-3 || distM > rangeM) continue;
    scratchLos.divideScalar(distM);

    getForward(e.orientation, scratchFwd);
    const noseErrorRad = angleBetweenRad(scratchFwd, scratchToSelf.copy(scratchLos).negate());
    const aimTimeS = noseErrorRad / NOSE_RATE_RADS;
    const known = e === previous;
    if (aimTimeS > (known ? AIM_TIME_EXIT_S : AIM_TIME_ENTER_S)) continue;

    const closureMs = -scratchLos.dot(scratchRelVel.subVectors(e.velocity, self.velocity));
    const approachTimeS = Math.max(0, distM - SHOT_RANGE_M) / Math.max(closureMs, MIN_CLOSURE_MS);
    const score =
      Math.max(aimTimeS, approachTimeS) + RANGE_WEIGHT_S_PER_M * distM - (known ? SWITCH_MARGIN_S : 0);
    if (score >= bestScore) continue;
    bestScore = score;
    threat.enemy = e;
    const offNoseRad = angleBetweenRad(selfFwd, scratchLos);
    const rearFromRad = known && previousSector === 'rear' ? REAR_KEEP_RAD : REAR_FROM_RAD;
    if (offNoseRad > rearFromRad || (offNoseRad > SIDE_FROM_RAD && scratchLos.y < STEEP_BELOW_SIN)) {
      threat.sector = 'rear';
    } else {
      threat.sector = offNoseRad > SIDE_FROM_RAD ? 'side' : 'front';
    }
  }
  return threat;
}
