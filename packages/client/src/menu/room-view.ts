import {
  MAX_PLAYERS_PER_ROOM,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  TEAM_COUNT,
  type MatchMode,
  type RoomObserver,
  type RoomPlayer,
  type RoomState,
  type RoomSummary,
} from '@air-combat/shared';

// Stan pokoju i listy pokoi tak, jak widzi go gracz; bez DOM i bez sieci.

export interface RoomView {
  code: string;
  state: RoomState;
  mode: MatchMode;
  players: readonly RoomPlayer[];
  observers: readonly RoomObserver[];
  hostId: number;
  youId: number;
}

export interface RoomStatus {
  isHost: boolean;
  isTeam: boolean;
  /** Gracz nie ma samolotu, tylko ogląda. */
  observing: boolean;
  /** Mecz trwa, a gracz ogląda poczekalnię, bo się wycofał. */
  inProgress: boolean;
  full: boolean;
  /** Bez pilota w każdej drużynie mecz nie miałby jak się rozstrzygnąć. */
  emptyTeam: boolean;
  /** Sami obserwatorzy: nie ma na co patrzeć. */
  noPilots: boolean;
  /** Jeden pilot: mecz ruszy, ale nie ma z kim walczyć. */
  noOpponents: boolean;
  me: RoomPlayer | undefined;
  /** Goście: ludzie poza gospodarzem; rozłączeni się nie liczą, bo nie klikną „Gotów”. */
  guests: number;
  ready: number;
}

export function isObserver(view: RoomView): boolean {
  return view.observers.some((o) => o.id === view.youId);
}

export function roomStatus(view: RoomView): RoomStatus {
  const isTeam = view.mode === 'team';
  const guests = view.players.filter((p) => !p.isBot && !p.disconnected && p.id !== view.hostId);
  return {
    isHost: view.youId === view.hostId,
    isTeam,
    observing: isObserver(view),
    inProgress: view.state !== 'waiting',
    full: view.players.length >= MAX_PLAYERS_PER_ROOM,
    emptyTeam: isTeam && teamsOf(view.players).some((team) => team.length === 0),
    noPilots: view.players.length === 0,
    noOpponents: view.players.length === 1,
    me: view.players.find((p) => p.id === view.youId),
    guests: guests.length,
    ready: guests.filter((p) => p.ready).length,
  };
}

export function teamsOf(players: readonly RoomPlayer[]): RoomPlayer[][] {
  return Array.from({ length: TEAM_COUNT }, (_, faction) => players.filter((p) => p.faction === faction));
}

/** Klucz przycisku „Dodaj bota”; bez drużyn jest jeden. */
export function addBotId(faction: number | null): string {
  return faction === null ? 'addBot' : `addBot${String(faction)}`;
}

/** Pozycja zaznaczona po wejściu do pokoju: start, a gdy gospodarz nie ma z kim walczyć, dodanie bota. */
export function firstRoomItem(view: RoomView): string {
  const { isHost, isTeam, inProgress, emptyTeam, noPilots, noOpponents } = roomStatus(view);
  if (!isHost || inProgress || !(emptyTeam || noPilots || noOpponents)) return 'primary';
  return addBotId(isTeam ? teamsOf(view.players).findIndex((team) => team.length === 0) : null);
}

/** Widok po zmianie, którą serwer dopiero potwierdzi: szybkie kolejne naciśnięcia liczą się od niej. */
export function withPlayer(view: RoomView, id: number, change: Partial<RoomPlayer>): RoomView {
  return { ...view, players: view.players.map((p) => (p.id === id ? { ...p, ...change } : p)) };
}

/** Pokój na liście; `observe` = wejdzie się do niego tylko oglądać. */
export interface RoomOffer extends RoomSummary {
  observe: boolean;
}

/**
 * Pokoje, do których warto wejść, od najpełniejszego: najpierw poczekalnie, potem trwające walki. Do walki z listy wchodzi się
 * tylko oglądać. Kto wybrał rolę obserwatora, wchodzi tak wszędzie.
 */
export function openRooms(rooms: readonly RoomSummary[], observe: boolean): RoomOffer[] {
  return rooms
    .filter((r) => r.state !== 'ended')
    .map((r) => ({ ...r, observe: observe || r.state === 'playing' }))
    .filter((r) => (r.observe ? !r.observersFull : r.playerCount < r.maxPlayers))
    .sort(
      (a, b) =>
        Number(a.state === 'playing') - Number(b.state === 'playing') ||
        b.playerCount - a.playerCount ||
        a.code.localeCompare(b.code),
    );
}

/** Kod wpisany lub wklejony przez gracza: wielkie litery, tylko znaki, które mogą w nim być. */
export function cleanRoomCode(raw: string): string {
  return [...raw.toUpperCase()]
    .filter((ch) => ROOM_CODE_ALPHABET.includes(ch))
    .slice(0, ROOM_CODE_LENGTH)
    .join('');
}
