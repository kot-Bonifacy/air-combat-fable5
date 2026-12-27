import type { MatchMode } from '@air-combat/shared';
import { t } from './i18n';
import { pilotNameOf } from './labels';
import { el, text } from './menu/menu-parts';
import { sideLabelOf } from './menu/score-table';

// Lista pilotów w locie (lewy górny róg): kto walczy, czym leci, ile ma zestrzeleń i asyst.
// Kolor znacznika jest ten sam, co znacznika samolotu na niebie. Style: hud.css.

export interface RosterRow {
  id: number;
  name: string;
  isBot: boolean;
  /** Frakcja z tabeli wyników; w walce każdy z każdym u każdego inna. */
  faction: number;
  plane: string;
  kills: number;
  assists: number;
  /** Kolor znacznika (#rrggbb). */
  colorCss: string;
  isPlayer: boolean;
  /** Samolot, z którego gracz teraz patrzy: własny albo obserwowany. */
  isViewed: boolean;
  /** Pilot stracił samolot i już nie wróci. */
  isLost: boolean;
}

export interface RosterGroup {
  title: string;
  /** Ilu pilotów grupy jeszcze walczy. */
  inFight: number;
  rows: readonly RosterRow[];
}

/** Drużyny (własna pierwsza, u obserwatora A i B) albo jedna grupa; w grupie zostaje kolejność z serwera, jak w tabeli pod Tab. */
export function rosterGroups(rows: readonly RosterRow[], mode: MatchMode, localFaction: number | null): RosterGroup[] {
  const group = (title: string, of: readonly RosterRow[]): RosterGroup => ({
    title,
    inFight: of.filter((r) => !r.isLost).length,
    rows: of,
  });
  if (rows.length === 0) return [];
  if (mode !== 'team') return [group(t('roster.pilots'), rows)];
  const factions = [...new Set(rows.map((r) => r.faction))].sort(
    (a, b) => Number(b === localFaction) - Number(a === localFaction) || a - b,
  );
  return factions.map((faction) => group(sideLabelOf(faction, localFaction), rows.filter((r) => r.faction === faction)));
}

/** Każdemu pilotowi najniższy wolny numer koloru; kto już ma numer, zachowuje go, gdy inni dochodzą i odchodzą. */
export function assignColorSlots(slots: Map<number, number>, ids: readonly number[]): void {
  for (const id of slots.keys()) if (!ids.includes(id)) slots.delete(id);
  const used = new Set(slots.values());
  for (const id of ids) {
    if (slots.has(id)) continue;
    let slot = 0;
    while (used.has(slot)) slot++;
    used.add(slot);
    slots.set(id, slot);
  }
}

function headRow(group: RosterGroup, first: boolean): HTMLElement {
  const row = el('div', 'roster-row roster-head');
  const title = el('span', 'roster-title');
  title.append(text('b', '', group.title), ` ${String(group.inFight)}/${String(group.rows.length)}`);
  row.append(title);
  // nazwy kolumn raz, nad całą listą
  if (first) row.append(text('span', 'roster-num', t('sb.col.kills')), text('span', 'roster-num', t('sb.col.assists')));
  return row;
}

function pilotRow(row: RosterRow): HTMLElement {
  const root = el('div', 'roster-row');
  root.dataset['pilot'] = String(row.id);
  root.classList.toggle('is-own', row.isPlayer);
  root.classList.toggle('is-viewed', row.isViewed);
  root.classList.toggle('is-lost', row.isLost);
  const mark = el('i', 'roster-mark');
  mark.style.background = row.colorCss;
  const pilot = el('span', 'roster-pilot');
  pilot.append(text('span', 'roster-nick', pilotNameOf(row.name, row.isBot)));
  if (row.isBot) pilot.append(text('span', 'roster-bot', t('roster.bot')));
  root.append(
    mark,
    pilot,
    text('span', 'roster-plane', row.plane),
    text('span', 'roster-num', String(row.kills)),
    text('span', 'roster-num', String(row.assists)),
  );
  return root;
}

export class RosterOverlay {
  private readonly root = el('div', 'roster');
  /** Treść ostatnio narysowanej listy: `update` idzie co klatkę, a DOM zmienia się kilka razy na minutę. */
  private drawn = '';
  /** Kliknięty pilot; klikać można tylko w powtórce (`replay.css`). */
  onPick: ((id: number) => void) | null = null;

  constructor() {
    this.root.addEventListener('click', (e) => {
      const row = (e.target as Element).closest<HTMLElement>('[data-pilot]');
      if (row) this.onPick?.(Number(row.dataset['pilot']));
    });
    document.body.append(this.root);
  }

  update(rows: readonly RosterRow[], mode: MatchMode, localFaction: number | null): void {
    this.root.classList.toggle('show', rows.length > 0);
    const groups = rosterGroups(rows, mode, localFaction);
    const content = JSON.stringify(groups);
    if (content === this.drawn) return;
    this.drawn = content;
    this.root.replaceChildren(...groups.flatMap((g, i) => [headRow(g, i === 0), ...g.rows.map(pilotRow)]));
  }

  hide(): void {
    this.root.classList.remove('show');
  }
}
