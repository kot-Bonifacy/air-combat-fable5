import { Vector3 } from 'three';
import type { Terrain } from '@air-combat/shared';

// Światło wyspy wypieczone w Blenderze (docs/grafika-v2-blender.md, etap G4): słońce z cieniem góry i odsłonięcie
// nieba w jednej teksturze. Wypiek pasuje tylko do terenu i słońca, z których powstał, dlatego obok tekstury leży
// ich skrót, a `scripts/island-light.test.ts` porównuje go z bieżącym kodem.

/** Kierunek DO słońca (znormalizowany). Niskie popołudniowe słońce, ok. 25° nad horyzontem. */
export const SUN_DIR = new Vector3(0.45, 0.42, 0.79).normalize();

/** Tekstura obejmuje kwadrat ±N m wokół środka wyspy; granica wypada na węzłach siatki terenu. */
export const ISLAND_LIGHT_HALF_M = 4320;
export const ISLAND_LIGHT_URL = '/textures/terrain/island-light-v1.webp';

/** Skrót (FNV-1a) wysokości terenu z dokładnością 10 cm i kierunku słońca. */
export function islandLightKey(terrain: Terrain, sunDir: Vector3 = SUN_DIR): string {
  let hash = 0x811c9dc5;
  const add = (value: number): void => {
    for (let shift = 0; shift < 32; shift += 8)
      hash = Math.imul(hash ^ ((value >> shift) & 255), 0x01000193);
  };
  for (let iz = 0; iz < terrain.gridN; iz++)
    for (let ix = 0; ix < terrain.gridN; ix++) add(Math.round(terrain.nodeHeightM(ix, iz) * 10));
  for (const v of sunDir.toArray()) add(Math.round(v * 1e4));
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Krok i zasięg marszu w stronę słońca [m] oraz odstęp od zbocza, przy którym punkt jest w pełnym słońcu. */
const SUN_MARCH_STEP_M = 40;
const HIGHEST_PEAK_M = 1_300;
const PENUMBRA = 0.03;

/** [0..1] ile słońca dociera do punktu ponad zboczami (0 = cień góry). Dla drzew, które stoją w cieniu. */
export function sunVisibility(terrain: Terrain, x: number, y: number, z: number): number {
  let seen = 1;
  for (let s = SUN_MARCH_STEP_M; seen > 0; s += SUN_MARCH_STEP_M) {
    const rayY = y + SUN_DIR.y * s;
    if (rayY > HIGHEST_PEAK_M) break;
    const clearance = rayY - terrain.heightAt(x + SUN_DIR.x * s, z + SUN_DIR.z * s);
    seen = Math.min(seen, 0.5 + clearance / (2 * PENUMBRA * s));
  }
  return Math.max(0, seen);
}
