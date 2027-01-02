import {
  createIsland,
  FIXED_DT_S,
  PLANE_TYPES,
  ZONE_ROLES,
  angleBetweenRad,
  getForward,
  isCriticalDamage,
  nearestToroidalImage,
  toroidalDistanceSqM,
  type DifficultyLevel,
  type PlaneState,
  type PlaneType,
} from '@air-combat/shared';
import { Vector3 } from 'three';
import { GameRoom } from './game-room';

// Sonda pojedynków asów (docs/fizyka-v3-poprawki.md, U5): pełny GameRoom, dwa boty „trudny" albo „as", liczymy
// rozbicia o ziemię, zestrzelenia i zderzenia. Deterministyczna (boty i pokój seedowane). Rozbicia są rzadkie, więc po zmianie fizyki
// albo AI sprawdź jednorazowo także ziarna 21–80: w L3 dały zero, a przed poprawką 10 ziaren bywało czystych przypadkiem.
// Każda para ma osobny plik testu, bo vitest równolegli pliki, a nie testy w pliku.

export const ACE_DUEL_SEEDS: readonly number[] = Array.from({ length: 20 }, (_, i) => i + 1);

const MAX_TICKS = Math.round(200 / FIXED_DT_S);
/** Bliżej niż to asy uznajemy za spotkane; oddalenie o tyle samo kończy pierwsze spotkanie. */
const MERGE_RANGE_M = 500;
const ENGINE_ZONE = ZONE_ROLES.indexOf('engine');
const DEAD_ZONE_LEVEL = 3;
/** Od tego poziomu silnik daje najwyżej 30 % mocy, więc samolot nie jest już sprawny. */
const CRIPPLED_ZONE_LEVEL = 2;

/** Pokazywanie ogona (docs/bot-as-v2.md, O4): wróg do 1000 m i ponad 120° od nosa, IAS poniżej 250 km/h, tor prawie
 *  prosty. Zakręt obronny się nie liczy, choć napastnik też jest wtedy z tyłu. */
const TAIL_RANGE_M = 1000;
const TAIL_OFF_NOSE_RAD = (120 * Math.PI) / 180;
const TAIL_MAX_IAS_MS = 250 / 3.6;
const TAIL_MAX_TURN_RADS = (8 * Math.PI) / 180;
const TURN_SMOOTHING = 0.03;

const scratchFwd = new Vector3();
const scratchLos = new Vector3();

/** Śledzi jeden samolot: ile czasu żył i ile z tego pokazywał ogon. */
class TailWatch {
  aliveTicks = 0;
  shownTicks = 0;
  private headingRad = 0;
  private turnRadS = 0;

  step(self: PlaneState, enemy: PlaneState): void {
    const headingRad = Math.atan2(self.velocity.x, self.velocity.z);
    const changeRad = Math.abs(headingRad - this.headingRad);
    this.headingRad = headingRad;
    this.turnRadS += (Math.min(changeRad, 2 * Math.PI - changeRad) / FIXED_DT_S - this.turnRadS) * TURN_SMOOTHING;
    this.aliveTicks++;
    nearestToroidalImage(enemy.position, self.position, scratchLos).sub(self.position);
    if (
      scratchLos.length() < TAIL_RANGE_M &&
      self.iasMs < TAIL_MAX_IAS_MS &&
      this.turnRadS < TAIL_MAX_TURN_RADS &&
      angleBetweenRad(getForward(self.orientation, scratchFwd), scratchLos) > TAIL_OFF_NOSE_RAD
    ) {
      this.shownTicks++;
    }
  }
}

export interface AceDuelStats {
  duels: number;
  /** Rozbicia ŻYWEGO samolotu o ziemię, per typ. */
  groundCrashes: Partial<Record<PlaneType, number>>;
  /** Upadki z przestrzelonym silnikiem: skutek ostrzału, a nie błąd pilotażu, więc liczone osobno. */
  deadEngineCrashes: number;
  /** Część życia, w której as odlatuje prosto od bliskiego wroga przy małej prędkości, per typ. */
  tailShownFrac: Partial<Record<PlaneType, number>>;
  /** Zestrzelenia (strącony żywy samolot), per typ ofiary. */
  shotDown: Partial<Record<PlaneType, number>>;
  /** Walki, w których oba samoloty zginęły w tym samym ticku. */
  collisions: number;
  /** Z tego przy pierwszym spotkaniu: zanim asy pierwszy raz się minęły. */
  firstMergeCollisions: number;
  /** Walki bez rozstrzygnięcia w 200 s. */
  unresolved: number;
}

/** Ziarna testów balansu „trudnych”: 80 walk na parę. Przy 40 wynik zależał bardziej od ziaren niż od gry. */
export const BALANCE_DUEL_SEEDS: readonly number[] = Array.from({ length: 40 }, (_, i) => i + 1);

/**
 * Strażnik balansu „trudnych” (dawnych asów) na 80 walk: ile co najmniej wygrywa słabsza strona, ile walk może zostać
 * bez rozstrzygnięcia, ile skończyć się zderzeniem. Progi leżą poniżej średniej z 240 walk (2026-12-27, w przeliczeniu
 * na 80: wygrane słabszej strony 5, 21 i 20, bez rozstrzygnięcia 14, 22 i 6). Kryterium A4 z docs/bot-as-v2.md
 * (8 wygranych na 40) spełniały tylko ziarna 1–20.
 */
