import { Vector3 } from 'three';
import type { PlaneState } from '../physics/state';
import type { PlaneConfig } from '../planes/loader';
import { allowedDescentRad, turnSpeedMs } from './defense';
import type { BotDifficulty } from './difficulty';
import type { AirCombatGeometry } from './geometry';

// Styl walki asa (docs/bot-as-v2.md, A4). Decyduje różnica `turnFighting` między asem a celem: gorszy w zakręcie atakuje
// z prędkością i odchodzi daleko, lepszy nie przerywa koła. Do tego lot do strefy bez utraty prędkości.

/** Od takiej różnicy `turnFighting` samoloty walczą inaczej; mniejsza = zwykła walka po obu stronach. */
const STYLE_EDGE = 0.4;

/** Odejście zaczyna się, gdy cel jest tak daleko od nosa asa, a as od nosa celu [rad], i as jest o tyle szybszy [m/s]. */
const LEAVE_OFF_NOSE_RAD = 1;
const LEAVE_ENEMY_NOSE_OFF_RAD = 1.6;
const LEAVE_SPEED_EDGE_MS = 10;
/** Przy dużej różnicy stylu wystarczy samo minięcie: dystans rośnie szybciej niż to [m/s], a wróg musi jeszcze zawrócić.
 *  Przy małej (Bf 109 ze Spitfire'em) prędkości są podobne i ciągłe odchodzenie tylko oddawało inicjatywę. */
const PASS_EDGE = 0.5;
const PASS_OPENING_MS = 60;
const PASS_ENEMY_NOSE_OFF_RAD = 1.2;
/** Po tylu sekundach dystans ma rosnąć co najmniej tak szybko [m/s]; inaczej wróg nadąża i as wraca do walki. */
const LEAVE_PROVE_S = 12;
const LEAVE_MIN_OPENING_MS = 10;
/** Wróg za ogonem bliżej niż to [m], z nosem prawie na asie [rad]: odejście prosto byłoby tarczą, więc as się broni. */
const LEAVE_UNSAFE_RANGE_M = 600;
const LEAVE_UNSAFE_NOSE_RAD = 0.5;
const LEAVE_UNSAFE_BEHIND_RAD = 1.6;
/** Tor odejścia: prędkość ponad tę część prędkości zakrętu idzie w wysokość, najwyżej i najniżej o tyle [rad]. */
const LEAVE_SPEED_FRAC = 1.1;
const LEAVE_MAX_CLIMB_RAD = 0.4;
const LEAVE_MAX_DESCENT_RAD = 0.15;
/** Boom and zoom idzie stromiej: nadmiar prędkości ma się zamienić w wysokość, zanim wróg się rozpędzi. */
const ZOOM_MAX_CLIMB_RAD = 0.7;
/** Jak mocno kurs odchyla się od wroga (udział względem obecnego kierunku lotu). */
const LEAVE_AWAY_WEIGHT = 0.5;

/** Lepszy w zakręcie zostaje w kole do tej odległości [m] i dopóki ma tę część prędkości zakrętu. */
const STAY_RANGE_M = 800;
const STAY_MIN_SPEED_FRAC = 0.6;

/** Wzniesienie toru na względną odchyłkę prędkości i granice w locie do strefy [rad]. */
const SPEED_PATH_GAIN = 3;
const PATROL_MAX_CLIMB_RAD = 0.5;
const PATROL_MAX_DESCENT_RAD = 0.1;

const scratchAway = new Vector3();

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/** Przewaga w walce kołowej: dodatnia, gdy `own` chętniej krąży niż `enemy`. Nieznany typ celu = brak różnicy. */
export function turnFightEdge(own: PlaneConfig, enemy: PlaneConfig | undefined): number {
  return enemy ? own.turnFighting - enemy.turnFighting : 0;
}

export function prefersSpeed(edge: number): boolean {
  return edge <= -STYLE_EDGE;
}

/** Lepszy w zakręcie nie wychodzi z koła po prędkość, dopóki samolot jeszcze skręca. */
export function staysInTurn(edge: number, rangeM: number, iasMs: number, plane: PlaneConfig): boolean {
  return edge >= STYLE_EDGE && rangeM < STAY_RANGE_M && iasMs > STAY_MIN_SPEED_FRAC * turnSpeedMs(plane);
}

