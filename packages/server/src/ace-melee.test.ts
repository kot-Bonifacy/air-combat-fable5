import { expect, it } from 'vitest';
import { ACE_DUEL_SEEDS, aceMelee } from './duel-probe';

// docs/bot-as-v2.md, A4: po A3 Bf 109 rozbijał się o górę w 6 z 240 walk, wspinając się do strefy bez prędkości.
it.each([
  ['każdy na każdego', false],
  ['drużynowo', true],
])('sześć asów, %s: nikt sprawny nie rozbija się o ziemię, a walka trwa', (_, teams) => {
  const stats = aceMelee(teams, ACE_DUEL_SEEDS);
  expect(stats.planes).toBe(6 * ACE_DUEL_SEEDS.length);
  expect(stats.healthyCrashes).toBe(0);
  expect(stats.lost).toBeGreaterThan(stats.planes / 3);
}, 60_000);
