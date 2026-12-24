import { expect, it } from 'vitest';
import { ACE_DUEL_SEEDS, aceDuels } from './duel-probe';

// U5, stan po L2, przed poprawką L3. Zero rozbić to tu przypadek: na 40 ziarnach ta para nadal się rozbija
// (docs/fizyka-v3-poprawki.md, „Wynik L2”).
it('U5 (L3): pojedynki asów bf109 i zero', () => {
  expect(aceDuels('bf109', 'zero', ACE_DUEL_SEEDS)).toEqual({
    duels: 20,
    groundCrashes: {},
    unresolved: 7,
  });
}, 60_000);
