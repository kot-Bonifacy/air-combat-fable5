import type { MatchEndedMessage, StandingRow } from '@air-combat/shared';
import { describe, expect, it } from 'vitest';
import { matchOutcome } from './match-outcome';

const row = (id: number, nick: string) => ({ id, nick }) as StandingRow;
const rows = [row(1, 'Pilot'), row(2, 'Mewa')];
const ended = (over: Partial<MatchEndedMessage>) => ({
  mode: 'ffa' as const,
  winnerId: null,
  winningFaction: null,
  reason: 'score' as const,
  rows,
  ...over,
});

describe('matchOutcome', () => {
  it('każdy na każdego: wygrana własna, cudza i nikt', () => {
    expect(matchOutcome(ended({ winnerId: 1 }), 1, 1)).toMatchObject({ won: true, title: 'results.win' });
    expect(matchOutcome(ended({ winnerId: 2 }), 1, 1)).toMatchObject({
      won: false,
      title: 'results.playerWin',
      params: { nick: 'Mewa' },
    });
    expect(matchOutcome(ended({}), 1, 1)).toMatchObject({ won: false, title: 'results.draw' });
  });

  it('drużynowy: liczy się drużyna, a powód mówi, kto odpadł', () => {
    const team = (winningFaction: number | null) => matchOutcome(ended({ mode: 'team', winningFaction }), 1, 0);
    expect(team(0)).toMatchObject({ won: true, reason: 'results.reason.enemiesOut' });
    expect(team(1)).toMatchObject({ won: false, title: 'results.enemiesWin', reason: 'results.reason.teamOut' });
    expect(team(null)).toMatchObject({ won: false, title: 'results.draw', reason: 'results.reason.bothTeams' });
  });

  it('strefa jest powodem w obu trybach', () => {
    expect(matchOutcome(ended({ winnerId: 2, reason: 'zone' }), 1, 1).reason).toBe('results.reason.zone');
    const team = ended({ mode: 'team', winningFaction: 1, reason: 'zone' });
    expect(matchOutcome(team, 1, 0).reason).toBe('results.reason.zone');
  });
});
