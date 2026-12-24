import { SEA_LEVEL_M, type Terrain } from '@air-combat/shared';
import { ISLAND_LIGHT_HALF_M } from './island-light';

// Mapa brzegu dla shadera wody (docs/grafika-v2-blender.md, etap G4): odległość od linii brzegu i głębokość.
// Liczona raz przy starcie z tej samej heightmapy, z której powstaje wyspa, więc nie może się z nią rozjechać.

export const SHORE_MAP_PX = 1024;
/** Mapa obejmuje kwadrat ±N m, jak światło wyspy. */
export const SHORE_MAP_HALF_M = ISLAND_LIGHT_HALF_M;
/** Zasięg kanału odległości i kanału głębokości [m]. */
export const SHORE_REACH_M = 100;
export const SHORE_DEPTH_M = 40;

type Point = readonly [number, number, number];

/** Przecięcie trójkąta z poziomem morza: odcinek [x1, z1, x2, z2] albo null. */
function waterline(a: Point, b: Point, c: Point): [number, number, number, number] | null {
  const cut: number[] = [];
  for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
    const [hp, hq] = [p[1] - SEA_LEVEL_M, q[1] - SEA_LEVEL_M];
    if (hp > 0 === hq > 0) continue;
    const t = hp / (hp - hq);
    cut.push(p[0] + (q[0] - p[0]) * t, p[2] + (q[2] - p[2]) * t);
  }
  return cut.length === 4 ? (cut as [number, number, number, number]) : null;
}

/** Linia brzegu na RYSOWANYCH trójkątach siatki (podział komórki jak w `createTerrainMesh`). */
export function shoreline(terrain: Terrain): [number, number, number, number][] {
  const segments: [number, number, number, number][] = [];
  const at = (ix: number, iz: number): Point => [
    terrain.nodeCoordM(ix),
    terrain.nodeHeightM(ix, iz),
    terrain.nodeCoordM(iz),
  ];
  for (let iz = 0; iz < terrain.gridN - 1; iz++)
    for (let ix = 0; ix < terrain.gridN - 1; ix++) {
      const [a, b, c, d] = [at(ix, iz), at(ix + 1, iz), at(ix, iz + 1), at(ix + 1, iz + 1)];
      for (const s of [waterline(a, c, b), waterline(b, c, d)]) if (s) segments.push(s);
    }
  return segments;
}

/** Piksele RG: odległość od brzegu (0..SHORE_REACH_M) i głębokość (0..SHORE_DEPTH_M). Wiersz 0 = najmniejsze z. */
export function paintShoreMap(terrain: Terrain): Uint8Array {
  const n = SHORE_MAP_PX;
  const pxM = (2 * SHORE_MAP_HALF_M) / n;
  const coordM = (i: number): number => (i + 0.5) * pxM - SHORE_MAP_HALF_M;
  const pixel = (m: number): number => (m + SHORE_MAP_HALF_M) / pxM - 0.5;
  const distSq = new Float32Array(n * n).fill(SHORE_REACH_M ** 2);
  for (const [x1, z1, x2, z2] of shoreline(terrain)) {
    const [dx, dz] = [x2 - x1, z2 - z1];
    const lengthSq = dx * dx + dz * dz || 1;
    const from = (lo: number): number => Math.max(0, Math.ceil(pixel(lo - SHORE_REACH_M)));
    const to = (hi: number): number => Math.min(n - 1, Math.floor(pixel(hi + SHORE_REACH_M)));
    for (let j = from(Math.min(z1, z2)); j <= to(Math.max(z1, z2)); j++)
      for (let i = from(Math.min(x1, x2)); i <= to(Math.max(x1, x2)); i++) {
        const [px, pz] = [coordM(i) - x1, coordM(j) - z1];
        const t = Math.min(1, Math.max(0, (px * dx + pz * dz) / lengthSq));
        const d = (px - t * dx) ** 2 + (pz - t * dz) ** 2;
        if (d < distSq[j * n + i]!) distSq[j * n + i] = d;
      }
  }
  const out = new Uint8Array(n * n * 2);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const depth = SEA_LEVEL_M - terrain.heightAt(coordM(i), coordM(j));
      out[k * 2] = Math.round((Math.sqrt(distSq[k]!) / SHORE_REACH_M) * 255);
      out[k * 2 + 1] = Math.round(Math.min(1, Math.max(0, depth / SHORE_DEPTH_M)) * 255);
    }
  return out;
}
