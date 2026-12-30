import { planeLabelOf, type ReplayListMessage, type ReplayPilot, type ReplaySummary } from '@air-combat/shared';
import { t } from '../i18n';
import { difficultyLabelOf, pilotNameOf } from '../labels';
import { replayOutcome } from './match-outcome';
import { button, el, icon, text, type Item, type LiveScreen, type ScreenKit } from './menu-parts';
import { clock, dateOf, hourOf, megabytes, replayDays, sidesOf } from './replay-list';
import { sideLabelOf } from './score-table';

// Powtórki (docs/bot-as-v3.md, T6): z lewej walki gracza dniami, z prawej szczegóły zaznaczonej. Kasowanie wymaga powtórzenia.

export interface ReplaysActions {
  watchReplay(replay: ReplaySummary): void;
  deleteReplays(ids: string[]): void;
}

/** Tyle [ms] czeka prośba o potwierdzenie kasowania. */
const CONFIRM_MS = 4000;

export class ReplaysScreen implements LiveScreen {
  /** null = serwer jeszcze nie odpowiedział. */
  list: ReplayListMessage | null = null;
  private readonly head = el('header', 'menu-room-head');
  private readonly rows = el('div', 'menu-replays menu-paper');
  private readonly sheet = el('div', 'menu-replay-sheet menu-paper is-clamped');
  private readonly foot = el('div', 'menu-replays-foot');
  readonly elements = [this.head, this.rows, this.sheet, this.foot];
  /** Element czekający na drugie naciśnięcie. */
  private armed: HTMLElement | null = null;
  private armTimer = 0;

  constructor(private readonly actions: ReplaysActions) {}

  fill(kit: ScreenKit): void {
    const { list } = this;
    this.disarm();
    const replays = list?.replays ?? [];
    this.head.replaceChildren(text('h2', 'menu-heading', t('menu.replays')));
    this.sheet.replaceChildren();
    this.foot.replaceChildren();
    if (!list || replays.length === 0) {
      const note = !list ? 'replays.loading' : list.recording ? 'replays.empty' : 'replays.notRecording';
      this.rows.replaceChildren(text('p', 'menu-rooms-empty', t(note)));
      return;
    }
    const total = { n: replays.length, mb: megabytes(replays.reduce((sum, r) => sum + r.bytes, 0)) };
    this.head.append(text('p', 'menu-room-share', t('replays.total', total)));
    const { scrollTop } = this.rows;
    this.rows.replaceChildren(
      ...replayDays(replays, new Date()).flatMap((day, i) => [
        dayHead(day.title, i === 0),
        ...day.replays.map((replay) => this.row(kit, replay)),
      ]),
    );
    this.rows.scrollTop = scrollTop;
    this.purgeButton(kit, replays.filter((r) => !r.playable).map((r) => r.id));
  }

  private row(kit: ScreenKit, replay: ReplaySummary): HTMLElement {
    const outcome = replayOutcome(replay);
    const me = replay.pilots.find((p) => p.id === replay.youId);
    const row = el('div', 'menu-replay-row');
    row.tabIndex = -1;
    row.classList.toggle('is-won', outcome.won);
    row.classList.toggle('is-outdated', !replay.playable);
    const remove = (): void => this.twice(row, () => this.actions.deleteReplays([replay.id]));
    const cells = el('span', 'menu-replay-cells');
    cells.append(
      text('span', '', hourOf(replay)),
      text('b', '', t(outcome.short)),
      text('span', '', me ? planeLabelOf(me.planeType) : ''),
      text('span', '', replay.playable ? sidesOf(replay) : t('replays.outdated')),
      text('span', 'menu-score-num', me ? String(me.kills) : ''),
      text('span', 'menu-score-num', clock(replay.durationS)),
    );
    row.append(
      cells,
      text('span', 'menu-replay-ask', t('replays.confirmDelete')),
      kit.iconButton(icon('remove'), 'replays.delete', remove),
    );
    const item: Item = {
      id: `replay${replay.id}`,
      el: row,
      remove,
      removeHint: 'replays.delete',
      onSelect: () => {
        if (this.armed !== row) this.disarm();
        row.scrollIntoView({ block: 'nearest' });
        this.sheet.replaceChildren(...this.details(replay, () => kit.press(item)));
      },
    };
    if (replay.playable) {
      item.enter = 'replays.watch';
      item.confirm = () => this.actions.watchReplay(replay);
      cells.addEventListener('click', () => kit.press(item));
    }
    kit.add(item);
    return row;
  }

