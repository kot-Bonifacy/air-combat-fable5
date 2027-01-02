import type { Airfield } from './airfield';
import { createIsland } from './island';
import type { Terrain } from './terrain';
import type { Zone } from './zone';

// Mapa gry: teren z tym, co na nim stoi i gdzie toczy się mecz. Pliki graficzne mapy opisuje klient (client/src/map-files.ts).
// Rozmiar areny jest wspólny dla wszystkich map (`ARENA_SIZE_M`), bo zawija się na nim cały świat.

export const MAP_NAMES = ['island'] as const;
export type MapName = (typeof MAP_NAMES)[number];
export const DEFAULT_MAP: MapName = 'island';

/** Pierścień startowy wokół środka strefy, nosem do niej. Ze środkiem i promieniem musi zmieścić się w arenie. */
export interface SpawnRing {
  readonly radiusM: number;
  readonly altitudeM: number;
  /** Różnica wysokości sąsiednich miejsc [m]. */
  readonly slotClimbM: number;
}

export interface GameMap extends Terrain {
  readonly name: MapName;
  /** Ziarno, z którego powstał teren; trafia do nagrania walki. */
  readonly seed: number;
  readonly zone: Zone;
  readonly airfield: Airfield;
  /** Miejsca stanowisk ogniowych; wysokość bierze się z terenu (`emplacementBasePositions`). */
  readonly emplacements: readonly { readonly xM: number; readonly zM: number }[];
  readonly spawnRing: SpawnRing;
  /** Pułap, na którym boty bez celu krążą nad środkiem strefy [m]. */
  readonly botPatrolAltM: number;
}

const MAPS: Record<MapName, (seed?: number) => GameMap> = {
  island: createIsland,
};

export function createGameMap(name: MapName = DEFAULT_MAP, seed?: number): GameMap {
  return MAPS[name](seed);
}
