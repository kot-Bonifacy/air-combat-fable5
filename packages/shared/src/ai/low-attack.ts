import type { Vector3 } from 'three';

// Pościg asa za celem tuż nad ziemią (docs/bot-as-v2.md, §15). Zwykłe unikanie ziemi trzyma boty tak wysoko, że nisko lecącego
// celu nie mają jak wziąć na cel. Tu as pilnuje toru lotu względem terenu przed sobą, a gdy brakuje zapasu, wraca do zwykłej reguły.

/** Wysokość powierzchni [m] w odległości `distM` od bota w poziomym kierunku (`dirX`, `dirZ`). */
export type SurfaceAt = (dirX: number, dirZ: number, distM: number) => number;

const DISTANCES_M = [0, 75, 150, 225, 300, 400, 500, 650, 800, 1000, 1250, 1500, 2000];
/** Teren bliżej niż tyle sekund lotu zawsze liczy się do zapasu na wyrwanie. */
const NEAR_S = 4;
/** Droga, zanim zmieni się tor lotu [s]. */
const REACTION_S = 1;
const MIN_REACH_M = 50;
/** Stromsze wznoszenie oznacza zbocze, na którym samolot straciłby prędkość. */
const MAX_CLIMB_RAD = 0.21;
/** Zapas wysokości, przy którym wolno nurkować najstromiej [m]. */
const FULL_DIVE_MARGIN_M = 300;

/**
 * Najniższy dozwolony kierunek nosa [sin kąta] w pościgu nisko nad ziemią albo null, gdy zapasu brakuje i ma działać zwykłe
 * unikanie ziemi. `lossM` to wysokość tracona w wyrwaniu (`pullOutLossM`), `floorM` najmniejsza wysokość nad terenem.
 */
export function lowAttackMinAimY(
  altitudeM: number,
  velocity: Vector3,
  aim: Vector3,
  surfaceAt: SurfaceAt,
  lossM: number,
  floorM: number,
  maxDiveRad: number,
): number | null {
  const speedMs = Math.hypot(velocity.x, velocity.z);
  const aimLen = Math.hypot(aim.x, aim.z);
  if (speedMs < 1 || aimLen < 1e-3) return null;
  const velX = velocity.x / speedMs;
  const velZ = velocity.z / speedMs;
  // tor wyrównuje się stopniowo, więc średnio samolot opada połową obecnej prędkości; szybki Zero wyrywa tak kilka sekund
  const pullOutS = REACTION_S + (velocity.y < 0 ? (2 * lossM) / -velocity.y : 0);
  const nearM = speedMs * Math.max(NEAR_S, pullOutS);
  let marginM = Infinity;
  let pathRad = -Math.PI / 2;
  // w zakręcie tor wypada między bieżącym kursem a kierunkiem nosa, więc sprawdzamy oba i środek
  for (const blend of [0, 0.5, 1]) {
    const x = velX + (aim.x / aimLen - velX) * blend;
    const z = velZ + (aim.z / aimLen - velZ) * blend;
    const len = Math.hypot(x, z);
    if (len < 0.3) return null; // cel z tyłu
    for (const distM of DISTANCES_M) {
      const clearM = altitudeM - surfaceAt(x / len, z / len, distM) - floorM;
      if (distM <= nearM) marginM = Math.min(marginM, clearM - lossM);
      // teren za miejscem wyrwania: czy da się go przeskoczyć z wysokości, która wtedy zostanie
      else if (Math.atan2(lossM - clearM, Math.max(MIN_REACH_M, distM - speedMs * pullOutS)) > MAX_CLIMB_RAD) return null;
      const reachM = Math.max(MIN_REACH_M, distM - speedMs * REACTION_S);
      pathRad = Math.max(pathRad, Math.atan2(-clearM, reachM));
    }
  }
  if (marginM <= 0 || pathRad > MAX_CLIMB_RAD) return null;
  const diveRad = maxDiveRad * Math.min(1, marginM / FULL_DIVE_MARGIN_M);
  return Math.sin(Math.max(pathRad, -diveRad));
}
