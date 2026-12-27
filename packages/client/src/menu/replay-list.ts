import type { ReplaySummary } from '@air-combat/shared';
import { getLang, t } from '../i18n';
import { modeLabelOf } from '../labels';

// Lista powtórek słowami: dni, czasy, składy. Bez DOM.

export interface ReplayDay {
  title: string;
  replays: ReplaySummary[];
}

/** Powtórki, już od najnowszej, pogrupowane dniami czasu lokalnego. */
export function replayDays(replays: readonly ReplaySummary[], now: Date): ReplayDay[] {
  const days: ReplayDay[] = [];
  let last = '';
  for (const replay of replays) {
    const date = new Date(replay.startedAt);
    const key = date.toDateString();
    if (key !== last) days.push({ title: dayTitle(date, now), replays: [] });
    last = key;
    days.at(-1)!.replays.push(replay);
  }
  return days;
}

function dayTitle(date: Date, now: Date): string {
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (date.toDateString() === now.toDateString()) return t('replays.today');
  if (date.toDateString() === yesterday.toDateString()) return t('replays.yesterday');
  const year = date.getFullYear() === now.getFullYear() ? undefined : 'numeric';
  return date.toLocaleDateString(getLang(), { weekday: 'long', day: 'numeric', month: 'long', year });
}

/** Zawsze 24-godzinnie: angielskie „04:57 PM” nie mieści się w kolumnie. */
export function hourOf(replay: ReplaySummary): string {
  return new Date(replay.startedAt).toLocaleTimeString(getLang(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

export function dateOf(replay: ReplaySummary): string {
  return `${new Date(replay.startedAt).toLocaleDateString(getLang(), { dateStyle: 'long' })}, ${hourOf(replay)}`;
}

/** `m:ss`. */
export function clock(totalS: number): string {
  const s = Math.max(0, Math.floor(totalS));
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, '0')}`;
}

/** Tryb, a w drużynowym także siły: własna strona pierwsza, a w walce tylko oglądanej drużyna A. */
export function sidesOf(replay: ReplaySummary): string {
  const mode = modeLabelOf(replay.mode);
  if (replay.mode !== 'team') return mode;
  const faction = replay.youId === null ? 0 : replay.pilots.find((p) => p.id === replay.youId)?.faction;
  const own = replay.pilots.filter((p) => p.faction === faction).length;
  return t('replays.teams', { mode, own, others: replay.pilots.length - own });
}

export function megabytes(bytes: number): string {
  const digits = { minimumFractionDigits: 1, maximumFractionDigits: 1 };
  return (bytes / 1024 / 1024).toLocaleString(getLang(), digits);
}
