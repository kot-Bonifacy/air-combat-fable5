import { Quaternion, Vector3 } from 'three';
import { GRAVITY_MS2 } from '../constants';
import { primaryGroup } from '../combat/fire';
import { createRng } from '../math/rng';
import { getForward, getRight, getUp } from '../math/frame';
import { Instructor, type PilotDemands } from '../instructor/instructor';
import { aileronStiffnessFrac } from '../physics/envelope';
import type { PlaneState } from '../physics/state';
import type { PlaneConfig, WeaponGroup } from '../planes/loader';
import { nearestToroidalImage, toroidalDistanceSqM } from '../world/arena';
import {
  angleBetweenRad,
  computeGeometry,
  createGeometry,
  type AirCombatGeometry,
} from './geometry';
import { createLeadSolution, solveLead, type LeadSolution } from './lead';
import { aileronsStiffened, pullOutLossM } from './pull-out';
import { Approach } from './approach';
import { AttackAim, attackDiveLimitRad, avoidCrossing, chaseThrottle, mainGun, type GroupAmmo } from './attack';
import { BreakTurn, headOnAim, regainSpeedAim, turnSpeedMs } from './defense';
import { effectiveTuning, type BotDifficulty, type BotTuning } from './difficulty';
import { lowAttackMinAimY, type SurfaceAt } from './low-attack';
import { headOnEdge, isHeadOnCourse } from './matchup';
import { nextBotState, type BotPerception, type BotStateName } from './fsm';
import { Breakaway, cruiseClimbRad, prefersSpeed, staysInTurn, turnFightEdge } from './style';
import { assessThreat, createThreat } from './threat';
import { ATTACK, ManeuverTrials, offsetAim, type TrialChoice } from './trials';

// Bot (faza-06.md): steruje samolotem WYŁĄCZNIE przez interfejs instruktora
// (kierunek nosa + throttle + spust) — fizycznie nie umie więcej niż gracz
// (pułapka fazy: bot lepszy niż koperta = bug interfejsu, nie feature).
//
// Potok jednego ticku:
//   geometria + wyprzedzenie → FSM (nextBotState) → sterowanie per stan
//   → degradacja (limit G, opóźnienie reakcji, szum celowania)
//   → NADRZĘDNE override'y bezpieczeństwa (arena, ziemia)
//   → instruktor → PilotDemands.
// Override'y są ostatnie i precyzyjne (nie podlegają szumowi) — unikanie ziemi
// MUSI być nadrzędne nad FSM, inaczej evade w dolinie = crash.

/** Otoczenie potrzebne botowi do decyzji o bezpieczeństwie. */
export interface BotEnvironment {
  /** Wysokość terenu/morza pod botem [m] (liczona przez wołającego). */
  surfaceHeightM: number;
  /** Najwyższy teren na drodze w poziomym kierunku (`dirX`, `dirZ`) [m]; as szuka nim zejścia ze zbocza. */
  surfaceAlong?: (dirX: number, dirZ: number) => number;
  /** Teren w podanej odległości w poziomym kierunku [m]; as leci według niego za celem nisko nad ziemią. */
  surfaceAt?: SurfaceAt;
}

/** Otoczenie taktyczne (poziom „as", 2026-07-12): pełne listy żywych stanów do skanu
 *  zagrożeń i separacji. Opcjonalne — bez niego (stare testy, niższe poziomy z knobami 0)
 *  bot zachowuje się jak dotąd. */
export interface BotSituation {
  /** Żywe stany WSZYSTKICH wrogów — ocena zagrożeń przegląda pełną listę, nie tylko najbliższego. */
  enemies: readonly PlaneState[];
  /** Samoloty kolejnych wrogów z `enemies`; od typu celu zależy styl walki (A4). */
  enemyPlanes?: readonly PlaneConfig[];
  /** Którzy z `enemies` to ludzie: ich wraki strzelają aż do ziemi (T5). */
  enemyHumans?: readonly boolean[];
  /** Żywe stany wszystkich INNYCH samolotów, TAKŻE sojuszników (separacja antykolizyjna). */
  traffic: readonly PlaneState[];
  /** Żywe stany sojuszników (tryb drużynowy); as osłania ich ogony. */
  allies?: readonly PlaneState[];
  /** Zapas amunicji grup broni bota, w kolejności `armament.groups`; bez niego bot zakłada, że ma czym strzelać. */
  ammo?: readonly GroupAmmo[];
  /** Pozostała część wytrzymałości bota 0..1; bez niej bot uważa się za sprawnego. */
  healthFrac?: number;
}

/** Rozkaz koordynacji lider/skrzydłowy (poziom „as", 2026-07-19). Arbitraż ról robi SERWER
 *  (zna id/frakcje/amunicję/cele — `PlaneState` ich nie niesie); botowi przekazuje gotową rolę.
 *  Brak rozkazu = as walczy niezależnie (jak dotąd). */
export interface BotWingOrders {
  /** 'leader' = atakuje wspólnego wroga normalnie (bez zmiany zachowania — obecny tu tylko po to,
   *  by bot wiedział, że NIE jest skrzydłowym); 'wingman' = ubezpiecza lidera i trzyma dystans. */
  role: 'leader' | 'wingman';
  /** Żywy stan lidera (referencja serwera) — dla skrzydłowego: skan jego ogona (na jego
   *  rzecz) i punkt trzymania za nim. null dla lidera. */
  leader: PlaneState | null;
}

/** Wynik ticku bota dla wołającego (poza wypełnionym PilotDemands). */
export interface BotOutput {
  state: BotStateName;
  throttle: number;
  fire: boolean;
  /** Zamiar użycia WEP (as: zawsze przy pełnym gazie, bez limitu cieplnego — boty są
   *  immune na przegrzanie). Serwer bramkuje jak input gracza (pełny gaz + wepBoostFrac>0)
   *  — Zero zostaje no-opem. */
  wep: boolean;
}

/** Co ile sekund losowany jest nowy cel błądzenia celownika (szum). */
const NOISE_RESAMPLE_S = 0.8;
/** Stała czasowa wodzenia celownika do celu szumu [s]. */
const NOISE_SLEW_TAU_S = 0.3;
/** Zejście gazu przy zbyt małym dystansie (unikanie taranowania / przestrzelenia). */
const ENGAGE_CLOSE_THROTTLE = 0.5;
/** Granice clampu kąta komendy z limitu G [rad]. */
const MIN_CMD_ANGLE_RAD = 0.12;
const MAX_CMD_ANGLE_RAD = 2.6;

// --- stałe zachowań „asa" (2026-07-12; progi bramkowane knobami difficulty > 0) ---

/** Horyzont predykcji punktu największego zbliżenia (CPA) separacji [s]. */
const SEPARATION_HORIZON_S = 3;
/** Wzmocnienie odchylenia kursu przez wektor uniku (atan(gain·u) ≈ kąt przy pełnej pilności). */
const SEPARATION_GAIN = 2.5;
/** Pilność separacji, powyżej której bot wstrzymuje ogień (unik ważniejszy niż strzał). */
const SEPARATION_HOLD_FIRE_U = 0.45;
/** Czołówka: oba nosy w tym stożku [rad] (~26°) i zbliżanie szybsze niż próg [m/s]. */
const HEAD_ON_CONE_RAD = 0.45;
const HEAD_ON_MIN_CLOSURE_MS = 80;
/** Niższy samolot unika czołówki w dół tylko z takim zapasem do ziemi [m]; bez niego też idzie w górę. */
const HEAD_ON_DOWN_MIN_AGL_M = 400;
/** Kąt do celu, powyżej którego engage to walka MANEWROWA (redukcja gazu przy słabych lotkach). */
const MANEUVER_ANGLE_RAD = 0.45;
/** Gaz asa w ciasnej walce przy zdrewniałych lotkach (powrót do reżimu sterowności). */
const MANEUVER_THROTTLE = 0.62;
/** Kontrola przestrzelenia (overshootGuardClosureMs>0): działa tylko w tej strefie dystansu
 *  [m] — bliski/średni ogień, gdzie wyprzedzenie wolnego celu boli. Daleki pościg (poza nią)
 *  = pełny gaz, bo tam nadmiar prędkości to dobór dystansu i przewaga energetyczna. */
const OVERSHOOT_GUARD_RANGE_M = 350;
/** „Sam z celem": guard przestrzelenia działa tylko, gdy w tym promieniu [m] nie ma innego
 *  żywego wroga (życzenie usera: nie wyprzedzaj celu, gdy w pobliżu < 1 km nie ma innych). */
const OVERSHOOT_GUARD_LONE_RANGE_M = 1000;
/** Separacja w WALCE (bot ma cel) jest łagodniejsza niż w czystej antykolizji bez celu:
 *  słabsze odpychanie kursu (żeby nie odciągało od celu → as strzelał w kłębowisku) i wyższy
 *  próg wstrzymania ognia. Bez celu (patrol/dwa boty lecące obok) zostają pełne SEPARATION_*. */
const SEPARATION_GAIN_ENGAGED = 1.5;
const SEPARATION_HOLD_FIRE_ENGAGED_U = 0.75;
/** W walce twarda bańka od NIE-celu jest ciaśniejsza (× separationRangeM): reaguj tylko na
 *  realnie kolizyjny dystans, nie na „sąsiada w luźnym tłoku" — inaczej omijanie każdego
 *  samolotu w 70 m zjadałoby celność. Rozdzielenie sklejonych (dryf < tej bańki) zachowane. */