/** Najstromsze wznoszenie [rad], przy którym samolot trzyma `speedFrac` swojej prędkości zakrętu. */
export function cruiseClimbRad(iasMs: number, plane: PlaneConfig, speedFrac: number): number {
  const excess = iasMs / (speedFrac * turnSpeedMs(plane)) - 1;
  return clamp(excess * SPEED_PATH_GAIN, -PATROL_MAX_DESCENT_RAD, PATROL_MAX_CLIMB_RAD);
}

/** Odejście szybszego samolotu: po minięciu leci od wroga aż na `breakawayRangeM` i dopiero stamtąd wraca. Przy dużej
 *  przewadze prędkości (`zoomSpeedEdgeMs`) odchodzi tak każdy samolot, stromo w górę i tylko na `zoomRangeM`. */
export class Breakaway {
  private from: PlaneState | null = null;
  private heldS = 0;
  /** Odejście z przewagi prędkości, a nie ze stylu samolotu. */
  private zooming = false;

  constructor(private readonly difficulty: BotDifficulty) {}

  get active(): boolean {
    return this.from !== null;
  }

  end(): void {
    this.from = null;
  }

  /** Czy as ma teraz odchodzić od `target`. */
  update(self: PlaneState, target: PlaneState, edge: number, geom: AirCombatGeometry, dtS: number): boolean {
    const unsafe =
      geom.rangeM < LEAVE_UNSAFE_RANGE_M &&
      geom.targetOffBoresightRad < LEAVE_UNSAFE_NOSE_RAD &&
      geom.attackerOffBoresightRad > LEAVE_UNSAFE_BEHIND_RAD;
    const speedEdgeMs = self.velocity.length() - target.velocity.length();
    const { zoomSpeedEdgeMs, zoomRangeM, breakawayRangeM } = this.difficulty;
    const zooms =
      zoomSpeedEdgeMs > 0 && speedEdgeMs > zoomSpeedEdgeMs && geom.targetOffBoresightRad > LEAVE_ENEMY_NOSE_OFF_RAD;
    if (this.from !== target) this.zooming = zooms && !prefersSpeed(edge);
    const leavesTo = this.zooming ? zoomRangeM : breakawayRangeM;
    if (!(prefersSpeed(edge) || this.zooming) || geom.rangeM > leavesTo || unsafe) {
      this.from = null;
    } else if (this.from !== target) {
      const faster = geom.targetOffBoresightRad > LEAVE_ENEMY_NOSE_OFF_RAD && speedEdgeMs > LEAVE_SPEED_EDGE_MS;
      const passed =
        edge <= -PASS_EDGE && geom.targetOffBoresightRad > PASS_ENEMY_NOSE_OFF_RAD && geom.closureMs < -PASS_OPENING_MS;
      this.from = geom.attackerOffBoresightRad > LEAVE_OFF_NOSE_RAD && (faster || passed) ? target : null;
      this.heldS = 0;
    } else {
      this.heldS += dtS;
      if (this.heldS > LEAVE_PROVE_S && geom.closureMs > -LEAVE_MIN_OPENING_MS) this.from = null;
    }
    return this.from !== null;
  }

  steer(self: PlaneState, plane: PlaneConfig, enemyPosition: Vector3, aglM: number, out: Vector3): Vector3 {
    scratchAway.subVectors(self.position, enemyPosition).setY(0).normalize();
    out.copy(self.velocity).setY(0).normalize().addScaledVector(scratchAway, LEAVE_AWAY_WEIGHT);
    if (out.lengthSq() < 1e-6) out.set(0, 0, 1);
    const excess = self.iasMs / (LEAVE_SPEED_FRAC * turnSpeedMs(plane)) - 1;
    const maxClimbRad = this.zooming ? ZOOM_MAX_CLIMB_RAD : LEAVE_MAX_CLIMB_RAD;
    const wantedRad = clamp(excess * SPEED_PATH_GAIN, -LEAVE_MAX_DESCENT_RAD, maxClimbRad);
    const pathRad = allowedDescentRad(wantedRad, aglM);
    return out.normalize().multiplyScalar(Math.cos(pathRad)).setY(Math.sin(pathRad));
  }
}