  private details(replay: ReplaySummary, watch: () => void): HTMLElement[] {
    const { title, params, reason } = replayOutcome(replay);
    const out = [
      text('h3', 'menu-replay-title', t(title, params)),
      text('p', 'menu-replay-note', t(reason)),
      text('p', '', `${dateOf(replay)}, ${sidesOf(replay)}, ${clock(replay.durationS)}`),
      pilotTable(replay),
    ];
    if (replay.playable) {
      const go = button('menu-replay-watch', '', watch);
      go.tabIndex = -1;
      go.append(icon('play'), t('replays.watch'));
      out.push(go);
    } else out.push(text('p', 'menu-replay-note', t('replays.outdatedText')));
    return out;
  }

  private purgeButton(kit: ScreenKit, outdated: string[]): void {
    if (outdated.length === 0) return;
    const label = t('replays.purge', { n: outdated.length });
    const purge = kit.action('purge', label, () => {
      this.twice(purge, () => this.actions.deleteReplays(outdated));
      if (this.armed === purge) purge.textContent = t('replays.confirmPurge');
    }, { className: 'menu-minor' });
    purge.addEventListener('disarm', () => (purge.textContent = label));
    this.foot.replaceChildren(purge);
  }

  /** Pierwsze naciśnięcie tylko pyta, dopiero drugie wykonuje. */
  private twice(target: HTMLElement, run: () => void): void {
    if (this.armed === target) {
      this.disarm();
      run();
      return;
    }
    this.disarm();
    this.armed = target;
    target.classList.add('is-armed');
    this.armTimer = window.setTimeout(() => this.disarm(), CONFIRM_MS);
  }

  private disarm(): void {
    window.clearTimeout(this.armTimer);
    this.armed?.classList.remove('is-armed');
    this.armed?.dispatchEvent(new Event('disarm'));
    this.armed = null;
  }
}

/** Dzień; nad pierwszym dniem stoją też nazwy kolumn. */
function dayHead(title: string, first: boolean): HTMLElement {
  const row = el('div', 'menu-replay-day');
  row.append(text('h3', '', title));
  if (first)
    for (const key of ['replays.col.kills', 'replays.col.length'] as const) row.append(text('span', 'menu-score-num', t(key)));
  return row;
}

/** Piloci od najlepszego; w trybie drużynowym w drużynach, własna pierwsza, a w walce tylko oglądanej A i B. */
function pilotTable(replay: ReplaySummary): HTMLElement {
  const table = el('div', 'menu-replay-pilots');
  const own = replay.pilots.find((p) => p.id === replay.youId)?.faction ?? null;
  const best = [...replay.pilots].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || b.assists - a.assists);
  const head = (title: string, team?: number): HTMLElement => {
    const row = el('div', 'menu-replay-pilot is-head');
    if (team !== undefined) row.dataset['team'] = String(team);
    row.append(
      text('b', '', title),
      text('span', 'menu-score-num', t('replays.kills')),
      text('span', 'menu-score-num', t('replays.assists')),
    );
    return row;
  };
  const pilot = (p: ReplayPilot): HTMLElement => {
    const row = el('div', 'menu-replay-pilot');
    row.classList.toggle('is-own', p.id === replay.youId);
    row.classList.toggle('is-lost', p.deaths > 0);
    const plane = p.botDifficulty ? `${planeLabelOf(p.planeType)}, ${difficultyLabelOf(p.botDifficulty)}` : planeLabelOf(p.planeType);
    row.append(
      text('span', 'menu-replay-nick', pilotNameOf(p.nick, p.isBot)),
      text('span', '', plane),
      text('span', 'menu-score-num', String(p.kills)),
      text('span', 'menu-score-num', String(p.assists)),
    );
    return row;
  };
  if (replay.mode !== 'team') {
    table.append(head(t('roster.pilots')), ...best.map(pilot));
    return table;
  }
  const factions = [...new Set(best.map((p) => p.faction))].sort((a, b) => Number(b === own) - Number(a === own) || a - b);
  for (const faction of factions) {
    table.append(head(sideLabelOf(faction, own), faction), ...best.filter((p) => p.faction === faction).map(pilot));
  }
  return table;
}
