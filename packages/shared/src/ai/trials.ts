import { Vector3 } from 'three';
import { GRAVITY_MS2 } from '../constants';
import { createPilotDemands, Instructor } from '../instructor/instructor';
import { getForward } from '../math/frame';
import { createSimPlane, pilotStep } from '../physics/pilot-step';
import { copyPlaneState, type PlaneState } from '../physics/state';
import type { PlaneConfig } from '../planes/loader';
import { AttackAim, mainGun, type GroupAmmo } from './attack';
import type { BotDifficulty } from './difficulty';
import { angleBetweenRad, type AirCombatGeometry } from './geometry';
import { createLeadSolution, type LeadSolution } from './lead';
import { SALVO_S, SalvoLedger, copySalvo, createSalvo, fireSalvo, salvoDamage, type Salvo } from './salvo';

// Próby manewrów asa (docs/bot-as-v3.md, T5; pomysł z programu NASA AML). Gdy wróg w niego celuje, as co `trialPeriodS` sprawdza
// kilkanaście ruchów w pełnej fizyce gry, z wrogiem, który dalej atakuje, i wybiera ten, po którym najczęściej strąca, zamiast
// ginąć. Jednym z kandydatów jest ruch wskazany przez reguły z T2–T4.

/** Jak daleko naprzód liczy próba [s]; dłużej ani krócej nie było lepiej. */
const HORIZON_S = 3;
const STEP_S = SALVO_S;
const STEPS = Math.round(HORIZON_S / STEP_S);
/** Kroków fizyki na decyzję: jeden był o 40 % tańszy, ale kosztował 5 punktów na 80 walk. */
const PHYSICS_STEPS = 2;
/** Część drogi do nowego celu nosa w jednej decyzji, jak `applyReactionLag` przy 0,1 s. */
const REACTION_BLEND = 0.63;
/** Bliżej niż tyle [m] próba uznaje zderzenie, a tyle nad terenem [m] rozbicie. */
const COLLISION_M = 14;
const CRASH_AGL_M = 30;
/** Szacowane obrażenia strącają pewniej, niż wynika z samej wytrzymałości: trafienia w kabinę i silnik. */
const LETHALITY = 2;
/** Waga położenia na końcu próby wobec zestrzelenia, udział energii i jej skala [m]. */
const PLACE_WEIGHT = 0.2;
const ENERGY_WEIGHT = 0.3;
const ENERGY_SCALE_M = 300;
/** O tyle lepszy musi być inny ruch niż atak i niż reguły. */
const ATTACK_BONUS = 0.1;
const RULES_BONUS = 0.05;
/** Wróg dalej od nosa niż to [rad]: decydują same reguły obrony. Próby gubiły tam prędkość i as ginął trzy razy częściej. */
const DEFENSE_FROM_RAD = 1.6;
/** Wróg z nosem dalej od punktu wyprzedzenia niż to [rad] nie atakuje, więc też wystarczą reguły: próby zakładają atak i as uciekał
 *  przed kimś, kogo mógł spokojnie strącić. */
const ENEMY_AIMS_RAD = 0.7;
/** Próba sprawdza ruch z reguł przez tyle [s]. */
const RULES_S = 0.5;
/** Najwięcej serii w jednej próbie: po jednej na decyzję i te, które już leciały. */
const MAX_SALVOS = 64;
const MAX_FLIGHT_STEPS = 40;

/** Odchylenie nosa od punktu celowania, w górę i w prawo względem horyzontu [rad], przez `forS`; potem as znów atakuje. */
export interface Maneuver {
  upRad: number;
  rightRad: number;
  forS: number;
}

export const ATTACK: Maneuver = { upRad: 0, rightRad: 0, forS: 0 };

/** To samo odchylenie w `count` stron, zaczynając od góry. */
function around(offRad: number, forS: number, count: number): Maneuver[] {
  return Array.from({ length: count }, (_, i) => {
    const side = (2 * Math.PI * i) / count;
    return { upRad: offRad * Math.cos(side), rightRad: offRad * Math.sin(side), forS };
  });
}

