import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { islandLightKey } from '../packages/client/src/island-light';
import { drawnTerrainHeightM } from '../packages/client/src/wreck-pose';
import { EMPLACEMENT_MUZZLE_HEIGHT_M } from '../packages/shared/src/constants';
import { emplacementBasePositions } from '../packages/shared/src/world/emplacement';
import { createTerrain } from '../packages/shared/src/world/terrain';

// Kontrakt plików z tools/blender/ground.py i aa_gun.py (grafika v2, G6): budżety i oparcie obiektów o grunt.
interface GlbJson {
  nodes: { name: string; mesh?: number; translation?: [number, number, number] }[];
  meshes: { primitives: { indices: number; attributes: Record<string, number> }[] }[];
  accessors: { count: number; min?: number[]; max?: number[] }[];
}
interface Placed {
  kind: string;
  /** ground = leży na gruncie, skirt = podmurówka w stoku, rock = skała. */
  on: 'ground' | 'skirt' | 'rock';
  x: number;
  y: number;
  z: number;
  axis?: [number, number];
  half?: [number, number];
  top?: number;
}

const dir = resolve(import.meta.dirname, '../assets/models/ground');
const readGlb = (file: string): GlbJson => {
  const bytes = readFileSync(resolve(dir, file));
  return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8')) as GlbJson;
};
const trianglesOf = (glb: GlbJson, name: string): number => {
  const node = glb.nodes.find((n) => n.name === name);
  expect(node, name).toBeDefined();
  const prims = glb.meshes[node!.mesh!]!.primitives;
  expect(prims, `${name}: jeden draw call`).toHaveLength(1);
  return glb.accessors[prims[0]!.indices]!.count / 3;
};

const terrain = createTerrain();
const { key, skirtM, placed } = JSON.parse(readFileSync(resolve(dir, 'ground.json'), 'utf8')) as {
  key: string;
  skirtM: number;
  placed: Placed[];
};

describe('obiekty na wyspie', () => {
  it('ustawione na bieżącym terenie', () => {
    expect(key, 'teren się zmienił — uruchom tools/blender/ground.py').toBe(islandLightKey(terrain));
  });

  it('mieszczą się w budżecie §6 G6', () => {
    const glb = readGlb('ground-v1.glb');
    const names = glb.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name);
    for (const site of ['airfield', 'harbor', 'lighthouse']) {
      expect(names).toContain(site);
      expect(names).toContain(`${site}_decal`);
    }
    expect(names.length).toBeLessThanOrEqual(15);
    expect(names.reduce((sum, n) => sum + trianglesOf(glb, n), 0)).toBeLessThanOrEqual(40_000);
    expect(statSync(resolve(dir, 'ground-v1.glb')).size).toBeLessThan(2_500_000);
  });

  it('żaden nie wisi ani nie tonie w terenie', () => {
    expect(placed.length).toBeGreaterThan(100);
    for (const p of placed) {
      const label = `${p.kind} (${String(p.x)}, ${String(p.z)})`;
      const centre = drawnTerrainHeightM(terrain, p.x, p.z);
      if (p.on === 'rock') {
        expect(p.y, `${label} wisi`).toBeLessThan(Math.max(centre, 0));
        expect(p.top, `${label} utonęła`).toBeGreaterThan(Math.max(centre, 0) + 0.3);
        continue;
      }
      const [ax, az] = p.axis!;
      const [w, d] = p.half!;
      const ground = [-1, 0, 1].flatMap((i) =>
        [-1, 0, 1].map((j) =>
          drawnTerrainHeightM(terrain, p.x + i * w * ax - j * d * az, p.z + i * w * az + j * d * ax),
        ),
      );
      const [low, high] = [Math.min(...ground), Math.max(...ground)];
      if (p.on === 'skirt') {
        expect(p.y - skirtM, `${label}: podmurówka wisi`).toBeLessThan(low);
        expect(p.y, `${label}: grunt sięga okien`).toBeGreaterThan(high - 1);
      } else {
        expect(p.y, `${label} wisi`).toBeLessThan(low + 0.05);
        expect(high - p.y, `${label} tonie`).toBeLessThan(0.6);
      }
    }
  });

  it('leżą z dala od stanowisk AA (przelatuje się przez nie bez kolizji)', () => {
    const guns = emplacementBasePositions(terrain);
    for (const p of placed)
      for (const g of guns)
        expect(Math.hypot(p.x - g.x, p.z - g.z), `${p.kind} (${String(p.x)}, ${String(p.z)})`).toBeGreaterThan(800);
  });
});

describe('stanowisko AA', () => {
  const glb = readGlb('aa-gun-v1.glb');
  const parts = ['aa_base', 'aa_yaw', 'aa_guns'];

  it.each([
    [0, 6_000],
    [1, 800],
  ])('LOD%i w budżecie §4, także zniszczone', (lod, limit) => {
    const total = parts.reduce((sum, n) => sum + trianglesOf(glb, `${n}_lod${String(lod)}`), 0);
    expect(total).toBeLessThanOrEqual(limit);
    expect(trianglesOf(glb, `aa_wreck_lod${String(lod)}`)).toBeLessThanOrEqual(limit);
  });

  it('plik do 0,7 MB, oś luf na wysokości, z której strzela serwer', () => {
    expect(statSync(resolve(dir, 'aa-gun-v1.glb')).size).toBeLessThan(700_000);
    const guns = glb.nodes.find((n) => n.name === 'aa_guns_lod0')!;
    expect(guns.translation?.[1]).toBeCloseTo(EMPLACEMENT_MUZZLE_HEIGHT_M, 5);
    // lufy wystają w +Z
    const box = glb.accessors[glb.meshes[guns.mesh!]!.primitives[0]!.attributes['POSITION']!]!;
    expect(box.max![2]!).toBeGreaterThan(1.2);
    expect(box.min![2]!).toBeGreaterThan(-0.7);
  });
});
