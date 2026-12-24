import { FIXED_DT_S, type PlaneType } from '@air-combat/shared';
import { GameRoom } from './game-room';

// Sonda pojedynków asów (docs/fizyka-v3-poprawki.md, U5): pełny GameRoom, dwa boty „as", liczymy
// rozbicia o ziemię. Deterministyczna (boty i pokój seedowane). Rozbicia są rzadkie, więc po zmianie fizyki
// albo AI sprawdź jednorazowo także ziarna 21–80: w L3 dały zero, a przed poprawką 10 ziaren bywało czystych przypadkiem.
// Każda para ma osobny plik testu, bo vitest równolegli pliki, a nie testy w pliku.

export const ACE_DUEL_SEEDS: readonly number[] = Array.from({ length: 20 }, (_, i) => i + 1);

const MAX_TICKS = Math.round(200 / FIXED_DT_S);

export interface AceDuelStats {
  duels: number;
  /** Rozbicia ŻYWEGO samolotu o ziemię, per typ. */
  groundCrashes: Partial<Record<PlaneType, number>>;
  /** Walki bez rozstrzygnięcia w 200 s. */
  unresolved: number;
}

/** Pojedynki asów dla jednej pary typów: każde ziarno w obu ustawieniach miejsc startowych. */
export function aceDuels(a: PlaneType, b: PlaneType, seeds: readonly number[]): AceDuelStats {
  const stats: AceDuelStats = { duels: 0, groundCrashes: {}, unresolved: 0 };
  for (const seed of seeds) {
    for (const types of [[a, b], [b, a]] as const) {
      const room = new GameRoom('ASY', seed);
      for (const type of types) room.addBot('as', type);
      room.start();
      const planes = room.snapshotEntities();
      const wasAlive = planes.map(() => true);
      for (let t = 0; t < MAX_TICKS && room.state === 'playing'; t++) {
        room.step(FIXED_DT_S);
        planes.forEach((p, i) => {
          // zestrzelony przechodzi przez 'dying'; wprost do 'dead' idzie tylko rozbity o ziemię
          if (wasAlive[i] && p.state.life === 'dead') {
            stats.groundCrashes[p.planeType] = (stats.groundCrashes[p.planeType] ?? 0) + 1;
          }
          wasAlive[i] = p.state.life === 'alive';
        });
      }
      stats.duels++;
      if (room.state === 'playing') stats.unresolved++;
    }
  }
  return stats;
}
