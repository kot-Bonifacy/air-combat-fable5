import { expect, it } from 'vitest';
import { ACE_DUEL_SEEDS } from './duel-probe';
import { headOnProbe, humanHeadOnProbe } from './head-on-probe';
import { levelProbe } from './level-probe';

// docs/bot-as-v3.md, T2: w czołówce as strzela do ostatniej chwili w każdym samolocie. Przeciwnik w sondzie nie ustępuje.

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
  ['spitfire', 'zero'],
] as const)('as strzela w czołówce i nie ginie w niej sam: %s przeciw %s', (ace, enemy) => {
  const stats = headOnProbe(ace, enemy, ACE_DUEL_SEEDS);
  expect(stats.aceFired).toBe(stats.passes);
  expect(stats.enemyLost + stats.bothShot).toBeGreaterThanOrEqual(0.9 * stats.passes);
  expect(stats.collisions).toBe(0);
}, 60_000);

it('w pojedynku Bf 109 asa wygrywa ze Spitfire’em trudnego co najmniej 2 razy na 3', () => {
  const stats = levelProbe({ levels: ['as', 'trudny'], planes: [['bf109'], ['spitfire']] }, ACE_DUEL_SEEDS);
  expect(stats.won[0]).toBeGreaterThan(2 * stats.won[1]);
}, 60_000);

// docs/bot-as-v3.md, T3: przeciwnik poniżej asa. Odrzucona wersja obracała się na plecy z daleka, chybiała i as ginął sam.

it.each([
  ['spitfire', 'spitfire'],
  ['bf109', 'spitfire'],
  ['zero', 'bf109'],
] as const)('człowiek 600 m niżej nie wygrywa czołówki: %s przeciw %s', (ace, human) => {
  const stats = humanHeadOnProbe(ace, human, ACE_DUEL_SEEDS, 550, 600);
  expect(stats.enemyLost + stats.bothShot).toBeGreaterThanOrEqual(0.8 * stats.passes);
  expect(stats.aceLost).toBeLessThanOrEqual(0.1 * stats.passes);
}, 60_000);

// Z człowiekiem tak samo, bo wymiana samolot za samolot to dla asa dobry wynik (bot-as-v2.md, §14).

it.each([
  ['zero', 'zero'],
  ['zero', 'bf109'],
  ['bf109', 'bf109'],
  ['spitfire', 'spitfire'],
  ['spitfire', 'bf109'],
  ['spitfire', 'zero'],
] as const)('z człowiekiem as nie schodzi z czołówki: %s przeciw %s', (ace, human) => {
  const stats = humanHeadOnProbe(ace, human, ACE_DUEL_SEEDS, 550);
  expect(stats.aceFired).toBe(stats.passes);
  expect(stats.enemyLost + stats.bothShot).toBeGreaterThanOrEqual(0.9 * stats.passes);
  expect(stats.aceLost + stats.collisions).toBeLessThanOrEqual(0.1 * stats.passes);
}, 60_000);
