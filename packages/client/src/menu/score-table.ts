import { scorePoints, type MatchMode, type StandingRow } from '@air-combat/shared';
import { t } from '../i18n';
import { modeLabelOf, teamLabelOf } from '../labels';
import { el, heading, text } from './menu-parts';

// Tabela wyników: podgląd pod Tab i ekran końca meczu. Liczby przychodzą z serwera (standings).

/** Dane wiersza, których nie ma w `StandingRow`; `hud/standings-view.ts` bierze je z listy graczy pokoju. */
export interface StandingExtra {
  plane: string;
  /** Bot: poziom; człowiek: czy ma włączone strzałki do samolotów poza kadrem. */
  info: string;
  /** Pilot stracił samolot i już nie wróci: wiersz jest przygaszony, jak na liście pilotów w locie. */
  isLost: boolean;
}
export type StandingExtras = ReadonlyMap<number, StandingExtra>;

/** Kolejność i klasy kolumn; szerokości w menu.css. */
const NUM = 'menu-score-num';

function tableRow(className: string, cells: readonly (readonly [content: string, className?: string])[]): HTMLElement {
  const row = el('div', `menu-score-row ${className}`);
  row.append(...cells.map(([content, cls]) => text('span', cls ?? '', content)));
  return row;
}

function clock(totalS: number): string {
  const s = Math.max(0, Math.floor(totalS));
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, '0')}`;
}

function headRow(): HTMLElement {
  return tableRow('menu-score-head', [
    ['#'],
    [t('sb.col.pilot')],
    [t('sb.col.kills'), NUM],
    [t('sb.col.deaths'), NUM],
    [t('sb.col.assists'), NUM],
    [t('sb.col.plane')],
    [t('sb.col.info')],
    [t('sb.col.zone'), NUM],
    [t('sb.col.pts'), NUM],
    [t('sb.col.ping'), NUM],
  ]);
}

function pilotRow(row: StandingRow, rank: number, localId: number | null, extra?: StandingExtra): HTMLElement {
  const classes = [row.id === localId ? 'is-own' : '', extra?.isLost ? 'is-lost' : ''];
  return tableRow(classes.join(' '), [
    [String(rank)],
    [row.nick, 'menu-score-nick'],
    [String(row.kills), NUM],
    [String(row.deaths), NUM],
    [String(row.assists), NUM],
    [extra?.plane ?? ''],
    [extra?.info ?? ''],
    [clock(row.zoneSeconds), NUM],
    [String(scorePoints(row.kills, row.assists, row.zoneSeconds, row.groundKills)), NUM],
    [row.isBot ? '' : String(row.pingMs), NUM],
  ]);
}

/** Nazwa drużyny z punktu widzenia gracza; obserwator (`null`) nie ma swojej ani wrogiej. */
export function sideLabelOf(faction: number, localFaction: number | null): string {
  if (localFaction === null) return teamLabelOf(faction);
  return t(faction === localFaction ? 'team.own' : 'team.enemies');
}

/** Drużyna: sumy z wierszy; czas strefy jest wspólny, więc liczy się raz. */
function teamRow(faction: number, name: string, rows: readonly StandingRow[]): HTMLElement {
  const sum = (of: (r: StandingRow) => number): number => rows.reduce((n, r) => n + of(r), 0);
  const [kills, assists] = [sum((r) => r.kills), sum((r) => r.assists)];
  const zoneS = Math.max(0, ...rows.map((r) => r.zoneSeconds));
  const row = tableRow('menu-score-team', [
    [name, 'menu-score-team-name'],
    [String(kills), NUM],
    [String(sum((r) => r.deaths)), NUM],
    [String(assists), NUM],
    [''],
    [''],
    [clock(zoneS), NUM],
    [String(scorePoints(kills, assists, zoneS, sum((r) => r.groundKills))), NUM],
    [''],
  ]);
  row.dataset['team'] = String(faction);
  return row;
}

/** Kolejność wierszy to ranking serwera; w trybie drużynowym w drużynach, własna pierwsza. */
export function standingsTable(
  rows: readonly StandingRow[],
  mode: MatchMode,
  localId: number | null,
  localFaction: number | null,
  extras?: StandingExtras,
): HTMLElement {
  const table = el('div', 'menu-score');
  const pilots = (of: readonly StandingRow[]): HTMLElement[] =>
    of.map((row, i) => pilotRow(row, i + 1, localId, extras?.get(row.id)));
  table.append(headRow());
  if (mode !== 'team') {
    table.append(...pilots(rows));
    return table;
  }
  const factions = [...new Set(rows.map((r) => r.faction))].sort(
    (a, b) => Number(b === localFaction) - Number(a === localFaction) || a - b,
  );
  for (const faction of factions) {
    const team = rows.filter((r) => r.faction === faction);
    table.append(teamRow(faction, sideLabelOf(faction, localFaction), team), ...pilots(team));
  }
  return table;
}

/** Podgląd tabeli w trakcie meczu, bez przycisków. */
export class Scoreboard {
  private readonly root = el('div', 'menu-scoreboard menu-paper is-clamped');
  private rows: readonly StandingRow[] = [];
  private mode: MatchMode = 'ffa';
  private localFaction: number | null = null;
  private localId: number | null = null;
  private extras: StandingExtras | undefined;
  private shown = false;

  constructor() {
    document.body.append(this.root);
  }

  setLocalId(id: number | null): void {
    this.localId = id;
  }

  update(rows: readonly StandingRow[], mode: MatchMode, localFaction: number | null, extras?: StandingExtras): void {
    this.rows = rows;
    this.mode = mode;
    this.localFaction = localFaction;
    this.extras = extras;
    if (this.shown) this.render();
  }

  show(): void {
    if (this.shown) return; // przytrzymany Tab powtarza się co chwilę
    this.shown = true;
    this.render();
    this.root.classList.add('show');
  }

  hide(): void {
    this.shown = false;
    this.root.classList.remove('show');
  }

  toggle(): void {
    if (this.shown) this.hide();
    else this.show();
  }

  private render(): void {
    const head = el('header', 'menu-score-title');
    head.append(heading(t('sb.title')), text('p', '', modeLabelOf(this.mode)));
    this.root.replaceChildren(
      head,
      standingsTable(this.rows, this.mode, this.localId, this.localFaction, this.extras),
    );
  }
}
