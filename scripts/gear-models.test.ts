import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { type Matrix4, type Mesh, Raycaster, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { PLANE_LOOKS } from '../packages/client/src/planes';
import { PLANE_TYPES, planeConfigOf } from '../packages/shared/src/planes/plane-type';
import { readGlb, root, verticesOf as vertices } from './read-glb';

// Kontrakt plików z tools/blender/gear.py (docs/menu-v2.md, M1–M3): węzły, budżet, a po przyłożeniu `stance` samolot
// stoi na trzech punktach.

const PLANES = [
  {
    type: 'spitfire',
    /** Środek namalowanego koła na klapie (|x|, z) i jego promień [m]. */
    painted: { x: 1.62, z: 1.66, r: 0.29 },
    tailZ: -3, // za tym z najniżej jest kółko ogonowe
    tailInGear: false, // kółko ogonowe jest w modelu z gry
  },
  {
    type: 'bf109',
    painted: { x: 1.526, z: 1.796, r: 0.312 },
    tailZ: -3,
    tailInGear: true,
  },
  {
    type: 'zero',
    // w grze nie ma tu namalowanego koła, tylko obrys klapy: okrągła część wnęki
    painted: { x: 0.6, z: 2.43, r: 0.3 },
    tailZ: -4.1, // przed tym jest hak
    tailInGear: true,
  },
] as const;

it('sprawdza wszystkie samoloty z gry', () => {
  expect(PLANES.map((p) => p.type)).toEqual([...PLANE_TYPES]);
});

describe.each(PLANES)('$type-gear-v1.glb', (plane) => {
  const dir = resolve(root, 'assets/models', plane.type);
  const file = resolve(dir, `${plane.type}-gear-v1.glb`);
  const kit = readGlb(file);
  let gear: Mesh, wells: Mesh, body: Mesh;
  let stance: Matrix4;

  beforeAll(() => {
    gear = kit.mesh('gear');
    wells = kit.mesh('wells');
    body = readGlb(`${root}/assets${PLANE_LOOKS[plane.type].url}`).mesh('airframe_lod0');
    stance = kit.matrix('stance');
  });

  const lowest = (vs: Vector3[]) => Math.min(...vs.map((v) => v.clone().applyMatrix4(stance).y));
  const firstHit = (from: Vector3, up: 1 | -1, m: Mesh) =>
    new Raycaster(from, new Vector3(0, up, 0)).intersectObject(m)[0]?.point.y ?? NaN;

  it('ma węzły gear, wells i pusty stance, po jednym draw callu i ze wspólnym materiałem', () => {
    expect(kit.prims('gear')).toHaveLength(1);
    expect(kit.prims('wells')).toHaveLength(1);
    expect(kit.prims('wells')[0]!.material).toBe(kit.prims('gear')[0]!.material);
    expect(kit.node('stance').mesh).toBeUndefined();
  });

  it('mieści się w budżecie (menu-v2 §5)', () => {
    const triangles = (gear.geometry.index!.count + wells.geometry.index!.count) / 3;
    expect(triangles).toBeGreaterThan(3_000);
    expect(triangles).toBeLessThanOrEqual(10_000);
    expect(statSync(file).size).toBeLessThanOrEqual(600_000);
  });

  it('stoi na trzech punktach: oba koła i kółko ogonowe na wysokości 0 ± 1 cm', () => {
    const tail = vertices(plane.tailInGear ? gear : body, (v) => v.z < plane.tailZ);
    const front = (v: Vector3) => v.z > 0;
    expect(Math.abs(lowest(vertices(gear, (v) => front(v) && v.x > 0)))).toBeLessThan(0.01);
    expect(Math.abs(lowest(vertices(gear, (v) => front(v) && v.x < 0)))).toBeLessThan(0.01);
    expect(Math.abs(lowest(tail))).toBeLessThan(0.01);
    expect(lowest(vertices(body))).toBeGreaterThan(-0.01); // nic innego nie wchodzi w ziemię
    if (plane.type === 'zero') expect(lowest(vertices(body))).toBeGreaterThan(0.1); // hak wisi nad ziemią
  });

  it('postawa na ziemi w fizyce (sekcja gear w JSON samolotu) jest taka jak w modelu', () => {
    const { standHeightM, standPitchDeg, wheelForwardM } = planeConfigOf(plane.type).gear;
    expect(new Vector3().applyMatrix4(stance).y).toBeCloseTo(standHeightM, 2);
    const nose = new Vector3(0, 0, 1).transformDirection(stance);
    expect((Math.asin(nose.y) * 180) / Math.PI).toBeCloseTo(standPitchDeg, 1);
    const wheel = vertices(gear, (v) => v.z > 0).reduce((a, b) =>
      b.clone().applyMatrix4(stance).y < a.clone().applyMatrix4(stance).y ? b : a,
    );
    expect(Math.abs(wheel.z - wheelForwardM)).toBeLessThan(0.02);
  });

  it('golenie wchodzą w skrzydło', () => {
    for (const side of [1, -1]) {
      const top = vertices(gear, (v) => v.z > 0 && v.x * side > 0).reduce((a, b) =>
        b.y > a.y ? b : a,
      );
      const skin = firstHit(new Vector3(top.x, top.y - 0.4, top.z), 1, body);
      expect(top.y - skin).toBeGreaterThan(0.01);
    }
  });

  it('wnęka zasłania od dołu całe namalowane koło, a odstaje najwyżej 1 cm', () => {
    const { x, z, r } = plane.painted;
    for (const side of [1, -1])
      for (let k = 0; k < 24; k++) {
        const [a, q] = [(k / 24) * 2 * Math.PI, k % 2 ? r : r / 2];
        const below = new Vector3(side * x + q * Math.cos(a), -1, z + q * Math.sin(a));
        const gap = firstHit(below, 1, body) - firstHit(below, 1, wells);
        expect(gap).toBeGreaterThan(0.001);
        expect(gap).toBeLessThan(0.01);
      }
  });
});
