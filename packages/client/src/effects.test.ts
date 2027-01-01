import { BoxGeometry, type BatchedMesh, type BufferGeometry, Mesh, MeshStandardMaterial, Object3D, PerspectiveCamera, Scene, Texture, Vector3, type WebGLRenderer } from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { Debris } from './debris';
import { type BlastLook, Effects } from './effects';
import { Explosions } from './explosion';
import { fireLights, MAX_FIRE_LIGHTS } from './fire-light';
import { FIRE_TIER, livingSmokeTier, SmokeEmitter, WRECK_TIER } from './smoke';
import { paintSmokeNoise } from './smoke-noise';
import { LoadFactorEstimate, vaporStrength, WingVapor } from './wing-vapor';

const camera = new PerspectiveCamera();
const ZERO = new Vector3();
const renderer = { capabilities: { reversedDepthBuffer: true } } as unknown as WebGLRenderer;
let scene: Scene;
let effects: Effects;

/** Efekty z podstawionym atlasem: bez niego wybuchów nie widać. */
function makeEffects(capacity = 900): Effects {
  const made = new Effects(scene, renderer, capacity, 1);
  (made as unknown as { textures: { uBlastA: { value: Texture } } }).textures.uBlastA.value = new Texture();
  return made;
}
beforeEach(() => {
  scene = new Scene();
  effects = makeEffects();
});
const geometry = () => (effects.object as Mesh<BufferGeometry>).geometry;
const drawn = (): number => (geometry() as unknown as { instanceCount: number }).instanceCount;
const read = (name: string, i: number): number[] => {
  const a = geometry().getAttribute(name);
  return [a.getX(i), a.getY(i), a.getZ(i), a.getW(i)];
};
/** Leci wzdłuż −Z przed kamerą i dymi. */
function fly(emitter: SmokeEmitter, tier: typeof WRECK_TIER, seconds: number, fps = 60, fromZ = -100): number {
  let z = fromZ;
  for (let t = 0; t < seconds; t += 1 / fps) {
    z -= 100 / fps;
    emitter.update(effects, tier, new Vector3(0, 0, z), 1 / fps);
    effects.update(1 / fps, camera);
  }
  return z;
}

const LOOK: BlastLook = {
  clip: 'smoke',
  lifetimeS: 1,
  sizeStartM: 4,
  sizeEndM: 6,
  opacity: 1,
  fade: 1,
  albedoStart: [1, 1, 1],
  albedoEnd: [1, 1, 1],
  fire: 0,
  dragPerS: 1,
};

describe('Effects', () => {
  it('układa kłęby i smugi razem od najdalszego, a po czasie życia nic nie rysuje', () => {
    effects.spawn(LOOK, new Vector3(0, 0, -30), ZERO);
    effects.spawn(LOOK, new Vector3(0, 0, -900), ZERO);
    fly(new SmokeEmitter(), WRECK_TIER, 0.5);
    const z = Array.from({ length: drawn() }, (_, i) => read('iA', i)[2]!);
    expect(Math.round(z[0]!)).toBe(-900);
    expect(Math.round(z.at(-1)!)).toBe(-30);
    expect(z.length).toBeGreaterThan(5);
    expect([...z].sort((a, b) => a - b)).toEqual(z);
    for (let t = 0; t < WRECK_TIER.lifetimeS + 1; t += 0.05) effects.update(0.05, camera);
    expect(effects.count + effects.trailCount).toBe(0); // źródło zamilkło, więc smuga dogasła sama
    expect(effects.object.visible).toBe(false);
  });

  it('przepełniony bufor gubi najdalsze', () => {
    effects = makeEffects(50);
    for (let i = 0; i < 60; i++) effects.spawn(LOOK, new Vector3(0, 0, -10 - i), ZERO);
    effects.update(0.01, camera);
    expect(drawn()).toBe(50);
    expect(read('iA', 0)[2]).toBeCloseTo(-59);
  });
});

describe('smuga dymu', () => {
  it('sąsiednie odcinki mają wspólny punkt i płaszczyznę, więc nie ma szwów', () => {
    fly(new SmokeEmitter(), WRECK_TIER, 2);
    // od najdalszego: młodszy odcinek jest dalej
    for (let i = 0; i + 1 < drawn(); i++)
      for (const [end, start] of [['iB', 'iA'], ['iNormalB', 'iNormalA']] as const)
        read(end, i).forEach((v, k) => expect(v).toBeCloseTo(read(start, i + 1)[k]!, 4));
  });

  it.each([10, 60, 160])('przy %i fps punkty leżą równo wzdłuż toru', (fps) => {
    const end = fly(new SmokeEmitter(), WRECK_TIER, 2, fps);
    const gaps = Array.from({ length: drawn() }, (_, i) => read('iB', i)[2]! - read('iA', i)[2]!);
    expect(read('iA', 0)[2]).toBeCloseTo(end, 3);
    for (const gap of gaps.slice(1, -1)) {
      expect(gap).toBeGreaterThan(6); // 100 m/s co 0,1 s to 10 m, a gaz trochę błądzi
      expect(gap).toBeLessThan(14);
    }
  });

  it('po teleporcie (zawinięcie świata) nie ciągnie smugi przez mapę', () => {
    const e = new SmokeEmitter();
    for (const x of [600, -600]) {
      for (let i = 0; i < 20; i++) {
        e.update(effects, FIRE_TIER, new Vector3(x, 0, -900 - i), 1 / 60);
        effects.update(1 / 60, camera);
      }
    }
    for (let i = 0; i < drawn(); i++) expect(Math.abs(read('iA', i)[0]! - read('iB', i)[0]!)).toBeLessThan(5);
  });

  it('kilka smug pełnych wraków mieści się w buforze gry', () => {
    const planes = Array.from({ length: 10 }, () => new SmokeEmitter());
    for (let t = 0; t < 8; t += 0.05) {
      planes.forEach((e, k) => e.update(effects, WRECK_TIER, new Vector3(k * 30, 0, -100 - t * 110), 0.05));
      effects.update(0.05, camera);
    }
    expect(drawn()).toBeGreaterThan(500);
    expect(drawn()).toBeLessThan(1100);
  });
});

