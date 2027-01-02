import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { type Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { PLANE_LOOKS } from '../packages/client/src/planes';
import { islandLightKey, SUN_DIR } from '../packages/client/src/island-light';
import { drawnTerrainHeightM } from '../packages/client/src/wreck-pose';
import { PLANE_TYPES } from '../packages/shared/src/planes/plane-type';
import { createTerrain } from '../packages/shared/src/world/terrain';
import { readGlb, root, verticesOf } from './read-glb';

// Kontrakt plików z tools/blender/apron.py (docs/menu-v2.md, M4): budżet, grunt na rysowanym terenie, a każdy samolot
// po przyłożeniu `<samolot>_stand` i `stance` dotyka go trzema kołami.
const PLANES = [
  { type: 'spitfire', tailZ: -3, tailInGear: false },
  { type: 'bf109', tailZ: -3, tailInGear: true },
  { type: 'zero', tailZ: -4.1, tailInGear: true },
] as const;
const LAYERS = ['apron', 'apron_marks', ...PLANES.map((p) => `${p.type}_shadow`)];

const dir = resolve(root, 'assets/models/ground');
const file = resolve(dir, 'apron-v1.glb');
const kit = readGlb(file);
const { key, placed } = JSON.parse(readFileSync(resolve(dir, 'apron.json'), 'utf8')) as {
  key: string;
  placed: { kind: string; x: number; y: number; z: number; half: [number, number] }[];
};
const terrain = createTerrain();
const groundAt = (v: { x: number; z: number }) => drawnTerrainHeightM(terrain, v.x, v.z);
const inWorld = (name: string, mesh: Mesh = kit.mesh(name)): Vector3[] => {
  const m = kit.matrix(name);
  return verticesOf(mesh).map((v) => v.applyMatrix4(m));
};

describe('stanowisko postojowe', () => {
  it('obejmuje wszystkie samoloty z gry', () => {
    expect(PLANES.map((p) => p.type)).toEqual([...PLANE_TYPES]);
  });
  it('ustawione na bieżącym terenie i słońcu', () => {
    expect(key, 'teren się zmienił — uruchom tools/blender/apron.py').toBe(islandLightKey(terrain));
  });

  it('mieści się w budżecie (menu-v2 §5): przy jednym samolocie najwyżej 6 draw calli', () => {
    const names = kit.glb.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name);
    const own = PLANES.flatMap((p) => [`${p.type}_shadow`, `${p.type}_chocks`]);
    expect([...names].sort()).toEqual(['apron', 'apron_marks', 'props', ...own].sort());
    for (const n of names) expect(kit.prims(n), n).toHaveLength(1);
    expect(names.length - own.length + 2).toBeLessThanOrEqual(6);
    const triangles = names.reduce((sum, n) => sum + kit.mesh(n).geometry.index!.count / 3, 0);
    expect(triangles).toBeLessThanOrEqual(12_000);
    expect(statSync(file).size).toBeLessThanOrEqual(1_500_000);
  });

  it.each(LAYERS)('%s leży na rysowanym terenie i patrzy w górę', (name) => {
    for (const v of inWorld(name)) expect(Math.abs(v.y - groundAt(v))).toBeLessThan(0.006);
    const { geometry } = kit.mesh(name);
    const p = geometry.getAttribute('position');
    const corner = (i: number) => new Vector3().fromBufferAttribute(p, geometry.index!.getX(i));
    for (let i = 0; i < geometry.index!.count; i += 3) {
      const [a, b, c] = [corner(i), corner(i + 1), corner(i + 2)];
      expect(b.sub(a).cross(c.sub(a)).y).toBeGreaterThan(-1e-6);
    }
  });

  it('rekwizyty stoją na gruncie: nie wiszą i nie toną', () => {
    expect(placed.length).toBeGreaterThanOrEqual(5);
    const all = inWorld('props');
    for (const p of placed) {
      const reach = Math.hypot(...p.half) + 0.1;
      const near = all.filter((v) => Math.hypot(v.x - p.x, v.z - p.z) < reach);
      const low = Math.min(...near.map((v) => v.y - groundAt(v)));
      expect(low, `${p.kind} wisi`).toBeLessThan(0.005);
      expect(low, `${p.kind} tonie`).toBeGreaterThan(-0.05);
    }
  });
});

describe.each(PLANES)('$type na stanowisku', ({ type, tailZ, tailInGear }) => {
  const planeDir = resolve(root, 'assets/models', type);
  const gear = readGlb(resolve(planeDir, `${type}-gear-v1.glb`));
  const body = verticesOf(readGlb(`${root}/assets${PLANE_LOOKS[type].url}`).mesh('airframe_lod0'));
  const wheels = verticesOf(gear.mesh('gear'));
  const toWorld = kit.matrix(`${type}_stand`).multiply(gear.matrix('stance'));
  const above = (vs: Vector3[]) =>
    Math.min(...vs.map((v) => v.clone().applyMatrix4(toWorld)).map((v) => v.y - groundAt(v)));

  it('dotyka gruntu oboma kołami i kółkiem ogonowym (± 1 cm), a niczym innym w niego nie wchodzi', () => {
    for (const side of [1, -1])
      expect(Math.abs(above(wheels.filter((v) => v.z > 0 && v.x * side > 0)))).toBeLessThan(0.01);
    expect(Math.abs(above((tailInGear ? wheels : body).filter((v) => v.z < tailZ)))).toBeLessThan(
      0.01,
    );
    expect(above(body)).toBeGreaterThan(-0.01);
  });

  it('cały jego cień mieści się na nakładce', () => {
    const layer = inWorld(`${type}_shadow`);
    const range = (axis: 'x' | 'z') => [
      Math.min(...layer.map((v) => v[axis])),
      Math.max(...layer.map((v) => v[axis])),
    ];
    const [x, z] = [range('x'), range('z')];
    for (const v of body) {
      const p = v.clone().applyMatrix4(toWorld);
      p.addScaledVector(SUN_DIR, -(p.y - groundAt(p)) / SUN_DIR.y);
      expect(p.x > x[0]! && p.x < x[1]! && p.z > z[0]! && p.z < z[1]!).toBe(true);
    }
  });

  it('podstawki stoją przy oponach', () => {
    const chocks = inWorld(`${type}_chocks`);
    const main = wheels.filter((v) => v.z > 0).map((v) => v.clone().applyMatrix4(toWorld));
    const tread = main.filter((v) => v.y - groundAt(v) < 0.16);
    const nearest = (v: Vector3) => Math.min(...tread.map((w) => w.distanceTo(v)));
    const gap = Math.min(...chocks.map(nearest));
    expect(gap).toBeLessThan(0.15);
  });
});
