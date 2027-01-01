import type { MatchEndedMessage, ReplaySummary, StandingRow } from '@air-combat/shared';
import type { MessageKey, MsgParams } from '../i18n';
import { teamLabelOf } from '../labels';

// Wynik meczu słowami, z punktu widzenia gracza; bez DOM.

export interface Outcome {
  won: boolean;
  title: MessageKey;
  params?: MsgParams;
  reason: MessageKey;
}

/**
 * W trybie drużynowym zwycięstwo liczy się drużynie (`winningFaction`), a w „każdy na każdego” pilotowi. Obserwator nie ma ani
 * pilota, ani drużyny (`null`), więc dla niego wygrywa zawsze ktoś z nazwy.
 */
export function matchOutcome(
  msg: Pick<MatchEndedMessage, 'mode' | 'winnerId' | 'winningFaction' | 'reason'> & {
    rows: readonly Pick<StandingRow, 'id' | 'nick'>[];
  },
  localId: number | null,
  localFaction: number | null,
): Outcome {
  const byZone = msg.reason === 'zone';
  if (msg.mode === 'team') {
    if (msg.winningFaction === null) return { won: false, title: 'results.draw', reason: 'results.reason.bothTeams' };
    if (localFaction === null) {
      const params = { team: teamLabelOf(msg.winningFaction) };
      return { won: false, title: 'results.teamWin', params, reason: byZone ? 'results.reason.zone' : 'results.reason.otherTeamOut' };
    }
    const won = msg.winningFaction === localFaction;
    if (won) return { won, title: 'results.win', reason: byZone ? 'results.reason.zone' : 'results.reason.enemiesOut' };
    return { won, title: 'results.enemiesWin', reason: byZone ? 'results.reason.zone' : 'results.reason.teamOut' };
  }
  const winner = msg.rows.find((r) => r.id === msg.winnerId);
  if (!winner) return { won: false, title: 'results.draw', reason: 'results.reason.nobody' };
  const reason: MessageKey = byZone ? 'results.reason.zone' : 'results.reason.lastStanding';
  if (winner.id === localId) return { won: true, title: 'results.win', reason };
  return { won: false, title: 'results.playerWin', params: { nick: winner.nick }, reason };
}

export interface ReplayOutcome extends Outcome {
  /** Jedno słowo do wiersza listy. */
  short: MessageKey;
}

/** Wynik powtórki. Kto po stracie samolotu wyszedł, nie czekając na koniec, przegrał. */
export function replayOutcome(replay: ReplaySummary): ReplayOutcome {
  const me = replay.pilots.find((p) => p.id === replay.youId);
  const { reason } = replay;
  if (replay.youId === null) {
    const short = 'replays.observed';
    if (reason === null) return { won: false, title: 'replays.left', short, reason: 'replays.reason.unfinished' };
    return { ...matchOutcome({ ...replay, reason, rows: replay.pilots }, null, null), short };
  }
  if (reason === null) {
    const lost = (me?.deaths ?? 0) > 0;
    const title = lost ? 'replays.lost' : 'replays.left';
    return { won: false, title, short: title, reason: lost ? 'replays.reason.leftLost' : 'replays.reason.left' };
  }
  const outcome = matchOutcome({ ...replay, reason, rows: replay.pilots }, replay.youId, me?.faction ?? 0);
  const draw = outcome.title === 'results.draw';
  return { ...outcome, short: outcome.won || draw ? outcome.title : 'replays.lost' };
}
