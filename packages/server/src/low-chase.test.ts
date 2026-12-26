import { expect, it } from 'vitest';
import { lowChaseProbe } from './low-chase-probe';

// docs/bot-as-v2.md, §15: wcześniej as prawie nie strzelał do celu niżej niż ok. 200 m nad ziemią.
it.each([60, 150])('as strzela do celu %i m nad terenem i nie rozbija się o ziemię', (heightM) => {
  const stats = lowChaseProbe('as', heightM, [1, 2, 3, 4, 5, 6]);
  expect(stats.shots).toBeGreaterThan(500);
  expect(stats.crashed).toBe(0);
  expect(stats.lowestM).toBeGreaterThan(30);
}, 60_000);
