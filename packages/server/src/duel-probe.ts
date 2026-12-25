import { FIXED_DT_S, toroidalDistanceSqM, type PlaneType } from '@air-combat/shared';
import { GameRoom } from './game-room';

// Sonda pojedynków asów (docs/fizyka-v3-poprawki.md, U5): pełny GameRoom, dwa boty „as", liczymy
// rozbicia o ziemię, zestrzelenia i zderzenia. Deterministyczna (boty i pokój seedowane). Rozbicia są rzadkie, więc po zmianie fizyki
// albo AI sprawdź jednorazowo także ziarna 21–80: w L3 dały zero, a przed poprawką 10 ziaren bywało czystych przypadkiem.
// Każda para ma osobny plik testu, bo vitest równolegli pliki, a nie testy w pliku.

export const ACE_DUEL_SEEDS: readonly number[] = Array.from({ length: 20 }, (_, i) => i + 1);

const MAX_TICKS = Math.round(200 / FIXED_DT_S);
/** Bliżej niż to asy uznajemy za spotkane; oddalenie o tyle samo kończy pierwsze spotkanie. */
const MERGE_RANGE_M = 500;

export interface AceDuelStats {
  duels: number;
  /** Rozbicia ŻYWEGO samolotu o ziemię, per typ. */
  groundCrashes: Partial<Record<PlaneType, number>>;
  /** Zestrzelenia (strącony żywy samolot), per typ ofiary. */
  shotDown: Partial<Record<PlaneType, number>>;
  /** Walki, w których oba samoloty zginęły w tym samym ticku. */
  collisions: number;
  /** Z tego przy pierwszym spotkaniu: zanim asy pierwszy raz się minęły. */
  firstMergeCollisions: number;
  /** Walki bez rozstrzygnięcia w 200 s. */
  unresolved: number;
}

/** Pojedynki asów dla jednej pary typów: każde ziarno w obu ustawieniach miejsc startowych. */
export function aceDuels(a: PlaneType, b: PlaneType, seeds: readonly number[]): AceDuelStats {
  const stats: AceDuelStats = {
    duels: 0, groundCrashes: {}, shotDown: {}, collisions: 0, firstMergeCollisions: 0, unresolved: 0,
  };
  for (const seed of seeds) {
    for (const types of [[a, b], [b, a]] as const) {
      const room = new GameRoom('ASY', seed);
      for (const type of types) room.addBot('as', type);
      room.start();
      const planes = room.snapshotEntities();
      const wasAlive = planes.map(() => true);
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
          // zestrzelony przechodzi przez 'dying'; wprost do 'dead' idzie tylko rozbity o ziemię
          if (wasAlive[i] && p.state.life === 'dead') {
            stats.groundCrashes[p.planeType] = (stats.groundCrashes[p.planeType] ?? 0) + 1;
          } else if (wasAlive[i] && p.state.life === 'dying') {
            stats.shotDown[p.planeType] = (stats.shotDown[p.planeType] ?? 0) + 1;
          }
          wasAlive[i] = p.state.life === 'alive';
        });
      }
      stats.duels++;
      if (planes.every((p) => p.state.life === 'alive')) stats.unresolved++;
    }
  }
  return stats;
}