const SEPARATION_ENGAGED_BUBBLE_FRAC = 0.6;
/** Krótkie serie (burstFireRangeM>0): powyżej progu dystansu ogień pulsuje — BURST_ON_S sekund
 *  ognia, potem BURST_OFF_S przerwy. Cel: nie wypruć całej amunicji na dalekim, mniej celnym
 *  dystansie. Cykl liczony w tempie decyzji (10 Hz), więc granularność ~0,1 s wystarcza. */
const BURST_ON_S = 0.6;
const BURST_OFF_S = 0.9;
/** Sinus kąta opadania, od którego ratowanie się przed ziemią liczy się jako nurkowanie (zdjęcie gazu). */
const PULL_OUT_DIVE_SIN = 0.12;
/** Ułamek zapasu wysokości (0 = podłoga, 1 = pełna swoboda), poniżej którego kurs ucieczki wypiera kurs na cel. */
const ESCAPE_HEADING_FRAC = 0.4;
/** Wróg dalej od nosa niż pierwszy kąt [rad]: as skręca na niego ostrym zakrętem, aż zejdzie poniżej drugiego. */
const TURN_FIGHT_ENTER_RAD = 1.2;
const TURN_FIGHT_EXIT_RAD = 1.0;
/** Kierunki ucieczki ze zbocza, względem obecnego [rad], i koszt skrętu: tyle metrów wyższego terenu za radian. */
const SLOPE_ESCAPE_RAD = [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8];
const SLOPE_TURN_COST_M = 80;
/** Pościg: as leci za celem (kąt od jego ogona) [rad]. Tylko wtedy nurkuje stromo; przy spotkaniu dwa asy ciągnęły w dół na
 *  siebie i zderzały się. */
const CHASE_ASPECT_RAD = Math.PI / 2;
/** Poniżej tej części `chaseRangeM` as przestaje celować i przechodzi za ogonem celu. */
const PASS_BEHIND_FRAC = 0.5;
/** Zapas odległości na nawrót po odejściu [m]. */
const BREAKAWAY_MARGIN_M = 150;
/** Bliżej środka strefy niż tyle [m] as czekający na wroga zatacza szerokie koło; strefa ma 3 km promienia. */
const WIDE_PATROL_M = 2000;
/** Wrak człowieka jest groźny, dopóki ma nos bliżej asa niż to [rad]. */
const WRECK_AIMS_RAD = 0.5;
// bufory koordynacji skrzydłowego (2026-07-19): pozycja/nos lidera i punkt trzymania standoff
const scratchLeaderPos = new Vector3();
const scratchLeaderFwd = new Vector3();
const scratchHold = new Vector3();

const scratchSelfFwd = new Vector3();
const scratchSelfUp = new Vector3();
const scratchSelfRight = new Vector3();
const scratchTargetFwd = new Vector3();
const scratchTargetPos = new Vector3();
const scratchLos = new Vector3();
const scratchHoriz = new Vector3();
const scratchEscape = new Vector3();
const scratchRotAxis = new Vector3();
const scratchQuat = new Quaternion();
// bufory asa: skan ogona lidera i separacja
const scratchEnemyPos = new Vector3();
const scratchEnemyFwd = new Vector3();
const scratchSepPos = new Vector3();
const scratchSepRel = new Vector3();
const scratchSepVel = new Vector3();
const scratchSepAvoid = new Vector3();
const scratchOvershoot = new Vector3();

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/**
 * Wybiera najbliższy żywy cel z listy kandydatów (wołający wyklucza siebie/sojuszników).
 * `maxRangeM` ogranicza wykrycie do zasięgu „spotting" (SPOT_RANGE_M): cel dalej jest
 * dla bota niewidoczny — twardy próg bez histerezy, więc za granicą bot wraca do patrolu
 * (symetrycznie do markera/beacona gracza). Domyślnie bez limitu (testy, zgodność wstecz).
 */
