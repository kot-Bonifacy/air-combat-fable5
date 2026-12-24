import { expect, it } from 'vitest';
import { ACE_DUEL_SEEDS, aceDuels } from './duel-probe';

it('U5 (L3, kryterium): asy spitfire i bf109 nie rozbijają się o ziemię', () => {
  const stats = aceDuels('spitfire', 'bf109', ACE_DUEL_SEEDS);
  expect(stats.duels).toBe(2 * ACE_DUEL_SEEDS.length);
  expect(stats.groundCrashes).toEqual({});
}, 60_000);
