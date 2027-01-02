import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { islandLightKey } from '../packages/client/src/island-light';
import { drawnTerrainHeightM } from '../packages/client/src/wreck-pose';
import { EMPLACEMENT_MUZZLE_HEIGHT_M } from '../packages/shared/src/constants';
import {
  airfieldToWorld,
  inLandingArea,
  inServiceArea,
  worldToAirfield,
} from '../packages/shared/src/world/airfield';
import { emplacementBasePositions } from '../packages/shared/src/world/emplacement';
import { createGameMap } from '../packages/shared/src/world/game-map';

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

const map = createGameMap();
const { runwayHalfLengthM: RUNWAY_HALF_LENGTH_M, runwayHalfWidthM: RUNWAY_HALF_WIDTH_M } = map.airfield;
const { key, skirtM, placed } = JSON.parse(readFileSync(resolve(dir, 'ground.json'), 'utf8')) as {
  key: string;
  skirtM: number;
  placed: Placed[];
};

describe('obiekty na wyspie', () => {
  it('ustawione na bieżącym terenie', () => {
    expect(key, 'teren się zmienił — uruchom tools/blender/ground.py').toBe(islandLightKey(map));
  });

  it('mieszczą się w budżecie W6', () => {
    const glb = readGlb('ground-v3.glb');
    const names = glb.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name);
    for (const site of ['airfield', 'harbor', 'lighthouse']) {
      expect(names).toContain(site);
      expect(names).toContain(`${site}_decal`);
    }
    expect(names.length).toBeLessThanOrEqual(18);
    expect(names.reduce((sum, n) => sum + trianglesOf(glb, n), 0)).toBeLessThanOrEqual(70_000);
    expect(statSync(resolve(dir, 'ground-v3.glb')).size).toBeLessThan(2_500_000);
  });

  it('żaden nie wisi ani nie tonie w terenie', () => {
    expect(placed.length).toBeGreaterThan(100);
    for (const p of placed) {
      const label = `${p.kind} (${String(p.x)}, ${String(p.z)})`;
      const centre = drawnTerrainHeightM(map, p.x, p.z);
      if (p.on === 'rock') {
        expect(p.y, `${label} wisi`).toBeLessThan(Math.max(centre, 0));
        expect(p.top, `${label} utonęła`).toBeGreaterThan(Math.max(centre, 0) + 0.3);
        continue;
      }
      const [ax, az] = p.axis!;
      const [w, d] = p.half!;
      const ground = [-1, 0, 1].flatMap((i) =>
        [-1, 0, 1].map((j) =>
          drawnTerrainHeightM(map, p.x + i * w * ax - j * d * az, p.z + i * w * az + j * d * ax),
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
    const guns = emplacementBasePositions(map);
    for (const p of placed)
      for (const g of guns)
        expect(Math.hypot(p.x - g.x, p.z - g.z), `${p.kind} (${String(p.x)}, ${String(p.z)})`).toBeGreaterThan(800);
  });
});

describe('lotnisko w fizyce (shared/world/island.ts)', () => {
  it('pas leży tam, gdzie narysowany: znaczniki stoją wzdłuż obu krawędzi', () => {
    const markers = placed.filter((p) => p.kind === 'marker').map((p) => worldToAirfield(map, p.x, p.z));
    expect(markers.length).toBeGreaterThan(30);
    for (const m of markers) expect(Math.abs(m.across)).toBeCloseTo(RUNWAY_HALF_WIDTH_M + 3, 1);
    // skrajne znaczniki stoją 20 m od końców pasa
    expect(Math.max(...markers.map((m) => m.along))).toBeCloseTo(RUNWAY_HALF_LENGTH_M - 20, 1);
    expect(Math.min(...markers.map((m) => m.along))).toBeCloseTo(20 - RUNWAY_HALF_LENGTH_M, 1);
  });

  it('hangary i namioty stoją od strony lądu, poza obszarem lądowania', () => {
    const buildings = placed.filter((p) => ['hangar', 'tent', 'hut'].includes(p.kind));
    expect(buildings.length).toBeGreaterThan(5);
    for (const p of buildings) expect(inLandingArea(map, p.x, p.z), `${p.kind} (${String(p.x)}, ${String(p.z)})`).toBe(false);
  });

  it('cały obszar lądowania jest płaski, nad wodą i zgodny z rysowanym terenem', () => {
    for (let along = -900; along <= 1200; along += 15)
      for (let across = -60; across <= 60; across += 10) {
        const { x, z } = airfieldToWorld(map, along, across);
        const label = `${String(along)}, ${String(across)}`;
        const h = map.heightAt(x, z);
        expect(h, label).toBeGreaterThan(8);
        expect(Math.abs(h - drawnTerrainHeightM(map, x, z)), label).toBeLessThan(0.07);
        const ahead = airfieldToWorld(map, along + 10, across);
        expect(Math.abs(map.heightAt(ahead.x, ahead.z) - h) / 10, label).toBeLessThan(0.015);
      }
  });

  it('granice obszarów', () => {
    const at = (along: number, across: number) => {
      const { x, z } = airfieldToWorld(map, along, across);
      return [inLandingArea(map, x, z), inServiceArea(map, x, z)];
    };
    expect(at(0, 0)).toEqual([true, true]);
    expect(at(-599, -59)).toEqual([true, true]);
    expect(at(0, 40)).toEqual([true, false]); // plaża
    expect(at(900, 0)).toEqual([true, false]);
    expect(at(0, -65)).toEqual([false, false]); // zabudowa
    expect(at(-905, 0)).toEqual([false, false]);
    expect(at(1205, 0)).toEqual([false, false]);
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
