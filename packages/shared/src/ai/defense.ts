import { Vector3 } from 'three';
import { primaryGroup } from '../combat/fire';
import { GRAVITY_MS2, SEA_LEVEL_AIR_DENSITY_KGM3 } from '../constants';
import { getForward } from '../math/frame';
import type { PlaneState } from '../physics/state';
import type { PlaneConfig } from '../planes/loader';
import type { BotDifficulty } from './difficulty';
import { angleBetweenRad } from './geometry';
import { createLeadSolution, solveLead } from './lead';

// Zryw obronny i unik czołówki asa (docs/bot-as-v2.md, A1 i A2). Kierunki liczone względem ŚWIATA, od poziomego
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

/** Przeciążenie, które skrzydło ma dawać przy prędkości trzymanej w zakręcie [G]; więcej niż tolerancja pilota, bo
 *  przy mniejszej prędkości as skręcał wolniej i łatwiej go było trafić. */
const TURN_SPEED_G = 6.5;
/** Cel nosa nad horyzontem, przy którym ostry zakręt trzyma wysokość [rad], i poprawka na odchyłkę toru. */
const LEVEL_TURN_AIM_RAD = 0.2;
const PATH_GAIN = 1.5;
const MAX_AIM_ELEVATION_RAD = 0.9;
/** Zamiana prędkości na wysokość i z powrotem: wzniesienie toru na względną odchyłkę prędkości, z granicami [rad]. */
const ENERGY_PATH_GAIN = 3;
const MAX_DESCENT_RAD = 0.7;
const MAX_CLIMB_RAD = 0.3;
/** Wysokość nad terenem [m], od której as oddaje wysokość bez ograniczeń, i ta, poniżej której wcale. */
const DESCENT_FREE_AGL_M = 900;
const DESCENT_STOP_AGL_M = 300;

/** Początek zrywu: ciągnięcie od razu w górę, przechodzące płynnie w zakręt. Zanim samolot się przechyli, zakrętu
 *  jeszcze nie ma, a pierwsza seria pada właśnie wtedy. Za wolny samolot tego nie robi. */
const PULL_UP_S = 1.5;
const PULL_UP_PATH_RAD = 0.7;
const PULL_UP_MIN_SPEED_FRAC = 0.9;
/** Napastnik celuje, gdy ma nos tak blisko punktu wyprzedzenia [rad]; dopiero poza drugim kątem as się wznosi. */
const AIMED_CONE_RAD = 0.12;
const CLIMB_AIM_ERROR_RAD = 0.35;
/** Zmiany płaszczyzny: co ile [s] i o ile niżej idzie tor [rad]. W górę nie, bo utrata prędkości ułatwiała celowanie. */
const PLANE_MIN_S = 0.8;
const PLANE_MAX_S = 1.6;
const LOW_PLANE_DROP_RAD = 0.35;
/** Rewers: napastnik na zewnątrz zakrętu [sin kąta], z nosem odchylonym od asa [rad], najwcześniej po tylu [s]. */
const OVERSHOOT_SIN = 0.05;
const OVERSHOOT_NOSE_OFF_RAD = 0.35;
const SIDE_MIN_HOLD_S = 1;

/** Odzyskiwanie prędkości: najmniejsze zniżanie [rad] i część tego, na co pozwala bilans prędkości. */
const REGAIN_DESCENT_RAD = 0.15;
const REGAIN_PATH_FRAC = 0.4;

const WORLD_UP = new Vector3(0, 1, 0);
const scratchCourse = new Vector3();
const scratchRight = new Vector3();
const scratchLos = new Vector3();

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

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

/** Prędkość [m/s IAS], którą as trzyma w ostrym zakręcie, wymieniając ją z wysokością. */
export function turnSpeedMs(plane: PlaneConfig): number {
  return Math.sqrt(
    (2 * TURN_SPEED_G * plane.massKg * GRAVITY_MS2) / (SEA_LEVEL_AIR_DENSITY_KGM3 * plane.wingAreaM2 * plane.clMax),
  );
}

/**
 * Cel nosa w ostrym zakręcie: `turnRad` w bok od poziomego kierunku lotu i na takiej wysokości, żeby tor doszedł do
 * wzniesienia `pathRad`. Cel w samym poziomie dawałby przechył prawie 90° i spiralę w dół: samolot rozpędzał się
 * do 600 km/h i promień zakrętu rósł.
 */
