import { describe, expect, it } from 'vitest';
import { drawnTerrainHeightM } from './wreck-pose';
import { createTerrain } from '@air-combat/shared';
import {
  FOREST_SHADOW_HALF_M,
  FOREST_SHADOW_PX,
  paintForestShadow,
  plantForest,
  tileForest,
  TREE_LOD_DISTANCES_M,
  TREE_NAMES,
  treeLod,
} from './forest-layout';
import { QUALITY_PRESETS } from './graphics-quality';

const terrain = createTerrain();
const high = plantForest(terrain, QUALITY_PRESETS.high.treeCount);

describe('rozmieszczenie lasu', () => {
  it('sadzi pełną liczbę drzew z presetu, zawsze te same', () => {
    expect(high).toHaveLength(QUALITY_PRESETS.high.treeCount);
    expect(plantForest(terrain, high.length)).toEqual(high);
  });

  it('niższy preset to początek tej samej listy', () => {
    for (const quality of ['low', 'medium'] as const) {
      const count = QUALITY_PRESETS[quality].treeCount;
      expect(plantForest(terrain, count)).toEqual(high.slice(0, count));
    }
  });

  it('drzewa stoją na gruncie, nad plażą i poniżej skał', () => {
    for (const t of high) {
      expect(t.y).toBe(drawnTerrainHeightM(terrain, t.x, t.z));
      expect(t.y).toBeGreaterThan(15);
      expect(t.y).toBeLessThan(400);
      expect(TREE_NAMES[t.kind]).toBeDefined();
    }
  });
});

describe('kafle', () => {
  const trees = [...high];
  const tiles = tileForest(trees, 40);

  it('każde drzewo należy do jednego kafla i mieści się w jego sferze', () => {
    expect(tiles[0]?.start).toBe(0);
    expect(tiles.at(-1)?.end).toBe(trees.length);
    tiles.forEach((tile, i) => {
      if (i > 0) expect(tile.start).toBe(tiles[i - 1]?.end);
      for (const t of trees.slice(tile.start, tile.end))
        expect(Math.hypot(t.x - tile.x, t.y - tile.y, t.z - tile.z) + 40).toBeLessThanOrEqual(
          tile.radius + 1e-6,
        );
    });
  });
});

describe('poziomy szczegółów', () => {
  const [near, far] = TREE_LOD_DISTANCES_M;

  it('dobiera poziom do odległości, także po skoku kamery', () => {
    for (const current of [0, 1, 2]) {
      expect(treeLod(near * 0.5, current)).toBe(0);
      expect(treeLod((near + far) / 2, current)).toBe(1);
      expect(treeLod(far * 2, current)).toBe(2);
    }
  });

  it('na progu trzyma obecny poziom', () => {
    expect([treeLod(near, 0), treeLod(near, 1)]).toEqual([0, 1]);
    expect([treeLod(far, 1), treeLod(far, 2)]).toEqual([1, 2]);
  });
});

it('cień drzewa pada w stronę przeciwną do słońca', () => {
  const out = new Uint8Array(FOREST_SHADOW_PX ** 2);
  const tree = { ...high[0]!, x: 0, z: 0, scale: 1 };
  paintForestShadow([tree], 1, 0, out);
  const at = (x: number): number => {
    const i = Math.floor(
      ((x + FOREST_SHADOW_HALF_M) / (2 * FOREST_SHADOW_HALF_M)) * FOREST_SHADOW_PX,
    );
    return out[(FOREST_SHADOW_PX / 2) * FOREST_SHADOW_PX + i] ?? 0;
  };
  expect(at(0)).toBeGreaterThan(50);
  expect(at(-20)).toBeGreaterThan(50);
  expect(at(20)).toBe(0);
});
