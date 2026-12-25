import type { MatchEndedMessage } from '@air-combat/shared';
import type { MessageKey, MsgParams } from '../i18n';

// Wynik meczu słowami, z punktu widzenia gracza; bez DOM.

export interface Outcome {
  won: boolean;
  title: MessageKey;
  params?: MsgParams;
  reason: MessageKey;
}

/** W trybie drużynowym zwycięstwo liczy się drużynie (`winningFaction`), a w „każdy na każdego” pilotowi. */
export function matchOutcome(
  msg: Pick<MatchEndedMessage, 'mode' | 'winnerId' | 'winningFaction' | 'reason' | 'rows'>,
  localId: number | null,
  localFaction: number,
): Outcome {
  const byZone = msg.reason === 'zone';
  if (msg.mode === 'team') {
    if (msg.winningFaction === null) return { won: false, title: 'results.draw', reason: 'results.reason.bothTeams' };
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
