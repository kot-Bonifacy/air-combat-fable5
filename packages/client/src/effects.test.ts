import { InstancedMesh, Mesh, Object3D, PerspectiveCamera, Scene, Texture, Vector3 } from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { Debris } from './debris';
import { EffectSprites, type SpriteLook } from './effect-sprites';
import { Explosions } from './explosion';
import { FIRE_TIER, SmokeEmitter, WRECK_TIER } from './smoke';
import { LoadFactorEstimate, vaporStrength, WingVapor } from './wing-vapor';

const camera = new PerspectiveCamera();
const ZERO = new Vector3();
let scene: Scene;
let sprites: EffectSprites;
beforeEach(() => {
  scene = new Scene();
  sprites = new EffectSprites(scene, new Texture(), 50);
});
const quad = () => scene.getObjectByName('effect_sprites') as Mesh;
const places = () => {
  const { geometry } = quad();
  const n = (geometry as unknown as { instanceCount: number }).instanceCount;
  const a = geometry.getAttribute('iPlace');
  return Array.from({ length: n }, (_, i) => new Vector3(a.getX(i), a.getY(i), a.getZ(i)));
};

describe('EffectSprites', () => {
  const look: SpriteLook = { ...WRECK_TIER.profile, lifetimeS: 1 };

  it('rysuje od najdalszego do najbliższego i znika bez śladu po czasie życia', () => {
    for (const z of [-10, -30, -20]) sprites.spawn(look, new Vector3(0, 0, z), ZERO);
    sprites.update(0.1, camera);
    expect(places().map((p) => Math.round(p.z))).toEqual([-30, -20, -10]);
    expect(quad().visible).toBe(true);
    sprites.update(1, camera);
    expect(sprites.count).toBe(0);
    expect(quad().visible).toBe(false); // zero draw calli, gdy nic nie dymi
  });

  it('pełna pula oddaje miejsce najstarszych', () => {
    for (let i = 0; i < 60; i++) sprites.spawn(look, new Vector3(0, 0, -1 - i), ZERO);
    sprites.update(0.01, camera);
    expect(sprites.count).toBe(50);
    expect(Math.max(...places().map((p) => p.z))).toBeCloseTo(-11); // -1..-10 wypadły
  });
});

describe('SmokeEmitter', () => {
  it('przy 10 fps rozkłada kłęby wzdłuż toru, a nie w jednym punkcie', () => {
    const e = new SmokeEmitter();
    e.update(sprites, WRECK_TIER, new Vector3(0, 0, -100), 0.1);
    const before = sprites.count;
    e.update(sprites, WRECK_TIER, new Vector3(0, 0, -88), 0.1);
    sprites.update(0, camera);
    const z = places().map((p) => p.z).filter((v) => v > -99);
    expect(sprites.count - before).toBeGreaterThanOrEqual(2);
    expect(Math.max(...z) - Math.min(...z)).toBeGreaterThan(2);
  });

  it('po teleporcie (zawinięcie świata) nie ciągnie smugi przez mapę', () => {
    const e = new SmokeEmitter();
    e.update(sprites, FIRE_TIER, new Vector3(6000, 0, 0), 0.1);
    sprites.clear();
    e.update(sprites, FIRE_TIER, new Vector3(-6000, 0, 0), 0.1);
    sprites.update(0, camera);
    for (const p of places()) expect(p.x).toBeCloseTo(-6000, -1);
  });
});

describe('Explosions i Debris', () => {
  const splashes: Vector3[] = [];
  const make = (water: boolean) =>
    new Debris(scene, () => 0, () => water, (p) => splashes.push(p.clone()));

  it('seria 8 wybuchów mieści się w puli, a po wszystkim nic nie zostaje', () => {
    const pool = new EffectSprites(scene, new Texture(), 900);
    const debris = make(false);
    const explosions = new Explosions(pool, debris);
    for (let i = 0; i < 8; i++) explosions.spawn(new Vector3(i * 20, 50, 0), 1);
    expect(pool.count).toBeLessThan(150);
    for (let t = 0; t < 8; t += 0.05) {
      debris.update(0.05, pool, 1);
      pool.update(0.05, camera);
    }
    expect(pool.count).toBe(0);
    expect((scene.getObjectByName('debris') as InstancedMesh).visible).toBe(false);
  });

  it('urwane skrzydło na lądzie zostaje, w wodzie znika z pluskiem', () => {
    for (const water of [false, true]) {
      const debris = make(water);
      const wing = new Object3D();
      wing.position.set(0, 30, 0);
      debris.addWing(wing, new Vector3(0, 0, 100), 1);
      for (let t = 0; t < 10; t += 0.02) debris.update(0.02, sprites, 1);
      expect(debris.wingCount).toBe(water ? 0 : 1);
      expect(wing.parent).toBe(water ? null : scene);
      expect(splashes).toHaveLength(water ? 1 : 0);
      debris.clear();
      expect(wing.parent).toBeNull();
    }
  });
});

describe('smugi pary', () => {
  it('tylko przy dużym przeciążeniu i prędkości', () => {
    expect(vaporStrength(1, 150)).toBe(0);
    expect(vaporStrength(3, 150)).toBe(0);
    expect(vaporStrength(6, 150)).toBe(1);
    expect(vaporStrength(6, 40)).toBe(0);
  });

  it.each([60, 240])('przeciążenie z samych prędkości przy %i fps: 1 G po prostej, 5 G w zakręcie', (fps) => {
    const up = new Vector3(0, 1, 0);
    const level = new LoadFactorEstimate();
    const turn = new LoadFactorEstimate();
    let straightG = 0;
    let turnG = 0;
    const omega = (Math.sqrt(24) * 9.81) / 120; // zakręt poziomy 5 G przy 120 m/s
    for (let i = 0; i < fps * 2; i++) {
      const a = (omega * Math.floor((i * 60) / fps)) / 60; // fizyka stale 60 Hz
      const inward = new Vector3(-Math.sin(a), 0, -Math.cos(a)).multiplyScalar(Math.sqrt(24));
      straightG = level.update(new Vector3(0, 0, 120), up, 1 / fps);
      turnG = turn.update(
        new Vector3(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(120),
        inward.add(up).normalize(),
        1 / fps,
      );
    }
    expect(straightG).toBeCloseTo(1, 1);
    expect(turnG).toBeCloseTo(5, 0);
  });

  it('wstęga gaśnie w sekundę po odpuszczeniu drążka', () => {
    const vapor = new WingVapor(scene, 2);
    const mesh = scene.getObjectByName('wing_vapor') as Mesh;
    const fly = (strength: number, seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        vapor.track('1L', new Vector3(0, 0, t * 100), strength, 1 / 60);
        vapor.update(1 / 60, camera);
      }
    };
    fly(0, 0.2);
    expect(mesh.visible).toBe(false);
    fly(1, 0.5);
    expect(mesh.visible).toBe(true);
    fly(0, 1.1);
    expect(mesh.visible).toBe(false);
  });
});
