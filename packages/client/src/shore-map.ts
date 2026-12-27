import { DataTexture, LinearFilter, RGFormat } from 'three';
import { SEA_LEVEL_M, type Terrain } from '@air-combat/shared';
import { ISLAND_LIGHT_HALF_M } from './island-light';
import { drawnTerrainHeightM } from './wreck-pose';

// Mapa brzegu dla shadera wody (docs/grafika-v2-blender.md, etap G4): odległość od linii brzegu i głębokość.
// Liczona przy starcie z tej samej heightmapy, z której powstaje wyspa, więc nie może się z nią rozjechać. Po wczytaniu listy
// skał dochodzą ich obrysy (W6), żeby fale rozbijały się także o nie.

export const SHORE_MAP_PX = 1024;
/** Mapa obejmuje kwadrat ±N m, jak światło wyspy. */
export const SHORE_MAP_HALF_M = ISLAND_LIGHT_HALF_M;
/** Zasięg kanału odległości (w obie strony od linii brzegu) i kanału głębokości [m]. */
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

/** Linia brzegu na RYSOWANYCH trójkątach siatki (podział komórki jak w `island-mesh.ts`). */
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

/** Skała stojąca w wodzie: środek i promień [m]. */
export interface ShoreRock {
  x: number;
  z: number;
  r: number;
}

/**
 * Piksele RG: odległość od brzegu (−SHORE_REACH_M na lądzie .. SHORE_REACH_M na morzu, środek skali = linia brzegu)
 * i głębokość (0..SHORE_DEPTH_M). Wiersz 0 = najmniejsze z.
 */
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
      const side = drawnTerrainHeightM(terrain, coordM(i), coordM(j)) > SEA_LEVEL_M ? -1 : 1;
      out[k * 2] = distanceByte(side * Math.sqrt(distSq[k]!));
      out[k * 2 + 1] = Math.round(Math.min(1, Math.max(0, depth / SHORE_DEPTH_M)) * 255);
    }
  return out;
}

const distanceByte = (m: number): number => Math.round((0.5 + (0.5 * m) / SHORE_REACH_M) * 255);

/** Dopisuje do mapy skały: od nich też liczy się odległość od brzegu, więc mają wokół siebie pianę i spokojniejszą wodę. */
export function addShoreRocks(map: Uint8Array, rocks: readonly ShoreRock[]): void {
  const pxM = (2 * SHORE_MAP_HALF_M) / SHORE_MAP_PX;
  const pixel = (m: number): number => Math.min(SHORE_MAP_PX - 1, Math.max(0, Math.round((m + SHORE_MAP_HALF_M) / pxM - 0.5)));
  for (const { x, z, r } of rocks) {
    const reach = r + SHORE_REACH_M;
    for (let j = pixel(z - reach); j <= pixel(z + reach); j++)
      for (let i = pixel(x - reach); i <= pixel(x + reach); i++) {
        const away = Math.hypot((i + 0.5) * pxM - SHORE_MAP_HALF_M - x, (j + 0.5) * pxM - SHORE_MAP_HALF_M - z) - r;
        const k = (j * SHORE_MAP_PX + i) * 2;
        map[k] = Math.min(map[k]!, distanceByte(Math.min(away, SHORE_REACH_M)));
      }
  }
}

/** Skały wystające z wody, z listy, którą zapisuje tools/blender/ground.py. */
export async function loadSeaRocks(): Promise<ShoreRock[]> {
  const response = await fetch('/models/ground/ground.json');
  if (!response.ok) throw new Error(`lista skał: HTTP ${String(response.status)}`);
  const { placed } = (await response.json()) as { placed: (ShoreRock & { kind: string; top: number; y: number })[] };
  return placed.filter((p) => p.kind === 'rock' && p.y < 0 && p.top > 0);
}

export interface ShoreMap {
  readonly texture: DataTexture;
  /** Skały w wodzie: fale rozbijają się o nie jak o brzeg. */
  addRocks(rocks: readonly ShoreRock[]): void;
}

export function createShoreMap(terrain: Terrain): ShoreMap {
  const map = paintShoreMap(terrain);
  const texture = new DataTexture(map, SHORE_MAP_PX, SHORE_MAP_PX, RGFormat);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return {
    texture,
    addRocks(rocks) {
      addShoreRocks(map, rocks);
      texture.needsUpdate = true;
    },
  };
}
