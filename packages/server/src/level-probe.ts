import {
  createIsland,
  FIXED_DT_S,
  GRAVITY_MS2,
  PLANE_TYPES,
  createRng,
  toroidalDistanceSqM,
  type DifficultyLevel,
  type PlaneState,
  type PlaneType,
} from '@air-combat/shared';
import { GameRoom } from './game-room';

// Sonda poziomów (docs/bot-as-v2.md, §11–12): dwa poziomy botów przeciw sobie w pełnym GameRoom. Oprócz strat mierzy, z jaką
// przewagą wysokości i prędkości pierwszy poziom wchodzi w zasięg walki.

const MAX_TICKS = Math.round(200 / FIXED_DT_S);
/** Odległość, na której zaczyna się walka: bliżej as reaguje na każdego wroga (`awarenessRangeM`). */
export const FIGHT_RANGE_M = 800;

export interface LevelStats {
  fights: number;
  planesPerSide: number;
  /** Samoloty stracone po każdej stronie, z dowolnej przyczyny. */
  lost: [number, number];
  /** Walki, w których dana strona straciła mniej. */
  won: [number, number];
  /** Samoloty rozbite o ziemię (bez zestrzelonych). */
  crashed: [number, number];
  /** Pary wrogów, które weszły w zasięg walki; przewaga pierwszej strony w chwili wejścia, zsumowana. */
  entries: number;
  altitudeEdgeM: number;
  speedEdgeMs: number;
  energyEdgeM: number;
  /** Łączny czas od startu do pierwszego wejścia w zasięg walki [s] i liczba walk, w których do niego doszło. */
  contactS: number;
  contacts: number;
}

export interface LevelMatch {
  levels: readonly [DifficultyLevel, DifficultyLevel];
  /** Samoloty obu stron; przy jednym na stronę to pojedynek. */
  planes: readonly [readonly PlaneType[], readonly PlaneType[]];
  /** Losowe pozycje, wysokości i kursy zamiast pierścienia startowego, gdzie strony spotykają się zawsze czołowo. */
  scattered?: boolean;
}

export const THREE_EACH: LevelMatch['planes'] = [PLANE_TYPES, PLANE_TYPES];

/** Rozrzuca samoloty do 4 km od środka mapy, na 1500–2500 m, z kursem w losową stronę. Losowanie nie zależy od strony. */
export function scatter(states: readonly PlaneState[], seed: number): void {
  const rng = createRng(seed * 7919);
  for (const s of states) {
    const bearingRad = rng() * 2 * Math.PI;
    const distM = 2500 + rng() * 1500;
    const headingRad = rng() * 2 * Math.PI;
    const speedMs = s.velocity.length();
    s.position.set(distM * Math.sin(bearingRad), 1500 + rng() * 1000, distM * Math.cos(bearingRad));
    s.orientation.set(0, Math.sin(headingRad / 2), 0, Math.cos(headingRad / 2));
    s.velocity.set(Math.sin(headingRad) * speedMs, 0, Math.cos(headingRad) * speedMs);
  }
}

/** Każde ziarno w obu ustawieniach miejsc startowych. */
export function levelProbe(match: LevelMatch, seeds: readonly number[]): LevelStats {
  const stats: LevelStats = {
    fights: 0, planesPerSide: match.planes[0].length, lost: [0, 0], won: [0, 0], crashed: [0, 0],
    entries: 0, altitudeEdgeM: 0, speedEdgeMs: 0, energyEdgeM: 0, contactS: 0, contacts: 0,
  };
  for (const seed of seeds) {
    for (const firstSide of [0, 1] as const) {
      const room = new GameRoom('POZIOMY', createIsland(seed));
      room.applyRoomSettings({ mode: 'team' });
      const sideOf = new Map<number, 0 | 1>();
      for (const side of [firstSide, firstSide === 0 ? 1 : 0] as const) {
        for (const type of match.planes[side]) sideOf.set(room.addBot(match.levels[side], type, side), side);
      }
      room.start();
      const planes = room.snapshotEntities().map((entity) => ({
        entity, state: entity.state, side: sideOf.get(entity.id) ?? 0, alive: true, entered: new Set<PlaneState>(),
      }));
      if (match.scattered) scatter(planes.map((p) => p.state), seed);
      const lost: [number, number] = [0, 0];
      let contactTick = -1;
      for (let t = 0; t < MAX_TICKS && room.state === 'playing'; t++) {
        room.step(FIXED_DT_S);
        for (const p of planes) {
          if (!p.alive || p.state.life === 'alive') continue;
          p.alive = false;
          lost[p.side]++;
          // zestrzelony przechodzi przez 'dying'; wprost do 'dead' idzie tylko rozbity o ziemię
          if (p.state.life === 'dead') stats.crashed[p.side]++;
        }
        for (const a of planes) {
          if (a.side !== 0 || !a.alive) continue;
          for (const b of planes) {
            if (b.side !== 1 || !b.alive || a.entered.has(b.state)) continue;
            if (toroidalDistanceSqM(a.state.position, b.state.position) > FIGHT_RANGE_M ** 2) continue;
            a.entered.add(b.state);
            if (contactTick < 0) contactTick = t;
            const altitudeM = a.state.position.y - b.state.position.y;
            const speedA = a.state.velocity.length();
            const speedB = b.state.velocity.length();
            stats.entries++;
            stats.altitudeEdgeM += altitudeM;
            stats.speedEdgeMs += speedA - speedB;
            stats.energyEdgeM += altitudeM + (speedA ** 2 - speedB ** 2) / (2 * GRAVITY_MS2);
          }
        }
      }
      stats.fights++;
      if (contactTick >= 0) {
        stats.contacts++;
        stats.contactS += contactTick * FIXED_DT_S;
      }
      for (const side of [0, 1] as const) {
        stats.lost[side] += lost[side];
        if (lost[side] < lost[side === 0 ? 1 : 0]) stats.won[side]++;
      }
    }
  }
  return stats;
}
