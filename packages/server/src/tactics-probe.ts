import {
  createIsland,
  FIXED_DT_S,
  PLANE_TYPES,
  ZONE_ROLES,
  createRng,
  toroidalDistanceSqM,
  type BotDifficulty,
  type DifficultyLevel,
  type PlaneType,
} from '@air-combat/shared';
import { BotManager } from './bot-manager';
import { frozenAce, frozenAceT3, stubbornAce, withLevels } from './frozen-ace';
import { GameRoom } from './game-room';
import { gunneryProbe, type TargetManeuver } from './gunnery-probe';
import { FIGHT_RANGE_M, scatter } from './level-probe';

// Zestaw pomiarowy asa (docs/bot-as-v3.md, §3–4): as przeciw jednemu i dwóm botom każdego poziomu, walki w grupie i cele z klawiatury.
// Poziom „as” po stronie wroga to zawsze as zamrożony, a „uparty” to on sam, tylko że nie schodzi z czołówki.
// Uruchamianie wielu procesów i raport są w tactics-cli.ts.

/** Przeciwnicy z zestawu: poziomy botów, zamrożony as, który nie ustępuje w czołówce (jak nieustępliwy gracz), i as po T3. */
export type EnemyLevel = DifficultyLevel | 'uparty' | 'po-t3';

export type TacticsField =
  | { kind: 'bots'; ace: PlaneType; enemy: PlaneType; level: EnemyLevel; enemies: 1 | 2 }
  /** `size` asów na tylu wrogów; 2 na 2 lecą po dwa takie same samoloty, 3 na 3 po jednym z każdego typu. */
  | { kind: 'group'; ace: PlaneType; enemy: PlaneType; level: EnemyLevel; size: 2 | 3 }
  | { kind: 'keyboard'; ace: PlaneType; maneuver: TargetManeuver };

export interface FightResult {
  /** 1 = as strącił wszystkich wrogów, −1 = zginął wcześniej, 0 = bez rozstrzygnięcia albo strata obu stron naraz.
   *  W grupie: straty wroga minus własne, podzielone przez wielkość grupy. */
  points: number;
  /** Czas zwycięstwa od wejścia w zasięg walki [s]; null bez zwycięstwa. */
  winS: number | null;
  /** Sprawny samolot asa rozbity o ziemię. */
  crashed: boolean;
  /** As zginął w tym samym ticku co wróg albo drugi as. */
  collided: boolean;
  /** Błędy zgłoszone przez pokój, np. NaN; pokój odradza wtedy samolot, więc wynik byłby fałszywy. */
  errors: number;
}

export const ENEMY_LEVELS: readonly EnemyLevel[] = ['latwy', 'normalny', 'trudny', 'as', 'uparty', 'po-t3'];
export const KEYBOARD_MANEUVERS: readonly TargetManeuver[] = ['wiraż', 'nożyce', 'beczka', 'nurkowanie'];
/** Tyle walk daje jedno ziarno w każdym polu, więc 20 ziaren to 80 walk. */
export const FIGHTS_PER_SEED = 4;

const BOT_FIGHT_LIMIT_S = 300;
const KEYBOARD_LIMIT_S = 40;
/** Miejsce w konfiguracji dla zamrożonych asów jako wrogów; bieżący as zajmuje własne. */
const FROZEN_SLOT = 'normalny' satisfies DifficultyLevel;
const FROZEN_ACES = { as: frozenAce, uparty: stubbornAce, 'po-t3': frozenAceT3 };
const ENGINE_ZONE = ZONE_ROLES.indexOf('engine');
const DEAD_ZONE_LEVEL = 3;

function isFrozenLevel(level: EnemyLevel): level is keyof typeof FROZEN_ACES {
  return level in FROZEN_ACES;
}

/** Walka bez zwycięstwa liczy się w średnim czasie jako tyle sekund. */
export function timeLimitS(field: TacticsField): number {
  return field.kind === 'keyboard' ? KEYBOARD_LIMIT_S : BOT_FIGHT_LIMIT_S;
}

export function allFields(): TacticsField[] {
  const fields: TacticsField[] = [];
  for (const enemies of [1, 2] as const) {
    for (const ace of PLANE_TYPES) {
      for (const enemy of PLANE_TYPES) {
        for (const level of ENEMY_LEVELS) fields.push({ kind: 'bots', ace, enemy, level, enemies });
      }
    }
  }
  for (const level of ENEMY_LEVELS) {
    for (const ace of PLANE_TYPES) for (const enemy of PLANE_TYPES) fields.push({ kind: 'group', ace, enemy, level, size: 2 });
    fields.push({ kind: 'group', ace: 'spitfire', enemy: 'spitfire', level, size: 3 });
  }
  for (const ace of PLANE_TYPES) {
    for (const maneuver of KEYBOARD_MANEUVERS) fields.push({ kind: 'keyboard', ace, maneuver });
  }
  return fields;
}

