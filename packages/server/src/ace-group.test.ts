import { BOT_CONFIG, type BotDifficulty } from '@air-combat/shared';
import { expect, it } from 'vitest';
import { aceWith, frozenAceT3 } from './frozen-ace';
import { runSeed, type TacticsField } from './tactics-probe';

// docs/bot-as-v3.md, T4: w grupie atakuje każdy as, a ciężko uszkodzony nie odwraca się ogonem do wroga.

const SEEDS = Array.from({ length: 8 }, (_, i) => i + 1);
const GROUPS: TacticsField[] = [
  { kind: 'group', ace: 'spitfire', enemy: 'spitfire', level: 'po-t3', size: 3 },
  { kind: 'group', ace: 'bf109', enemy: 'bf109', level: 'po-t3', size: 2 },
  { kind: 'group', ace: 'zero', enemy: 'spitfire', level: 'uparty', size: 2 },
];

/** Suma wyników: straty wroga minus własne, w częściach grupy. */
function score(fields: readonly TacticsField[], ace: BotDifficulty): number {
  return fields.flatMap((field) => SEEDS.flatMap((seed) => runSeed(field, seed, ace))).reduce((sum, f) => sum + f.points, 0);
}

it('grupa asów, w której strzela każdy, traci mniej niż grupa ze skrzydłowym czekającym 1000 m dalej', () => {
  // na samych regułach: próby manewrów (T5) zmniejszają tę różnicę do 2 punktów na 80 walk, za mało na ten zestaw
  const rules = { trialRangeM: 0 };
  expect(score(GROUPS, aceWith(rules))).toBeGreaterThan(score(GROUPS, aceWith({ ...rules, wingmanRangeM: 1000 })));
}, 60_000);

it('grupa asów wygrywa z grupą asów po T3', () => {
  const versusOld = GROUPS.filter((field) => field.kind === 'group' && field.level === 'po-t3');
  expect(score(versusOld, BOT_CONFIG.levels.as)).toBeGreaterThan(0);
  expect(score(versusOld, frozenAceT3())).toBe(0);
}, 60_000);
