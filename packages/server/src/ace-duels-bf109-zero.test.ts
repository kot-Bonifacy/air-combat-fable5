import { expect, it } from 'vitest';
import { ACE_DUEL_SEEDS, aceDuels } from './duel-probe';

// U5, stan sprzed poprawki; etap L3 ma tu wpisać zero rozbić (opis w duel-probe.ts).
it('U5 (L3): asy bf109 i zero rozbijają się o ziemię', () => {
  expect(aceDuels('bf109', 'zero', ACE_DUEL_SEEDS)).toEqual({
    duels: 20,
    groundCrashes: { bf109: 1, zero: 2 },
    unresolved: 4,
  });
}, 60_000);