export const DUEL_BALANCE = {
  minWins: { 'spitfire-zero': 2, 'spitfire-bf109': 12, 'bf109-zero': 11 },
  maxUnresolved: 32,
  maxCollisions: 2,
};

export interface AceMeleeStats {
  planes: number;
  lost: number;
  /** Rozbicia o ziemię samolotów ze sprawnym albo lekko uszkodzonym silnikiem. */
  healthyCrashes: number;
}

/** Walki sześciu asów, po dwa z każdego typu: w pojedynkach nie widać rozbić o górę. */
export function aceMelee(teams: boolean, seeds: readonly number[], level: DifficultyLevel): AceMeleeStats {
  const stats: AceMeleeStats = { planes: 0, lost: 0, healthyCrashes: 0 };
  for (const seed of seeds) {
    const room = new GameRoom('SZEŚĆ', createIsland(seed));
    if (teams) room.applyRoomSettings({ mode: 'team' });
    for (let i = 0; i < 6; i++) room.addBot(level, PLANE_TYPES[i % 3], teams ? Math.floor(i / 3) : undefined);
    room.start();
    const alive = new Set(room.snapshotEntities());
    stats.planes += alive.size;
    for (let t = 0; t < MAX_TICKS && room.state === 'playing'; t++) {
      room.step(FIXED_DT_S);
      for (const p of alive) {
        if (p.state.life === 'alive') continue;
        alive.delete(p);
        stats.lost++;
        if (p.state.life === 'dead' && (p.damage.levels[ENGINE_ZONE] ?? 0) < CRIPPLED_ZONE_LEVEL) stats.healthyCrashes++;
      }
    }
  }
  return stats;
}

/** Pojedynki asów dla jednej pary typów: każde ziarno w obu ustawieniach miejsc startowych. */
export function aceDuels(a: PlaneType, b: PlaneType, seeds: readonly number[], level: DifficultyLevel): AceDuelStats {
  const stats: AceDuelStats = {
    duels: 0, groundCrashes: {}, deadEngineCrashes: 0, tailShownFrac: {}, shotDown: {}, collisions: 0,
    firstMergeCollisions: 0, unresolved: 0,
  };
  const watched: Partial<Record<PlaneType, { alive: number; shown: number }>> = {};
  for (const seed of seeds) {
    for (const types of [[a, b], [b, a]] as const) {
      const room = new GameRoom('ASY', createIsland(seed));
      for (const type of types) room.addBot(level, type);
      room.start();
      const planes = room.snapshotEntities();
      const wasAlive = planes.map(() => true);
      const watches = planes.map(() => new TailWatch());
      let merged = false;
      let minRangeSqM = Infinity;
      for (let t = 0; t < MAX_TICKS && room.state === 'playing'; t++) {
        room.step(FIXED_DT_S);
        const [first, second] = planes;
        if (first?.state.life === 'dying' && second?.state.life === 'dying' && wasAlive[0] && wasAlive[1]) {
          stats.collisions++;
          if (!merged) stats.firstMergeCollisions++;
          break;
        }
        if (first && second && !merged) {
          // minęli się: dystans urósł wyraźnie ponad najmniejszy w pierwszym zbliżeniu
          const rangeSqM = toroidalDistanceSqM(first.state.position, second.state.position);
          minRangeSqM = Math.min(minRangeSqM, rangeSqM);
          merged = minRangeSqM < MERGE_RANGE_M ** 2 && rangeSqM > minRangeSqM + MERGE_RANGE_M ** 2;
        }
        planes.forEach((p, i) => {
          const enemy = planes[1 - i];
          if (enemy && p.state.life === 'alive' && enemy.state.life === 'alive') {
            // ciężko uszkodzony as ucieka celowo (D4), więc jego ogon się nie liczy
            if (!isCriticalDamage(p.damage.levels, p.damage.fire.onFire)) watches[i]?.step(p.state, enemy.state);
          }
          // zestrzelony przechodzi przez 'dying'; wprost do 'dead' idzie tylko rozbity o ziemię
          if (wasAlive[i] && p.state.life === 'dead') {
            if (p.damage.levels[ENGINE_ZONE] === DEAD_ZONE_LEVEL) stats.deadEngineCrashes++;
            else stats.groundCrashes[p.planeType] = (stats.groundCrashes[p.planeType] ?? 0) + 1;
          } else if (wasAlive[i] && p.state.life === 'dying') {
            stats.shotDown[p.planeType] = (stats.shotDown[p.planeType] ?? 0) + 1;
          }
          wasAlive[i] = p.state.life === 'alive';
        });
      }
      planes.forEach((p, i) => {
        const sum = (watched[p.planeType] ??= { alive: 0, shown: 0 });
        sum.alive += watches[i]?.aliveTicks ?? 0;
        sum.shown += watches[i]?.shownTicks ?? 0;
      });
      stats.duels++;
      if (planes.every((p) => p.state.life === 'alive')) stats.unresolved++;
    }
  }
  for (const type of [a, b]) {
    const sum = watched[type];
    if (sum) stats.tailShownFrac[type] = sum.shown / Math.max(1, sum.alive);
  }
  return stats;
}