/** Krótkie zejście z linii ognia, po którym as od razu znów celuje. Dłuższe i mocniejsze oddawały botom inicjatywę. */
const AGAINST_BOT: readonly Maneuver[] = [ATTACK, ...around(0.35, 0.5, 8)];
/** Wrak człowieka strzela dalej, więc trzeba zejść z linii na dobre: dochodzi mocny unik i odejście. */
const AGAINST_HUMAN: readonly Maneuver[] = [
  ATTACK,
  ...around(0.35, 0.3, 4),
  ...around(0.35, 0.8, 4),
  ...around(1.1, 0.8, 4),
  ...around(1.1, 3, 4),
];

const WORLD_UP = new Vector3(0, 1, 0);
const scratchRight = new Vector3();
const scratchUp = new Vector3();
const scratchFwd = new Vector3();
const scratchLos = new Vector3();

/** Odchyla jednostkowy `aim` o manewr. */
export function offsetAim(aim: Vector3, maneuver: Maneuver): Vector3 {
  const offRad = Math.hypot(maneuver.upRad, maneuver.rightRad);
  if (offRad < 1e-6) return aim;
  scratchRight.crossVectors(aim, WORLD_UP);
  if (scratchRight.lengthSq() < 1e-6) scratchRight.set(1, 0, 0);
  scratchRight.normalize();
  scratchUp.crossVectors(scratchRight, aim);
  const share = Math.sin(offRad) / offRad;
  return aim
    .multiplyScalar(Math.cos(offRad))
    .addScaledVector(scratchUp, share * maneuver.upRad)
    .addScaledVector(scratchRight, share * maneuver.rightRad)
    .normalize();
}

/** Serie w locie na jeden samolot, ułożone według kroku próby, w którym dolecą. */
class Incoming {
  private readonly salvos = Array.from({ length: MAX_SALVOS }, () => ({ salvo: createSalvo(), weight: 0 }));
  private readonly byStep: number[][] = Array.from({ length: STEPS + MAX_FLIGHT_STEPS }, () => []);
  private used = 0;

  clear(): void {
    this.used = 0;
    for (const indices of this.byStep) indices.length = 0;
  }

  /** `fill` wypełnia serię i mówi, czy w ogóle padła; `weight` = szansa, że strzelec wtedy jeszcze żył. */
  add(step: number, weight: number, fill: (salvo: Salvo) => boolean): void {
    const slot = this.salvos[this.used];
    if (!slot || !fill(slot.salvo)) return;
    slot.weight = weight;
    this.byStep[step + Math.max(0, Math.round(slot.salvo.inS / STEP_S))]?.push(this.used++);
  }

  damageAt(step: number, target: Vector3, hitRadiusM: number): number {
    let damage = 0;
    for (const i of this.byStep[step] ?? []) {
      const slot = this.salvos[i];
      if (slot) damage += slot.weight * salvoDamage(slot.salvo, target, hitRadiusM);
    }
    return damage;
  }
}

/** Pilot w próbie: samolot z pełną fizyką, instruktor i celowanie jak u asa. */
class TrialPilot {
  readonly lead = createLeadSolution();
  private readonly sim = createSimPlane();
  private readonly instructor = new Instructor(1);
  private readonly demands = createPilotDemands();
  private readonly attack = new AttackAim();
  private readonly aim = new Vector3();
  private readonly smoothedAim = new Vector3();

  constructor(
    private readonly noseLeadS: number,
    private readonly pullGain: number,
  ) {}

  get state(): PlaneState {
    return this.sim.state;
  }

  start(from: PlaneState, position: Vector3): void {
    copyPlaneState(from, this.sim.state);
    this.sim.state.position.copy(position);
    this.sim.stallMachine.reset();
    this.sim.gLoadMachine.reset();
    this.instructor.reset();
    this.attack.reset();
    getForward(from.orientation, this.smoothedAim);
  }

