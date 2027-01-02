import { type Mesh, Object3D, PerspectiveCamera, Scene, Texture, Vector3 } from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { planeConfigOf, type PlaneType, PLANE_TYPES, ZONE_ROLES } from '@air-combat/shared';
import { Gunfire, type Gunner, hitPointBody, type Shooter } from './gunfire';
import { PLANE_LOOKS, visualMuzzles } from './planes';

const DT = 1 / 60;
const camera = new PerspectiveCamera();
let scene: Scene;
let gunfire: Gunfire;
let water: boolean;
beforeEach(() => {
  scene = new Scene();
  water = true;
  gunfire = new Gunfire(scene, new Texture(), () => ({ heightM: 0, water }), 100);
});
const plane = (velocity = new Vector3(), at = new Vector3(0, 500, 0)): Shooter => {
  const object = new Object3D();
  object.position.copy(at);
  return { object, velocity };
};
const armed = (type: PlaneType, from = plane()): Gunner => {
  const { armament } = planeConfigOf(type);
  return { ...from, armament, muzzlesM: visualMuzzles(type, armament) };
};
const flying = () => gunfire.bullets.filter((b) => b.active);
const instances = (name: string) => {
  const m = scene.getObjectByName(name) as Mesh;
  return m.visible ? (m.geometry as unknown as { instanceCount: number }).instanceCount : 0;
};

describe('salwa', () => {
  it('pocisk dziedziczy prędkość samolotu, tak jak na serwerze', () => {
    const velocity = new Vector3(0, -21, 118); // tor 10° pod nosem, jak w wirażu 5 G
    gunfire.volley(1, armed('spitfire', plane(velocity)), 7, [8, 0], camera.position);
    const v0 = planeConfigOf('spitfire').armament.groups[0]!.muzzleVelocityMs;
    expect(flying()).toHaveLength(8);
    for (const b of flying()) expect(b.velocity.clone().sub(velocity).length()).toBeCloseTo(v0, 3);
  });

  it.each(['bf109', 'zero'] as const)('%s: samo działko strzela z luf działka, swoją balistyką', (type) => {
    gunfire.volley(1, armed(type), 7, [0, 2], camera.position);
    const cannon = planeConfigOf(type).armament.groups[1]!;
    const muzzles = PLANE_LOOKS[type].muzzlesM.slice(planeConfigOf(type).armament.groups[0]!.muzzles.length);
    expect(flying().map((b) => b.origin.x)).toEqual(muzzles.map((m) => m[0]));
    for (const b of flying()) {
      expect(b.velocity.length()).toBeCloseTo(cannon.muzzleVelocityMs, 3);
      expect(b.dragK).toBe(cannon.bulletDragK);
    }
  });

  it('co trzeci pocisk świeci, licząc osobno dla każdej broni', () => {
    for (let i = 0; i < 6; i++) gunfire.volley(1, armed('bf109'), i, [2, i % 3 === 0 ? 2 : 0], camera.position);
    const lit = (cannon: boolean) => flying().filter((b) => b.damage > 10 === cannon && b.tracer).length;
    expect(lit(false)).toBe(4); // z 12
    expect(lit(true)).toBe(2); // z 4
  });

  it('płomień trzyma się lufy lecącego samolotu i gaśnie w ułamku sekundy', () => {
    const from = plane();
    gunfire.volley(1, armed('zero', from), 7, [2, 2], camera.position);
    gunfire.update(0.025, camera, 1080);
    from.object.position.x = 300;
    gunfire.update(0.001, camera, 1080);
    expect(instances('gun_flashes')).toBe(8); // 4 lufy × ujęcie z boku i z przodu
    const place = (scene.getObjectByName('gun_flashes') as Mesh).geometry.getAttribute('iPlace');
    for (let i = 0; i < 8; i++) expect(place.getX(i)).toBeGreaterThan(290);
    for (let t = 0; t < 0.1; t += DT) gunfire.update(DT, camera, 1080);
    expect(instances('gun_flashes')).toBe(0);
  });

  it('smugacz działka ma dodatkową kreskę dymu', () => {
    gunfire.volley(1, armed('bf109'), 7, [0, 1], camera.position);
    gunfire.step(DT, camera.position);
    gunfire.update(DT, camera, 1080);
    expect(instances('tracers')).toBe(2);
  });
});