export function breakTurnAim(
  velocity: Vector3,
  forward: Vector3,
  side: TurnSide,
  turnRad: number,
  pathRad: number,
  out: Vector3,
): Vector3 {
  const course = horizontalCourse(velocity, forward, scratchCourse);
  rightOf(course, scratchRight);
  const currentRad = Math.asin(clamp(velocity.y / Math.max(velocity.length(), 1), -1, 1));
  const elevationRad = clamp(
    LEVEL_TURN_AIM_RAD + PATH_GAIN * (pathRad - currentRad), -MAX_AIM_ELEVATION_RAD, MAX_AIM_ELEVATION_RAD,
  );
  return out
    .copy(course)
    .multiplyScalar(Math.cos(turnRad))
    .addScaledVector(scratchRight, side * Math.sin(turnRad))
    .multiplyScalar(Math.cos(elevationRad))
    .addScaledVector(WORLD_UP, Math.sin(elevationRad));
}

/** Wzniesienie toru [rad], które oddaje nadmiar prędkości na wysokość, a brak odbiera z wysokości. `speedFrac` = jaka
 *  część prędkości zakrętu ma być trzymana. */
export function energyPathRad(iasMs: number, plane: PlaneConfig, speedFrac = 1): number {
  return clamp((iasMs / (speedFrac * turnSpeedMs(plane)) - 1) * ENERGY_PATH_GAIN, -MAX_DESCENT_RAD, MAX_CLIMB_RAD);
}

/** Zniżanie [rad] dozwolone na tej wysokości nad terenem: nisko as nie wymienia wysokości na prędkość. */
export function allowedDescentRad(pathRad: number, aglM: number): number {
  if (pathRad >= 0) return pathRad;
  return pathRad * clamp((aglM - DESCENT_STOP_AGL_M) / (DESCENT_FREE_AGL_M - DESCENT_STOP_AGL_M), 0, 1);
}

/** Sytuacja, na którą odpowiada zryw; pozycja napastnika z najbliższego obrazu torusa. */
export interface BreakTurnInput {
  self: PlaneState;
  plane: PlaneConfig;
  forward: Vector3;
  threat: PlaneState;
  threatPosition: Vector3;
  rangeM: number;
  /** Kąt nosa napastnika od asa [rad]. */
  threatNoseOffRad: number;
  aglM: number;
}

/** Zryw asa: strona wybrana na napastnika, a pod celownikiem zmienna płaszczyzna i rewers po przestrzeleniu. */
export class BreakTurn {
  private from: PlaneState | null = null;
  private side: TurnSide = 1;
  /** Zakręt ze zniżaniem zamiast trzymania prędkości. */
  private low = false;
  private planeTimerS = 0;
  private sideHeldS = 0;
  private pullUpS = 0;
  /** Część prędkości zakrętu trzymana w zrywie; gorszy w zakręcie leci szybciej (styl, A4). */
  speedFrac = 1;
  private readonly lead = createLeadSolution();

  constructor(
    private readonly difficulty: BotDifficulty,
    private readonly rng: () => number,
  ) {}

  get active(): boolean {
    return this.from !== null;
  }

  end(): void {
    this.from = null;
  }

  /** Od razu zmienia płaszczyznę: po trafieniu napastnik ma poprawkę na obecną. */
  changePlane(): void {
    this.low = !this.low;
    this.planeTimerS = PLANE_MIN_S + this.rng() * (PLANE_MAX_S - PLANE_MIN_S);
  }

  steer(input: BreakTurnInput, dtS: number, out: Vector3): Vector3 {
    const { self, plane, forward, threat, threatPosition, rangeM } = input;
    if (this.from !== threat) {
      this.from = threat;
      this.side = breakTurnSide(self.position, self.velocity, forward, threatPosition, this.rng);
      this.low = true;
      this.changePlane();
      this.sideHeldS = 0;
      this.pullUpS = self.iasMs > PULL_UP_MIN_SPEED_FRAC * turnSpeedMs(plane) ? PULL_UP_S : 0;
    } else {
      this.sideHeldS += dtS;
      if (this.overshot(input)) {
        this.side = this.side === 1 ? -1 : 1;
        this.sideHeldS = 0;
      }
    }
    const aimErrorRad = this.aimErrorRad(input);
    this.planeTimerS -= dtS;
    if (this.planeTimerS <= 0) {
      if (rangeM < this.difficulty.jinkRangeM && aimErrorRad < AIMED_CONE_RAD) this.changePlane();
      else this.low = false;
    }
    let pathRad = energyPathRad(self.iasMs, plane, this.speedFrac);
    // wznoszenie zwalnia samolot i ułatwia celowanie, więc tylko gdy napastnik nie może strzelać
    if (aimErrorRad < CLIMB_AIM_ERROR_RAD) pathRad = Math.min(0, pathRad);
    if (this.low) pathRad -= LOW_PLANE_DROP_RAD;
    if (this.pullUpS > 0) {
      pathRad += ((PULL_UP_PATH_RAD - pathRad) * this.pullUpS) / PULL_UP_S;
      this.pullUpS -= dtS;
    }
    return breakTurnAim(
      self.velocity, forward, this.side, this.difficulty.breakTurnRad, allowedDescentRad(pathRad, input.aglM), out,
    );
  }