  /** `maneuver` null = atak; `direction` = stały kierunek nosa zamiast obu. */
  decide(
    plane: PlaneConfig,
    ammo: readonly GroupAmmo[] | undefined,
    target: PlaneState,
    maneuver: Maneuver | null,
    direction: Vector3 | null,
  ): void {
    const { state } = this.sim;
    const gun = mainGun(plane.armament, ammo) ?? mainGun(plane.armament);
    if (!gun) return;
    this.attack.solve(state, target, target.position, gun, GRAVITY_MS2, STEP_S, this.lead);
    this.aim.copy(direction ?? this.lead.aimDir);
    if (maneuver) {
      offsetAim(this.aim, maneuver);
    } else if (!direction) {
      getForward(state.orientation, scratchFwd);
      this.attack.leadNose(this.aim, scratchFwd, this.noseLeadS, STEP_S);
      this.attack.pullThrough(this.aim, scratchFwd, state.position.distanceTo(target.position), this.pullGain);
    }
    this.smoothedAim.lerp(this.aim, REACTION_BLEND).normalize();
    this.instructor.update(state, plane, this.smoothedAim, STEP_S, this.demands);
  }

  step(plane: PlaneConfig): void {
    for (let i = 0; i < PHYSICS_STEPS; i++) pilotStep(this.sim, plane, this.demands, STEP_S / PHYSICS_STEPS);
  }
}

/** Sytuacja, od której zaczynają się próby; `enemyPosition` z najbliższego obrazu torusa. */
export interface TrialInput {
  self: PlaneState;
  plane: PlaneConfig;
  ammo: readonly GroupAmmo[] | undefined;
  /** Pozostała część wytrzymałości asa 0..1. */
  healthFrac: number;
  enemy: PlaneState;
  enemyPosition: Vector3;
  enemyPlane: PlaneConfig;
  /** Wrak człowieka strzela aż do ziemi, a wrak bota milknie. */
  enemyHuman: boolean;
  geometry: AirCombatGeometry;
  /** Rozwiązanie ogniowe asa na wroga. */
  lead: LeadSolution;
  /** Czy as trzymał spust od poprzedniej decyzji. */
  fired: boolean;
  /** Kierunek nosa wybrany przez reguły; null = reguły nie mają nic do powiedzenia (unik przed strzelającym wrakiem). */
  rulesAim: Vector3 | null;
  surfaceHeightM: number;
}

/** Co wybrały próby: null = zostaje ruch z reguł. */
export type TrialChoice = Maneuver | null;

export class ManeuverTrials {
  private readonly own: TrialPilot;
  private readonly foe: TrialPilot;
  private readonly toOwn = new Incoming();
  private readonly toFoe = new Incoming();
  private readonly flying = new SalvoLedger();
  private enemy: PlaneState | null = null;
  private choice: TrialChoice = null;
  private choiceAgeS = 0;
  private untilNextS = 0;

  constructor(private readonly difficulty: BotDifficulty) {
    this.own = new TrialPilot(difficulty.noseLeadS, difficulty.pullGain);
    this.foe = new TrialPilot(difficulty.noseLeadS, difficulty.pullGain);
  }

  reset(): void {
    this.enemy = null;
    this.choice = null;
    this.untilNextS = 0;
  }

  /** Jedna decyzja; próby liczone są co `trialPeriodS`, a między nimi trwa wybrany ruch. */
  choose(input: TrialInput, dtS: number): TrialChoice {
    const { rangeM, attackerOffBoresightRad } = input.geometry;
    if (rangeM > this.difficulty.trialRangeM || attackerOffBoresightRad > DEFENSE_FROM_RAD) {
      this.reset();
      return null;
    }
    if (this.enemy !== input.enemy) {
      this.flying.reset();
      this.enemy = input.enemy;
    }
    this.flying.update(
      input.self, input.plane, input.ammo, input.lead, input.fired, input.enemy, input.enemyPosition, input.enemyPlane, dtS,
    );
    if (this.flying.enemyAimErrorRad > ENEMY_AIMS_RAD) {
      this.choice = null;
      this.untilNextS = 0;
      return null;
    }
    this.choiceAgeS += dtS;
    this.untilNextS -= dtS;
    if (this.untilNextS <= 1e-6) {
      this.untilNextS = this.difficulty.trialPeriodS;
      this.choice = this.best(input);
      this.choiceAgeS = 0;
    }
    if (this.choice === null) return null;
    return this.choiceAgeS < this.choice.forS ? this.choice : ATTACK;
  }

