import { Group, Vector3, Vector4 } from 'three';
import { describe, expect, it } from 'vitest';
import { airfieldToWorld, createTerrain, FIXED_DT_S } from '@air-combat/shared';
import type { Effects } from './effects';
import { followGear, gearPartExtension } from './gear-rig';
import { shadowGround } from './ground-shadow';
import { LandingFx, rollDustTier } from './landing-fx';
import type { PlaneModel } from './plane-mesh';
import { SmokeTrail } from './smoke-trail';
import { drawnTerrainHeightM } from './wreck-pose';

const terrain = createTerrain();

/** Tyle z modelu, ile dotyka `LandingFx`. */
function fakeModel(wheels: PlaneModel['wheels'] = [new Vector3(1, -1.7, 2.1), new Vector3(-1, -1.7, 2.1)]) {
  const gear: number[] = [];
  const model = { object: new Group(), wheels, setGear: (f: number) => void gear.push(f) };
  return { model: model as unknown as PlaneModel, gear };
}

describe('ruch podwozia', () => {
  it('każda część zaczyna schowana i kończy wysunięta, a klapa otwiera się przed golenią', () => {
    for (const part of ['gear_L', 'gear_R', 'gear_tail', 'gear_flap_L']) {
      expect(gearPartExtension(part, 0)).toBe(0);
      expect(gearPartExtension(part, 1)).toBe(1);
    }
    expect(gearPartExtension('gear_flap_R', 0.16)).toBe(1);
    expect(gearPartExtension('gear_L', 0.16)).toBeLessThan(0.05);
  });

  it('obcy samolot: stan zastany od razu, potem ruch w tempie fizyki, także zawrócony w połowie', () => {
    expect(followGear(null, true, 0.016, 5)).toBe(1);
    expect(followGear(null, false, 0.016, 5)).toBe(0);
    let f = 0;
    for (let i = 0; i < 150; i++) f = followGear(f, true, 1 / 60, 5);
    expect(f).toBeCloseTo(0.5);
    for (let i = 0; i < 90; i++) f = followGear(f, false, 1 / 60, 5);
    expect(f).toBeCloseTo(0.2);
  });
});

describe('LandingFx', () => {
  const state = { onGround: false, gearDown: true, velocity: new Vector3(0, -2, 40) };
  const step = (fx: LandingFx, model: PlaneModel, over: Partial<typeof state>, times = 1) => {
    for (let i = 0; i < times; i++) fx.update(model, { ...state, ...over }, terrain, FIXED_DT_S, 5);
  };

  it('przyziemienie zgłasza raz; nie zgłasza go po dołączeniu do meczu ani po krótkim odbiciu', () => {
    const { model } = fakeModel();
    const fx = new LandingFx();
    step(fx, model, { onGround: true });
    expect(fx.touchdown).toBe(0); // samolot już stał, gdy go zobaczyliśmy
    step(fx, model, {}, 6);
    step(fx, model, { onGround: true });
    expect(fx.touchdown).toBe(0);
    step(fx, model, {}, 60);
    step(fx, model, { onGround: true, velocity: new Vector3(0, 0, 40) });
    expect(fx.touchdown).toBeGreaterThan(0.5);
    step(fx, model, { onGround: true });
    expect(fx.touchdown).toBe(0);
  });

  it('zatrzask podwozia słychać raz, na końcu ruchu', () => {
    const { model, gear } = fakeModel();
    const fx = new LandingFx();
    step(fx, model, { gearDown: false });
    let locks = 0;
    for (let i = 0; i < 400; i++) {
      step(fx, model, {});
      locks += Number(fx.gearLocked);
    }
    expect(locks).toBe(1);
    expect(gear.at(-1)).toBe(1);
  });

  it('kurz: stojący samolot nie kurzy, toczący się tak, a przyziemienie rzuca kłęby', () => {
    expect(rollDustTier(0)).toBeNull();
    expect(rollDustTier(8)!.density).toBeLessThan(rollDustTier(60)!.density);
    const { model } = fakeModel();
    const fx = new LandingFx();
    let puffs = 0;
    const effects = { spawn: () => puffs++, startTrail: () => new SmokeTrail() } as unknown as Effects;
    step(fx, model, { onGround: true, velocity: new Vector3() });
    fx.emit(effects, model, new Vector3(), 1, 1);
    expect(puffs).toBe(0);
    step(fx, model, {}, 60);
    step(fx, model, { onGround: true });
    fx.emit(effects, model, state.velocity, FIXED_DT_S, 1);
    expect(puffs).toBeGreaterThanOrEqual(8);
  });
});

describe('shadowGround', () => {
  it('cień: pełny na postoju, słabnie z wysokością, poza lotniskiem go nie ma', () => {
    const ground = new Vector4();
    const { x, z } = airfieldToWorld(0, 0);
    const y = drawnTerrainHeightM(terrain, x, z);
    expect(shadowGround(terrain, new Vector3(x, y + 1.2, z), ground)).toBe(1);
    expect(ground.x * x + ground.y * y + ground.z * z - ground.w).toBeCloseTo(0, 1);
    const high = shadowGround(terrain, new Vector3(x, y + 40, z), ground);
    expect(high).toBeGreaterThan(0);
    expect(high).toBeLessThan(0.6);
    expect(shadowGround(terrain, new Vector3(x, y + 80, z), ground)).toBe(0);
    expect(shadowGround(terrain, new Vector3(0, terrain.heightAt(0, 0) + 1, 0), ground)).toBe(0);
  });
});
