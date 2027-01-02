import { describe, expect, it } from 'vitest';
import { barFrac, planeFactsOf, type PlaneFacts } from '../packages/client/src/menu/plane-facts';
import { MS_TO_KMH } from '../packages/shared/src/constants';
import { PLANE_TYPES, planeConfigOf } from '../packages/shared/src/planes/plane-type';
import { bestSteadyClimbPoint, sustainedTurnTest, topSpeedTest } from '../packages/shared/src/testing/maneuvers';

// Osiągi z ekranu „Samoloty” mają być prawdziwe: po strojeniu fizyki poprawić `facts` w client/src/planes.
describe.each(PLANE_TYPES)('osiągi na ekranie „Samoloty”: %s', (type) => {
  const facts = planeFactsOf(type);
  const plane = planeConfigOf(type);

  it('zgadzają się z harnessem fizyki co do ostatniej pokazanej cyfry', () => {
    expect(facts.speedKmh).toBe(Math.round(topSpeedTest(plane, 3000) * MS_TO_KMH));
    expect(facts.turnS).toBeCloseTo(sustainedTurnTest(plane, 500).turnTimeS, 1);
    expect(facts.climbMs).toBeCloseTo(bestSteadyClimbPoint(plane, 100).rocMs, 1);
  });

  it('mieszczą się na słupkach', () => {
    for (const [fact, value] of Object.entries(facts) as [keyof PlaneFacts, number][]) {
      expect(barFrac(fact, value)).toBeGreaterThan(0.1);
      expect(barFrac(fact, value)).toBeLessThan(1);
    }
  });
});
