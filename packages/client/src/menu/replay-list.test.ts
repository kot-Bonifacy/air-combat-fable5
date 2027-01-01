import type { ReplaySummary } from '@air-combat/shared';
import { describe, expect, it } from 'vitest';
import { clock, hourOf, replayDays, sidesOf } from './replay-list';

const replay = (at: Date, over: Partial<ReplaySummary> = {}): ReplaySummary =>
  ({ id: at.toISOString(), startedAt: at.toISOString(), mode: 'ffa', youId: 1, pilots: [], ...over }) as unknown as ReplaySummary;

describe('lista powtórek', () => {
  it('grupuje walki dniami czasu lokalnego', () => {
    const now = new Date(2026, 11, 27, 0, 30);
    const list = [
      replay(new Date(2026, 11, 27, 0, 10)),
      replay(new Date(2026, 11, 26, 23, 50)),
      replay(new Date(2026, 11, 26, 8, 0)),
      replay(new Date(2026, 11, 20, 12, 0)),
      replay(new Date(2025, 11, 26, 12, 0)),
    ];
    const days = replayDays(list, now);
    expect(days.map((d) => d.replays.length)).toEqual([1, 2, 1, 1]);
    expect(days.slice(0, 2).map((d) => d.title)).toEqual(['Dziś', 'Wczoraj']);
    expect(days[2]!.title).toContain('20 grudnia');
    expect(days[2]!.title).not.toContain('2026');
    expect(days[3]!.title).toContain('2025');
    expect(hourOf(list[1]!)).toBe('23:50');
  });

  it('w trybie drużynowym podaje siły, własna strona pierwsza', () => {
    const pilots = [
      { id: 1, faction: 1 },
      { id: 2, faction: 0 },
      { id: 3, faction: 0 },
    ] as ReplaySummary['pilots'];
    expect(sidesOf(replay(new Date(), { mode: 'team', pilots }))).toBe('drużynowy, 1 na 2');
  });

  it('czas w minutach i sekundach', () => {
    expect([0, 59.9, 61, 754].map(clock)).toEqual(['0:00', '0:59', '1:01', '12:34']);
  });
});
