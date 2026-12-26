import { Vector3 } from 'three';
import type { PlaneState } from '../physics/state';
import type { PlaneConfig } from '../planes/loader';
import { toroidalDistanceSqM } from '../world/arena';
import { allowedDescentRad } from './defense';
import type { BotDifficulty } from './difficulty';
import type { AirCombatGeometry } from './geometry';
import { cruiseClimbRad } from './style';

// Podejście asa do walki (docs/bot-as-v2.md, §12): między zasięgiem wzroku a zasięgiem walki as przewiduje tor wroga, leci
// za jego przyszły ogon i zamienia zapas wysokości na prędkość.

/** Stała czasowa pomiaru skrętu wroga [s]. */
const MEASURE_TAU_S = 0.5;
/** Tak długo naprzód as zakłada, że wróg dalej skręca i wznosi się tak samo [s]; potem leci prosto. */
const MANEUVER_PERSISTS_S = 6;
/** Najdalsze przewidywanie [s] i liczba przybliżeń czasu dolotu. */
const HORIZON_S = 14;
const FLIGHT_TIME_STEPS = 4;
/** As celuje w punkt tyle za przewidywaną pozycją wroga [m]. */
const BEHIND_M = 600;
/** Już za wrogiem (kąt od jego ogona) [rad]: nie ma po co się ustawiać. */
const BEHIND_RAD = Math.PI / 2;
/** Wróg bliżej niż to [m] i z nosem prawie na asie [rad] sam atakuje. */
const ATTACKED_RANGE_M = 1100;
const ATTACKED_NOSE_RAD = 0.5;
/** Różnica wysokości [m] na radian wzniesienia toru i najstromsze zniżanie [rad]. */
const HEIGHT_SCALE_M = 500;
const MAX_DESCENT_RAD = 0.5;

function wrapAngle(rad: number): number {
  return Math.atan2(Math.sin(rad), Math.cos(rad));
}

/** Pozycja samolotu za `timeS`, przesunięta o `behindM` w stronę jego ogona. `turnRadS` = tempo zmiany kursu. */
export function predictPosition(
  position: Vector3,
  velocity: Vector3,
  turnRadS: number,
  timeS: number,
  behindM: number,
  out: Vector3,
): Vector3 {
  const speedMs = Math.hypot(velocity.x, velocity.z);
  const courseRad = Math.atan2(velocity.x, velocity.z);
  const turningS = Math.min(timeS, MANEUVER_PERSISTS_S);
  const halfTurnRad = (turnRadS * turningS) / 2;
  // cięciwa łuku, po którym leci przez `turningS`, a dalej prosta
  const chordM = speedMs * turningS * (Math.abs(halfTurnRad) > 1e-3 ? Math.sin(halfTurnRad) / halfTurnRad : 1);
  const chordRad = courseRad + halfTurnRad;
  const endRad = courseRad + 2 * halfTurnRad;
  const straightM = speedMs * (timeS - turningS) - behindM;
  return out.set(
    position.x + Math.sin(chordRad) * chordM + Math.sin(endRad) * straightM,
    position.y + velocity.y * turningS,
    position.z + Math.cos(chordRad) * chordM + Math.cos(endRad) * straightM,
  );
}

export class Approach {
  private target: PlaneState | null = null;
  private targetCourseRad = 0;
  private targetTurnRadS = 0;
  private heldS = 0;
  private done = false;

  constructor(private readonly difficulty: BotDifficulty) {}

  /** Następne `update` zaczyna podejście od nowa, także do tego samego wroga. */
  reset(): void {
    this.target = null;
  }

  /** Czy as jeszcze się ustawia, zamiast atakować. Zakończone podejście do tego samego wroga wraca dopiero po `reset`. */
  update(
    self: PlaneState,
    target: PlaneState,
    geom: AirCombatGeometry,
    allies: readonly PlaneState[],
    dtS: number,
  ): boolean {
    const { approachMaxS, awarenessRangeM } = this.difficulty;
    if (approachMaxS <= 0) return false;
    const courseRad = Math.atan2(target.velocity.x, target.velocity.z);
    if (this.target !== target) {
      this.target = target;
      this.targetTurnRadS = 0;
      this.heldS = 0;
      this.done = false;
    } else {
      const turnRadS = wrapAngle(courseRad - this.targetCourseRad) / dtS;
      this.targetTurnRadS += (turnRadS - this.targetTurnRadS) * -Math.expm1(-dtS / MEASURE_TAU_S);
    }
    this.targetCourseRad = courseRad;
    if (this.done) return false;
    this.heldS += dtS;
    this.done =
      geom.rangeM < awarenessRangeM ||
      this.heldS > approachMaxS ||
      geom.aspectRad < BEHIND_RAD ||
      (geom.rangeM < ATTACKED_RANGE_M && geom.targetOffBoresightRad < ATTACKED_NOSE_RAD) ||
      // sojusznik już z nim walczy: zwłoka zostawiłaby go samego
      allies.some((ally) => ally !== self && toroidalDistanceSqM(ally.position, target.position) < awarenessRangeM ** 2);
    return !this.done;
  }

  /** Cel nosa: punkt za ogonem wroga w chwili dolotu. `targetPosition` z najbliższego obrazu torusa. */
  steer(
    self: PlaneState,
    plane: PlaneConfig,
    target: PlaneState,
    targetPosition: Vector3,
    aglM: number,
    out: Vector3,
  ): Vector3 {
    const speedMs = Math.max(self.velocity.length(), 1);
    let timeS = 0;
    for (let i = 0; i < FLIGHT_TIME_STEPS; i++) {
      predictPosition(targetPosition, target.velocity, this.targetTurnRadS, timeS, BEHIND_M, out).sub(self.position);
      timeS = Math.min(out.length() / speedMs, HORIZON_S);
    }
    const climbRad = cruiseClimbRad(self.iasMs, plane, this.difficulty.patrolSpeedFrac);
    const wantedRad = Math.max(-MAX_DESCENT_RAD, Math.min(climbRad, out.y / HEIGHT_SCALE_M));
    const pathRad = allowedDescentRad(wantedRad, aglM);
    out.y = 0;
    if (out.lengthSq() < 1e-6) out.copy(self.velocity).setY(0);
    return out.normalize().multiplyScalar(Math.cos(pathRad)).setY(Math.sin(pathRad));
  }
}
