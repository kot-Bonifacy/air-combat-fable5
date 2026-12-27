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
/** Piarg zaczyna się dopiero od 90 m n.p.m., więc poniżej tej wysokości [m] ta sama maska mówi, ile na piasku jest roślin. */
export const SHORE_PLANTS_BELOW_M = 60;

/** Bajt pliku wysokości ↔ różnica [m]: krok 1/32 m, a 64 to dokładnie zero. */
export const reliefFromByte = (byte: number): number => (byte - 64) / 32;

/** Różnica wysokości wczytana z pliku i rozstaw węzłów siatki, którą rysuje bieżący poziom jakości [m]. */
export interface GroundRelief {
  readonly bytes: Uint8Array;
  readonly stepM: number;
}

/** Różnica [m] w dowolnym punkcie, na trójkątach siatki `stepM` (podział oczka jak w `drawnTerrainHeightM`). */
export function reliefHeightM({ bytes, stepM }: GroundRelief, x: number, z: number): number {
  const [gx, gz] = [(x + RELIEF_HALF_M) / stepM, (z + RELIEF_HALF_M) / stepM];
  const cells = (2 * RELIEF_HALF_M) / stepM;
  if (gx < 0 || gz < 0 || gx > cells || gz > cells) return 0;
  const [ix, iz] = [Math.min(cells - 1, Math.floor(gx)), Math.min(cells - 1, Math.floor(gz))];
  const [fx, fz] = [gx - ix, gz - iz];
  const k = stepM / RELIEF_STEP_M;
  const at = (dx: number, dz: number): number => reliefFromByte(bytes[((iz + dz) * RELIEF_NODES + ix + dx) * k]!);
  const [b, c] = [at(1, 0), at(0, 1)];
  if (fx + fz <= 1) {
    const a = at(0, 0);
    return a + fx * (b - a) + fz * (c - a);
  }
  const d = at(1, 1);
  return d + (1 - fx) * (c - d) + (1 - fz) * (b - d);
}

export async function loadRelief(): Promise<Uint8Array> {
  const response = await fetch('/textures/terrain/island-height-v1.bin');
  if (!response.ok || !response.body) throw new Error(`rzeźba wyspy: HTTP ${String(response.status)}`);
  const unpacked = response.body.pipeThrough(new DecompressionStream('deflate'));
  const bytes = new Uint8Array(await new Response(unpacked).arrayBuffer());
  if (bytes.length !== RELIEF_NODES ** 2) throw new Error(`rzeźba wyspy: ${String(bytes.length)} bajtów`);
  return bytes;
}