describe('światło ognia', () => {
  it('zostają najsilniejsze ognie, najwyżej tyle, ile pozwala poziom grafiki', () => {
    const fires = (n: number): void => {
      fireLights.begin();
      for (let i = 0; i < n; i++) fireLights.add(new Vector3(0, 0, -10 * i), 1 + i, 5, ZERO);
      fireLights.commit();
    };
    fires(3);
    expect(fireLights.count).toBe(3);
    fires(20);
    expect(fireLights.count).toBe(MAX_FIRE_LIGHTS);
    fireLights.limit = 2;
    fires(20);
    expect(fireLights.count).toBe(2);
    fireLights.limit = MAX_FIRE_LIGHTS;
  });

  it('palący się silnik świeci, a sam dym nie', () => {
    fly(new SmokeEmitter(), livingSmokeTier(0.1, 0)!, 0.2);
    expect(fireLights.count).toBe(0);
    fly(new SmokeEmitter(), FIRE_TIER, 0.2);
    expect(fireLights.count).toBe(1);
    effects.clear();
    expect(fireLights.count).toBe(0);
  });
});

it('szum dymu: średnia pośrodku, bez dużych płaskich plam, powtarza się bez szwu', () => {
  const n = 32;
  const noise = paintSmokeNoise(n);
  const mean = noise.reduce((a, b) => a + b, 0) / noise.length;
  expect(Math.abs(mean - 128)).toBeLessThan(4);
  const step = (a: (i: number) => number, b: (i: number) => number): number => {
    let sum = 0;
    for (let i = 0; i < n * n; i++) sum += Math.abs(noise[a(i)]! - noise[b(i)]!) / (n * n);
    return sum;
  };
  const inside = step((i) => i * n + 10, (i) => i * n + 11);
  expect(step((i) => i * n, (i) => i * n + n - 1)).toBeLessThan(1.5 * inside);
});

describe('Explosions i Debris', () => {
  const splashes: Vector3[] = [];
  beforeEach(() => void (splashes.length = 0));
  const kit = () => Promise.resolve({ pieces: [new BoxGeometry(), new BoxGeometry()], material: new MeshStandardMaterial() });
  const make = (water: boolean) => new Debris(scene, () => 0, () => water, (p) => splashes.push(p.clone()), kit);
  const mesh = () => scene.getObjectByName('debris') as BatchedMesh;

  it('dymu i ognia jest tyle samo na każdym poziomie grafiki, a po wszystkim nic nie zostaje', async () => {
    const counts = [];
    for (const density of [0.5, 1]) {
      const debris = make(false);
      await debris.prepare('zero');
      const explosions = new Explosions(effects, debris);
      explosions.density = density;
      for (let i = 0; i < 8; i++) explosions.burst(new Vector3(i * 20, 50, -200), 'zero');
      counts.push(effects.count);
      for (let t = 0; t < 14; t += 0.05) {
        debris.update(0.05, effects);
        effects.update(0.05, camera);
      }
      expect(effects.count + effects.trailCount).toBe(0);
    }
    expect(counts[0]).toBe(counts[1]);
    expect(counts[0]).toBeLessThan(60);
  });

  it.each([false, true])('odłamki: na lądzie leżą, w wodzie znikają (woda: %s)', async (water) => {
    const debris = make(water);
    debris.burst('zero', new Vector3(0, 30, 0), ZERO, 10, 20);
    expect(debris.shardCount).toBe(0); // jeszcze niewczytane: wybuch bez odłamków, a nie błąd
    await debris.prepare('zero');
    debris.burst('zero', new Vector3(0, 30, 0), ZERO, 10, 20);
    for (let t = 0; t < 15; t += 0.05) debris.update(0.05, effects);
    expect(debris.shardCount).toBe(water ? 0 : 10);
    expect(mesh().visible).toBe(!water);
    expect(splashes.length > 0).toBe(water);
    for (let i = 0; i < 30; i++) debris.burst('zero', ZERO, ZERO, 26, 20);
    expect(debris.shardCount).toBeLessThanOrEqual(90);
    debris.clear();
    expect(debris.shardCount).toBe(0);
  });

  it('urwane skrzydło na lądzie zostaje, w wodzie znika z pluskiem', () => {
    for (const water of [false, true]) {
      const debris = make(water);
      const wing = new Object3D();
      wing.position.set(0, 30, 0);
      debris.addWing(wing, new Vector3(0, 0, 100), 1);
      for (let t = 0; t < 10; t += 0.02) debris.update(0.02, effects);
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
