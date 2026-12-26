import {
  MAX_PLAYERS_PER_ROOM,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  TEAM_COUNT,
  type MatchMode,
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
  hostId: number;
  youId: number;
}

export interface RoomStatus {
  isHost: boolean;
  isTeam: boolean;
  /** Mecz trwa, a gracz ogląda poczekalnię, bo się wycofał. */
  inProgress: boolean;
  full: boolean;
  /** Bez pilota w każdej drużynie mecz nie miałby jak się rozstrzygnąć. */
  emptyTeam: boolean;
  me: RoomPlayer | undefined;
  /** Goście: ludzie poza gospodarzem; rozłączeni się nie liczą, bo nie klikną „Gotów”. */
  guests: number;
  ready: number;
}

export function roomStatus(view: RoomView): RoomStatus {
  const isTeam = view.mode === 'team';
  const guests = view.players.filter((p) => !p.isBot && !p.disconnected && p.id !== view.hostId);
  return {
    isHost: view.youId === view.hostId,
    isTeam,
    inProgress: view.state !== 'waiting',
    full: view.players.length >= MAX_PLAYERS_PER_ROOM,
    emptyTeam: isTeam && teamsOf(view.players).some((team) => team.length === 0),
    me: view.players.find((p) => p.id === view.youId),
    guests: guests.length,
    ready: guests.filter((p) => p.ready).length,
  };
}

export function teamsOf(players: readonly RoomPlayer[]): RoomPlayer[][] {
  return Array.from({ length: TEAM_COUNT }, (_, faction) => players.filter((p) => p.faction === faction));
}

/** Widok po zmianie, którą serwer dopiero potwierdzi: szybkie kolejne naciśnięcia liczą się od niej. */
export function withPlayer(view: RoomView, id: number, change: Partial<RoomPlayer>): RoomView {
  return { ...view, players: view.players.map((p) => (p.id === id ? { ...p, ...change } : p)) };
}

/**
 * Pokoje, do których warto wejść: w poczekalni i z wolnym miejscem, od najpełniejszego. Trwających meczów lista nie
 * pokazuje, bo nie widać po nich, czy to czyjaś walka z botami.
 */
export function openRooms(rooms: readonly RoomSummary[]): RoomSummary[] {
  return rooms
    .filter((r) => r.state === 'waiting' && r.playerCount < r.maxPlayers)
    .sort((a, b) => b.playerCount - a.playerCount || a.code.localeCompare(b.code));
}

/** Kod wpisany lub wklejony przez gracza: wielkie litery, tylko znaki, które mogą w nim być. */
export function cleanRoomCode(raw: string): string {
  return [...raw.toUpperCase()]
    .filter((ch) => ROOM_CODE_ALPHABET.includes(ch))
    .slice(0, ROOM_CODE_LENGTH)
    .join('');
}
