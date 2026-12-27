import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { islandLightKey } from '../packages/client/src/island-light';
import {
  RELIEF_FLAT_BELOW_M,
  RELIEF_HALF_M,
  RELIEF_MAX_M,
  RELIEF_MIN_M,
  RELIEF_NODES,
  RELIEF_STEP_M,
  reliefFromByte,
} from '../packages/client/src/island-relief';
import { drawnTerrainHeightM } from '../packages/client/src/wreck-pose';
import { airfieldToWorld } from '../packages/shared/src/world/airfield';
import { emplacementBasePositions } from '../packages/shared/src/world/emplacement';
import { createTerrain } from '../packages/shared/src/world/terrain';

// Kontrakt plików z tools/blender/island_relief.py i ground_textures.py (grafika v3, W4).
const assets = resolve(import.meta.dirname, '../assets');
const terrainDir = resolve(assets, 'textures/terrain');
const groundDir = resolve(assets, 'textures/ground');
const terrain = createTerrain();
const bytes = inflateSync(readFileSync(resolve(terrainDir, 'island-height-v1.bin')));
const offsetAt = (ix: number, iz: number): number => reliefFromByte(bytes[iz * RELIEF_NODES + ix]!);

/** Różnica wysokości na siatce o danym kroku, w trójkątach dzielonych jak w grze. */
function drawnOffset(stepM: number, x: number, z: number): number {
  const k = stepM / RELIEF_STEP_M;
  const [gx, gz] = [(x + RELIEF_HALF_M) / stepM, (z + RELIEF_HALF_M) / stepM];
  const [ix, iz] = [Math.floor(gx), Math.floor(gz)];
  const [fx, fz] = [gx - ix, gz - iz];
  const at = (a: number, b: number): number => offsetAt((ix + a) * k, (iz + b) * k);
  if (fx + fz <= 1) return at(0, 0) + fx * (at(1, 0) - at(0, 0)) + fz * (at(0, 1) - at(0, 0));
  return at(1, 1) + (1 - fx) * (at(0, 1) - at(1, 1)) + (1 - fz) * (at(1, 0) - at(1, 1));
}

/** Szerokość i wysokość z nagłówka AVIF (pole `ispe`). */
function avifSize(file: string): [number, number] {
  const head = readFileSync(file).subarray(0, 4096);
  const at = head.indexOf('ispe');
  expect(at, file).toBeGreaterThan(0);
  return [head.readUInt32BE(at + 8), head.readUInt32BE(at + 12)];
}

const placedIn = (file: string): { kind: string; x: number; z: number; half?: [number, number] }[] =>
  (JSON.parse(readFileSync(resolve(assets, 'models/ground', file), 'utf8')) as { placed: never[] }).placed;

