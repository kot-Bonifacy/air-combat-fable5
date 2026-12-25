import { Quaternion } from 'three';
import { describe, expect, it } from 'vitest';
import type { PilotDemands } from '../instructor/instructor';
import { createTestPlane } from '../testing/fixtures';
import { maxRollRateRadS } from './envelope';
import { createSimPlane, pilotStep, type PilotTickResult } from './pilot-step';
import { FIXED_DT_S } from '../constants';

// Skutki uszkodzeń w pilotStep (faza 22): degradacja osiągów względem sprawnego samolotu.
// Niezmiennik tożsamości (sprawny == jak dawniej) pilnują złote testy i istniejące suity —
// tu sprawdzamy, że poziomy stref RZECZYWIŚCIE pogarszają lot.

const plane = createTestPlane();

/** Sim w warunkach przelotowych (1000 m, 120 m/s wzdłuż +Z), z opcjonalnymi poziomami uszkodzeń. */
function makeSim(levels: number[] | null) {
  const sim = createSimPlane();
  sim.state.position.set(0, 1000, 0);
  sim.state.velocity.set(0, 0, 120);
  sim.state.orientation.copy(new Quaternion()); // forward = +Z
  sim.state.iasMs = 120;
  sim.state.throttle = 1;
  sim.damageLevels = levels;
  return sim;
}

const cruise: PilotDemands = { nDemandG: 1, rollRateRadS: 0, yawRateRadS: 0 };

function thrustMag(tick: PilotTickResult): number {
  const c = tick.contributions.find((x) => x.name === 'ciąg');
  return c ? c.force.length() : 0;
}

const lvl = (engine = 0, cockpit = 0, tank = 0, wingL = 0, wingR = 0, tail = 0): number[] => [
  engine,
  cockpit,
  tank,
  wingL,
  wingR,
  tail,
];

describe('pilotStep — skutki uszkodzeń', () => {
  it('zniszczony silnik → ciąg spada do ~0 (da się tylko szybować)', () => {
    const healthy = thrustMag(pilotStep(makeSim(null), plane, cruise, FIXED_DT_S));
    const dead = thrustMag(pilotStep(makeSim(lvl(3)), plane, cruise, FIXED_DT_S));
    expect(healthy).toBeGreaterThan(1000);
    expect(dead).toBeLessThan(1e-6);
  });

  it('uszkodzony silnik poziom 1/2 → ciąg malejący progowo', () => {
    const full = thrustMag(pilotStep(makeSim(lvl(0)), plane, cruise, FIXED_DT_S));
    const mid = thrustMag(pilotStep(makeSim(lvl(1)), plane, cruise, FIXED_DT_S));
    const low = thrustMag(pilotStep(makeSim(lvl(2)), plane, cruise, FIXED_DT_S));
    expect(mid).toBeCloseTo(full * 0.6, 3);
    expect(low).toBeCloseTo(full * 0.3, 3);
  });

  it('przy małej prędkości ciąg uszkodzonego silnika maleje jak moc^(2/3), bez podwójnego liczenia', () => {
    const thrustAt5Ms = (levels: number[] | null): number => {
      const sim = makeSim(levels);
      sim.state.velocity.set(0, 0, 5);
      return thrustMag(pilotStep(sim, plane, cruise, FIXED_DT_S));
    };
    const full = thrustAt5Ms(null);
    expect(thrustAt5Ms(lvl(1))).toBeCloseTo(full * 0.6 ** (2 / 3), 3);
    expect(thrustAt5Ms(lvl(2))).toBeCloseTo(full * 0.3 ** (2 / 3), 3);
    expect(thrustAt5Ms(lvl(3))).toBe(0);
  });

  it('ciężko uszkodzone skrzydło → ściąganie w jego stronę, równe części dostępnych lotek', () => {
    const pullTo = (levels: number[]): number => {
      const sim = makeSim(levels);
      pilotStep(sim, plane, cruise, FIXED_DT_S);
      return sim.state.angularRates.roll;
    };
    const expected = (2 / 3) * plane.damage.wingRollBiasFullFrac * maxRollRateRadS(makeSim(null).state.iasMs, plane);
    expect(pullTo(lvl(0, 0, 0, 0, 2, 0))).toBeCloseTo(expected, 6);
    expect(pullTo(lvl(0, 0, 0, 2, 0, 0))).toBeCloseTo(-expected, 6);
  });

  it('sprawny samolot przy neutralnym sterze → brak biasu roll', () => {
    const sim = makeSim(null);
    pilotStep(sim, plane, cruise, FIXED_DT_S);
    expect(sim.state.angularRates.roll).toBeCloseTo(0, 6);
  });

  it('uszkodzony ogon → mniejsze osiągalne przeciążenie (autorytet pitch)', () => {
    const pull: PilotDemands = { nDemandG: 5, rollRateRadS: 0, yawRateRadS: 0 };
    const healthy = pilotStep(makeSim(null), plane, pull, FIXED_DT_S);
    const tail = pilotStep(makeSim(lvl(0, 0, 0, 0, 0, 3)), plane, pull, FIXED_DT_S);
    expect(tail.nClampedG).toBeLessThan(healthy.nClampedG);
  });

  it('przebity zbiornik → szybsze zużycie paliwa (wyciek)', () => {
    const healthy = makeSim(null);
    const leak = makeSim(lvl(0, 0, 1));
    pilotStep(healthy, plane, cruise, FIXED_DT_S);
    pilotStep(leak, plane, cruise, FIXED_DT_S);
    const dropHealthy = 1 - healthy.state.fuelFrac;
    const dropLeak = 1 - leak.state.fuelFrac;
    expect(dropLeak).toBeCloseTo(dropHealthy * 4, 8); // tankLeakDrainFactor = 4
  });

  it('uszkodzone skrzydło → mniejsze dostępne n (spadek clMax)', () => {
    const pull: PilotDemands = { nDemandG: 6, rollRateRadS: 0, yawRateRadS: 0 };
    const healthy = pilotStep(makeSim(null), plane, pull, FIXED_DT_S);
    const wing = pilotStep(makeSim(lvl(0, 0, 0, 3, 0, 0)), plane, pull, FIXED_DT_S);
    expect(wing.nAvailG).toBeLessThan(healthy.nAvailG);
  });
});
