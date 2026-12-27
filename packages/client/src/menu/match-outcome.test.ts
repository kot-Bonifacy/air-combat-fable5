import type { MatchEndedMessage, ReplaySummary, StandingRow } from '@air-combat/shared';
import { describe, expect, it } from 'vitest';
import { matchOutcome, replayOutcome } from './match-outcome';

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

  it('obserwator czyta, kto wygrał, z nazwy', () => {
    expect(matchOutcome(ended({ mode: 'team', winningFaction: 1 }), null, null)).toMatchObject({
      won: false,
      title: 'results.teamWin',
      params: { team: 'Drużyna B' },
      reason: 'results.reason.otherTeamOut',
    });
    expect(matchOutcome(ended({ winnerId: 2 }), null, null)).toMatchObject({ title: 'results.playerWin', params: { nick: 'Mewa' } });
  });

  it('strefa jest powodem w obu trybach', () => {
    expect(matchOutcome(ended({ winnerId: 2, reason: 'zone' }), 1, 1).reason).toBe('results.reason.zone');
    const team = ended({ mode: 'team', winningFaction: 1, reason: 'zone' });
    expect(matchOutcome(team, 1, 0).reason).toBe('results.reason.zone');
  });
});

describe('replayOutcome', () => {
  const replay = (over: Partial<ReplaySummary>, deaths = 0): ReplaySummary =>
    ({
      mode: 'ffa',
      winnerId: null,
      winningFaction: null,
      reason: 'score',
      youId: 1,
      pilots: [
        { id: 1, nick: 'Pilot', faction: 1, deaths },
        { id: 2, nick: 'Mewa', faction: 2, deaths: 0 },
      ],
      ...over,
    }) as ReplaySummary;

  it('na liście stoi jedno słowo, a w szczegółach zwycięzca', () => {
    expect(replayOutcome(replay({ winnerId: 1 }))).toMatchObject({ won: true, short: 'results.win' });
    const lost = replayOutcome(replay({ winnerId: 2 }));
    expect(lost).toMatchObject({ won: false, short: 'replays.lost', title: 'results.playerWin', params: { nick: 'Mewa' } });
    expect(replayOutcome(replay({}))).toMatchObject({ short: 'results.draw' });
  });

  it('walka tylko oglądana nie jest ani wygrana, ani przegrana', () => {
    const watched = replayOutcome(replay({ youId: null, winnerId: 1 }));
    expect(watched).toMatchObject({ won: false, short: 'replays.observed', title: 'results.playerWin' });
    expect(replayOutcome(replay({ youId: null, reason: null }))).toMatchObject({ short: 'replays.observed', title: 'replays.left' });
  });

  it('kto wyszedł po stracie samolotu, przegrał, a kto przed nią, ten walkę przerwał', () => {
    expect(replayOutcome(replay({ reason: null }, 1)).short).toBe('replays.lost');
    expect(replayOutcome(replay({ reason: null }, 0)).short).toBe('replays.left');
  });
});