export function selectNearestTarget(
  selfPos: Vector3,
  candidates: readonly PlaneState[],
  maxRangeM = Infinity,
): PlaneState | null {
  let best: PlaneState | null = null;
  let bestD = maxRangeM * maxRangeM; // start = kwadrat zasięgu → cele poza nim od razu odpadają
  for (const c of candidates) {
    if (c.life !== 'alive') continue;
    const d = toroidalDistanceSqM(selfPos, c.position); // torus: cel za szwem nie „znika"
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

export class Bot {
  private readonly instructor: Instructor;
  private readonly geom: AirCombatGeometry = createGeometry();
  private readonly lead: LeadSolution = createLeadSolution();
  private readonly perception: BotPerception = {
    hasTarget: false,
    rangeM: 0,
    attackerOffBoresightRad: 0,
    targetOffBoresightRad: Math.PI,
    aspectRad: Math.PI,
    iasMs: 0,
    criticalDamage: false,
    rearThreat: false,
    sideThreat: false,
    counterattacks: false,
  };
  private readonly rng: () => number;
  /** Tuning z per-poziomowymi override'ami (as: progi wykrycia/energii) — patrz effectiveTuning. */
  private readonly tuning: BotTuning;

  state: BotStateName = 'patrol';
  /** Bufor celu nosa — jeden, sekwencyjne użycie w obrębie ticku (zero alokacji). */
  private readonly aimScratch = new Vector3(0, 0, 1);
  private readonly smoothedAim = new Vector3(0, 0, 1);
  private noiseYaw = 0;
  private noisePitch = 0;
  private noiseTargetYaw = 0;
  private noiseTargetPitch = 0;
  private noiseTimerS = 0;
  private jinkTimeS = 0;
  private waypointIndex = 0;
  // reakcja na trafienie (tylko poziomy z difficulty.hitReactionDelayS > 0, np. „trudny"):
  // po otrzymaniu ostrzału bot odczekuje delay, po czym wykonuje krótki zryw obronny w którąś
  // stronę. delayS > 0 = odliczanie do zrywu; breakRemainingS > 0 = trwa zryw (override sterowania).
  private hitDelayRemainingS = 0;
  private hitBreakRemainingS = 0;
  private hitBreakSign: 1 | -1 = 1;
  // --- stan asa ---
  /** Najgroźniejszy wróg z ostatniej decyzji (awarenessRangeM>0). */
  private readonly threat = createThreat();
  private readonly breakTurn: BreakTurn;
  private readonly attackAim = new AttackAim();
  /** Trwający unik czołówki: w górę czy w dół, wybrane raz na zbliżenie (bez dygotania). */
  private headOnActive = false;
  private headOnUp = true;
  /** As leci na wroga i strzela do ostatniej chwili, zamiast uchylać się z daleka. */
  private headOnAttack = false;
  private readonly breakaway: Breakaway;
  private readonly approach: Approach;
  /** Napastnik sojusznika, którego as właśnie atakuje, i jak długo jeszcze się go trzyma [s]. */
  private covering: PlaneState | null = null;
  private coverHoldS = 0;
  /** Zegar cyklu krótkich serii (burstFireRangeM>0) — rośnie w tempie decyzji, faza on/off. */
  private burstTimerS = 0;
  private readonly trials: ManeuverTrials;
  /** Spust z poprzedniej decyzji. */
  private fired = false;
  /** Ostatni cel, jeśli był człowiekiem: po zestrzeleniu jego wrak jeszcze strzela. */
  private humanFoe: { state: PlaneState; plane: PlaneConfig } | null = null;

  constructor(
    tuning: BotTuning,
    private readonly difficulty: BotDifficulty,
    rngSeed: number,
    private readonly waypoints: readonly Vector3[] = [],
  ) {
    this.rng = createRng(rngSeed);
    this.tuning = effectiveTuning(tuning, difficulty);
    this.breakTurn = new BreakTurn(difficulty, this.rng);
    this.breakaway = new Breakaway(difficulty);
    this.approach = new Approach(difficulty);
    this.perception.counterattacks = difficulty.regainTurnRad > 0;
    this.instructor = new Instructor(difficulty.steadyAimFrac);
    this.trials = new ManeuverTrials(difficulty);
  }

  /** Po (re)spawnie: zeruje filtry, stan i celownik na bieżący nos. */
  reset(state: PlaneState): void {
    this.instructor.reset();
    this.state = 'patrol';
    getForward(state.orientation, this.smoothedAim);
    this.noiseYaw = 0;
    this.noisePitch = 0;
    this.noiseTargetYaw = 0;
    this.noiseTargetPitch = 0;
    this.noiseTimerS = 0;
    this.jinkTimeS = 0;
    this.waypointIndex = 0;
    this.hitDelayRemainingS = 0;
    this.hitBreakRemainingS = 0;
    this.threat.enemy = null;
    this.breakTurn.end();
    this.breakaway.end();
    this.approach.reset();
    this.covering = null;
    this.headOnActive = false;
    this.attackAim.reset();
    this.burstTimerS = 0;
    this.trials.reset();
    this.fired = false;
    this.humanFoe = null;
  }

  /**
   * Sygnał z serwera, że bota trafiono (resolveHits). Poziomy z `hitReactionDelayS > 0` (tylko
   * „trudny") po krótkim opóźnieniu wykonają zryw obronny — żeby ostrzeliwany bot nie leciał
   * dalej prosto. Niższe poziomy mają delay = 0 → metoda jest no-op (lecą prosto, jak dotąd).
   * Kolejne trafienia w trakcie odliczania/zrywu nie restartują reakcji (jeden zryw na serię).
   */
  notifyHit(): void {
    if (this.difficulty.hitReactionDelayS <= 0) return;
    // znany napastnik: obrona już trwa, zmienia się tylko jej płaszczyzna. Ciągnięcie w górę zostaje na ostrzał
    // z ziemi i spoza zasięgu oceny zagrożeń
    if (this.difficulty.jinkRangeM > 0 && this.threat.enemy) {
      this.breakTurn.changePlane();
      return;
    }
    if (this.hitDelayRemainingS > 0 || this.hitBreakRemainingS > 0) return;
    this.hitDelayRemainingS = this.difficulty.hitReactionDelayS;
  }

  /**
   * Jeden tick decyzji. Wypełnia `outDemands` (do pilotStep) i zwraca
   * {state, throttle, fire, wep}. `target` = null albo martwy → patrol.
   * `criticalDamage` (faza 22 cz.3): serwer sygnalizuje krytyczne uszkodzenia — bot przerywa walkę
   * i ucieka (FSM → extend), chyba że poziom ma `fightsDamaged`. Domyślnie false (sprawny / wywołania testów bez uszkodzeń).
   * `situation` (poziom „as", 2026-07-12): pełne listy wrogów (ocena zagrożeń) i ruchu (separacja);
   * bez niej lub przy knobach 0 zachowanie jak dotąd.
   * `wing` (koordynacja asów, 2026-07-19): rola lider/skrzydłowy z serwera. Skrzydłowy trzyma
   * dystans od wspólnego wroga i broni ogona lidera (podmiana celu na napastnika lidera).
   */
  update(
    self: PlaneState,
    plane: PlaneConfig,
    target: PlaneState | null,
    env: BotEnvironment,
    dtS: number,
    outDemands: PilotDemands,
    criticalDamage = false,
    situation?: BotSituation,
    wing?: BotWingOrders,
  ): BotOutput {
    this.jinkTimeS += dtS;
    this.burstTimerS += dtS;
    this.updateHitReaction(dtS);
    if (this.difficulty.fightsDamaged > 0) criticalDamage = false;
    getForward(self.orientation, scratchSelfFwd);
    getUp(self.orientation, scratchSelfUp);
    getRight(self.orientation, scratchSelfRight);

    // Obrona asa (docs/bot-as-v2.md, A1): zagrożenie ma pierwszeństwo przed celem i rozkazem skrzydłowego
    const defending = this.isDefending(self, target, situation);
    if (defending) target = this.threat.enemy;

    // Bez nabojów as nie ma po co siadać na ogonie: broni się, a poza tym leci do strefy (A3, T3)
    const gun = mainGun(plane.armament, this.difficulty.knowsAmmo > 0 ? situation?.ammo : undefined);
    if (!gun && !defending) target = null;

    // Koordynacja skrzydłowego (wingmanRangeM>0, od T4 tylko „trudny”): domyślnie trzyma dystans od WSPÓLNEGO wroga
    // (standoff — nie odbiera liderowi strzału), ale gdy wróg wchodzi LIDEROWI na ogon, przełącza
    // cel na tego napastnika i atakuje go normalnie (aktywne ubezpieczanie). Podmiana `target` musi
    // nastąpić PRZED geometrią/FSM (liczą się dla efektywnego celu). Lider (role='leader') leci bez
    // zmian — atakuje wspólnego wroga jak zwykły engage.
    let wingStandoff = false;
    if (
      !defending &&
      wing?.role === 'wingman' &&
      wing.leader?.life === 'alive' &&
      this.difficulty.wingmanRangeM > 0 &&
      target !== null
    ) {
      const defend = this.findLeaderThreat(self, wing.leader, situation);
      if (defend) target = defend;
      else wingStandoff = true;
    }
    if (!defending && target !== null && target.life === 'alive') {
      const attacker = this.findAllyThreat(self, target, wingStandoff, situation, dtS);
      if (attacker) {
        target = attacker;
        wingStandoff = false;
      }
    } else {
      this.covering = null;
    }

    const hasTarget = target !== null && target.life === 'alive';
    if (hasTarget && target) {
      // torus: percepcja celu z najbliższego obrazu toroidalnego (a nie surowej
      // pozycji świata), inaczej cel tuż za szwem mapy „skacze" o ~całą arenę
      const tgtPos = nearestToroidalImage(target.position, self.position, scratchTargetPos);
      getForward(target.orientation, scratchTargetFwd);
      computeGeometry(
        self.position,
        scratchSelfFwd,
        self.velocity,
        tgtPos,
        scratchTargetFwd,
        target.velocity,
        this.geom,
      );
      this.solveGun(self, plane, target, tgtPos, gun, dtS);
      this.perception.hasTarget = true;
      this.perception.rangeM = this.geom.rangeM;
      this.perception.attackerOffBoresightRad = this.geom.attackerOffBoresightRad;
      this.perception.targetOffBoresightRad = this.geom.targetOffBoresightRad;
      this.perception.aspectRad = this.geom.aspectRad;
      this.perception.iasMs = self.iasMs;
    } else {
      this.attackAim.reset(); // po przerwie stara prędkość celu dałaby fałszywe przyspieszenie
      this.perception.hasTarget = false;
    }
    // niezależne od celu — krytycznie uszkodzony bot ucieka także w patrolu (często trafiany bez
    // wypatrzenia napastnika); FSM bez celu i tak zwróci patrol, więc zaszkodzić nie może
    this.perception.criticalDamage = criticalDamage;
    this.headOnAttack =
      hasTarget && target !== null && gun !== null && !criticalDamage && this.takesHeadOn(plane, target, situation);
    this.perception.rearThreat = defending && this.threat.sector === 'rear';
    this.perception.sideThreat = defending && this.threat.sector !== 'rear';

    const edge = hasTarget && target ? this.applyStyle(plane, target, situation) : 0;
    this.state = nextBotState(this.state, this.perception, this.tuning);
    let leaving = false;
    if (hasTarget && target && this.difficulty.breakawayRangeM > 0 && !criticalDamage && !wingStandoff) {
      const wasLeaving = this.breakaway.active;
      leaving = this.breakaway.update(self, target, edge, this.geom, dtS);
      // boom and zoom: po odejściu poza zasięg walki as podchodzi od nowa
      if (wasLeaving && !leaving && this.geom.rangeM > this.difficulty.awarenessRangeM) this.approach.reset();
      if (leaving || (this.state === 'extend' && staysInTurn(edge, this.geom.rangeM, self.iasMs, plane))) {
        this.state = 'engage';
      }
    } else {
      this.breakaway.end();
    }
    const approaching =
      hasTarget &&
      target !== null &&
      this.state === 'engage' &&
      !leaving &&
      !wingStandoff &&
      !this.headOnAttack &&
      this.approach.update(self, target, this.geom, situation?.allies ?? [], dtS);
    // unik czołówki żyje wyłącznie w engage — po zmianie stanu zaczynamy od czysta
    // (stale true po powrocie do engage aplikowałoby offset w zwykłym pościgu)
    if (this.state !== 'engage') this.headOnActive = false;
    if (this.state !== 'evade' && this.state !== 'engage') this.breakTurn.end();

    // (1) sterowanie per stan → surowy kierunek nosa + throttle + zamiar ognia
    const aimDir = this.aimScratch;
    const patrolThrottle = this.difficulty.patrolSpeedFrac > 0 ? this.difficulty.throttle : this.tuning.cruiseThrottle;
    let throttle = patrolThrottle;
    let fire = false;

    if (hasTarget && target) {
      switch (this.state) {
        case 'engage': {
          if (wingStandoff && wing?.leader) {
            // skrzydłowy bez zagrożenia lidera: trzymaj dystans od wspólnego wroga (za liderem),
            // NIE strzelaj do niego (nie odbieraj strzału liderowi, brak ryzyka trafienia go z tyłu)
            this.steerWingmanStandoff(self, wing.leader, aimDir);
            throttle =
              this.geom.rangeM < this.difficulty.wingmanRangeM
                ? Math.min(this.difficulty.throttle, MANEUVER_THROTTLE)
                : this.difficulty.throttle;
            fire = false;
            break;
          }
          if (leaving) {
            this.breakTurn.end();
            this.headOnActive = false;
            this.breakaway.steer(self, plane, scratchTargetPos, self.position.y - env.surfaceHeightM, aimDir);
            throttle = this.difficulty.throttle;
            break;
          }
          if (approaching) {
            this.breakTurn.end();
            this.headOnActive = false;
            this.approach.steer(self, plane, target, scratchTargetPos, self.position.y - env.surfaceHeightM, aimDir);
            throttle = this.difficulty.throttle;
            break;
          }
          const chasing = this.difficulty.chaseRangeM > 0 && this.isChasing();
          if (this.isTurningFight()) {
            this.steerBreakTurn(self, plane, target, env, dtS, aimDir);
          } else {
            this.breakTurn.end();
            this.steerEngage(self, env, dtS, aimDir);
            if (chasing && this.geom.closureMs > 0 && this.geom.rangeM < PASS_BEHIND_FRAC * this.difficulty.chaseRangeM) {
              this.attackAim.passBehind(self, scratchTargetPos, aimDir);
            }
          }
          if (this.difficulty.chaseRangeM > 0 && !this.headOnActive && !chasing) {
            avoidCrossing(self, target, scratchTargetPos, this.geom.closureMs, scratchSelfFwd, aimDir);
          }
          throttle =
            this.geom.rangeM < this.tuning.minRangeM
              ? this.difficulty.throttle * ENGAGE_CLOSE_THROTTLE
              : this.difficulty.throttle;
          throttle = this.applyManeuverThrottle(self, plane, throttle);
          throttle = this.applyOvershootThrottle(self, target, situation, throttle);
          const { rangeM, closureMs } = this.geom;
          // w kłębowisku nadmiar prędkości to przewaga (decyzja usera), więc tam gaz schodzi dopiero przed zderzeniem
          if (chasing && (rangeM < this.difficulty.chaseRangeM || !this.hasOtherEnemyNear(self, target, situation))) {
            throttle = Math.min(throttle, chaseThrottle(rangeM, closureMs, this.difficulty.chaseRangeM));
          }
          // w trakcie uniku czołówki as nie naciska spustu (nos i tak schodzi z celu; strzał czołowy
          // to zaproszenie do wymiany, której unik ma właśnie zapobiec)
          fire = gun !== null && this.shouldFire() && !this.headOnActive;
          // krótkie serie na dalekim dystansie (burstFireRangeM>0): pulsuj ogień, by nie
          // wystrzelać zapasu, gdy strzał i tak mniej pewny; blisko progu ogień ciągły
          if (!this.headOnAttack) fire = this.applyBurstDiscipline(fire);
          break;
        }
        case 'evade': {
          if (this.difficulty.breakTurnRad > 0) this.steerBreakTurn(self, plane, target, env, dtS, aimDir);
          else this.steerEvade(self, scratchTargetPos, aimDir);
          throttle = this.applyManeuverThrottle(self, plane, this.difficulty.throttle);
          break;
        }
        case 'extend':
          if (this.difficulty.regainTurnRad > 0 && !criticalDamage) {
            const aglM = self.position.y - env.surfaceHeightM;
            regainSpeedAim(self, plane, scratchSelfFwd, scratchTargetPos, this.difficulty.regainTurnRad, aglM, aimDir);
          } else {
            this.steerExtend(self, scratchTargetPos, aimDir);
          }
          throttle = this.difficulty.throttle;
          break;
        case 'patrol':
        default:
          this.steerPatrol(self, plane, aimDir);
          throttle = patrolThrottle;
          break;
      }
    } else {
      this.steerPatrol(self, plane, aimDir);
    }

    // próby manewrów mają pierwszeństwo przed regułami, także przed zrywem po trafieniu
    if (this.difficulty.trialRangeM > 0) {
      if (hasTarget && target) {
        const choice = this.tryManeuvers(self, plane, target, env, situation, aimDir, dtS);
        if (choice) {
          this.steerTrial(choice, dtS, aimDir);
          throttle = this.difficulty.throttle;
          fire = gun !== null && this.shouldFire();
          this.hitBreakRemainingS = 0;
        }
      } else if (this.dodgeWreck(self, plane, gun, env, situation, dtS, aimDir)) {
        throttle = this.difficulty.throttle;
      }
    }

    // (1b) zryw obronny po trafieniu (poziomy z hitReactionDelayS>0): nadrzędny nad FSM, bo bot ma
    // zerwać NIEZALEŻNIE od tego, czy wypatrzył napastnika (często jest trafiany w patrolu,
    // gdzie hasTarget=false). Override ziemi niżej i tak go skoryguje, gdy zryw groziłby
    // wbiciem się w teren (kryterium użytkownika: zryw, chyba że oznaczałby uderzenie w ziemię).
    if (this.hitBreakRemainingS > 0) {
      this.steerHitBreak(aimDir);
      throttle = this.difficulty.throttle;
      fire = false;
    }

    // (2) degradacja: limit G (clamp kąta komendy) → opóźnienie reakcji → szum
    this.applyMaxG(aimDir, plane);
    this.applyReactionLag(aimDir, dtS);
    this.applyAimNoise(aimDir, dtS);

    // (2b) separacja antykolizyjna asa: PO degradacji (precyzyjna, jak override ziemi — szum
    // nie może jej rozmyć), PRZED ziemią (ziemia pozostaje nadrzędna nad wszystkim)
    if (this.applySeparation(self, hasTarget ? target : null, situation, aimDir)) fire = false;

    // (3) override bezpieczeństwa (nadrzędny, precyzyjny). Granicy areny NIE ma
    // co pilnować — świat jest torusem, wyjście poza krawędź zawija na drugą stronę.
    const climbed = this.applyGroundAvoidance(self, plane, env, aimDir);
    if (climbed) {
      throttle = this.pullOutThrottle(self, plane);
      fire = false;
    }

    this.fired = fire;
    this.instructor.update(self, plane, aimDir, dtS, outDemands);
    return { state: this.state, throttle, fire, wep: this.updateWep(throttle) };
  }

  /** Ruch wybrany w próbach albo null, gdy najlepszy jest ten z reguł (`rulesAim`). */
  private tryManeuvers(
    self: PlaneState,
    plane: PlaneConfig,
    target: PlaneState,
    env: BotEnvironment,
    situation: BotSituation | undefined,
    rulesAim: Vector3,
    dtS: number,
  ): TrialChoice {
    const index = situation?.enemies.indexOf(target) ?? -1;
    const enemyPlane = situation?.enemyPlanes?.[index];
    if (!enemyPlane) return null;
    const enemyHuman = situation?.enemyHumans?.[index] ?? false;
    this.humanFoe = enemyHuman ? { state: target, plane: enemyPlane } : null;
    return this.runTrials(self, plane, target, enemyPlane, enemyHuman, env, situation, rulesAim, dtS);
  }

  /** Zestrzelony człowiek strzela jeszcze z wraku, a jego ostatnie pociski lecą dalej: as schodzi im z drogi, zamiast lecieć
   *  prosto do strefy. False = nie ma przed czym. */
  private dodgeWreck(
    self: PlaneState,
    plane: PlaneConfig,
    gun: WeaponGroup | null,
    env: BotEnvironment,
    situation: BotSituation | undefined,
    dtS: number,
    aim: Vector3,
  ): boolean {
    const wreck = this.humanFoe;
    if (wreck?.state.life !== 'dying') return false;
    const position = nearestToroidalImage(wreck.state.position, self.position, scratchTargetPos);
    getForward(wreck.state.orientation, scratchTargetFwd);
    computeGeometry(
      self.position, scratchSelfFwd, self.velocity, position, scratchTargetFwd, wreck.state.velocity, this.geom,
    );
    if (this.geom.targetOffBoresightRad > WRECK_AIMS_RAD) return false;
    this.solveGun(self, plane, wreck.state, position, gun, dtS);
    const choice = this.runTrials(self, plane, wreck.state, wreck.plane, true, env, situation, null, dtS);
    if (choice) offsetAim(aim.copy(this.lead.aimDir), choice);
    return choice !== null;
  }

  private runTrials(
    self: PlaneState,
    plane: PlaneConfig,
    enemy: PlaneState,
    enemyPlane: PlaneConfig,
    enemyHuman: boolean,
    env: BotEnvironment,
    situation: BotSituation | undefined,
    rulesAim: Vector3 | null,
    dtS: number,
  ): TrialChoice {
    return this.trials.choose(
      {
        self,
        plane,
        ammo: situation?.ammo,
        healthFrac: situation?.healthFrac ?? 1,
        enemy,
        enemyPosition: scratchTargetPos,
        enemyPlane,
        enemyHuman,
        geometry: this.geom,
        lead: this.lead,
        fired: this.fired,
        rulesAim,
        surfaceHeightM: env.surfaceHeightM,
      },
      dtS,
    );
  }

  private steerTrial(choice: Exclude<TrialChoice, null>, dtS: number, aim: Vector3): void {
    aim.copy(this.lead.aimDir);
    if (choice !== ATTACK) {
      offsetAim(aim, choice);
      return;
    }
    this.attackAim.leadNose(aim, scratchSelfFwd, this.difficulty.noseLeadS, dtS);
    this.attackAim.pullThrough(aim, scratchSelfFwd, this.geom.rangeM, this.difficulty.pullGain);
  }

  /** Ustawia progi walki pod samolot asa i typ celu; zwraca przewagę w walce kołowej (`turnFightEdge`). */
  private applyStyle(plane: PlaneConfig, target: PlaneState, situation?: BotSituation): number {
    const d = this.difficulty;
    if (d.lowEnergyFrac > 0) {
      this.tuning.lowEnergyIasMs = d.lowEnergyFrac * turnSpeedMs(plane);
      this.tuning.recoveredEnergyIasMs = d.recoveredEnergyFrac * turnSpeedMs(plane);
    }
    if (d.breakawayRangeM <= 0) return 0;
    const edge = turnFightEdge(plane, situation?.enemyPlanes?.[situation.enemies.indexOf(target)]);
    // odchodzący nie może po drodze uznać walki za skończoną, bo zamiast zawrócić poleciałby do strefy
    this.tuning.disengageRangeM = prefersSpeed(edge)
      ? Math.max(d.disengageRangeM, d.breakawayRangeM + BREAKAWAY_MARGIN_M)
      : d.disengageRangeM;
    // pod lufą liczy się najciaśniejszy zakręt, nie prędkość
    this.breakTurn.speedFrac = this.perception.rearThreat ? 1 : 1 + d.styleSpeedGain * Math.max(0, -edge);
    return edge;
  }

  /** Czołówka, z której as nie schodzi od razu: strzela z daleka i odbija dopiero przed zderzeniem. */
  private takesHeadOn(plane: PlaneConfig, target: PlaneState, situation?: BotSituation): boolean {
    const minEdge = this.difficulty.headOnAttackEdge;
    if (minEdge <= 0 || !situation || !isHeadOnCourse(this.geom, this.difficulty.headOnNoseRad)) return false;
    const enemyPlane = situation.enemyPlanes?.[situation.enemies.indexOf(target)];
    return headOnEdge(plane, enemyPlane, situation.ammo, situation.healthFrac) >= minEdge;
  }

  /** Rozwiązanie ogniowe na cel (`this.lead`). `gun` null = bez nabojów, wtedy liczy się tylko kierunek. */
  private solveGun(
    self: PlaneState,
    plane: PlaneConfig,
    target: PlaneState,
    targetPos: Vector3,
    gun: WeaponGroup | null,
    dtS: number,
  ): void {
    // kompensacja opadu: słabsze poziomy mają 0, więc z daleka strzelają pod cel
    const gravityMs2 = GRAVITY_MS2 * this.difficulty.leadGravityFrac;
    const primary = primaryGroup(plane.armament);
    if (this.difficulty.fullGunSolution > 0) {
      this.attackAim.solve(self, target, targetPos, gun ?? primary, gravityMs2, dtS, this.lead);
    } else {
      solveLead(
        self.position, self.velocity, targetPos, target.velocity, primary.muzzleVelocityMs, this.lead, gravityMs2,
      );
    }
  }

  // --- sterowanie per stan (zapis do `aim`, świat, jednostkowy) ---

  private steerPatrol(self: PlaneState, plane: PlaneConfig, aim: Vector3): void {
    const wp = this.waypoints[this.waypointIndex];
    if (wp) {
      scratchLos.subVectors(wp, self.position);
      scratchLos.y += this.difficulty.patrolAboveM;
      if (scratchLos.lengthSq() < this.tuning.waypointReachedM * this.tuning.waypointReachedM) {
        this.waypointIndex = (this.waypointIndex + 1) % this.waypoints.length;
      }
      aim.subVectors(wp, self.position);
      aim.y += this.difficulty.patrolAboveM;
      if (aim.lengthSq() < 1e-6) aim.copy(scratchSelfFwd);
      aim.normalize();
      if (this.difficulty.patrolTurnRad > 0 && Math.hypot(scratchLos.x, scratchLos.z) < WIDE_PATROL_M) this.limitTurn(self, aim);
      if (this.difficulty.patrolSpeedFrac > 0) this.limitClimb(self, plane, aim);
      return;
    }
    // brak waypointów: lot poziomy na bieżącym kursie (świat-torus zawija przy krawędzi)
    aim.set(scratchSelfFwd.x, 0, scratchSelfFwd.z);
    if (aim.lengthSq() < 1e-6) aim.set(0, 0, 1);
    aim.normalize();
  }

  /** Kręcąc się tuż nad środkiem strefy, as wytracał prędkość do 170–280 km/h i wróg zastawał go bez energii. */
  private limitTurn(self: PlaneState, aim: Vector3): void {
    const level = Math.hypot(aim.x, aim.z);
    const heading = Math.atan2(self.velocity.x, self.velocity.z);
    const wanted = Math.atan2(aim.x, aim.z) - heading;
    const off = Math.atan2(Math.sin(wanted), Math.cos(wanted));
    const max = this.difficulty.patrolTurnRad;
    if (level < 1e-6 || Math.abs(off) <= max) return;
    const course = heading + Math.sign(off) * max;
    aim.set(level * Math.sin(course), aim.y, level * Math.cos(course));
  }

  /** Punkt nad strefą leży wysoko: wspinając się prosto do niego, as tracił prędkość i zaczynał walkę przy 250 km/h. */
  private limitClimb(self: PlaneState, plane: PlaneConfig, aim: Vector3): void {
    const climbRad = cruiseClimbRad(self.iasMs, plane, this.difficulty.patrolSpeedFrac);
    if (aim.y <= Math.sin(climbRad)) return;
    aim.y = 0;
    if (aim.lengthSq() < 1e-6) aim.set(scratchSelfFwd.x, 0, scratchSelfFwd.z);
    aim.normalize().multiplyScalar(Math.cos(climbRad)).setY(Math.sin(climbRad));
  }

  private steerEngage(self: PlaneState, env: BotEnvironment, dtS: number, aim: Vector3): void {
    // wyprzedzenie (lead.aimDir fallbackuje do LOS gdy cel ucieka szybciej niż pocisk)
    aim.copy(this.lead.aimDir);
    if (this.difficulty.noseLeadS > 0) this.attackAim.leadNose(aim, scratchSelfFwd, this.difficulty.noseLeadS, dtS);
    this.attackAim.pullThrough(aim, scratchSelfFwd, this.geom.rangeM, this.difficulty.pullGain);

    // unik czołówki (as, headOnAvoidRangeM>0): oba nosy na siebie + szybkie zbliżanie =
    // zamiast grać w cykora, celuj OBOK celu i po minięciu wracaj do pościgu. Wyższy idzie w górę,
    // niższy w dół: dwa asy robiące ten sam unik w górę wpadały na siebie (O6). Offset psuje
    // rozwiązanie ognia → shouldFire sam wygasza strzał czołowy.
    const hoRange = this.difficulty.headOnAvoidRangeM;
    if (hoRange <= 0) return;
    const g = this.geom;
    // strzelający as odbija dopiero w ostatniej chwili, żeby się nie zderzyć
    const enterRangeM = this.headOnAttack ? g.closureMs * this.difficulty.headOnBreakS : hoRange;
    const headOnNow =
      g.rangeM < enterRangeM &&
      g.closureMs > HEAD_ON_MIN_CLOSURE_MS &&
      g.attackerOffBoresightRad < HEAD_ON_CONE_RAD &&
      g.targetOffBoresightRad < HEAD_ON_CONE_RAD;
    if (!this.headOnActive && headOnNow) {
      this.headOnActive = true;
      // równa wysokość: rozstrzyga położenie, tak samo widziane przez oba samoloty
      const aboveM = self.position.y - scratchTargetPos.y;
      const higher = aboveM !== 0 ? aboveM > 0 : self.position.x > scratchTargetPos.x;
      this.headOnUp = higher || self.position.y - env.surfaceHeightM < HEAD_ON_DOWN_MIN_AGL_M;
    } else if (this.headOnActive) {
      // koniec uniku: minęliśmy się (dystans rośnie), zbliżenie zerwane albo cel odwrócił nos
      // (przestał być czołowy → zwykły pościg); warunek celowo NIE używa attackerOffBoresight,
      // bo własny offset go psuje i unik gasłby natychmiast
      if (g.closureMs < 0 || g.rangeM > hoRange * 1.2 || g.targetOffBoresightRad > HEAD_ON_CONE_RAD * 1.5) {
        this.headOnActive = false;
      }
    }
    if (!this.headOnActive) return;
    const { headOnMissM, headOnBreakMissM } = this.difficulty;
    const missM = this.headOnAttack && headOnBreakMissM > 0 ? headOnBreakMissM : headOnMissM;
    headOnAim(self.position, scratchTargetPos, this.headOnUp, aim, missM > 0 ? missM : undefined);
  }

  private isChasing(): boolean {
    return this.geom.aspectRad < CHASE_ASPECT_RAD;
  }

  /** Wróg z boku i blisko: as dokręca tym samym zakrętem co w zrywie. Ciągnięcie prosto na niego prowadziło przez plecy
   *  w dół, samolot się rozpędzał i tracił zdobyty kąt. */
  private isTurningFight(): boolean {
    return (
      this.difficulty.breakTurnRad > 0 &&
      !this.headOnAttack &&
      this.geom.rangeM < this.difficulty.awarenessRangeM &&
      this.geom.attackerOffBoresightRad > (this.breakTurn.active ? TURN_FIGHT_EXIT_RAD : TURN_FIGHT_ENTER_RAD)
    );
  }

  /** Zryw asa: ostry zakręt w stronę napastnika (docs/bot-as-v2.md, O1–O3). */
  private steerBreakTurn(
    self: PlaneState,
    plane: PlaneConfig,
    threat: PlaneState,
    env: BotEnvironment,
    dtS: number,
    aim: Vector3,
  ): void {
    this.breakTurn.steer(
      {
        self,
        plane,
        forward: scratchSelfFwd,
        threat,
        threatPosition: scratchTargetPos,
        rangeM: this.geom.rangeM,
        threatNoseOffRad: this.geom.targetOffBoresightRad,
        aglM: self.position.y - env.surfaceHeightM,
      },
      dtS,
      aim,
    );
  }

  /** Unik słabszych poziomów. Cel jest przywiązany do nosa, więc samolot prawie nie skręca (O1); decyzją usera
   *  (D2) te poziomy latają jak dotąd. */
  private steerEvade(self: PlaneState, threatPos: Vector3, aim: Vector3): void {
    scratchLos.subVectors(threatPos, self.position);
    if (scratchLos.lengthSq() < 1e-6) scratchLos.copy(scratchSelfFwd);
    scratchLos.normalize();
    const lateral = scratchLos.dot(scratchSelfRight);
    const breakSign = lateral >= 0 ? -1 : 1;
    const jinkPhase = (2 * Math.PI * this.jinkTimeS) / this.tuning.evadeJinkPeriodS;
    const jink = this.tuning.evadeJinkRad * Math.sin(jinkPhase);
    const a = this.tuning.evadeBreakRad;
    aim.copy(scratchSelfFwd).multiplyScalar(Math.cos(a));
    aim.addScaledVector(scratchSelfRight, breakSign * Math.sin(a));
    aim.addScaledVector(scratchSelfUp, Math.sin(jink));
    aim.normalize();
  }

  private steerExtend(self: PlaneState, targetPos: Vector3, aim: Vector3): void {
    scratchHoriz.set(self.position.x - targetPos.x, 0, self.position.z - targetPos.z);
    if (scratchHoriz.lengthSq() < 1e-6) scratchHoriz.set(scratchSelfFwd.x, 0, scratchSelfFwd.z);
    if (scratchHoriz.lengthSq() < 1e-6) scratchHoriz.set(0, 0, 1);
    scratchHoriz.normalize();
    const dive = this.tuning.extendDiveRad;
    // zniżanie z dala od przeciwnika = zamiana wysokości na prędkość
    aim
      .set(scratchHoriz.x * Math.cos(dive), -Math.sin(dive), scratchHoriz.z * Math.cos(dive))
      .normalize();
  }

  /**
   * Odlicza reakcję na trafienie: najpierw opóźnienie (hitReactionDelayS), potem zryw przez
   * tuning.hitReactionDurationS. Stronę zrywu losujemy raz, na starcie zrywu (zwrot „w którąś
   * stronę"). Wołane co tick decyzji — czas płynie tempem decyzji (dtS = krok × interwał).
   */
  private updateHitReaction(dtS: number): void {
    if (this.hitBreakRemainingS > 0) {
      this.hitBreakRemainingS -= dtS;
    } else if (this.hitDelayRemainingS > 0) {
      this.hitDelayRemainingS -= dtS;
      if (this.hitDelayRemainingS <= 0) {
        this.hitBreakRemainingS = this.tuning.hitReactionDurationS;
        this.hitBreakSign = this.rng() < 0.5 ? -1 : 1;
      }
    }
  }

  /** Zryw obronny po trafieniu: ostre ciągnięcie w GÓRĘ z lekkim biasem bocznym (wylosowana strona).
   *  Nie wymaga celu — w odróżnieniu od `steerEvade` zrywa „w którąś stronę". Składowa pionowa
   *  MUSI dominować nad boczną: instruktor bramkuje ciągnięcie błędem przechylenia (zeruje pull
   *  powyżej 2× bankThreshold), więc cel mocno z boku = bot tylko by rolował, ledwie ciągnąc. Przy
   *  dominującej pionie błąd przechylenia jest mały → pełne ciągnięcie OD RAZU, a bias boczny nadaje
   *  stronę. Zryw wznoszący sam oddala od ziemi (override unikania ziemi niżej i tak go pilnuje). */
  private steerHitBreak(aim: Vector3): void {
    const a = this.tuning.evadeBreakRad;
    aim.copy(scratchSelfFwd).multiplyScalar(Math.cos(a));
    aim.addScaledVector(scratchSelfUp, Math.sin(a));
    aim.addScaledVector(scratchSelfRight, this.hitBreakSign * Math.sin(a) * 0.25);
    aim.normalize();
  }

  // --- zachowania asa (knoby difficulty > 0; 2026-07-12) ---

  /**
   * Ocenia zagrożenia (`this.threat`) i mówi, czy as ma się bronić: przed wrogiem z tyłu albo z boku zawsze, a przed
   * innym niż cel wrogiem z przodu tylko wtedy, gdy sam nie ma właśnie dobrej pozycji do strzału.
   */
  private isDefending(self: PlaneState, target: PlaneState | null, situation?: BotSituation): boolean {
    const rangeM = this.difficulty.awarenessRangeM;
    if (rangeM <= 0) return false;
    const enemies = situation ? situation.enemies : target ? [target] : [];
    const { enemy, sector } = assessThreat(self, scratchSelfFwd, enemies, rangeM, this.threat);
    if (!enemy) return false;
    if (sector !== 'front') return true;
    return enemy !== target && target !== null && !this.hasShotPosition(self, target);
  }

  private hasShotPosition(self: PlaneState, target: PlaneState): boolean {
    scratchLos.subVectors(nearestToroidalImage(target.position, self.position, scratchTargetPos), self.position);
    return (
      scratchLos.length() <= this.tuning.offensiveRangeM &&
      angleBetweenRad(scratchSelfFwd, scratchLos) <= this.tuning.offensiveConeRad
    );
  }

  /**
   * Najbliższy żywy wróg zagrażający pozycji `refPos` z TYLNEJ półsfery: leci za linią 3-9 obrońcy
   * (kąt(refFwd, LOS) > threatBehind) i celuje w niego (jego nos ~ −LOS, w stożku threatCone).
   * Zwraca referencję wroga (bez zapisu do pól) albo null. Służy obronie lidera i innych sojuszników.
   */
  private findTailThreat(
    refPos: Vector3,
    refFwd: Vector3,
    enemies: readonly PlaneState[],
    rangeLimit: number,
  ): PlaneState | null {
    let best: PlaneState | null = null;
    let bestD = rangeLimit;
    for (const e of enemies) {
      if (e.life !== 'alive') continue;
      const pos = nearestToroidalImage(e.position, refPos, scratchEnemyPos);
      scratchSepRel.subVectors(pos, refPos);
      const d = scratchSepRel.length();
      if (d < 1e-3 || d >= bestD) continue;
      scratchSepRel.divideScalar(d); // LOS ref→wróg, jednostkowy
      if (angleBetweenRad(refFwd, scratchSepRel) < this.tuning.threatBehindRad) continue;
      getForward(e.orientation, scratchEnemyFwd);
      // celuje w ref: kąt(jego nos, −LOS) = π − kąt(jego nos, LOS)
      if (Math.PI - angleBetweenRad(scratchEnemyFwd, scratchSepRel) > this.tuning.threatConeRad) continue;
      best = e;
      bestD = d;
    }
    return best;
  }

  /**
   * Skrzydłowy (koordynacja asów, 2026-07-19): najbliższy wróg wchodzący LIDEROWI na ogon (skan
   * tylnej półsfery lidera w zasięgu `awarenessRangeM`). Zwraca napastnika do przełączenia celu (obrona
   * lidera) albo null (lider czysty → skrzydłowy trzyma dystans). Bez listy wrogów — null.
   */
  private findLeaderThreat(
    self: PlaneState,
    leader: PlaneState,
    situation?: BotSituation,
  ): PlaneState | null {
    const rangeLimit = this.difficulty.awarenessRangeM;
    if (rangeLimit <= 0 || !situation) return null;
    const leaderPos = nearestToroidalImage(leader.position, self.position, scratchLeaderPos);
    getForward(leader.orientation, scratchLeaderFwd);
    return this.findTailThreat(leaderPos, scratchLeaderFwd, situation.enemies, rangeLimit);
  }

  /**
   * Wróg na ogonie któregokolwiek sojusznika, najbliższy asowi (coverRangeM>0). Kto sam ma pozycję do strzału, nie
   * przerywa ataku; skrzydłowy w odwodzie (`idle`) pomaga zawsze. Raz podjęty napastnik jest trzymany `targetHoldS`.
   */
  private findAllyThreat(
    self: PlaneState,
    target: PlaneState,
    idle: boolean,
    situation: BotSituation | undefined,
    dtS: number,
  ): PlaneState | null {
    const rangeM = this.difficulty.coverRangeM;
    if (rangeM <= 0 || !situation?.allies) return null;
    this.coverHoldS -= dtS;
    // napastnik, który wylądował, przestaje być celem (docs/lotnisko.md, D2)
    if (this.covering?.life === 'alive' && !this.covering.onGround && this.coverHoldS > 0) return this.covering;
    this.covering = null;
    if (!idle && this.hasShotPosition(self, target)) return null;
    let bestSqM = rangeM * rangeM;
    for (const ally of situation.allies) {
      const allyPos = nearestToroidalImage(ally.position, self.position, scratchLeaderPos);
      getForward(ally.orientation, scratchLeaderFwd);
      const attacker = this.findTailThreat(allyPos, scratchLeaderFwd, situation.enemies, this.difficulty.awarenessRangeM);
      if (!attacker) continue;
      const sqM = toroidalDistanceSqM(self.position, attacker.position);
      if (sqM >= bestSqM) continue;
      bestSqM = sqM;
      this.covering = attacker;
      this.coverHoldS = this.difficulty.targetHoldS;
    }
    return this.covering;
  }

  /**
   * Sterowanie skrzydłowego bez zagrożenia lidera (standoff): trzyma się na `wingmanRangeM` od
   * WSPÓLNEGO wroga (scratchTargetPos), po stronie lidera — w praktyce tuż za nim, gotów przejąć
   * atak. Punkt trzymania = na linii wróg→lider, `wingmanRangeM` od wroga. Ogień wygaszony przez
   * wołającego (nie odbiera strzału liderowi). Wołane w engage PO wyliczeniu geometrii celu.
   */
  private steerWingmanStandoff(self: PlaneState, leader: PlaneState, aim: Vector3): void {
    const leaderPos = nearestToroidalImage(leader.position, self.position, scratchLeaderPos);
    // kierunek wróg→lider (jednostkowy); fallback: wprost do lidera / bieżący nos
    scratchHold.subVectors(leaderPos, scratchTargetPos);
    if (scratchHold.lengthSq() < 1e-6) scratchHold.subVectors(leaderPos, self.position);
    if (scratchHold.lengthSq() < 1e-6) scratchHold.copy(scratchSelfFwd);
    scratchHold.normalize();
    // punkt trzymania = wingmanRangeM od wroga w stronę lidera
    scratchHold.multiplyScalar(this.difficulty.wingmanRangeM).add(scratchTargetPos);
    aim.subVectors(scratchHold, self.position);
    if (aim.lengthSq() < 1e-6) aim.copy(scratchSelfFwd);
    aim.normalize();
  }

  /**
   * Krótkie serie (burstFireRangeM>0): powyżej progu dystansu pulsuj ogień (BURST_ON_S ognia /
   * BURST_OFF_S przerwy), by nie wystrzelać zapasu na dalekim, mniej celnym dystansie. Poniżej
   * progu (pewny, bliski strzał) ogień ciągły. 0 = brak dyscypliny (niższe poziomy: bez zmian).
   */
  private applyBurstDiscipline(fire: boolean): boolean {
    if (!fire) return false;
    const burstRange = this.difficulty.burstFireRangeM;
    if (burstRange <= 0 || this.geom.rangeM <= burstRange) return fire;
    const period = BURST_ON_S + BURST_OFF_S;
    return this.burstTimerS % period < BURST_ON_S;
  }

  /**
   * Separacja antykolizyjna (separationRangeM>0): dla każdego samolotu w ruchu (też
   * sojusznika) przewiduje punkt największego zbliżenia (CPA) w horyzoncie i odchyla kurs
   * składową ⊥ do aim (unik nie hamuje lotu). Leczy „sklejanie się skrzydłami" dwóch botów
   * goniących ten sam cel (zbieżne kursy na wspólny punkt wyprzedzenia). WYJĄTEK: atakowany
   * cel reaguje tylko na twardą bańkę — pełne CPA psułoby strzał z wyprzedzeniem (lot na cel
   * to zamierzone „zbliżenie"), a czołówkę z celem rozbraja wcześniej steerEngage.
   * Zwraca true przy pilnym uniku (wołający wstrzymuje ogień).
   */
  private applySeparation(
    self: PlaneState,
    target: PlaneState | null,
    situation: BotSituation | undefined,
    aim: Vector3,
  ): boolean {
    const sep = this.difficulty.separationRangeM;
    if (sep <= 0 || !situation) return false;
    // w walce (mamy cel) reagujemy TYLKO na twardą bańkę (samolot realnie blisko TERAZ),
    // pomijając predykcyjne CPA dalekich minięć — to właśnie omijanie przewidywanych minięć
    // odciągało bota od celu w kłębowisku (zmierzone: śr. dystans ~84→300 m, prawie brak ognia).
    // Antykolizja realna (sklejanie skrzydłami < sep) zostaje; bez celu (patrol) pełne CPA.
    const engaged = target !== null;
    scratchSepAvoid.set(0, 0, 0);
    let urgency = 0;
    for (const other of situation.traffic) {
      if (other === self || other.life !== 'alive') continue;
      const pos = nearestToroidalImage(other.position, self.position, scratchSepPos);
      scratchSepRel.subVectors(pos, self.position);
      const d = scratchSepRel.length();
      if (d < 1e-3) continue;
      scratchSepVel.subVectors(other.velocity, self.velocity);
      const vv = scratchSepVel.lengthSq();
      let tCpa = vv > 1e-6 ? -scratchSepRel.dot(scratchSepVel) / vv : 0;
      tCpa = clamp(tCpa, 0, SEPARATION_HORIZON_S);
      const isTarget = other === target;
      // bańka twarda (bieżący dystans) — dla celu jedyne kryterium (patrz nagłówek); w walce
      // od nie-celu ciaśniejsza (patrz SEPARATION_ENGAGED_BUBBLE_FRAC), poza walką pełny sep
      const bubbleM = isTarget
        ? sep * 1.2
        : engaged
          ? sep * SEPARATION_ENGAGED_BUBBLE_FRAC
          : sep;
      let u: number;
      if (d < bubbleM) {
        u = 1 - d / bubbleM;
        scratchSepRel.divideScalar(d); // od intruza TERAZ
      } else if (!isTarget && !engaged) {
        scratchSepRel.addScaledVector(scratchSepVel, tCpa); // pozycja względna przy CPA
        const dCpa = scratchSepRel.length();
        if (dCpa >= sep || dCpa < 1e-3) continue;
        // pilność rośnie, im ciaśniejsze minięcie i im bliżej w czasie
        u = (1 - dCpa / sep) * (0.35 + 0.65 * (1 - tCpa / SEPARATION_HORIZON_S));
        scratchSepRel.divideScalar(dCpa);
      } else {
        continue;
      }
      scratchSepAvoid.addScaledVector(scratchSepRel, -u); // odpychanie
      if (u > urgency) urgency = u;
    }
    if (urgency <= 0) return false;
    // w walce łagodniejszy gain (twarda bańka i tak odpala rzadko — patrz wyżej) i wyższy próg
    // wstrzymania ognia: as strzela, chyba że realnie grozi zderzenie. Bez celu — pełne wartości.
    const gain = engaged ? SEPARATION_GAIN_ENGAGED : SEPARATION_GAIN;
    const holdFireU = engaged ? SEPARATION_HOLD_FIRE_ENGAGED_U : SEPARATION_HOLD_FIRE_U;
    // tylko składowa ⊥ do aim: unik odchyla kurs, nie „hamuje" celu nosa; unik dokładnie
    // na wprost (składowa ⊥ znika) → w górę (od ziemi, override ziemi i tak pilnuje)
    const along = scratchSepAvoid.dot(aim);
    scratchSepAvoid.addScaledVector(aim, -along);
    if (scratchSepAvoid.lengthSq() < 1e-8) scratchSepAvoid.copy(scratchSelfUp);
    scratchSepAvoid.normalize();
    aim.addScaledVector(scratchSepAvoid, gain * urgency).normalize();
    return urgency > holdFireU;
  }

  /**
   * Prędkość bojowa per samolot (rollAuthorityMinFrac>0): w walce MANEWROWEJ (duży kąt do
   * celu) przy zdrewniałych lotkach (autorytet = maxRoll(IAS)/szczyt krzywej poniżej progu)
   * zejdź z gazu — wróć do reżimu sterowności. Wyprowadzone z rollRateCurve, bez nowych
   * parametrów samolotu: Zero zwalnia z „betonu" >400 km/h, Spit/Bf prawie nieodczuwalne
   * (ich zapaść zaczyna się dużo wyżej). Pościg prosty (mały kąt) = pełny gaz.
   */
  private applyManeuverThrottle(self: PlaneState, plane: PlaneConfig, throttle: number): number {
    const minAuth = this.difficulty.rollAuthorityMinFrac;
    if (minAuth <= 0) return throttle;
    if (this.geom.attackerOffBoresightRad < MANEUVER_ANGLE_RAD) return throttle;
    return aileronStiffnessFrac(self.iasMs, plane) < minAuth ? Math.min(throttle, MANEUVER_THROTTLE) : throttle;
  }

  /**
   * Kontrola przestrzelenia (asa, overshootGuardClosureMs>0): gdy bot siedzi za wolniejszym
   * celem w strefie strzału i dochodzi ZBYT szybko (closure > próg), zdejmuje gaz do reżimu
   * manewrowego — dzięki czemu nie wyprzedza celu na WEP, tylko dopasowuje prędkość i zostaje
   * na ogonie. Zejście gazu < 1 gasi też WEP (updateWep wymaga pełnego gazu). Działa TYLKO
   * gdy bot jest z celem „sam" (żaden inny żywy wróg < OVERSHOOT_GUARD_LONE_RANGE_M) — decyzja
   * usera: w kłębowisku nadmiar prędkości to przewaga, więc guard się wyłącza. Poza strefą
   * strzału (daleki pościg) pełny gaz = przewaga energetyczna.
   */
  private applyOvershootThrottle(
    self: PlaneState,
    target: PlaneState | null,
    situation: BotSituation | undefined,
    throttle: number,
  ): number {
    const guard = this.difficulty.overshootGuardClosureMs;
    if (guard <= 0 || !target) return throttle;
    if (this.geom.rangeM > OVERSHOOT_GUARD_RANGE_M) return throttle;
    if (this.geom.closureMs <= guard) return throttle;
    if (this.hasOtherEnemyNear(self, target, situation)) return throttle;
    return Math.min(throttle, MANEUVER_THROTTLE);
  }

  /** Czy w promieniu OVERSHOOT_GUARD_LONE_RANGE_M jest INNY żywy wróg niż `target`. Bez listy
   *  wrogów (situation) zakładamy „sam z celem" (testy 1v1, zgodność wstecz) → guard aktywny. */
  private hasOtherEnemyNear(
    self: PlaneState,
    target: PlaneState,
    situation: BotSituation | undefined,
  ): boolean {
    if (!situation) return false;
    const limitSq = OVERSHOOT_GUARD_LONE_RANGE_M * OVERSHOOT_GUARD_LONE_RANGE_M;
    for (const e of situation.enemies) {
      if (e === target || e.life !== 'alive') continue;
      const pos = nearestToroidalImage(e.position, self.position, scratchOvershoot);
      if (pos.distanceToSquared(self.position) < limitSq) return true;
    }
    return false;
  }

  /**
   * WEP asa (useWep>0): dopalacz ZAWSZE, gdy silnik na pełnym gazie — bez dyscypliny
   * cieplnej (decyzja usera 2026-07-12: as lata na WEP bez limitu, a boty są immune na
   * obrażenia z przegrzania — decyzja 2026-06-30, stepOverheatDamage pomija isBot).
   * Od A4 as leci na pełnym gazie także do strefy, więc WEP działa i tam.
   */
  private updateWep(throttle: number): boolean {
    return this.difficulty.useWep > 0 && throttle >= 1;
  }

  /** Ogień: nos w stożku wokół PRAWDZIWEGO wyprzedzenia (bez szumu) i w zasięgu. */
  private shouldFire(): boolean {
    if (this.lead.timeToInterceptS <= 0) return false;
    if (this.geom.rangeM < this.tuning.minFireRangeM) return false;
    const maxRangeM = this.headOnAttack ? this.difficulty.headOnFireRangeM : this.difficulty.fireRangeM;
    if (this.geom.rangeM > maxRangeM) return false;
    const coneRad = this.difficulty.fireConeRad + this.difficulty.fireTargetRadiusM / this.geom.rangeM;
    return angleBetweenRad(scratchSelfFwd, this.lead.aimDir) < coneRad;
  }

  // --- degradacja ---

  private applyMaxG(aim: Vector3, plane: PlaneConfig): void {
    // n ≈ 1 + aggressivenessPitch·błąd_w_płaszczyźnie → kąt komendy ogranicza G
    const maxCmd = clamp(
      (this.difficulty.maxG - 1) / plane.instructor.aggressivenessPitch,
      MIN_CMD_ANGLE_RAD,
      MAX_CMD_ANGLE_RAD,
    );
    const ang = angleBetweenRad(scratchSelfFwd, aim);
    if (ang <= maxCmd) return;
    scratchRotAxis.crossVectors(scratchSelfFwd, aim);
    if (scratchRotAxis.lengthSq() < 1e-12) scratchRotAxis.copy(scratchSelfUp); // anty/równoległe
    scratchRotAxis.normalize();
    scratchQuat.setFromAxisAngle(scratchRotAxis, maxCmd);
    aim.copy(scratchSelfFwd).applyQuaternion(scratchQuat);
  }

  private applyReactionLag(aim: Vector3, dtS: number): void {
    const blend = -Math.expm1(-dtS / Math.max(this.difficulty.reactionTimeS, 1e-3));
    if (this.smoothedAim.dot(aim) < -0.999) this.smoothedAim.copy(aim); // antypodalny — snap
    else this.smoothedAim.lerp(aim, blend).normalize();
    aim.copy(this.smoothedAim);
  }

  private applyAimNoise(aim: Vector3, dtS: number): void {
    this.noiseTimerS -= dtS;
    if (this.noiseTimerS <= 0) {
      const amp = this.difficulty.aimErrorRad;
      this.noiseTargetYaw = (this.rng() * 2 - 1) * amp;
      this.noiseTargetPitch = (this.rng() * 2 - 1) * amp;
      this.noiseTimerS = NOISE_RESAMPLE_S;
    }
    const nb = -Math.expm1(-dtS / NOISE_SLEW_TAU_S);
    this.noiseYaw += (this.noiseTargetYaw - this.noiseYaw) * nb;
    this.noisePitch += (this.noiseTargetPitch - this.noisePitch) * nb;
    aim
      .addScaledVector(scratchSelfRight, this.noiseYaw)
      .addScaledVector(scratchSelfUp, this.noisePitch)
      .normalize();
  }

  // --- override bezpieczeństwa ---

  /**
   * Unikanie ziemi jako CIĄGŁY sufit zniżania zależny od AGL (nie nagły override):
   * im niżej, tym wyżej minimalne aim.y — od pełnego zniżania (maxDive) wysoko,
   * przez poziom, po wznoszenie (groundClimb) przy podłodze. Dzięki temu stromy
   * nur nigdy się nie rozwija, co jest kluczowe, bo przy dużym IAS roll rate
   * Spitfire'a spada do kilkunastu °/s i wyrwanie z przechylonego nuru trwa za
   * długo. AGL "skracane" prędkością zniżania (predykcja) — szybki nur ograniczany
   * wcześniej. Zwraca true gdy wymusił podniesienie nosa w strefie alarmowej.
   */
  private applyGroundAvoidance(
    self: PlaneState,
    plane: PlaneConfig,
    env: BotEnvironment,
    aim: Vector3,
  ): boolean {
    const aglM = self.position.y - env.surfaceHeightM;
    // tylko zniżanie skraca prognozę (wznoszenie nie zawyża pułapu)
    const plannedLossM = Math.max(0, -self.velocity.y) * this.tuning.groundLookAheadS;
    const bankRad = Math.atan2(Math.abs(scratchSelfRight.y), scratchSelfUp.y);
    const lossM = pullOutLossM(
      plane,
      self.position.y,
      self.velocity.length(),
      self.velocity.y,
      bankRad,
    );
    const effAglM = aglM - Math.max(plannedLossM, lossM);
    if (this.chasesLow(self, plane, env, aim, lossM)) return false;
    const lo = this.tuning.groundHardFloorM;
    const hi = this.tuning.groundSafetyMarginM * 2;
    // frac ujemne (poniżej podłogi / poniżej grani z przodu) → wznoszenie tym
    // stromsze, im głębiej; cap blisko pionu (sin 80°) by aim pozostał sensowny
    const frac = clamp((effAglM - lo) / (hi - lo), -2, 1);
    // w ataku as nurkuje za celem stromiej; ziemi pilnuje prognoza wyrwania w `effAglM`
    const maxDiveRad =
      this.state === 'engage' && this.difficulty.attackDiveRad > 0 && this.isChasing()
        ? attackDiveLimitRad(plane, self.iasMs, this.difficulty.attackDiveRad)
        : this.tuning.maxDiveRad;
    const minAimY = clamp(
      Math.sin(this.tuning.groundClimbRad) * (1 - frac) - Math.sin(maxDiveRad) * frac,
      -1,
      0.985,
    );
    if (aim.y >= minAimY) return false;

    // podnieś nos do minAimY, zachowując kurs poziomy (i jednostkowość)
    scratchHoriz.set(aim.x, 0, aim.z);
    if (scratchHoriz.lengthSq() < 1e-6) scratchHoriz.set(scratchSelfFwd.x, 0, scratchSelfFwd.z);
    if (scratchHoriz.lengthSq() < 1e-6) scratchHoriz.set(0, 0, 1);
    scratchHoriz.normalize();
    // im bliżej podłogi, tym mniej liczy się cel, a bardziej najkrótsza droga do poziomu: przed nos, a w stromym
    // nurkowaniu tam, dokąd już ciągnie nośna (obrót ku celowi trwałby dłużej niż samo wyrwanie)
    const escape = clamp((ESCAPE_HEADING_FRAC - frac) / ESCAPE_HEADING_FRAC, 0, 1);
    if (escape > 0) {
      const diveSin = Math.max(0, -scratchSelfFwd.y);
      scratchEscape
        .set(scratchSelfFwd.x + diveSin * scratchSelfUp.x, 0, scratchSelfFwd.z + diveSin * scratchSelfUp.z);
      if (scratchEscape.lengthSq() > 1e-6) {
        scratchEscape.normalize();
        if (this.difficulty.slopeEscape > 0 && env.surfaceAlong) this.turnDownSlope(env.surfaceAlong, scratchEscape);
        scratchHoriz.lerp(scratchEscape, escape);
        if (scratchHoriz.lengthSq() < 1e-6) scratchHoriz.copy(scratchEscape);
        scratchHoriz.normalize();
      }
    }
    const horizLen = Math.sqrt(Math.max(0, 1 - minAimY * minAimY));
    aim.set(scratchHoriz.x * horizLen, minAimY, scratchHoriz.z * horizLen).normalize();
    return aglM < this.tuning.groundSafetyMarginM || effAglM < lo;
  }

  /** Pościg za celem nisko nad ziemią (§15) albo czołówka z celem niżej (docs/bot-as-v3.md, T3): nos schodzi tak nisko,
   *  jak pozwala teren na torze lotu, a spust zostaje wolny. False = nie ten przypadek albo za mały zapas, wtedy obowiązuje
   *  zwykłe unikanie ziemi. */
  private chasesLow(self: PlaneState, plane: PlaneConfig, env: BotEnvironment, aim: Vector3, lossM: number): boolean {
    const chasing = this.isChasing();
    const headOnFloorM = this.headOnAttack ? this.difficulty.headOnFloorM : 0;
    const floorM = chasing ? this.difficulty.lowAttackFloorM : headOnFloorM;
    if (floorM <= 0 || !env.surfaceAt || this.state !== 'engage') return false;
    if (this.hitBreakRemainingS > 0 || self.iasMs < this.tuning.lowEnergyIasMs) return false;
    // w czołówce nie stromiej niż zwykle: Zero w stromym nurkowaniu ma sztywne stery i ginęło bez trafienia
    const limitRad = chasing ? this.difficulty.attackDiveRad : this.tuning.maxDiveRad;
    const maxDiveRad = attackDiveLimitRad(plane, self.iasMs, limitRad);
    const minAimY = lowAttackMinAimY(self.position.y, self.velocity, aim, env.surfaceAt, lossM, floorM, maxDiveRad);
    if (minAimY === null) return false;
    if (aim.y < minAimY) {
      const scale = Math.sqrt(1 - minAimY * minAimY) / Math.hypot(aim.x, aim.z);
      aim.set(aim.x * scale, minAimY, aim.z * scale);
    }
    return true;
  }

  /** Obraca kierunek ucieczki tam, gdzie teren jest niżej: słaby albo powolny samolot nie przeskoczy zbocza samym
   *  zadarciem nosa, tylko traci na nim prędkość. */
  private turnDownSlope(surfaceAlong: (dirX: number, dirZ: number) => number, dir: Vector3): void {
    const { x, z } = dir;
    let bestCost = Infinity;
    for (const turnRad of SLOPE_ESCAPE_RAD) {
      const cos = Math.cos(turnRad);
      const sin = Math.sin(turnRad);
      const dirX = x * cos + z * sin;
      const dirZ = z * cos - x * sin;
      const cost = surfaceAlong(dirX, dirZ) + SLOPE_TURN_COST_M * Math.abs(turnRad);
      if (cost >= bestCost) continue;
      bestCost = cost;
      dir.set(dirX, 0, dirZ);
    }
  }

  /** Gaz przy ratowaniu się przed ziemią: w nurkowaniu przy sztywnych lotkach zdjęty, bo prędkość usztywnia je dalej. */
  private pullOutThrottle(self: PlaneState, plane: PlaneConfig): number {
    const diving = -self.velocity.y > PULL_OUT_DIVE_SIN * self.velocity.length();
    return diving && aileronsStiffened(self.iasMs, plane) ? 0 : this.difficulty.throttle;
  }
}