  /** Kąt nosa napastnika od punktu wyprzedzenia [rad]: mały = zaraz trafi (prędkość pocisku jak z broni asa). */
  private aimErrorRad({ self, plane, threat, threatPosition }: BreakTurnInput): number {
    const muzzleMs = primaryGroup(plane.armament).muzzleVelocityMs;
    solveLead(threatPosition, threat.velocity, self.position, self.velocity, muzzleMs, this.lead);
    return angleBetweenRad(getForward(threat.orientation, scratchLos), this.lead.aimDir);
  }

  /** Napastnik przeleciał na zewnętrzną stronę zakrętu i nie celuje: skręt za nim daje jego ogon. */
  private overshot({ self, forward, threatPosition, rangeM, threatNoseOffRad }: BreakTurnInput): boolean {
    if (rangeM > this.difficulty.reverseRangeM || this.sideHeldS < SIDE_MIN_HOLD_S) return false;
    if (threatNoseOffRad < OVERSHOOT_NOSE_OFF_RAD) return false;
    const right = rightOf(horizontalCourse(self.velocity, forward, scratchCourse), scratchRight);
    return scratchLos.subVectors(threatPosition, self.position).normalize().dot(right) * this.side < -OVERSHOOT_SIN;
  }
}

/** Cel nosa przy odzyskiwaniu prędkości: łagodny zakręt w stronę wroga (`turnRad` od kursu) z nosem lekko w dół. */
export function regainSpeedAim(
  self: PlaneState,
  plane: PlaneConfig,
  forward: Vector3,
  enemyPosition: Vector3,
  turnRad: number,
  aglM: number,
  out: Vector3,
): Vector3 {
  const course = horizontalCourse(self.velocity, forward, scratchCourse);
  rightOf(course, scratchRight);
  scratchLos.subVectors(enemyPosition, self.position).setY(0);
  const bearingRad = Math.atan2(scratchLos.dot(scratchRight), scratchLos.dot(course));
  const yawRad = clamp(bearingRad, -turnRad, turnRad);
  const wantedPathRad = Math.min(-REGAIN_DESCENT_RAD, energyPathRad(self.iasMs, plane) * REGAIN_PATH_FRAC);
  const pathRad = allowedDescentRad(wantedPathRad, aglM);
  return out
    .copy(course)
    .multiplyScalar(Math.cos(yawRad))
    .addScaledVector(scratchRight, Math.sin(yawRad))
    .multiplyScalar(Math.cos(pathRad))
    .addScaledVector(WORLD_UP, Math.sin(pathRad));
}

/**
 * Cel nosa w uniku czołówki: `goUp` rozdziela samoloty w pionie, a obaj odchodzą w swoje prawo, więc dwa asy
 * wykonujące ten sam manewr oddalają się od siebie.
 */
export function headOnAim(
  position: Vector3,
  threatPosition: Vector3,
  goUp: boolean,
  out: Vector3,
  missM = HEAD_ON_MISS_M,
): Vector3 {
  scratchLos.subVectors(threatPosition, position);
  const rangeM = scratchLos.length();
  scratchLos.divideScalar(Math.max(rangeM, 1e-6));
  rightOf(horizontalCourse(scratchLos, scratchLos, scratchCourse), scratchRight);
  const offRad = Math.min(
    HEAD_ON_MAX_RAD,
    Math.max((HEAD_ON_MIN_RAD * missM) / HEAD_ON_MISS_M, Math.atan2(missM, Math.max(rangeM, 50))),
  );
  const off = Math.tan(offRad);
  const split = goUp ? HEAD_ON_UP : HEAD_ON_DOWN;
  return out
    .copy(scratchLos)
    .addScaledVector(WORLD_UP, split.vertical * off)
    .addScaledVector(scratchRight, split.lateral * off)
    .normalize();
}
