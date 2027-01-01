import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { getForward } from '../math/frame';
import { createPlaneState, type PlaneState } from '../physics/state';
import { SPITFIRE_MK2 } from '../planes/loader';
import { BOT_CONFIG } from './difficulty';
import { angleBetweenRad, computeGeometry, createGeometry } from './geometry';
import { createLeadSolution, solveLead } from './lead';
import { ATTACK, ManeuverTrials, offsetAim, type TrialInput } from './trials';

const SPEED_MS = 125;

/** As leci w stronę +Z, wróg `rangeM` przed nim albo za nim, nosem na asa. */
function facing(rangeM: number, behind = false): TrialInput {
  const plane = (z: number, forward: 1 | -1): PlaneState => {
    const s = createPlaneState();
    s.position.set(0, 2000, z);
    s.velocity.set(0, 0, forward * SPEED_MS);
    if (forward < 0) s.orientation.set(0, 1, 0, 0);
    s.iasMs = 113;
    s.throttle = 1;
    return s;
  };
  const self = plane(0, 1);
  const enemy = behind ? plane(-rangeM, 1) : plane(rangeM, -1);
  const forward = getForward(self.orientation, new Vector3());
  const geometry = createGeometry();
  computeGeometry(
    self.position, forward, self.velocity, enemy.position, getForward(enemy.orientation, new Vector3()), enemy.velocity, geometry,
  );
  const lead = solveLead(self.position, self.velocity, enemy.position, enemy.velocity, 744, createLeadSolution());
  return {
    self, plane: SPITFIRE_MK2, ammo: undefined, healthFrac: 1, enemy, enemyPosition: enemy.position, enemyPlane: SPITFIRE_MK2,
    enemyHuman: false, geometry, lead, fired: false, rulesAim: forward, surfaceHeightM: 0,
  };
}

const trials = (): ManeuverTrials => new ManeuverTrials(BOT_CONFIG.levels.as);

describe('próby manewrów (docs/bot-as-v3.md, T5)', () => {
  it('daleko od wroga i z wrogiem z tyłu decydują reguły', () => {
    expect(trials().choose(facing(1.1 * BOT_CONFIG.levels.as.trialRangeM), 0.1)).toBeNull();
    expect(trials().choose(facing(400, true), 0.1)).toBeNull();
  });

  it('wróg, który nie celuje w asa, nie wywołuje prób: decydują reguły', () => {
    const input = facing(500);
    input.enemy.orientation.set(0, Math.SQRT1_2, 0, Math.SQRT1_2); // nosem w bok
    expect(trials().choose(input, 0.1)).toBeNull();
  });

  it('as schodzi z drogi strzelającemu wrakowi człowieka', () => {
    const input = { ...facing(500), enemyHuman: true, rulesAim: null };
    input.enemy.life = 'dying';
    const choice = trials().choose(input, 0.1);
    expect(choice).not.toBeNull();
    expect(choice).not.toBe(ATTACK);
  });

  it('wybór jest powtarzalny i nie rusza stanu samolotów', () => {
    const input = facing(700);
    const before = [input.self, input.enemy].map((s) => [...s.position.toArray(), ...s.velocity.toArray(), ...s.orientation.toArray()]);
    expect(trials().choose(input, 0.1)).toBe(trials().choose(input, 0.1));
    expect([input.self, input.enemy].map((s) => [...s.position.toArray(), ...s.velocity.toArray(), ...s.orientation.toArray()])).toEqual(before);
  });

  it('odchylenie nosa ma zadany kąt i kierunek', () => {
    const north = new Vector3(0, 0, 1);
    const up = offsetAim(north.clone(), { upRad: 0.35, rightRad: 0, forS: 1 });
    const right = offsetAim(north.clone(), { upRad: 0, rightRad: 0.35, forS: 1 });
    expect(angleBetweenRad(up, north)).toBeCloseTo(0.35);
    expect(up.y).toBeGreaterThan(0);
    expect(right.x).toBeLessThan(0); // +X to lewe skrzydło
  });
});