/** Czas decyzji mierzonego asa; id −1 = nie mierzyć. */
const decisions = { id: -1, totalMs: 0, count: 0 };

/** Włącza pomiar czasu decyzji w tym procesie. */
export function measureDecisions(): void {
  const think = BotManager.prototype.think;
  BotManager.prototype.think = function (this: BotManager, ...args: Parameters<BotManager['think']>): void {
    if (args[0] !== decisions.id) return think.apply(this, args);
    const start = performance.now();
    think.apply(this, args);
    decisions.totalMs += performance.now() - start;
    decisions.count++;
  };
}

/** Czas i liczba decyzji od poprzedniego odczytu. */
export function takeDecisionCost(): { totalMs: number; count: number } {
  const { totalMs, count } = decisions;
  decisions.totalMs = 0;
  decisions.count = 0;
  return { totalMs, count };
}

type BotField = Exclude<TacticsField, { kind: 'keyboard' }>;

/** Samoloty obu stron, strona asa pierwsza. */
function lineUp(field: BotField): readonly [readonly PlaneType[], readonly PlaneType[]] {
  if (field.kind === 'bots') return [[field.ace], Array.from({ length: field.enemies }, () => field.enemy)];
  if (field.size === 3) return [PLANE_TYPES, PLANE_TYPES];
  return [[field.ace, field.ace], [field.enemy, field.enemy]];
}

function fightBots(field: BotField, seed: number, aceSide: 0 | 1, scattered: boolean): FightResult {
  let errors = 0;
  const room = new GameRoom('TAKTYKA', createIsland(seed), () => errors++);
  room.applyRoomSettings({ mode: 'team' });
  const enemySlot = isFrozenLevel(field.level) ? FROZEN_SLOT : field.level;
  const [ownTypes, enemyTypes] = lineUp(field);
  const ownIds = new Set<number>();
  for (const side of [0, 1] as const) {
    if (side === aceSide) for (const type of ownTypes) ownIds.add(room.addBot('as', type, side));
    else for (const type of enemyTypes) room.addBot(enemySlot, type, side);
  }
  room.start();
  const planes = room.snapshotEntities();
  const own = planes.filter((p) => ownIds.has(p.id));
  const enemies = planes.filter((p) => !ownIds.has(p.id));
  if (scattered) scatter(planes.map((p) => p.state), seed);

  decisions.id = own[0]?.id ?? -1;
  const maxTicks = Math.round(BOT_FIGHT_LIMIT_S / FIXED_DT_S);
  let contactTick = -1;
  const alive = new Set(planes);
  let ownAlive = own.length;
  let enemiesAlive = enemies.length;
  const result: FightResult = { points: 0, winS: null, crashed: false, collided: false, errors: 0 };
  for (let t = 0; t < maxTicks && room.state === 'playing'; t++) {
    room.step(FIXED_DT_S);
    if (
      contactTick < 0 &&
      own.some((o) => enemies.some((e) => toroidalDistanceSqM(o.state.position, e.state.position) < FIGHT_RANGE_M ** 2))
    ) {
      contactTick = t;
    }
    let ownShot = 0;
    let lostNow = 0;
    for (const p of alive) {
      if (p.state.life === 'alive') continue;
      alive.delete(p);
      lostNow++;
      if (!ownIds.has(p.id)) {
        enemiesAlive--;
        continue;
      }
      ownAlive--;
      // zestrzelony przechodzi przez 'dying'; wprost do 'dead' idzie tylko rozbity o ziemię
      if (p.state.life === 'dying') ownShot++;
      else if (p.damage.levels[ENGINE_ZONE] !== DEAD_ZONE_LEVEL) result.crashed = true;
    }
    if (ownShot > 0 && lostNow > 1) result.collided = true;
    if (ownAlive > 0 && enemiesAlive > 0) continue;
    if (ownAlive > 0) result.winS = (t - Math.max(contactTick, 0)) * FIXED_DT_S;
    break;
  }
  if (field.kind === 'group') {
    result.points = (enemies.length - enemiesAlive - (own.length - ownAlive)) / field.size;
  } else if (enemiesAlive === 0) {
    result.points = ownAlive > 0 ? 1 : 0;
  } else {
    result.points = ownAlive > 0 ? 0 : -1;
  }
  decisions.id = -1;
  result.errors = errors;
  return result;
}