describe('rzeźba wyspy', () => {
  it('powstała z bieżącego terenu i słońca', () => {
    const { key } = JSON.parse(readFileSync(resolve(terrainDir, 'island-relief.json'), 'utf8')) as { key: string };
    expect(islandLightKey(terrain), 'teren albo słońce się zmieniły — uruchom tools/blender/island_relief.py').toBe(key);
  });

  it('odchyla rysowany grunt od trójkątów 48 m i od kolizji najwyżej o −2 do +6 m', () => {
    expect(bytes).toHaveLength(RELIEF_NODES ** 2);
    const seen = { low: 0, high: 0, solidLow: 0, solidHigh: 0 };
    for (let iz = 0; iz < RELIEF_NODES; iz++)
      for (let ix = 0; ix < RELIEF_NODES; ix++) {
        const offset = offsetAt(ix, iz);
        const [x, z] = [ix * RELIEF_STEP_M - RELIEF_HALF_M, iz * RELIEF_STEP_M - RELIEF_HALF_M];
        seen.low = Math.min(seen.low, offset);
        seen.high = Math.max(seen.high, offset);
        if (offset === 0) continue;
        const [drawn, solid] = [drawnTerrainHeightM(terrain, x, z), terrain.heightAt(x, z)];
        // w kilkudziesięciu miejscach same trójkąty odbiegają od kolizji o ponad 8 m; tam różnica dochodzi do granicy
        if (Math.abs(solid - drawn) > RELIEF_MAX_M - RELIEF_MIN_M) {
          expect(offset).toBeCloseTo(solid > drawn ? RELIEF_MAX_M : RELIEF_MIN_M, 1);
          continue;
        }
        const above = drawn + offset - solid;
        seen.solidLow = Math.min(seen.solidLow, above);
        seen.solidHigh = Math.max(seen.solidHigh, above);
      }
    expect(seen.low).toBeGreaterThanOrEqual(RELIEF_MIN_M);
    expect(seen.high).toBeLessThanOrEqual(RELIEF_MAX_M);
    expect(seen.solidLow).toBeGreaterThanOrEqual(RELIEF_MIN_M - 0.04);
    expect(seen.solidHigh).toBeLessThanOrEqual(RELIEF_MAX_M + 0.04);
    // rzeźba naprawdę jest: oba końce zakresu są używane
    expect(seen.low).toBeLessThan(-1.5);
    expect(seen.high).toBeGreaterThan(5);
  });

  it('poniżej 15 m n.p.m. zostawia grunt i linię brzegu bez zmian', () => {
    let checked = 0;
    for (let x = -RELIEF_HALF_M; x < RELIEF_HALF_M; x += 8)
      for (let z = -RELIEF_HALF_M; z < RELIEF_HALF_M; z += 8) {
        if (drawnTerrainHeightM(terrain, x, z) >= RELIEF_FLAT_BELOW_M) continue;
        checked++;
        for (const step of [12, 24, 48]) if (drawnOffset(step, x, z) !== 0) expect.fail(`(${String(x)}, ${String(z)}), siatka ${String(step)} m`);
      }
    expect(checked).toBeGreaterThan(100_000);
  });

  it('nie rusza gruntu pod obiektami, lądowiskiem, stanowiskami AA i menu', () => {
    const points: [string, number, number][] = [];
    for (const p of [...placedIn('ground.json'), ...placedIn('apron.json')]) {
      const reach = Math.hypot(...(p.half ?? [4, 4]));
      for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) points.push([p.kind, p.x + a * reach, p.z + b * reach]);
    }
    expect(points.length).toBeGreaterThan(900);
    for (let along = -900; along <= 1200; along += 10)
      for (let across = -60; across <= 60; across += 10) {
        const p = airfieldToWorld(along, across);
        points.push(['lądowisko', p.x, p.z]);
      }
    for (const p of emplacementBasePositions(terrain))
      for (let a = -8; a <= 8; a += 2) for (let b = -8; b <= 8; b += 2) points.push(['stanowisko AA', p.x + a, p.z + b]);
    for (const [what, x, z] of points)
      for (const step of [12, 24, 48]) expect(drawnOffset(step, x, z), `${what} (${String(x)}, ${String(z)}), siatka ${String(step)} m`).toBe(0);
  });

  it.each([
    ['island-normal-2k-v1', 2048, 0.7],
    ['island-normal-4k-v1', 4096, 2.6],
    ['island-normal-8k-v1', 8192, 9],
    ['island-masks-v1', 2048, 0.4],
    ['island-light-v2', 2048, 0.5],
  ])('%s: %i px, najwyżej %f MB', (name, px, limitMb) => {
    const file = resolve(terrainDir, `${name}.avif`);
    expect(avifSize(file)).toEqual([px, px]);
    expect(statSync(file).size).toBeLessThan(limitMb * 1e6);
  });
});

describe('tekstury gruntu z bliska', () => {
  const materials = JSON.parse(readFileSync(resolve(groundDir, 'ground.json'), 'utf8')) as Record<
    string,
    { tileM: number; color: number[] }
  >;
  it('osiem materiałów w jednakowych rozmiarach, żeby zmieściły się w jednej tablicy tekstur', () => {
    expect(Object.keys(materials).sort()).toEqual(['basalt', 'cinder', 'earth', 'grass', 'sand', 'scree', 'snow', 'wetsand']);
    for (const name of Object.keys(materials))
      for (const [part, px] of [['color-1k', 1024], ['color-2k', 2048], ['color-4k', 4096], ['detail-2k', 2048], ['detail-4k', 4096]] as const)
        expect(avifSize(resolve(groundDir, `${name}-${part}-v1.avif`)), `${name} ${part}`).toEqual([px, px]);
  });

  it.each([
    ['niska', ['color-1k'], '2k', 3],
    ['średnia', ['color-2k'], '4k', 8],
    ['wysoka', ['color-2k', 'detail-2k'], '4k', 16],
    ['ultra', ['color-4k', 'detail-4k'], '8k', 50],
  ])('pobieranie na poziomie „%s” mieści się w §4', (_, parts, normal, limitMb) => {
    const shared = ['island-height-v1.bin', 'island-masks-v1.avif', 'island-light-v2.avif', `island-normal-${normal}-v1.avif`];
    const files = [
      ...shared.map((f) => resolve(terrainDir, f)),
      ...Object.keys(materials).flatMap((m) => parts.map((p) => resolve(groundDir, `${m}-${p}-v1.avif`))),
    ];
    expect(files.reduce((sum, f) => sum + statSync(f).size / 1e6, 0)).toBeLessThan(limitMb);
  });
});
