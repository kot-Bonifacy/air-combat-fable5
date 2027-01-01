import { describe, expect, it } from 'vitest';
import { FIXED_DT_S, MS_TO_KMH } from '../constants';
import { createPilotDemands } from '../instructor/instructor';
import { A6M2_ZERO, BF109_E, SPITFIRE_MK2, type PlaneConfig } from '../planes/loader';
import { tasForIasMs } from '../testing/combat-maneuvers';
import { FULL_RUDDER_SLIP_DEG, maxYawRateRadS, sideslipFrac } from './envelope';
import { createSimPlane, pilotStep, type SimPlane } from './pilot-step';

// Opór kadłuba ustawionego bokiem (docs/fizyka-lotu.md, 5.2).

const ALTITUDE_M = 1500;

/** Lot przy 400 km/h IAS ze ślizgiem `slipDeg` (tor odchylony w bok, nos na +Z). */
function slippingSim(slipDeg = 0): SimPlane {
  const sim = createSimPlane();
  const iasMs = 400 / MS_TO_KMH;
  const tasMs = tasForIasMs(iasMs, ALTITUDE_M);
  const slipRad = (slipDeg * Math.PI) / 180;
  sim.state.position.set(0, ALTITUDE_M, 0);
  sim.state.velocity.set(tasMs * Math.sin(slipRad), 0, tasMs * Math.cos(slipRad));
  sim.state.iasMs = iasMs;
  sim.state.throttle = 0.7;
  return sim;
}

/** Cd dodany przez sam ślizg, przy sterach w neutrum. */
function slipCd(plane: PlaneConfig, slipDeg: number): number {
  const cdAt = (deg: number): number => {
    const tick = pilotStep(slippingSim(deg), plane, createPilotDemands(), FIXED_DT_S);
    const drag = tick.contributions.find((c) => c.name === 'opór');
    if (!drag) throw new Error('brak oporu w bilansie sił');
    return drag.force.length() / (tick.qPa * plane.wingAreaM2);
  };
  return cdAt(slipDeg) - cdAt(0);
}

/** Prędkość stracona przy pełnym sterze trzymanym `holdS` ponad lot ze sterem w neutrum [km/h na s] i ślizg na końcu. */
function heldRudder(plane: PlaneConfig, holdS: number): { costKmhPerS: number; endSlipFrac: number } {
  const fly = (rudderFrac: number): SimPlane => {
    const sim = slippingSim();
    const demands = createPilotDemands();
    for (let t = 0; t < holdS; t += FIXED_DT_S) {
      demands.yawRateRadS = rudderFrac * maxYawRateRadS(sim.state, plane);
      pilotStep(sim, plane, demands, FIXED_DT_S);
    }
    return sim;
  };
  const straight = fly(0);
  const slipping = fly(1);
  return {
    costKmhPerS: ((straight.state.iasMs - slipping.state.iasMs) * MS_TO_KMH) / holdS,
    endSlipFrac: sideslipFrac(slipping.state),
  };
}

describe.each([
  ['Spitfire', SPITFIRE_MK2],
  ['Bf 109', BF109_E],
  ['Zero', A6M2_ZERO],
])('opór ślizgu: %s', (_label, plane) => {
  it('pełny ster trzymany przy 400 km/h kosztuje 1,5–3 km/h na sekundę', () => {
    const { costKmhPerS, endSlipFrac } = heldRudder(plane, 6);
    expect(costKmhPerS).toBeGreaterThan(1.5);
    expect(costKmhPerS).toBeLessThan(3);
    // stała odniesienia ma odpowiadać temu, co model naprawdę daje przy pełnym sterze
    expect(endSlipFrac).toBeGreaterThan(0.85);
  });

  it('rośnie z kwadratem ślizgu, jednakowo w obie strony, i nasyca się powyżej pełnego steru', () => {
    const full = slipCd(plane, FULL_RUDDER_SLIP_DEG);
    expect(full).toBeCloseTo(plane.ctrlDragK.slip, 6);
    expect(slipCd(plane, FULL_RUDDER_SLIP_DEG / 2) / full).toBeCloseTo(0.25, 2);
    expect(slipCd(plane, -FULL_RUDDER_SLIP_DEG)).toBeCloseTo(full, 9);
    expect(slipCd(plane, 60)).toBeCloseTo(full, 6);
  });
});
