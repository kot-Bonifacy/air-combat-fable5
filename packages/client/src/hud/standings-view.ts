import { planeLabelOf, type RoomPlayer, type StandingRow } from '@air-combat/shared';
import type { Match } from '../game/match';
import { t } from '../i18n';
import { difficultyLabelOf, pilotNameOf } from '../labels';
import type { StandingExtra } from '../menu/score-table';
import type { RosterRow } from '../roster-overlay';

// Piloci na ekranie: nazwy, barwy i wiersze list z autorytatywnej tabeli wyników serwera. Bez DOM.

// Kolory pilotów (życzenie usera 2026-12-30): gracz i sojusznicy zieloni, wszyscy wrogowie czerwoni, także w walce
// każdy z każdym. Jedno źródło dla znaczników, listy pilotów i panelu widza.
const FRIEND_COLOR = 0x33dd66;
const FOE_COLOR = 0xff3020;
/** Drużyny A i B u obserwatora, który nie ma swojej ani wrogiej; barwy jak w menu (`--team-a`, `--team-b`). */
const TEAM_COLORS = [0x7fb2dc, 0xeaa160];

/** Kto po której stronie; w walce każdy z każdym każdy ma własną frakcję. */
export type Sides = Pick<Match, 'faction' | 'mode' | 'factionOf'>;

export function pilotColorHex(game: Sides, id: number): number {
  const faction = game.factionOf(id);
  if (game.faction === null && game.mode === 'team') return TEAM_COLORS[faction ?? 0] ?? FOE_COLOR;
  return game.faction !== null && faction === game.faction ? FRIEND_COLOR : FOE_COLOR;
}

export function pilotColorCss(game: Sides, id: number): string {
  return `#${pilotColorHex(game, id).toString(16).padStart(6, '0')}`;
}

/** Skład meczu albo powtórki. */
export class Pilots {
  constructor(private readonly list: () => readonly RoomPlayer[]) {}

  get(id: number): RoomPlayer | undefined {
    return this.list().find((p) => p.id === id);
  }

  nameOf(id: number): string {
    const found = this.get(id);
    return found ? pilotNameOf(found.nick, found.isBot) : `#${String(id)}`;
  }
}

/** Wiersze listy pilotów; `viewId` = z czyjego samolotu patrzymy. */
export function rosterRows(
  game: Sides & Pick<Match, 'standings' | 'meId' | 'isLost'> & { readonly fleet: Pick<Match['fleet'], 'typeOf'> },
  viewId: number | null,
): readonly RosterRow[] {
  if (!game.standings) return [];
  return game.standings.rows.map((r) => ({
    id: r.id,
    name: r.nick,
    isBot: r.isBot,
    faction: r.faction,
    plane: planeLabelOf(game.fleet.typeOf(r.id)),
    kills: r.kills,
    assists: r.assists,
    colorCss: pilotColorCss(game, r.id),
    isPlayer: r.id === game.meId,
    isViewed: r.id === viewId,
    isLost: game.isLost(r), // jak w tabeli wyników
  }));
}

/**
 * Kolumny tabeli wyników, których nie ma w `StandingRow`: samolot i „Info”, czyli poziom bota, a u człowieka, czy lata ze
 * strzałkami. Własne strzałki bierze się z ustawień (`ownArrows`), bo na listę pokoju wracają z opóźnieniem.
 */
export function standingExtras(
  game: Pick<Match, 'isLost'> & { readonly fleet: Pick<Match['fleet'], 'typeOf'>; readonly own: { readonly id: number } | null },
  rows: readonly StandingRow[],
  pilots: Pilots,
  ownArrows: boolean,
  atEnd = false,
): Map<number, StandingExtra> {
  const extras = new Map<number, StandingExtra>();
  for (const r of rows) {
    const p = pilots.get(r.id);
    let info: string;
    if (r.isBot) {
      info = p?.botDifficulty ? t('info.botLevel', { level: difficultyLabelOf(p.botDifficulty) }) : t('info.botLevelUnknown');
    } else {
      const on = r.id === game.own?.id ? ownArrows : (p?.offscreenArrows ?? false);
      info = t('info.arrows', { state: on ? t('info.on') : t('info.off') });
    }
    extras.set(r.id, { plane: planeLabelOf(p?.planeType ?? game.fleet.typeOf(r.id)), info, isLost: game.isLost(r, atEnd) });
  }
  return extras;
}
