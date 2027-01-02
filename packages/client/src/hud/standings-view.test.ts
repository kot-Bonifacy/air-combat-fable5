import { beforeEach, describe, expect, it } from 'vitest';
import type { KillCause, MatchMode, PlaneType, RoomPlayer, StandingRow, StandingsMessage } from '@air-combat/shared';
import { setLang, t } from '../i18n';
import { lossLine } from './kill-feed';
import { Pilots, pilotColorCss, rosterRows, standingExtras } from './standings-view';

beforeEach(() => setLang('pl'));

const FRIEND = '#33dd66';
const FOE = '#ff3020';
const ROWS = [
  { id: 1, nick: 'Ania', isBot: false, faction: 0, kills: 2, assists: 1 },
  { id: 2, nick: '[BOT] Kos', isBot: true, faction: 0, kills: 0, assists: 0 },
  { id: 3, nick: '[BOT] Sęp', isBot: true, faction: 1, kills: 1, assists: 0 },
] as StandingRow[];
const pilots = new Pilots(
  () =>
    [
      { id: 1, nick: 'Ania', isBot: false, planeType: 'bf109', offscreenArrows: false },
      { id: 2, nick: '[BOT] Kos', isBot: true, planeType: 'zero', botDifficulty: 'as' },
    ] as RoomPlayer[],
);

/** `faction` = strona gracza, null = widz; frakcje pilotów z tabeli. */
function game(mode: MatchMode, faction: number | null, lost: number[] = []) {
  return {
    mode,
    faction,
    meId: 1,
    own: { id: 1 },
    standings: { mode, rows: ROWS } as StandingsMessage,
    factionOf: (id: number) => ROWS.find((r) => r.id === id)?.faction,
    isLost: (r: StandingRow) => lost.includes(r.id),
    fleet: { typeOf: (): PlaneType => 'spitfire' },
  };
}

describe('barwy pilotów', () => {
  it('swoi zieloni, wrogowie czerwoni, także ktoś spoza tabeli', () => {
    const mine = game('team', 0);
    expect([1, 2, 3, 99].map((id) => pilotColorCss(mine, id))).toEqual([FRIEND, FRIEND, FOE, FOE]);
  });

  it('widz nie ma swojej strony: drużyny mają własne barwy, a w walce każdy z każdym wszyscy są czerwoni', () => {
    const teams = game('team', null);
    expect(pilotColorCss(teams, 1)).toBe(pilotColorCss(teams, 2));
    expect(pilotColorCss(teams, 1)).not.toBe(pilotColorCss(teams, 3));
    expect([FRIEND, FOE]).not.toContain(pilotColorCss(teams, 3));
    expect(pilotColorCss(game('ffa', null), 1)).toBe(FOE);
  });
});

describe('lista pilotów', () => {
  it('zaznacza gracza, oglądanego i straconych', () => {
    const rows = rosterRows(game('team', 0, [3]), 2);
    expect(rows.map((r) => [r.id, r.isPlayer, r.isViewed, r.isLost])).toEqual([
      [1, true, false, false],
      [2, false, true, false],
      [3, false, false, true],
    ]);
    expect(rosterRows({ ...game('team', 0), standings: null }, 1)).toEqual([]);
  });
});

describe('dodatkowe kolumny tabeli', () => {
  it('samolot i poziom bota z pokoju, a kogo w nim już nie ma, tego samolot ze sceny', () => {
    const extras = standingExtras(game('team', 0), ROWS, pilots, false);
    expect(extras.get(2)).toEqual({ plane: expect.stringContaining('Zero'), info: t('info.botLevel', { level: t('diff.as') }), isLost: false });
    expect(extras.get(3)).toEqual({ plane: expect.stringContaining('Spitfire'), info: t('info.botLevelUnknown'), isLost: false });
  });

  it('własne strzałki bierze z ustawień, a nie z listy pokoju', () => {
    expect(standingExtras(game('team', 0), ROWS, pilots, true).get(1)?.info).toBe(t('info.arrows', { state: t('info.on') }));
  });
});

describe('wiersz o stracie', () => {
  const line = (killerId: number, victimId: number, cause: KillCause, sides: ReturnType<typeof game> | null = game('team', 0)) =>
    lossLine({ killerId, victimId, cause }, (id) => pilots.nameOf(id), sides);

  it('zestrzelenie, strzał do swojego i strata bez sprawcy', () => {
    expect(line(3, 1, 'air')).toBe('#3 → Ania');
    expect(line(1, 2, 'air')).toBe('Ania → Kos (sojusznik!)');
    expect(line(1, 2, 'air', game('ffa', 0))).toBe('Ania → Kos');
    expect(line(1, 2, 'air', null)).toBe('Ania → Kos');
    expect(line(0, 1, 'flak')).toBe('Ania — ostrzał z ziemi');
  });

  it('zniszczone stanowisko ma napis w obu językach', () => {
    expect(t('feed.emplacement', { points: 2 })).toBe('✕ stanowisko ogniowe  +2');
    setLang('en');
    expect(t('feed.emplacement', { points: 2 })).toBe('✕ gun emplacement  +2');
  });
});
