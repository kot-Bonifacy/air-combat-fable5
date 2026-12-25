import { expect, it } from 'vitest';
import { ACE_DUEL_SEEDS, DUEL_BALANCE, aceDuels } from './duel-probe';

it('U5 (L3, kryterium): asy spitfire i bf109 nie rozbijają się o ziemię', () => {
  const stats = aceDuels('spitfire', 'bf109', ACE_DUEL_SEEDS);
  expect(stats.duels).toBe(2 * ACE_DUEL_SEEDS.length);
  expect(stats.groundCrashes).toEqual({});
  // docs/bot-as-v2.md, A1: dwa asy robiące ten sam unik czołówki wpadały na siebie
  expect(stats.firstMergeCollisions).toBe(0);
  // A2: as odzyskuje prędkość w zakręcie na wroga, zamiast pokazywać mu ogon
  for (const frac of Object.values(stats.tailShownFrac)) expect(frac).toBeLessThan(0.05);
  // A4: walki się rozstrzygają, a słabsza strona też wygrywa
  expect(Math.min(stats.shotDown.spitfire ?? 0, stats.shotDown.bf109 ?? 0)).toBeGreaterThanOrEqual(DUEL_BALANCE.minWins);
  expect(stats.unresolved).toBeLessThanOrEqual(DUEL_BALANCE.maxUnresolved);
  expect(stats.collisions).toBeLessThanOrEqual(DUEL_BALANCE.maxCollisions);
}, 60_000);
