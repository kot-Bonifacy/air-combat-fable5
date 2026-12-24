import { describe, expect, it } from 'vitest';
import { createTerrain } from '@air-combat/shared';
import {
  paintShoreMap,
  SHORE_DEPTH_M,
  SHORE_MAP_HALF_M,
  SHORE_MAP_PX,
  SHORE_REACH_M,
  shoreline,
} from './shore-map';
import { drawnTerrainHeightM } from './wreck-pose';

const terrain = createTerrain();

describe('mapa brzegu', () => {
  const segments = shoreline(terrain);
  const map = paintShoreMap(terrain);
  const read = (x: number, z: number): { distM: number; depthM: number } => {
    const px = (m: number): number =>
      Math.floor(((m + SHORE_MAP_HALF_M) / (2 * SHORE_MAP_HALF_M)) * SHORE_MAP_PX);
    const k = (px(z) * SHORE_MAP_PX + px(x)) * 2;
    return { distM: (map[k]! / 255) * SHORE_REACH_M, depthM: (map[k + 1]! / 255) * SHORE_DEPTH_M };
  };

  it('linia brzegu leży na poziomie morza rysowanego terenu, w całości na mapie', () => {
    expect(segments.length).toBeGreaterThan(400);
    for (const [x1, z1, x2, z2] of segments) {
      const [x, z] = [(x1 + x2) / 2, (z1 + z2) / 2];
      expect(Math.abs(drawnTerrainHeightM(terrain, x, z))).toBeLessThan(0.01);
      expect(Math.max(Math.abs(x), Math.abs(z))).toBeLessThan(SHORE_MAP_HALF_M - SHORE_REACH_M);
    }
  });

  it('odległość maleje do zera na brzegu, a na pełnym morzu i na szczycie jest największa', () => {
    // piksel ma 8,4 m, więc środek najbliższego leży najwyżej 6 m od linii
    for (const [x1, z1, x2, z2] of segments)
      expect(read((x1 + x2) / 2, (z1 + z2) / 2).distM).toBeLessThan(6.5);
    expect(read(0, 0)).toEqual({ distM: SHORE_REACH_M, depthM: 0 });
    expect(read(-4200, -4200)).toEqual({ distM: SHORE_REACH_M, depthM: SHORE_DEPTH_M });
  });
});
