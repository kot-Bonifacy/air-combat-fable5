import { Group, type LOD, Mesh, MeshStandardMaterial, PlaneGeometry, Quaternion, Vector3, Vector4 } from 'three';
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

  const makeGear = () => {
    const [base, parts] = [new Group(), new Group()];
    const add = (to: Group, name: string, y = 0) => {
      const m = new Mesh(new PlaneGeometry(), new MeshStandardMaterial());
      m.name = name;
      m.position.set(1, y, 2);
      to.add(m);
      return m;
    };
    add(base, 'gear');
    add(base, 'wells');
    for (const part of ['gear_L', 'gear_flap_L']) {
      add(parts, `${part}_lod0`);
      add(parts, `${part}_lod1`);
      add(parts, `${part}_up`, 0.5).quaternion.setFromAxisAngle(new Vector3(0, 0, 1), 1.5);
    }
    add(parts, 'wells_lod1');
    return { base, parts };
  };

  it('podwozie jest schowane do setGear, nie istnieje na najdalszym LOD i składa się wokół zawiasu z pliku', () => {
    const { root, setGear } = buildLodPlane(makeScene(), null, makeGear());
    const lod = root.children[0] as LOD;
    const parts = () => lod.levels.flatMap((l) => l.object.children.filter((o) => /^(gear|wells)/.test(o.name)));
    expect(parts().map((o) => o.name)).toEqual([
      'gear_L_lod0', 'gear_flap_L_lod0', 'wells', 'gear_L_lod1', 'gear_flap_L_lod1', 'wells_lod1',
    ]);
    expect(parts().some((o) => o.visible)).toBe(false);
    const [leg, flap] = parts();
    setGear(0.16);
    expect(parts().every((o) => o.visible)).toBe(true);
    expect(flap!.quaternion.angleTo(new Quaternion())).toBeCloseTo(0); // klapa otwarta, goleń dopiero rusza
    expect(leg!.quaternion.angleTo(new Quaternion())).toBeGreaterThan(1.4);
    setGear(1);
    expect(leg!.quaternion.angleTo(new Quaternion())).toBeCloseTo(0);
    expect(leg!.position.y).toBeCloseTo(0);
    setGear(0);
    expect(leg!.quaternion.angleTo(new Quaternion())).toBeCloseTo(1.5);
    expect(leg!.position.y).toBeCloseTo(0.5);
    expect(parts().some((o) => o.visible)).toBe(false);
  });

  it('cień na gruncie widać dopiero z siłą > 0, razem z podwoziem i bez zwęglania', () => {
    const { root, setGear, setGroundShadow } = buildLodPlane(makeScene(), null, makeGear());
    const shadow = root.getObjectByName('ground_shadow')!;
    expect(shadow.visible).toBe(false);
    setGroundShadow(new Vector4(0, 1, 0, 9), 0.5);
    expect(shadow.visible).toBe(true);
    expect(shadow.children.map((o) => o.name)).toContain('shadow_gear_L_lod1');
    setGear(1);
    expect(shadow.getObjectByName('shadow_gear_L_lod1')!.visible).toBe(true);
    const before = shadow.children.map((o) => (o as Mesh).material);
    charPlaneMesh(root);
    expect(shadow.children.map((o) => (o as Mesh).material)).toEqual(before);
    setGroundShadow(new Vector4(0, 1, 0, 9), 0);
    expect(shadow.visible).toBe(false);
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
      expect(m.material === before.get(m)).toBe(/^(prop_disc|shadow_)/.test(m.name));
    expect(meshes(b, 'airframe').map((m) => m.material)).toEqual(neighbour);
    restorePlaneMesh(a);
    for (const m of meshes(a, '')) expect(m.material).toBe(before.get(m));
  });
});
