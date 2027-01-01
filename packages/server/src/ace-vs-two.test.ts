import { BOT_CONFIG, PLANE_TYPES } from '@air-combat/shared';
import { expect, it } from 'vitest';
import { runSeed, summarize } from './tactics-probe';

// docs/bot-as-v3.md, T7: sam przeciw dwóm nieustępliwym as przed v3 przegrywał prawie zawsze (tym samym samolotem 20 : 899), a dziś wygrywa częściej, niż ginie.

const SEEDS = [1, 2, 3, 4, 5];

it('as sam przeciw dwóm upartym w takich samych samolotach wygrywa częściej, niż ginie', () => {
  const results = PLANE_TYPES.flatMap((type) =>
    SEEDS.map((seed) => runSeed({ kind: 'bots', ace: type, enemy: type, level: 'uparty', enemies: 2 }, seed, BOT_CONFIG.levels.as)),
  );
  const { won, lost } = summarize(results, 300);
  expect(won).toBeGreaterThan(lost);
}, 60_000);
