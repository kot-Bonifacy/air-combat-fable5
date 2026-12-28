import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  BOULDER_NAMES,
  BUSH_NAMES,
  farShare,
  FOREST_SHADOW_HALF_M,
  type LevelLimits,
  levelSpan,
  PLANT_DETAIL,
  PLANT_NAMES,
  plantIsland,
  tileForest,
  TREE_NAMES,
} from '../packages/client/src/forest-layout';
import { GRAPHICS_QUALITIES, QUALITY_PRESETS } from '../packages/client/src/graphics-quality';
import { RELIEF_HALF_M, RELIEF_NODES, RELIEF_STEP_M } from '../packages/client/src/island-relief';
import { type DrawnTerrain, drawnTerrainHeightM } from '../packages/client/src/wreck-pose';
import { inLandingArea, RUNWAY_HALF_LENGTH_M, worldToAirfield } from '../packages/shared/src/world/airfield';
import { emplacementBasePositions } from '../packages/shared/src/world/emplacement';
import { createTerrain } from '../packages/shared/src/world/terrain';

// Rozmieszczenie lasu z prawdziwą rzeźbą i mapą skał (grafika v3, W10).
const assets = resolve(import.meta.dirname, '../assets');
const unpack = (name: string): Uint8Array => new Uint8Array(inflateSync(readFileSync(resolve(assets, 'textures/terrain', name))));
const cover = unpack('island-cover-v1.bin');
const terrain: DrawnTerrain = { ...createTerrain(), relief: { bytes: unpack('island-height-v1.bin'), stepM: 12 } };
const planted = GRAPHICS_QUALITIES.map((quality) => {
  const { treeCount, plantDetail } = QUALITY_PRESETS[quality];
  return { treeCount, ...plantIsland(terrain, cover, treeCount, PLANT_DETAIL[plantDetail]) };
});
const ultra = planted.at(-1)!;
const everything = [...ultra.trees, ...ultra.bushes, ...ultra.boulders];

it('mapa skał ma ten sam układ co rzeźba i pokazuje skałę oraz piarg', () => {
  expect(cover).toHaveLength(RELIEF_NODES ** 2);
  const share = (test: (byte: number) => boolean): number => cover.filter(test).length / cover.length;
  expect(share((b) => b >> 4 > 10)).toBeGreaterThan(0.02);
  expect(share((b) => (b & 15) > 10)).toBeGreaterThan(0.005);
  expect(cover[0]).toBe(0); // róg to dno morza
});

