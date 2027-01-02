import type { ReplaySummary } from '@air-combat/shared';
import { lossLine } from '../hud/kill-feed';
import { pilotNameOf } from '../labels';
import type { ReplayMark } from './replay-bar';
import type { KillMark } from './replay-timeline';

/** Straty na osi czasu, z punktu widzenia gracza: zielone po stronie wroga, czerwone po własnej; u widza bez barw. */
export function replayMarks(kills: readonly KillMark[], { pilots, youId }: Pick<ReplaySummary, 'pilots' | 'youId'>): ReplayMark[] {
  const byId = new Map(pilots.map((p) => [p.id, p]));
  const nameOf = (id: number): string => {
    const pilot = byId.get(id);
    return pilot ? pilotNameOf(pilot.nick, pilot.isBot) : `#${String(id)}`;
  };
  const own = youId === null ? undefined : byId.get(youId)?.faction;
  return kills.map(({ timeS, kill }) => {
    const ownLoss = own !== undefined && byId.get(kill.victimId)?.faction === own;
    const byUs = own !== undefined && kill.cause === 'air' && byId.get(kill.killerId)?.faction === own;
    return { timeS, label: lossLine(kill, nameOf, null), tone: ownLoss ? 'bad' : byUs ? 'good' : 'plain' };
  });
}
