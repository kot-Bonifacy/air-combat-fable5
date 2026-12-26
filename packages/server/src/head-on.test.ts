import { expect, it } from 'vitest';
import { ACE_DUEL_SEEDS } from './duel-probe';
import { headOnProbe } from './head-on-probe';
import { levelProbe } from './level-probe';

// docs/bot-as-v2.md, §13: as nie schodzi z czołówki, w której ma wyraźną przewagę. Przeciwnik w sondzie nie ustępuje.

it('Bf 109 asa wygrywa czołówki ze Spitfire’em i się z nim nie zderza', () => {
  const stats = headOnProbe('bf109', 'spitfire', ACE_DUEL_SEEDS);
  expect(stats.collisions).toBe(0);
  expect(stats.enemyLost).toBeGreaterThanOrEqual(0.9 * stats.passes);
  expect(stats.aceLost + stats.bothShot).toBeLessThanOrEqual(0.1 * stats.passes);
}, 60_000);

it.each([
  ['zero', 'spitfire'],
  ['bf109', 'zero'],
  ['bf109', 'bf109'],
  ['spitfire', 'bf109'],
] as const)('bez wyraźnej przewagi as schodzi z drogi: %s przeciw %s', (ace, enemy) => {
  const stats = headOnProbe(ace, enemy, ACE_DUEL_SEEDS);
  expect(stats.collisions + stats.bothShot).toBe(0);
  expect(stats.aceLost).toBeLessThan(0.3 * stats.passes);
}, 60_000);

it('w pojedynku Bf 109 asa wygrywa ze Spitfire’em trudnego co najmniej 2 razy na 3', () => {
  const stats = levelProbe({ levels: ['as', 'trudny'], planes: [['bf109'], ['spitfire']] }, ACE_DUEL_SEEDS);
  expect(stats.won[0]).toBeGreaterThan(2 * stats.won[1]);
}, 60_000);