describe('trafienie', () => {
  it('zatrzymuje najbliższy pocisk strzelca właściwego kalibru i tylko jego', () => {
    gunfire.volley(1, armed('bf109'), 7, [2, 2], camera.position);
    gunfire.volley(2, armed('bf109'), 7, [2, 2], camera.position);
    gunfire.hit(1, plane(), 'spitfire', 0, true, new Vector3(0, 500, -300));
    expect(flying().filter((b) => b.ownerId === 2)).toHaveLength(4);
    expect(flying().filter((b) => b.ownerId === 1 && b.damage > 10)).toHaveLength(1);
  });

  it('daleki pocisk leci dalej, a błysk i tak się pojawia', () => {
    gunfire.volley(1, armed('spitfire'), 7, [8, 0], camera.position);
    gunfire.hit(1, plane(new Vector3(), new Vector3(0, 500, 900)), 'zero', -1, false, null);
    gunfire.update(DT, camera, 1080);
    expect(flying()).toHaveLength(8);
    expect(instances('effect_sprites')).toBeGreaterThanOrEqual(2);
  });

  it.each(PLANE_TYPES)('%s: punkt leży na bryle trafionej strefy, od strony strzelca', (type) => {
    const behind = new Vector3(0, 0, -1);
    for (const zone of planeConfigOf(type).zones) {
      const p = hitPointBody(zone, behind, () => 0.5, new Vector3());
      if (zone.role === 'wingL') expect(p.x).toBeGreaterThan(0.5); // +X = lewe skrzydło
      if (zone.role === 'wingR') expect(p.x).toBeLessThan(-0.5);
      if (zone.role === 'tail') expect(p.z).toBeLessThan(-1.5);
      expect(ZONE_ROLES).toContain(zone.role);
      expect(p.length()).toBeLessThan(planeConfigOf(type).hitRadiusM + 1);
    }
  });
});

describe('pudło', () => {
  const diveFire = () => {
    const from = plane(new Vector3(), new Vector3(0, 60, 0));
    from.object.rotation.x = Math.PI / 4; // nos w dół
    gunfire.volley(1, armed('spitfire', from), 7, [8, 0], camera.position);
    gunfire.clear(); // bez dymu z luf: liczymy same bryzgi
    gunfire.volley(1, armed('spitfire', from), 7, [8, 0], new Vector3(0, 0, 1e6));
    for (let i = 0; i < 30; i++) gunfire.step(DT, camera.position);
    gunfire.update(0.001, camera, 1080);
  };

  it.each([true, false])('pocisk kończy na powierzchni i zostawia po sobie ślad (woda: %s)', (isWater) => {
    water = isWater;
    diveFire();
    expect(flying()).toHaveLength(0);
    expect(instances('effect_sprites')).toBe(8);
    const place = (scene.getObjectByName('effect_sprites') as Mesh).geometry.getAttribute('iPlace');
    for (let i = 0; i < 8; i++) {
      expect(place.getY(i)).toBeCloseTo(0, 5);
      expect(place.getZ(i)).toBeGreaterThan(40); // tor 45° z 60 m: ok. 60 m przed lufami, nie kilkanaście metrów dalej
      expect(place.getZ(i)).toBeLessThan(75);
    }
  });

  it('po wyczyszczeniu nic nie zostaje', () => {
    diveFire();
    gunfire.volley(1, armed('zero'), 1, [2, 2], camera.position);
    gunfire.clear();
    gunfire.update(DT, camera, 1080);
    expect(flying()).toHaveLength(0);
    for (const name of ['tracers', 'gun_flashes', 'effect_sprites']) expect(instances(name)).toBe(0);
  });
});
