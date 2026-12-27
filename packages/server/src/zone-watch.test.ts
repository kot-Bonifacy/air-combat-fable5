import { PLANE_TYPES } from '@air-combat/shared';
import { expect, it } from 'vitest';
import { aceWith, frozenAceT5, withLevels } from './frozen-ace';
import { zoneWatchProbe, type ZoneEnemy, type ZoneWatchStats } from './zone-watch-probe';

// docs/bot-as-v3.md, T7: as, który czeka w strefie, ma prędkość do walki, gdy nadleci rozpędzony wróg.

const SEEDS = [1, 2, 3, 4];

function watch(enemy: ZoneEnemy): ZoneWatchStats[] {
  return PLANE_TYPES.map((type) => zoneWatchProbe(type, type, enemy, SEEDS));
}

it.each(['człowiek', 'po-t3'] as const)('as czekający w strefie wygrywa co najmniej 2 razy na 3 i jej nie opuszcza, wróg: %s', (enemy) => {
  const stats = watch(enemy);
  const sum = (of: (s: ZoneWatchStats) => number): number => stats.reduce((total, s) => total + of(s), 0);
  expect(sum((s) => s.won)).toBeGreaterThanOrEqual(2 * sum((s) => s.lost + s.bothLost));
  for (const { inZoneFrac } of stats) expect(inZoneFrac).toBeGreaterThan(0.9);
}, 60_000);

it('w strefie as jest szybszy niż as po T5, który krążył nad samym środkiem', () => {
  const before = withLevels({ as: frozenAceT5() }, () => zoneWatchProbe('bf109', 'bf109', 'trudny', SEEDS));
  expect(zoneWatchProbe('bf109', 'bf109', 'trudny', SEEDS).watchKmh).toBeGreaterThan(before.watchKmh + 15);
}, 60_000);

it('as po T5 to bieżący as bez łagodnego zakrętu', () => {
  expect(frozenAceT5()).toEqual(aceWith({ patrolTurnDeg: 0 }));
});
