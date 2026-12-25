import { describe, expect, it } from 'vitest';
import { FIXED_DT_S } from '../constants';
import { A6M2_ZERO, BF109_E, SPITFIRE_MK2 } from '../planes/loader';
import { createTestPlane } from '../testing/fixtures';
import { effectiveThrottle, feedPowerFrac, idlePropDragCd, stepFuelFeed } from './engine-feed';
import { createPlaneState } from './state';

const PLANE = createTestPlane({
  carburettor: { cutBelowG: 0, cutoutS: 1, recoveryS: 2 },
  idlePropCd: 0.01,
  idlePropThrottle: 0.2,
});

function run(nG: number, seconds: number, plane = PLANE, state = createPlaneState()): ReturnType<typeof createPlaneState> {
  state.throttle = 1;
  for (let i = 0; i < Math.round(seconds / FIXED_DT_S); i++) stepFuelFeed(state, plane, nG, FIXED_DT_S);
  return state;
}

describe('zasilanie przy ujemnym G (v3 L6)', () => {
  it('moc trzyma się do połowy cutoutS, a po cutoutS znika', () => {
    expect(feedPowerFrac(run(-1, 0.48))).toBe(1);
    expect(feedPowerFrac(run(-1, 0.75))).toBeCloseTo(0.5, 6);
    expect(feedPowerFrac(run(-1, 1.05))).toBe(0);
  });

  it('po powrocie do dodatniego G pełna moc wraca w połowie recoveryS, a kolejne pchnięcie gasi silnik szybciej', () => {
    const state = run(-1, 2);
    run(1, 0.5, PLANE, state);
    expect(feedPowerFrac(state)).toBeCloseTo(0.5, 6);
    run(1, 0.55, PLANE, state);
    expect(feedPowerFrac(state)).toBe(1);
    run(-1, 0.3, PLANE, state);
    expect(feedPowerFrac(state)).toBeLessThan(0.5);
  });

  it('zero i małe dodatnie G nie przerywają pracy', () => {
    expect(run(0, 5).fuelFeedFrac).toBe(1);
    expect(run(0.3, 5).fuelFeedFrac).toBe(1);
  });

  it('gaźnik mają Spitfire i Zero, Bf 109 ma wtrysk (D4)', () => {
    expect(feedPowerFrac(run(-2, 3, SPITFIRE_MK2))).toBe(0);
    expect(feedPowerFrac(run(-2, 3, A6M2_ZERO))).toBe(0);
    expect(run(-2, 3, BF109_E).fuelFeedFrac).toBe(1);
  });

  it('efektywny gaz: pusty bak i pusty gaźnik dają zero', () => {
    const state = createPlaneState();
    state.throttle = 0.8;
    expect(effectiveThrottle(state)).toBe(0.8);
    state.fuelFeedFrac = 0;
    expect(effectiveThrottle(state)).toBe(0);
    state.fuelFeedFrac = 1;
    state.fuelFrac = 0;
    expect(effectiveThrottle(state)).toBe(0);
  });
});

describe('hamowanie śmigłem (v3 L6)', () => {
  it('pełne bez mocy, liniowo do zera przy idlePropThrottle', () => {
    const state = createPlaneState();
    expect(idlePropDragCd(state, PLANE)).toBe(0.01);
    state.throttle = 0.1;
    expect(idlePropDragCd(state, PLANE)).toBeCloseTo(0.005, 9);
    state.throttle = 0.2;
    expect(idlePropDragCd(state, PLANE)).toBe(0);
  });

  it('hamuje też silnik zgaszony na pełnym gazie: pusty bak, pusty gaźnik, zniszczony', () => {
    const state = createPlaneState();
    state.throttle = 1;
    expect(idlePropDragCd(state, PLANE)).toBe(0);
    expect(idlePropDragCd(state, PLANE, 0)).toBe(0.01);
    state.fuelFeedFrac = 0;
    expect(idlePropDragCd(state, PLANE)).toBe(0.01);
    state.fuelFeedFrac = 1;
    state.fuelFrac = 0;
    expect(idlePropDragCd(state, PLANE)).toBe(0.01);
  });
});
