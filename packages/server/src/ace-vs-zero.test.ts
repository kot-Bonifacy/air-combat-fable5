import { BOT_CONFIG } from '@air-combat/shared';
import { expect, it } from 'vitest';
import { FIGHTS_PER_SEED, runSeed, summarize, type TacticsField } from './tactics-probe';

// docs/bot-as-v3.md, T2: as w Spitfirze i Bf 109 umie zestrzelić Zero. Progi to kryterium etapu: 60 z 80 walk ze słabszymi
// poziomami i co najmniej tyle wygranych, ile przegranych, z trudnym.

const SEEDS = Array.from({ length: 10 }, (_, i) => i + 1);

it.each([
  ['spitfire', 'latwy'],
  ['spitfire', 'normalny'],
  ['spitfire', 'trudny'],
  ['bf109', 'latwy'],
  ['bf109', 'normalny'],
  ['bf109', 'trudny'],
] as const)('%s asa wygrywa z Zerem: poziom %s', (ace, level) => {
  const field: TacticsField = { kind: 'bots', ace, enemy: 'zero', level, enemies: 1 };
  const { won, lost } = summarize(SEEDS.map((seed) => runSeed(field, seed, BOT_CONFIG.levels.as)), 300);
  if (level === 'trudny') expect(won).toBeGreaterThanOrEqual(lost);
  else expect(won).toBeGreaterThanOrEqual(0.75 * SEEDS.length * FIGHTS_PER_SEED);
}, 60_000);