function fightKeyboard(field: TacticsField & { kind: 'keyboard' }, seed: number): FightResult {
  const stats = gunneryProbe('as', field.ace, field.maneuver, [seed], KEYBOARD_LIMIT_S);
  const winS = stats.killTimesS[0] ?? null;
  const lost = stats.shooterLost > 0;
  return { points: winS !== null ? 1 : lost ? -1 : 0, winS, crashed: lost, collided: false, errors: 0 };
}

/** Wszystkie walki jednego ziarna, zawsze w tej samej kolejności, żeby warianty dało się porównywać parami. */
export function runSeed(field: TacticsField, seed: number, ace: BotDifficulty): FightResult[] {
  const enemyAce = field.kind !== 'keyboard' && isFrozenLevel(field.level) ? FROZEN_ACES[field.level]() : null;
  return withLevels({ as: ace, ...(enemyAce ? { [FROZEN_SLOT]: enemyAce } : {}) }, () => {
    if (field.kind === 'keyboard') {
      return Array.from({ length: FIGHTS_PER_SEED }, (_, i) => fightKeyboard(field, seed + 1000 * i));
    }
    return ([0, 1] as const).flatMap((side) => [fightBots(field, seed, side, false), fightBots(field, seed, side, true)]);
  });
}

/** Wyniki jednego wariantu w jednym polu: `[ziarno][walka]`. */
export type FieldResults = readonly (readonly FightResult[])[];

export interface FieldSummary {
  won: number;
  lost: number;
  unresolved: number;
  /** Mediana czasu wygranych walk [s]; null bez wygranych. */
  medianWinS: number | null;
  /** Średni czas do zwycięstwa, walka bez wygranej liczona jako limit czasu [s]. */
  meanTimeS: number;
  crashed: number;
  collided: number;
  errors: number;
}

export function summarize(results: FieldResults, limitS: number): FieldSummary {
  const fights = results.flat();
  const wins = fights.flatMap((f) => (f.winS === null ? [] : [f.winS])).sort((a, b) => a - b);
  const count = (is: (f: FightResult) => boolean): number => fights.filter(is).length;
  return {
    won: count((f) => f.points > 0),
    lost: count((f) => f.points < 0),
    unresolved: count((f) => f.points === 0),
    medianWinS: wins[wins.length >> 1] ?? null,
    meanTimeS: fights.reduce((sum, f) => sum + (f.winS ?? limitS), 0) / Math.max(1, fights.length),
    crashed: count((f) => f.crashed),
    collided: count((f) => f.collided),
    errors: fights.reduce((sum, f) => sum + f.errors, 0),
  };
}

export interface Difference {
  mean: number;
  /** 95-procentowy przedział ufności. */
  low: number;
  high: number;
}

const RESAMPLES = 4000;

/**
 * Średnia różnica z przedziałem ufności przez losowanie ziaren ze zwracaniem. `perSeed` to średnia różnica w każdym
 * ziarnie: walki tego samego ziarna mają wspólny teren i ustawienie, więc losuje się całe ziarna, a nie walki.
 */
export function bootstrapDifference(perSeed: readonly number[]): Difference {
  const n = perSeed.length;
  if (n === 0) return { mean: 0, low: 0, high: 0 };
  const rng = createRng(20261227);
  const means = Array.from({ length: RESAMPLES }, () => {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += perSeed[Math.floor(rng() * n)] ?? 0;
    return sum / n;
  }).sort((a, b) => a - b);
  return {
    mean: perSeed.reduce((a, b) => a + b, 0) / n,
    low: means[Math.floor(0.025 * RESAMPLES)] ?? 0,
    high: means[Math.ceil(0.975 * RESAMPLES) - 1] ?? 0,
  };
}

/** Średnia po walkach wartości `of(kandydat) − of(baza)`, osobno dla każdego ziarna; pola ważą tyle samo. */
export function seedDifferences(
  base: readonly FieldResults[],
  candidate: readonly FieldResults[],
  of: (fight: FightResult, field: number) => number,
): number[] {
  const seeds = base[0]?.length ?? 0;
  return Array.from({ length: seeds }, (_, s) => {
    let sum = 0;
    let fights = 0;
    base.forEach((field, f) => {
      field[s]?.forEach((fight, i) => {
        const other = candidate[f]?.[s]?.[i];
        if (!other) throw new Error('warianty mają różne zestawy walk');
        sum += of(other, f) - of(fight, f);
        fights++;
      });
    });
    return sum / Math.max(1, fights);
  });
}
