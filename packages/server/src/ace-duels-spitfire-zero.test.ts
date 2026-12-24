import { expect, it } from 'vitest';
import { ACE_DUEL_SEEDS, aceDuels } from './duel-probe';

// U5, stan sprzed poprawki; etap L3 ma tu wpisać zero rozbić (opis w duel-probe.ts).
it('U5 (L3): asy spitfire i zero rozbijają się o ziemię', () => {
  expect(aceDuels('spitfire', 'zero', ACE_DUEL_SEEDS)).toEqual({
    duels: 20,
    groundCrashes: { zero: 1 },
    unresolved: 7,
  });
}, 60_000);