  private best(input: TrialInput): TrialChoice {
    let best: TrialChoice = ATTACK;
    let bestScore = -Infinity;
    if (input.rulesAim) {
      best = null;
      bestScore = RULES_BONUS + this.score(input, null, -Infinity);
    }
    for (const maneuver of input.enemyHuman ? AGAINST_HUMAN : AGAINST_BOT) {
      const bonus = maneuver === ATTACK ? ATTACK_BONUS : 0;
      const score = bonus + this.score(input, maneuver, bestScore - bonus);
      if (score <= bestScore) continue;
      bestScore = score;
      best = maneuver;
    }
    return best;
  }

  /** Szansa, że as strąci wroga i przeżyje, minus odwrotna, plus położenie na końcu; `maneuver` null = ruch z reguł. Próba, która
   *  na pewno nie przekroczy `atLeast`, kończy się wcześniej. */
  private score(input: TrialInput, maneuver: TrialChoice, atLeast: number): number {
    const { self, plane, ammo, enemy, enemyPlane, enemyHuman, surfaceHeightM } = input;
    const { own, foe, toOwn, toFoe } = this;
    own.start(self, self.position);
    foe.start(enemy, input.enemyPosition);
    load(this.flying.toEnemy, toFoe);
    load(this.flying.toSelf, toOwn);
    const ownHp = plane.hpPool * Math.max(0.05, input.healthFrac);
    const a = own.state;
    const b = foe.state;
    const maneuverS = maneuver?.forS ?? RULES_S;
    let ownLives = 1;
    let foeLives = enemy.life === 'alive' ? 1 : 0;
    let balance = 0;
    for (let i = 0; i < STEPS; i++) {
      const maneuvering = i * STEP_S < maneuverS;
      own.decide(plane, ammo, b, maneuvering ? maneuver : null, maneuvering && !maneuver ? input.rulesAim : null);
      foe.decide(enemyPlane, undefined, a, null, null);
      toFoe.add(i, ownLives, (s) => fireSalvo(a, b.position, own.lead, plane, ammo, s));
      toOwn.add(i, enemyHuman ? 1 : foeLives, (s) => fireSalvo(b, a.position, foe.lead, enemyPlane, undefined, s));
      own.step(plane);
      foe.step(enemyPlane);
      const foeDies = foeLives * killChance(toFoe.damageAt(i, b.position, enemyPlane.hitRadiusM), enemyPlane.hpPool);
      const lostNow = a.position.distanceTo(b.position) < COLLISION_M || a.position.y < surfaceHeightM + CRASH_AGL_M;
      const ownDies = lostNow ? ownLives : ownLives * killChance(toOwn.damageAt(i, a.position, plane.hitRadiusM), ownHp);
      balance += foeDies * (ownLives - ownDies) - ownDies * (enemyHuman ? 1 : foeLives - foeDies);
      foeLives -= foeDies;
      ownLives -= ownDies;
      if (ownLives < 0.02) break;
      if (balance + ownLives * foeLives < atLeast) return -Infinity;
    }
    return balance + ownLives * foeLives * PLACE_WEIGHT * place(a, b);
  }
}

function load(flying: readonly Salvo[], into: Incoming): void {
  into.clear();
  for (const s of flying) {
    into.add(0, 1, (slot) => {
      copySalvo(s, slot);
      return true;
    });
  }
}

function killChance(damage: number, hp: number): number {
  return -Math.expm1((-LETHALITY * damage) / hp);
}

/** Położenie asa `a` względem wroga `b`: czyj nos jest bliżej przeciwnika i kto ma więcej energii. */
function place(a: PlaneState, b: PlaneState): number {
  scratchLos.subVectors(b.position, a.position);
  const ownOffRad = angleBetweenRad(getForward(a.orientation, scratchFwd), scratchLos);
  const foeOffRad = Math.PI - angleBetweenRad(getForward(b.orientation, scratchFwd), scratchLos);
  const energyM =
    a.position.y - b.position.y + (a.velocity.lengthSq() - b.velocity.lengthSq()) / (2 * GRAVITY_MS2);
  return (foeOffRad - ownOffRad) / Math.PI + ENERGY_WEIGHT * Math.tanh(energyM / ENERGY_SCALE_M);
}
