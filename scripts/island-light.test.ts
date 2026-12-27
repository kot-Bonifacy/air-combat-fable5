import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ISLAND_LIGHT_URL, islandLightKey, SUN_DIR, sunVisibility } from '../packages/client/src/island-light';
import { createTerrain } from '../packages/shared/src/world/terrain';

const assets = resolve(import.meta.dirname, '../assets');
const terrain = createTerrain();

describe('światło wyspy', () => {
  it('wypiek pasuje do bieżącego terenu i słońca', () => {
    const { key } = JSON.parse(readFileSync(resolve(assets, 'textures/terrain/island-light.json'), 'utf8')) as {
      key: string;
    };
    expect(
      islandLightKey(terrain),
      'teren albo słońce się zmieniły — światło v1 już nie powstaje, zastępuje je island-light-v2 z tools/blender/island_relief.py',
    ).toBe(key);
    expect(statSync(`${assets}${ISLAND_LIGHT_URL}`).size).toBeLessThan(700_000);
  });

  it('skrót zmienia się po ruszeniu terenu albo słońca', () => {
    const key = islandLightKey(terrain);
    const moved = { ...terrain, nodeHeightM: (x: number, z: number) => terrain.nodeHeightM(x, z) + (x === 125 && z === 125 ? 1 : 0) };
    expect(islandLightKey(moved)).not.toBe(key);
    expect(islandLightKey(terrain, SUN_DIR.clone().add(new Vector3(0.01, 0, 0)).normalize())).not.toBe(key);
  });

  it('cień góry leży po stronie przeciwnej do słońca', () => {
    const lit = (side: 1 | -1): number => {
      let [sum, n] = [0, 0];
      for (let r = 300; r <= 1500; r += 100)
        for (let a = -0.5; a <= 0.5; a += 0.1) {
          const angle = Math.atan2(SUN_DIR.z, SUN_DIR.x) + a + (side < 0 ? Math.PI : 0);
          const [x, z] = [Math.cos(angle) * r, Math.sin(angle) * r];
          sum += sunVisibility(terrain, x, terrain.heightAt(x, z) + 8, z);
          n++;
        }
      return sum / n;
    };
    expect(lit(1)).toBeGreaterThan(0.95);
    expect(lit(-1)).toBeLessThan(0.6);
    expect(sunVisibility(terrain, 0, 2000, 0)).toBe(1);
  });
});
