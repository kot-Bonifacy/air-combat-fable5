import { Vector3 } from 'three';

// Zryw obronny i unik czołówki asa (docs/bot-as-v2.md, A1). Kierunki liczone względem ŚWIATA, od poziomego
// kierunku lotu: cel przywiązany do nosa obracałby się razem z samolotem i instruktor nigdy nie zacząłby ciągnąć.

/** +1 = w prawo, −1 = w lewo. */
export type TurnSide = 1 | -1;

/** Bliżej osi ogona niż to [sin kąta, ok. 6°] strona zrywu jest losowa: żadna nie jest lepsza, a stała byłaby przewidywalna. */
const DEAD_ASTERN_SIN = 0.1;
/** Zamierzone minięcie w czołówce [m] i granice wynikającego z niego kąta [rad]. */
const HEAD_ON_MISS_M = 280;
const HEAD_ON_MIN_RAD = 0.2;
const HEAD_ON_MAX_RAD = 0.9;
/** Udział pionu i boku w uniku. Pion działa od razu, a w bok trzeba najpierw obrócić samolot, co przy
 *  prędkości czołówki trwa sekundy (Zero mijało wtedy lecącego prosto o 13 m); samo nurkowanie kończyło się na ziemi. */
const HEAD_ON_UP = { vertical: 1, lateral: 0.5 };
const HEAD_ON_DOWN = { vertical: -0.5, lateral: 0.8 };

const WORLD_UP = new Vector3(0, 1, 0);
const scratchCourse = new Vector3();
const scratchRight = new Vector3();
const scratchLos = new Vector3();

/** Prawa strona poziomego kierunku `course` (+Z nos, +X lewe skrzydło, więc prawo = kurs × góra). */
function rightOf(course: Vector3, out: Vector3): Vector3 {
  return out.crossVectors(course, WORLD_UP).normalize();
}

/** Poziomy kierunek lotu; przy locie pionowym zapasowo poziomy rzut nosa. */
function horizontalCourse(velocity: Vector3, forward: Vector3, out: Vector3): Vector3 {
  out.set(velocity.x, 0, velocity.z);
  if (out.lengthSq() < 1) out.set(forward.x, 0, forward.z);
  if (out.lengthSq() < 1e-6) out.set(0, 0, 1);
  return out.normalize();
}

/** Strona zrywu: W STRONĘ napastnika, bo wtedy najszybciej rośnie kąt, pod jakim musi strzelać. */
export function breakTurnSide(
  position: Vector3,
  velocity: Vector3,
  forward: Vector3,
  threatPosition: Vector3,
  rng: () => number,
): TurnSide {
  const right = rightOf(horizontalCourse(velocity, forward, scratchCourse), scratchRight);
  const lateral = scratchLos.subVectors(threatPosition, position).normalize().dot(right);
  if (Math.abs(lateral) < DEAD_ASTERN_SIN) return rng() < 0.5 ? -1 : 1;
  return lateral > 0 ? 1 : -1;
}

/** Cel nosa w zrywie: `turnRad` w bok od poziomego kierunku lotu, w poziomie. */
export function breakTurnAim(
  velocity: Vector3,
  forward: Vector3,
  side: TurnSide,
  turnRad: number,
  out: Vector3,
): Vector3 {
  const course = horizontalCourse(velocity, forward, scratchCourse);
  rightOf(course, scratchRight);
  return out
    .copy(course)
    .multiplyScalar(Math.cos(turnRad))
    .addScaledVector(scratchRight, side * Math.sin(turnRad));
}

/**
 * Cel nosa w uniku czołówki: `goUp` rozdziela samoloty w pionie, a obaj odchodzą w swoje prawo, więc dwa asy
 * wykonujące ten sam manewr oddalają się od siebie.
 */
export function headOnAim(position: Vector3, threatPosition: Vector3, goUp: boolean, out: Vector3): Vector3 {
  scratchLos.subVectors(threatPosition, position);
  const rangeM = scratchLos.length();
  scratchLos.divideScalar(Math.max(rangeM, 1e-6));
  rightOf(horizontalCourse(scratchLos, scratchLos, scratchCourse), scratchRight);
  const offRad = Math.min(
    HEAD_ON_MAX_RAD,
    Math.max(HEAD_ON_MIN_RAD, Math.atan2(HEAD_ON_MISS_M, Math.max(rangeM, 50))),
  );
  const off = Math.tan(offRad);
  const split = goUp ? HEAD_ON_UP : HEAD_ON_DOWN;
  return out
    .copy(scratchLos)
    .addScaledVector(WORLD_UP, split.vertical * off)
    .addScaledVector(scratchRight, split.lateral * off)
    .normalize();
}
