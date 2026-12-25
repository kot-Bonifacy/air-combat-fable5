import { Group, LOD, Mesh, MeshStandardMaterial, PlaneGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { buildLodPlane, LOD_DISTANCES_M, prepareLodScene } from './plane-lod';
import { charPlaneMesh, restorePlaneMesh } from './plane-mesh';

const PARTS = [
  'airframe',
  'glass',
  'prop_blades',
  'prop_spinner',
  'wing_L_outer',
  'wing_R_outer',
] as const;

describe('buildLodPlane', () => {
  const makeScene = () => {
    const scene = new Group();
    const add = (name: string) => {
      const m = new Mesh(new PlaneGeometry(), new MeshStandardMaterial({ name }));
      m.name = name;
      scene.add(m);
    };
    for (const level of LOD_DISTANCES_M.keys())
      for (const part of PARTS) add(`${part}_lod${String(level)}`);
    add('prop_disc');
    return scene;
  };
  const meshes = (root: Group, prefix: string) => {
    const out: Mesh[] = [];
    root.traverse((o) => {
      if (o instanceof Mesh && o.name.startsWith(prefix)) out.push(o);
    });
    return out;
  };

  it('podwozie jest schowane do setGear i nie istnieje na najdalszym LOD', () => {
    const gearScene = new Group();
    for (const name of ['gear', 'wells', 'stance']) {
      const m = new Mesh(new PlaneGeometry(), new MeshStandardMaterial());
      m.name = name;
      gearScene.add(m);
    }
    const { root, setGear } = buildLodPlane(makeScene(), null, gearScene);
    const parts = () => [...meshes(root, 'gear'), ...meshes(root, 'wells')];
    expect(parts()).toHaveLength(4);
    expect(parts().some((m) => m.visible)).toBe(false);
    setGear(true);
    expect(parts().every((m) => m.visible)).toBe(true);
    const far = (root.children[0] as LOD).levels[2]!.object;
    expect(far.getObjectByName('gear')).toBeUndefined();
  });

  it('kręci śmigłem i zamienia łopaty w tarczę na każdym LOD', () => {
    const { root, prop } = buildLodPlane(makeScene());
    expect((root.children[0] as LOD).levels.map((l) => l.distance)).toEqual([...LOD_DISTANCES_M]);
    prop.update(0.5, 1, 0.016);
    for (const part of ['prop_blades', 'prop_spinner']) {
      expect(meshes(root, part)).toHaveLength(3);
      for (const m of meshes(root, part)) expect(m.rotation.z).toBeCloseTo(0.5);
    }
    for (const m of meshes(root, 'prop_blades')) expect(m.visible).toBe(false);
    for (const m of meshes(root, 'prop_disc')) expect(m.visible).toBe(true);
    prop.update(0, 0, 0.016);
    for (const m of meshes(root, 'prop_blades')) expect(m.visible).toBe(true);
    for (const m of meshes(root, 'prop_disc')) expect(m.visible).toBe(false);
  });

  it('cień rzuca i przyjmuje samo poszycie, bez szyb, łopat i tarczy śmigła', () => {
    const scene = makeScene();
    prepareLodScene(scene);
    for (const m of meshes(buildLodPlane(scene).root, '')) {
      const solid = /^(airframe|wing_[LR]_outer|prop_spinner)/.test(m.name);
      expect([m.name, m.castShadow, m.receiveShadow]).toEqual([m.name, solid, solid]);
    }
  });

  it('zwęgla i przywraca wszystkie LOD-y, tarczy śmigła nie rusza, a sąsiada zostawia w spokoju', () => {
    const scene = makeScene();
    const a = buildLodPlane(scene).root;
    const b = buildLodPlane(scene).root;
    const before = new Map(meshes(a, '').map((m) => [m, m.material]));
    const neighbour = meshes(b, 'airframe').map((m) => m.material);
    charPlaneMesh(a);
    for (const m of meshes(a, ''))
      expect(m.material === before.get(m)).toBe(m.name === 'prop_disc');
    expect(meshes(b, 'airframe').map((m) => m.material)).toEqual(neighbour);
    restorePlaneMesh(a);
    for (const m of meshes(a, '')) expect(m.material).toBe(before.get(m));
  });
});
