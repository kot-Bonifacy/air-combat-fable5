import { BOT_CONFIG } from '@air-combat/shared';
import { expect, it } from 'vitest';
import { aceWith } from './frozen-ace';
import { runSeed, summarize, type FieldSummary, type TacticsField } from './tactics-probe';

// docs/bot-as-v3.md, T3: wróg nie schodzi z czołówki, jak nieustępliwy gracz. O wyniku decyduje to, kto pierwszy ustawi nos.

const SEEDS = Array.from({ length: 10 }, (_, i) => i + 1);

function against(ace: 'spitfire' | 'bf109' | 'zero', enemy: 'spitfire' | 'bf109' | 'zero', level = BOT_CONFIG.levels.as): FieldSummary {
  const field: TacticsField = { kind: 'bots', ace, enemy, level: 'uparty', enemies: 1 };
  return summarize(SEEDS.map((seed) => runSeed(field, seed, level)), 300);
}

it.each([
  ['spitfire', 'spitfire'],
  ['bf109', 'bf109'],
  ['zero', 'zero'],
] as const)('as wygrywa z upartym w takim samym samolocie co najmniej 3 razy na 2: %s', (ace, enemy) => {
  const { won, lost } = against(ace, enemy);
  expect(won).toBeGreaterThanOrEqual(1.5 * lost);
}, 60_000);

it('Spitfire asa przeżywa czołówki z działkami częściej niż bez celowania w dół i wcześniejszego obrotu', () => {
  const before = aceWith({ headOnNoseDeg: 0, headOnFloorM: 0 });
  const wonBefore = against('spitfire', 'zero', before).won;
  expect(against('spitfire', 'zero').won).toBeGreaterThan(1.3 * wonBefore);
}, 60_000);
