import { describe, expect, it } from 'vitest';
import { FIXED_DT_S, MS_TO_KMH } from '../constants';
import { Instructor, createPilotDemands } from '../instructor/instructor';
import { SPITFIRE_MK2 as plane } from '../planes/loader';
import { createPilotCommand } from '../testing/landing-probe';
import {
  createHiddenPilotState,
  resetHiddenPilotState,
  restoreHiddenPilotState,
  saveHiddenPilotState,
  stepPilotedPlane,
} from '../world/piloted-plane';
import { createTerrain } from '../world/terrain';
import { stepGear } from './gear';
import { createSimPlane, pilotStep } from './pilot-step';
import { createPlaneState } from './state';

const { extendTimeS, maxExtendKmh } = plane.gear;
const terrain = createTerrain();

function stateAt(iasKmh: number) {
  const state = createPlaneState();
  state.iasMs = iasKmh / MS_TO_KMH;
  return state;
}

describe('ruch podwozia', () => {
  it('wysuwa się i chowa przez extendTimeS', () => {
    const state = stateAt(250);
    const half = Math.round(extendTimeS / 2 / FIXED_DT_S);
    for (let i = 0; i < half; i++) stepGear(state, plane, true, false, FIXED_DT_S);
    expect(state.gearFrac).toBeCloseTo(0.5, 2);
    for (let i = 0; i < half + 2; i++) stepGear(state, plane, true, false, FIXED_DT_S);
    expect(state.gearFrac).toBe(1);
    for (let i = 0; i < 2 * half + 4; i++) stepGear(state, plane, false, false, FIXED_DT_S);
    expect(state.gearFrac).toBe(0);
    expect(state.gearDown).toBe(false);
  });

  it('powyżej prędkości granicznej nie rusza, ale rozpoczęty ruch trwa', () => {
    const state = stateAt(maxExtendKmh + 5);
    stepGear(state, plane, true, false, FIXED_DT_S);
    expect(state.gearDown).toBe(false);
    expect(state.gearFrac).toBe(0);
    state.iasMs = (maxExtendKmh - 5) / MS_TO_KMH;
    stepGear(state, plane, true, false, FIXED_DT_S);
    state.iasMs = (maxExtendKmh + 100) / MS_TO_KMH;
    for (let i = 0; i < (extendTimeS + 1) / FIXED_DT_S; i++) stepGear(state, plane, true, false, FIXED_DT_S);
    expect(state.gearFrac).toBe(1);
  });

  it('na ziemi i tuż nad nią się nie chowa', () => {
    const state = stateAt(100);
    state.gearFrac = 1;
    stepGear(state, plane, false, true, FIXED_DT_S);
    expect(state.gearFrac).toBe(1);
    expect(state.gearDown).toBe(true);
  });

  it('wysunięte wyraźnie hamuje', () => {
    const decelMs = (gearFrac: number) => {
      const sim = createSimPlane();
      sim.state.position.y = 500;
      sim.state.velocity.set(0, 0, 80);
      sim.state.iasMs = 80;
      sim.state.gearFrac = gearFrac;
      for (let i = 0; i < 60; i++) pilotStep(sim, plane, { nDemandG: 1, rollRateRadS: 0, yawRateRadS: 0 }, FIXED_DT_S);
      return 80 - sim.state.velocity.length();
    };
    expect(decelMs(1)).toBeGreaterThan(decelMs(0) + 1);
    expect(decelMs(0.5)).toBeGreaterThan(decelMs(0) + 0.5);
  });

  it('gearFrac należy do ukrytego stanu; nowe życie bierze go ze snapshotowego gearDown', () => {
    const sim = createSimPlane();
    const instructor = new Instructor();
    const hidden = createHiddenPilotState();
    sim.state.gearFrac = 0.4;
    saveHiddenPilotState(sim, instructor, hidden);
    sim.state.gearFrac = 0.9;
    restoreHiddenPilotState(sim, instructor, hidden);
    expect(sim.state.gearFrac).toBe(0.4);
    resetHiddenPilotState(sim, instructor, plane);
    expect(sim.state.gearFrac).toBe(0);
    sim.state.gearDown = true;
    resetHiddenPilotState(sim, instructor, plane);
    expect(sim.state.gearFrac).toBe(1);
  });

  it('zablokowane przez prędkość nie zmienia lotu ani o bit', () => {
    const fly = (gear: boolean) => {
      const sim = createSimPlane();
      sim.state.position.set(8000, 2000, 0);
      sim.state.velocity.set(0, 0, 130);
      sim.state.iasMs = 120;
      const [instructor, demands, command] = [new Instructor(), createPilotDemands(), createPilotCommand()];
      for (let i = 0; i < 300; i++) {
        Object.assign(command, { gear, throttle: 1, rollRight: i < 60 ? 0.5 : 0, aimX: 0.2, aimZ: 0.98 });
        stepPilotedPlane(sim, instructor, plane, demands, command, terrain, FIXED_DT_S, 'test');
      }
      return [...sim.state.position.toArray(), ...sim.state.velocity.toArray(), ...sim.state.orientation.toArray()];
    };
    expect(fly(true)).toEqual(fly(false));
  });
});
