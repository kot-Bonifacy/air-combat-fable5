import { randomUUID } from 'node:crypto';
import {
  DEFAULT_MAP,
  RECONNECT_WINDOW_MS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  clampMatchMode,
  createGameMap,
  isValidRoomCode,
  type DifficultyLevel,
  type MatchMode,
  type RoomSummary,
} from '@air-combat/shared';
import { MAX_BOTS_PER_ROOM } from './bot-manager';
import { GameRoom, type RoomMember } from './game-room';

/** Boty seedowane do pokoju utworzonego przez „Szybką grę" — żeby mecz nie był pusty. */
const QUICKPLAY_BOTS = 3;
const QUICKPLAY_DIFFICULTY: DifficultyLevel = 'normalny';

/** Najwięcej pokoi naraz. Pokój żyje jeszcze minutę po zerwaniu łącza i cały czas liczy fizykę, więc bez limitu skrypt nazbierałby ich setki. */
export const MAX_ROOMS = 50;

/** Nie ma miejsca na kolejny pokój. */
export class ServerFullError extends Error {
  constructor() {
    super('serwer jest pełny: za dużo pokoi naraz');
    this.name = 'ServerFullError';
  }
}

// Rejestr pokoi (faza 10). Trzyma żywe pokoje po kodzie, generuje kody (alfabet bez
// mylących znaków) i tokeny sesji, kojarzy token→pokój dla reconnectu. Sprzątanie:
// po wyjściu ostatniego gracza (i wygaśnięciu okien reconnectu) pokój znika — żadnych
// wycieków (kryterium fazy 10: brak narastania pokoi po 100 cyklach). Logika lobby
// jest tu autorytatywna; Connection tylko routuje wiadomości i implementuje RoomMember.

/** Wynik wejścia do pokoju: sukces (pokój + przydzielone id) albo błąd dla klienta. */
export type JoinResult =
  | { ok: true; room: GameRoom; playerId: number }
  | { ok: false; code: 'badCode' | 'full'; message: string };

export interface ReconnectResult {
  room: GameRoom;
  playerId: number;
}

export class Lobby {
  private readonly rooms = new Map<string, GameRoom>();
  /** token sesji → kod pokoju, w którym ten gracz ma slot (do routingu reconnectu). */
  private readonly sessions = new Map<string, string>();

  constructor(
    private readonly seed?: number,
    private readonly onRoomError?: (msg: string) => void,
    /** Kanał logów informacyjnych pokoi (start/koniec meczu) — konsola serwera (faza 13). */
    private readonly onRoomInfo?: (msg: string) => void,
    /** Wołane dla każdego nowego pokoju; lokalnie podpina rejestrator walki. */
    private readonly onRoomCreated?: (room: GameRoom) => void,
  ) {}

  /** Świeży token sesji dla nowego połączenia (klient zapisze go w localStorage). */
  newSessionToken(): string {
    return randomUUID();
  }

  /** Wszystkie żywe pokoje — pętla serwera kroczy po nich i rozsyła snapshoty. */
  allRooms(): IterableIterator<GameRoom> {
    return this.rooms.values();
  }

  /** Pokoje, do których da się wejść jako pilot albo obserwator; bez prywatnych walk z botami. */
  list(): RoomSummary[] {
    const out: RoomSummary[] = [];
    for (const room of this.rooms.values()) {
      if (!room.hidden && (room.hasFreeSlot || room.hasFreeObserverSeat)) out.push(room.summary());
    }
    return out;
  }

  /**
   * Reconnect po tokenie: jeśli token wskazuje na pokój z trzymanym (rozłączonym)
   * slotem tego gracza, podpina nowe połączenie do istniejącej encji. Zwraca null,
   * gdy sesja wygasła/nieznana — wtedy klient idzie zwykłą ścieżką lobby.
   */
  tryReconnect(token: string, member: RoomMember): ReconnectResult | null {
    const code = this.sessions.get(token);
    if (!code) return null;
    const room = this.rooms.get(code);
    if (!room) {
      this.sessions.delete(token);
      return null;
    }
    const player = room.reconnectByToken(token, member);
    if (!player) return null;
    return { room, playerId: player.id };
  }

  /**
   * Tworzy nowy pokój, wprowadza gracza jako hosta i dokłada `botCount` botów (faza 12).
   * `botCount` jest klampowany do [0, MAX_BOTS_PER_ROOM] (obrona — connection waliduje wcześniej) i do wolnych
   * miejsc. `observe` = zakładający tylko ogląda, `hidden` = pokoju nie ma na liście.
   * Przy MAX_ROOMS pokojach rzuca ServerFullError.
   */
  createRoom(
    nick: string,
    token: string,
    member: RoomMember,
    botCount = 0,
    difficulty: DifficultyLevel = QUICKPLAY_DIFFICULTY,
    mode: MatchMode = 'ffa',
    observe = false,
    hidden = false,
  ): { room: GameRoom; playerId: number } {
    if (this.rooms.size >= MAX_ROOMS) throw new ServerFullError();
    const room = new GameRoom(this.uniqueCode(), createGameMap(DEFAULT_MAP, this.seed), this.onRoomError, this.onRoomInfo);
    this.onRoomCreated?.(room);
    // tryb meczu MUSI być ustawiony PRZED addPlayer: enterWorld przydziela frakcję wg trybu (faza 18)
    room.mode = clampMatchMode(mode);
    room.hidden = hidden;
    room.difficulty = difficulty; // poziom botów pokoju (zmienialny później przez hosta w poczekalni)
    this.rooms.set(room.code, room);
    const playerId = observe ? room.addObserver(nick, token, member) : room.addPlayer(nick, token, member);
    this.sessions.set(token, room.code);
    const n = Math.max(0, Math.min(MAX_BOTS_PER_ROOM, Math.floor(botCount)));
    for (let i = 0; i < n && room.hasFreeSlot; i++) room.addBot(difficulty);
    return { room, playerId };
  }

