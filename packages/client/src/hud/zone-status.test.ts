import { describe, expect, it } from 'vitest';
import type { MatchMode, StandingsMessage } from '@air-combat/shared';
import { zoneStatus } from './zone-status';

/** `seconds` = pary [frakcja, sekundy kontroli], po jednej na pilota. */
function game(mode: MatchMode, faction: number | null, controlling: number | null, seconds: [number, number][], occupied = controlling !== null) {
  const rows = seconds.map(([f, zoneSeconds], id) => ({ id, faction: f, zoneSeconds }));
  return { mode, faction, resultsShown: false, standings: { mode, rows, zone: { controlling, occupied } } as unknown as StandingsMessage };
}

describe('pasek strefy', () => {
  it('nie ma go przed tabelą, bez strefy i pod wynikami', () => {
    const shown = game('ffa', 1, null, [[1, 0]]);
    expect(zoneStatus(shown)).not.toBeNull();
    expect(zoneStatus({ ...shown, resultsShown: true })).toBeNull();
    expect(zoneStatus({ ...shown, standings: null })).toBeNull();
    expect(zoneStatus({ ...shown, standings: { ...shown.standings, zone: undefined } as unknown as StandingsMessage })).toBeNull();
  });

  it('gracz: własny czas po prawej, najlepszy z wrogów po lewej', () => {
    expect(zoneStatus(game('ffa', 1, 1, [[1, 40], [2, 10], [3, 25]]))).toEqual({ state: 'own', rightS: 40, leftS: 25, teams: false });
    expect(zoneStatus(game('ffa', 1, 3, [[1, 40], [3, 25]]))?.state).toBe('enemy');
  });

  it('bez panującego: sporna, gdy ktoś w niej jest, inaczej wolna', () => {
    expect(zoneStatus(game('ffa', 1, null, [[1, 0]], true))?.state).toBe('contested');
    expect(zoneStatus(game('ffa', 1, null, [[1, 0]], false))?.state).toBe('neutral');
  });

  it('widz: drużyna A po lewej, B po prawej, niezależnie od czasu', () => {
    const teams: [number, number][] = [[0, 10], [0, 10], [1, 60]];
    expect(zoneStatus(game('team', null, 1, teams))).toEqual({ state: 'own', rightS: 60, leftS: 10, teams: true });
    expect(zoneStatus(game('team', null, 0, teams))?.state).toBe('enemy');
  });

  it('widz w walce każdy z każdym: dwaj z największym czasem, przy remisie niższy numer pierwszy', () => {
    expect(zoneStatus(game('ffa', null, 7, [[4, 5], [7, 30], [9, 12]]))).toEqual({ state: 'enemy', rightS: 12, leftS: 30, teams: true });
    expect(zoneStatus(game('ffa', null, 4, [[7, 0], [4, 0]]))?.state).toBe('enemy');
    expect(zoneStatus(game('ffa', null, null, []))).toEqual({ state: 'neutral', rightS: 0, leftS: 0, teams: true });
  });
});