describe('rozmieszczenie lasu', () => {
  it('sadzi pełną liczbę drzew z presetu, zawsze te same', () => {
    for (const { trees, treeCount } of planted) expect(trees).toHaveLength(treeCount);
    expect(plantIsland(terrain, cover, 5_000).trees).toEqual(planted[0]!.trees);
  });

  it('niższy preset to początek tej samej listy drzew i głazów', () => {
    for (const { trees, boulders } of planted) {
      expect(trees).toEqual(ultra.trees.slice(0, trees.length));
      expect(boulders).toEqual(ultra.boulders.slice(0, boulders.length));
    }
    expect(planted.map((p) => p.bushes.length > 0)).toEqual([false, false, true, true]);
    expect(planted.map((p) => p.boulders.length > 0)).toEqual([false, true, true, true]);
  });

  it('drzewa stoją na rysowanym gruncie, nad plażą, poniżej skał i nie wchodzą na siebie', () => {
    const cells = new Map<string, { x: number; z: number }[]>();
    let closest = Infinity;
    for (const t of ultra.trees) {
      expect(t.y).toBe(drawnTerrainHeightM(terrain, t.x, t.z));
      expect(t.y).toBeGreaterThan(14);
      expect(t.y).toBeLessThan(410);
      expect(t.kind).toBeLessThan(TREE_NAMES.length);
      const [cx, cz] = [Math.floor(t.x / 10), Math.floor(t.z / 10)];
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (const o of cells.get(`${String(cx + i)},${String(cz + j)}`) ?? []) closest = Math.min(closest, Math.hypot(o.x - t.x, o.z - t.z));
      const key = `${String(cx)},${String(cz)}`;
      cells.set(key, [...(cells.get(key) ?? []), t]);
    }
    expect(closest).toBeGreaterThan(4);
  });

  it('drzewa i krzewy omijają skałę, lawę i piarg', () => {
    for (const t of [...ultra.trees, ...ultra.bushes]) {
      const [ix, iz] = [t.x, t.z].map((v) => Math.round((v + RELIEF_HALF_M) / RELIEF_STEP_M)) as [number, number];
      const byte = cover[iz * RELIEF_NODES + ix]!;
      expect(byte >> 4).toBeLessThanOrEqual(4);
      if (terrain.heightAt(t.x, t.z) > 60) expect(byte & 15).toBeLessThanOrEqual(4);
    }
  });

  it('krzewy i głazy nie wiszą nad stokiem', () => {
    for (const t of [...ultra.bushes, ...ultra.boulders]) {
      expect(PLANT_NAMES[t.kind]).toMatch(/^(bush|boulder)_/);
      expect(t.y).toBeLessThanOrEqual(drawnTerrainHeightM(terrain, t.x, t.z));
      expect(t.y).toBeGreaterThan(drawnTerrainHeightM(terrain, t.x, t.z) - 5);
    }
    const kinds = new Set(ultra.boulders.concat(ultra.bushes).map((t) => t.kind));
    expect(kinds.size).toBe(BUSH_NAMES.length + BOULDER_NAMES.length);
  });

  it('lotnisko, podejście do niego, port i stanowiska AA zostają wolne', () => {
    const { placed } = JSON.parse(readFileSync(resolve(assets, 'models/ground/ground.json'), 'utf8')) as { placed: { x: number; z: number }[] };
    const guns = emplacementBasePositions(terrain);
    for (const t of everything) {
      expect(inLandingArea(t.x, t.z)).toBe(false);
      const { along, across } = worldToAirfield(t.x, t.z);
      if (Math.abs(along) < RUNWAY_HALF_LENGTH_M + 2_000) expect(Math.abs(across)).toBeGreaterThan(75);
      for (const g of guns) expect(Math.hypot(t.x - g.x, t.z - g.z)).toBeGreaterThan(12);
      expect(Math.max(Math.abs(t.x), Math.abs(t.z))).toBeLessThan(FOREST_SHADOW_HALF_M - 100); // z cieniem w mapie
    }
    let nearest = Infinity;
    for (const p of placed) for (const t of everything) nearest = Math.min(nearest, (t.x - p.x) ** 2 + (t.z - p.z) ** 2);
    expect(Math.sqrt(nearest)).toBeGreaterThan(8);
  });
});

it('każda roślina należy do jednego kafla i mieści się w jego sferze', () => {
  const trees = [...ultra.trees];
  const tiles = tileForest(trees, 40);
  expect(tiles[0]?.start).toBe(0);
  expect(tiles.at(-1)?.end).toBe(trees.length);
  tiles.forEach((tile, i) => {
    if (i > 0) expect(tile.start).toBe(tiles[i - 1]?.end);
    for (const t of trees.slice(tile.start, tile.end))
      expect(Math.hypot(t.x - tile.x, t.y - tile.y, t.z - tile.z) + 40).toBeLessThanOrEqual(tile.radius + 1e-6);
  });
});

describe('poziomy szczegółów', () => {
  /** Jaką część rośliny z tej odległości rysuje każdy poziom; ostatni to obrazek. */
  const shares = (limits: LevelLimits, d: number): number[] => {
    const outer = [...limits.map((limit) => farShare(d, limit)), 0];
    return outer.map((share, i) => (i === 0 ? 1 : outer[i - 1]!) - share);
  };

  it('w każdej odległości poziomy razem rysują całe drzewo, bez dziur i bez podwójnych pikseli', () => {
    for (const { trees, small } of PLANT_DETAIL)
      for (const limits of [trees, small])
        for (let d = 1; d < 1500; d += 1.7) {
          const s = shares(limits, d);
          for (const v of s) expect(v).toBeGreaterThanOrEqual(0);
          expect(s.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
        }
  });

  it('przejście jest płynne: na metr lotu zmienia się najwyżej kilkanaście procent pikseli', () => {
    for (const { trees } of PLANT_DETAIL)
      for (let d = 10; d < 1500; d++)
        shares(trees, d).forEach((v, i) => expect(Math.abs(v - shares(trees, d + 1)[i]!)).toBeLessThan(0.18));
  });

  it('dobór na zapas obejmuje każdy poziom widoczny po przesunięciu kamery', () => {
    const margin = 8;
    for (const { trees } of PLANT_DETAIL)
      for (let d = 1; d < 1500; d += 3)
        for (const level of [0, 1, 2] as const) {
          const span = levelSpan(trees, level, margin);
          const chosen = span !== null && d > span[0] && d < span[1];
          for (const moved of [-margin, 0, margin]) if (shares(trees, d + moved)[level]! > 0) expect(chosen, `${String(level)} z ${String(d)} m`).toBe(true);
        }
  });
});
