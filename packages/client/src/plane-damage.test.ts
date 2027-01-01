import { BoxGeometry, Group, type LOD, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, Texture, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { PLANE_TYPES, planeConfigOf, ZONE_ROLES } from '@air-combat/shared';
import { addZoneAttribute, isWingTorn } from './plane-damage';
import { buildLodPlane, LOD_DISTANCES_M, tagDamageZones, wingTipsOf } from './plane-lod';

const levels = (o: Partial<Record<(typeof ZONE_ROLES)[number], number>>) => ZONE_ROLES.map((r) => o[r] ?? 0);

function mesh(name: string, x = 0): Mesh {
  const m = new Mesh(new BoxGeometry(1, 0.1, 1).translate(x, 0, 0), new MeshStandardMaterial({ name: 'paint', map: new Texture() }));
  m.name = name;
  return m;
}

function build(withParts = true, withAilerons = false) {
  const scene = new Group();
  for (const level of LOD_DISTANCES_M.keys()) {
    const lod = `_lod${String(level)}`;
    scene.add(mesh(`airframe${lod}`), mesh(`wing_L_outer${lod}`, 4), mesh(`wing_R_outer${lod}`, -4));
    if (withAilerons && level < 2) scene.add(mesh(`aileron_L${lod}`, 4), mesh(`aileron_R${lod}`, -4));
  }
  const parts = new Group();
  for (const s of ['L', 'R'])
    for (const n of [`stub_${s}`, `stub_${s}_inner`, `tip_${s}`, `tip_${s}_inner`]) parts.add(mesh(n, s === 'L' ? 4 : -4));
  parts.add(mesh('wreck_body'), mesh('wreck_inner'), mesh('wreck_wing_L', 4), mesh('wreck_wing_L_inner', 4), mesh('wreck_wing_R', -4));
  const { root, damage } = buildLodPlane(scene, { mask: new Texture(), parts: withParts ? parts : null });
  if (!damage) throw new Error('brak obsługi uszkodzeń');
  /** Nazwy siatek, które faktycznie się narysują (poziom 0). */
  const drawn = () => {
    const lod = root.children[0] as LOD;
    lod.levels.forEach((l, i) => (l.object.visible = i === 0));
    const out: string[] = [];
    root.traverseVisible((o) => {
      if (o instanceof Mesh) out.push(o.name);
    });
    return out.sort();
  };
  return { scene, damage, drawn };
}
const CLEAN = ['airframe_lod0', 'wing_L_outer_lod0', 'wing_R_outer_lod0'];

describe('strefy w wierzchołkach', () => {
  it.each(PLANE_TYPES)('%s: skrzydła, silnik i ogon trafiają do swoich stref', (type) => {
    const at = { engine: [0, 0, 2.6], wingL: [4, -0.1, 0], wingR: [-4, -0.1, 0], tail: [0, 0.3, -4] } as const;
    for (const [role, p] of Object.entries(at)) {
      const g = new PlaneGeometry(0.01, 0.01);
      addZoneAttribute(g, planeConfigOf(type).zones, new Matrix4().makeTranslation(new Vector3(...p)));
      expect(ZONE_ROLES[g.getAttribute('aZone').getX(0)]).toBe(role);
    }
  });

  it('oznacza poszycie i kikuty, a szyb i wraku nie rusza', () => {
    const scene = new Group().add(mesh('airframe_lod0'), mesh('glass_lod0'), mesh('stub_L'), mesh('wreck_body'));
    tagDamageZones([scene, null], planeConfigOf('bf109').zones);
    expect(scene.children.map((o) => (o as Mesh).geometry.hasAttribute('aZone'))).toEqual([true, false, true, false]);
  });
});

describe('uszkodzenia samolotu', () => {
  it('końcówka odpada dopiero przy poziomie 3 i tylko po swojej stronie', () => {
    const { damage, drawn } = build();
    damage.setLevels(levels({ wingL: 2, engine: 3 }));
    expect(drawn()).toEqual(CLEAN);
    damage.setLevels(levels({ wingL: 3 }));
    expect(damage.isTorn('L')).toBe(true);
    expect(damage.isTorn('R')).toBe(false);
    expect(drawn()).toEqual(['airframe_lod0', 'stub_L', 'stub_L_inner', 'wing_R_outer_lod0']);
    expect(isWingTorn(null, 'L')).toBe(false);
  });

  it('lotka odpada razem z końcówką skrzydła', () => {
    const { damage, drawn } = build(true, true);
    expect(drawn()).toContain('aileron_L_lod0');
    damage.setLevels(levels({ wingL: 3 }));
    expect(drawn()).not.toContain('aileron_L_lod0');
    expect(drawn()).toContain('aileron_R_lod0');
  });

  it('po nowym życiu samolot jest cały i czysty', () => {
    const { damage, drawn } = build();
    damage.setLevels(levels({ wingL: 3, wingR: 3, tail: 2 }));
    expect(damage.showWreck()).toBe(true);
    damage.setLevels(null);
    damage.restore();
    expect(drawn()).toEqual(CLEAN);
  });

  it('wrak zastępuje samolot, bez skrzydła urwanego w powietrzu', () => {
    const { damage, drawn } = build();
    damage.setLevels(levels({ wingL: 3 }));
    damage.showWreck();
    expect(drawn()).toEqual(['wreck_body', 'wreck_inner', 'wreck_wing_R']);
  });

  it('bez pliku części nie ma wraku ani kawałka do oderwania', () => {
    const { damage } = build(false);
    expect(damage.showWreck()).toBe(false);
    expect(damage.looseWing('L')).toBeNull();
  });

  it('urwana końcówka obraca się wokół własnego środka', () => {
    const { damage } = build();
    const piece = damage.looseWing('L');
    expect(piece?.offset.x).toBeCloseTo(4);
    expect(piece?.object.children.map((o) => o.position.x)).toEqual([-4, -4]);
  });

  it('końcówki skrzydeł do smug pary biorą się z siatki', () => {
    const tips = wingTipsOf(build().scene);
    expect(tips?.L.x).toBeCloseTo(4.5);
    expect(tips?.R.x).toBeCloseTo(-4.5);
  });
});
