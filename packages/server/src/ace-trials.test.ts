import { BOT_CONFIG, PLANE_TYPES, type BotDifficulty } from '@air-combat/shared';
import { expect, it } from 'vitest';
import { aceWith, frozenAceT4 } from './frozen-ace';
import { runSeed, summarize, type EnemyLevel, type FieldSummary } from './tactics-probe';

// docs/bot-as-v3.md, T5: as, który sprawdza manewry w symulacji, wygrywa z najtrudniejszymi przeciwnikami częściej niż same reguły.

const SEEDS = [1, 2, 3, 4, 5];

/** Pojedynki tym samym samolotem. */
function duels(level: EnemyLevel, ace: BotDifficulty): FieldSummary {
  const results = PLANE_TYPES.flatMap((type) =>
    SEEDS.map((seed) => runSeed({ kind: 'bots', ace: type, enemy: type, level, enemies: 1 }, seed, ace)),
  );
  return summarize(results, 300);
}

it.each(['uparty', 'po-t3'] as const)('próby manewrów wygrywają więcej niż same reguły, przeciwnik: %s', (level) => {
  const trials = duels(level, BOT_CONFIG.levels.as);
  const rules = duels(level, frozenAceT4());
  expect(trials.won).toBeGreaterThan(rules.won);
  expect(trials.lost).toBeLessThan(0.8 * rules.lost);
}, 120_000);

it('as po T4 to bieżący as bez prób i bez łagodnego zakrętu w strefie', () => {
  expect(frozenAceT4()).toEqual(aceWith({ trialRangeM: 0, trialPeriodS: 0, patrolTurnDeg: 0 }));
});
