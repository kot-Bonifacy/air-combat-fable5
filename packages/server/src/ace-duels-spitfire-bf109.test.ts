import { expect, it } from 'vitest';
import { ACE_DUEL_SEEDS, aceDuels } from './duel-probe';

// U5, stan sprzed poprawki; etap L3 ma tu wpisać zero rozbić (opis w duel-probe.ts).
it('U5 (L3): asy spitfire i bf109 rozbijają się o ziemię', () => {
  expect(aceDuels('spitfire', 'bf109', ACE_DUEL_SEEDS)).toEqual({
    duels: 20,
    groundCrashes: { spitfire: 1, bf109: 1 },
    unresolved: 8,
  });
}, 60_000);
