import { expect, it } from 'vitest';
import { ACE_DUEL_SEEDS, BALANCE_DUEL_SEEDS, DUEL_BALANCE, aceDuels } from './duel-probe';

it.each(['trudny', 'as'] as const)('U5 (L3, kryterium), %s: spitfire i bf109 nie rozbijają się o ziemię', (level) => {
  const seeds = level === 'as' ? ACE_DUEL_SEEDS : BALANCE_DUEL_SEEDS;
  const stats = aceDuels('spitfire', 'bf109', seeds, level);
  expect(stats.duels).toBe(2 * seeds.length);
  expect(stats.groundCrashes).toEqual({});
  // docs/bot-as-v2.md, A1: dwa asy robiące ten sam unik czołówki wpadały na siebie
  // od T5 as robi unik w ostatniej chwili; zderzeń w całej walce jest mniej niż wcześniej (docs/bot-as-v3.md)
  expect(stats.firstMergeCollisions).toBeLessThanOrEqual(level === 'as' ? 1 : 0);
  // A2: as odzyskuje prędkość w zakręcie na wroga, zamiast pokazywać mu ogon
  for (const frac of Object.values(stats.tailShownFrac)) expect(frac).toBeLessThan(0.05);
  expect(stats.collisions).toBeLessThanOrEqual(DUEL_BALANCE.maxCollisions);
  if (level === 'as') return; // atak z 2000 m przesuwa balans samolotów (docs/bot-as-v2.md, §11)
  // A4: walki się rozstrzygają, a słabsza strona też wygrywa
  expect(Math.min(stats.shotDown.spitfire ?? 0, stats.shotDown.bf109 ?? 0)).toBeGreaterThanOrEqual(DUEL_BALANCE.minWins['spitfire-bf109']);
  expect(stats.unresolved).toBeLessThanOrEqual(DUEL_BALANCE.maxUnresolved);
}, 60_000);