  /** Dołącza do pokoju o kodzie jako pilot albo obserwator (zły kod / pełny → błąd dla klienta). */
  joinRoom(code: string, nick: string, token: string, member: RoomMember, observe = false): JoinResult {
    if (!isValidRoomCode(code)) {
      return { ok: false, code: 'badCode', message: `nieprawidłowy kod pokoju: ${code}` };
    }
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, code: 'badCode', message: `pokój ${code} nie istnieje` };
    }
    if (observe ? !room.hasFreeObserverSeat : !room.hasFreeSlot) {
      return { ok: false, code: 'full', message: `pokój ${code} jest pełny` };
    }
    const playerId = observe ? room.addObserver(nick, token, member) : room.addPlayer(nick, token, member);
    this.sessions.set(token, room.code);
    return { ok: true, room, playerId };
  }

  /** Szybka gra: dołącz do dowolnego pokoju z wolnym miejscem (preferuj trwający mecz), inaczej utwórz. */
  quickPlay(nick: string, token: string, member: RoomMember): { room: GameRoom; playerId: number } {
    let target: GameRoom | undefined;
    for (const room of this.rooms.values()) {
      if (room.hidden || room.state === 'ended' || !room.hasFreeSlot) continue;
      // preferuj trwający mecz (gracz od razu lata) nad poczekalnią
      if (!target || (room.state === 'playing' && target.state !== 'playing')) target = room;
    }
    if (target) {
      const playerId = target.addPlayer(nick, token, member);
      this.sessions.set(token, target.code);
      return { room: target, playerId };
    }
    // brak otwartego pokoju → utwórz i zasiej botami (mecz nigdy nie jest pusty — faza 12)
    return this.createRoom(nick, token, member, QUICKPLAY_BOTS, QUICKPLAY_DIFFICULTY);
  }

  /** Trwale usuwa gracza z jego pokoju (wyjście) i czyści sesję. Pokój bez ludzi znika (też z botami). */
  leave(token: string, playerId: number): void {
    const code = this.sessions.get(token);
    this.sessions.delete(token);
    if (!code) return;
    const room = this.rooms.get(code);
    if (!room) return;
    room.removePlayer(playerId);
    // boty nie utrzymują pokoju przy życiu — gdy wyszedł ostatni człowiek, kasujemy pokój (i jego boty)
    if (room.humanCount === 0) this.dropRoom(room);
  }

  private dropRoom(room: GameRoom): void {
    room.recorder?.close?.();
    this.rooms.delete(room.code);
  }

  /**
   * Konserwacja wołana co tick przez pętlę serwera: zwalnia wygasłe okna reconnectu
   * i usuwa pokoje bez graczy. To tu domyka się brak wycieku pokoi (kryterium fazy 10).
   */
  maintain(nowMs: number): void {
    for (const [code, room] of this.rooms) {
      // Egzekwuj okno reconnectu ZAWSZE — także w pokoju z połączonymi graczami. Wcześniej prune biegł
      // tylko przy connectedCount===0, więc gdy w pokoju siedział choć jeden połączony gracz, slot
      // rozłączonego (member===null) NIGDY nie wygasał: „duch gracza" wisiał w rosterze i przy starcie
      // meczu dostawał samolot na autopilocie. Teraz slot żyje dokładnie RECONNECT_WINDOW_MS i znika.
      for (const token of room.pruneExpiredReconnects(nowMs, RECONNECT_WINDOW_MS)) this.sessions.delete(token);
      // pokój żyje, dopóki jest w nim choć jeden człowiek (połączony lub w oknie reconnectu);
      // sam-boty nie utrzymują pokoju (inaczej wyciek: boty latałyby po wyjściu wszystkich ludzi)
      if (room.humanCount === 0) {
        this.dropRoom(room);
        for (const [token, c] of this.sessions) if (c === code) this.sessions.delete(token);
      }
    }
  }

  get roomCount(): number {
    return this.rooms.size;
  }

  private uniqueCode(): string {
    for (let attempt = 0; attempt < 1000; attempt++) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    // praktycznie nieosiągalne (32^4 ≈ 1e6 kombinacji) — ostatnia deska ratunku
    throw new Error('nie udało się wygenerować unikalnego kodu pokoju');
  }
}
