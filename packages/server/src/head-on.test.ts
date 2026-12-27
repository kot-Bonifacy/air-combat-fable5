import { PLANE_TYPES } from '@air-combat/shared';
import { expect, it } from 'vitest';
import { ACE_DUEL_SEEDS } from './duel-probe';
import { frozenAceT4, withLevels } from './frozen-ace';
import { headOnProbe, humanHeadOnProbe } from './head-on-probe';
import { levelProbe } from './level-probe';

// docs/bot-as-v3.md, T5: w czołówce o ogniu i uniku decydują próby manewrów. Przeciwnik w sondzie nie ustępuje.

const PAIRS = [
  ['bf109', 'spitfire'],
  ['zero', 'spitfire'],
  ['bf109', 'zero'],
  ['bf109', 'bf109'],
  ['spitfire', 'bf109'],
  ['spitfire', 'zero'],
] as const;

it('as ginie w czołówkach wyraźnie rzadziej niż według samych reguł i się nie zderza', () => {
  const deaths = (): number =>
    PAIRS.reduce((sum, [ace, enemy]) => {
      const stats = headOnProbe(ace, enemy, ACE_DUEL_SEEDS);
      expect(stats.collisions).toBe(0);
      return sum + stats.aceLost + stats.bothShot;
    }, 0);
  expect(deaths()).toBeLessThan(0.7 * withLevels({ as: frozenAceT4() }, deaths));
}, 60_000);

it('w pojedynku Bf 109 asa wygrywa ze Spitfire’em trudnego co najmniej 2 razy na 3', () => {
  const stats = levelProbe({ levels: ['as', 'trudny'], planes: [['bf109'], ['spitfire']] }, ACE_DUEL_SEEDS);
  expect(stats.won[0]).toBeGreaterThan(2 * stats.won[1]);
}, 60_000);

// Człowiek leci prosto na asa i strzela od 550 m, a potem dalej go goni. Do T4 ginęli zawsze obaj: as strącał pierwszy i leciał prosto
// pod ogień wraku, który u człowieka strzela aż do ziemi.
it.each([
  ['na wprost', 0],
  ['z dołu', 600],
])('człowiek %s: as przeżywa i strąca go częściej, niż sam ginie', (_, belowM) => {
  let aceDies = 0;
  let humanDies = 0;
  let passes = 0;
  for (const ace of PLANE_TYPES) {
    for (const human of PLANE_TYPES) {
      const stats = humanHeadOnProbe(ace, human, ACE_DUEL_SEEDS.slice(0, 10), 550, belowM, 60);
      aceDies += stats.aceLost + stats.bothShot + stats.collisions;
      humanDies += stats.enemyLost + stats.bothShot + stats.collisions;
      passes += stats.passes;
    }
  }
  expect(aceDies).toBeLessThanOrEqual(0.15 * passes);
  expect(humanDies).toBeGreaterThan(1.5 * aceDies);
}, 120_000);
