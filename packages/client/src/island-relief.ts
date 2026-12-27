import { ISLAND_LIGHT_HALF_M } from './island-light';

// Kontrakt plików rzeźby wyspy (docs/grafika-v3-rtx.md, etap W4), które buduje tools/blender/island_relief.py.
// Obszar i układ jak w świetle wyspy: kwadrat ±RELIEF_HALF_M, górny wiersz obrazu = najmniejsze z.

export const RELIEF_HALF_M = ISLAND_LIGHT_HALF_M;
/** Rozstaw węzłów różnicy wysokości [m]; siatki 24 i 48 m biorą co drugi i co czwarty. */
export const RELIEF_STEP_M = 12;
export const RELIEF_NODES = (2 * RELIEF_HALF_M) / RELIEF_STEP_M + 1;
/** Skrajne odchylenie rysowanego gruntu od trójkątów siatki 48 m (`drawnTerrainHeightM`) i od kolizji [m]. */
export const RELIEF_MIN_M = -2;
export const RELIEF_MAX_M = 6;
/** Poniżej tej wysokości [m] rysowany grunt zostaje dokładnie na trójkątach 48 m. */
export const RELIEF_FLAT_BELOW_M = 15;

/** Bajt pliku wysokości ↔ różnica [m]: krok 1/32 m, a 64 to dokładnie zero. */
export const reliefFromByte = (byte: number): number => (byte - 64) / 32;
