import { expect, it } from 'vitest';
import { ACE_DUEL_SEEDS } from './duel-probe';
import { THREE_EACH, levelProbe } from './level-probe';

// docs/bot-as-v2.md, §12: as ma być wyraźnie skuteczniejszy od trudnego także sam na sam (w §11 było po równo).

it('pojedynki tym samym samolotem: as wygrywa z trudnym co najmniej 3 razy na 2', () => {
  let won = 0;
  let lost = 0;
  for (const type of ['spitfire', 'bf109', 'zero'] as const) {
    const stats = levelProbe({ levels: ['as', 'trudny'], planes: [[type], [type]] }, ACE_DUEL_SEEDS);
    won += stats.won[0];
    lost += stats.won[1];
  }
  expect(won).toBeGreaterThan(1.5 * lost);
}, 60_000);

it('3 na 3: as traci mniej i wchodzi w walkę z przewagą energii', () => {
  const stats = levelProbe({ levels: ['as', 'trudny'], planes: THREE_EACH }, ACE_DUEL_SEEDS);
  expect(stats.lost[1]).toBeGreaterThan(1.5 * stats.lost[0]);
  expect(stats.energyEdgeM / stats.entries).toBeGreaterThan(0);
}, 60_000);
