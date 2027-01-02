import { createHash } from 'node:crypto';
import type { RawData, WebSocket } from 'ws';
import {
  DIFFICULTY_LEVELS,
  INPUT_BYTES,
  INPUT_HZ,
  MSG_REPLAY,
  PHYSICS_HZ,
  PROTOCOL_VERSION,
  SNAPSHOT_HZ,
  clampMatchMode,
  clampPlaneType,
  TEAM_COUNT,
  decodeInput,
  isPilotKey,
  parseControlMessage,
  sanitizeChat,
  sanitizeNick,
  validateInputFrame,
  type ControlMessage,
  type DifficultyLevel,
  type ErrorMessage,
  type RoomJoinedMessage,
  type WelcomeMessage,
} from '@air-combat/shared';
import { MAX_BOTS_PER_ROOM } from './bot-manager';
import type { DbLogger, DbSession } from './db-logger';
import type { GameRoom, RoomMember } from './game-room';
import { ServerFullError, type Lobby } from './lobby';
import type { ReplayStore } from './replay-store';

/** Domyślny poziom trudności botów, gdy host nie poda (lub poda nieznany). */
const DEFAULT_BOT_DIFFICULTY: DifficultyLevel = 'normalny';

/** Klampuje liczbę botów żądaną przez hosta do [0, MAX_BOTS_PER_ROOM] (niezmiennik nr 11). */
function clampBotCount(raw: unknown): number {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.floor(raw) : 0;
  return Math.max(0, Math.min(MAX_BOTS_PER_ROOM, n));
}

/** Przyjmuje poziom trudności tylko z listy znanych — inaczej domyślny (brak zaufania do klienta). */
function validDifficulty(raw: unknown): DifficultyLevel {
  return DIFFICULTY_LEVELS.includes(raw as DifficultyLevel) ? (raw as DifficultyLevel) : DEFAULT_BOT_DIFFICULTY;
}

/** Drużyna z sieci → indeks [0,TEAM_COUNT) albo null (brak/poza zakresem → auto-balans po stronie pokoju). */
function clampTeam(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw >= TEAM_COUNT) return null;
  return raw;
}

/** Id bota z sieci → liczba całkowita ≥0 albo null (walidacja przed przekazaniem do pokoju; niezm. 11). */
function validBotId(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 ? raw : null;
}

// Jedno połączenie WS. Maszyna stanów: handshaking → lobby → inRoom → closed (faza 10).
// Handshake JSON niesie wersję protokołu, nick i opcjonalny token reconnectu. Po przyjęciu
// gracz jest w LOBBY (jeszcze nie lata) i steruje pokojami wiadomościami kontrolnymi (JSON).
// Ramki binarne INPUT przyjmowane dopiero w pokoju w stanie 'playing'. Niezmiennik nr 11
// (brak zaufania do klienta): każdy pakiet walidowany — rozmiar, tag, zakresy, rate limit.
// Connection implementuje RoomMember — pokój rozsyła przez nie JSON i snapshoty.

/** Minimalny interfejs loggera (pino spełnia go strukturalnie). */
export interface Logger {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

/** Sufit liczby ramek INPUT na sekundę zanim zaczniemy je odrzucać (2× INPUT_HZ = zapas na jitter). */
const MAX_INPUTS_PER_SEC = INPUT_HZ * 2;
/** Sufit wiadomości kontrolnych (lobby) na sekundę — tani antyspam (poza hot pathem). */
const MAX_CONTROL_PER_SEC = 20;
/** Po tylu odrzuconych pakietach z rzędu rozłączamy uparcie złośliwego klienta. */
const MAX_VIOLATIONS = 240;
/** Tyle pytań bez odpowiedzi oznacza martwe połączenie. */
const MAX_MISSED_PONGS = 2;

type ConnState = 'handshaking' | 'lobby' | 'inRoom' | 'closed';

export class Connection implements RoomMember {
  private state: ConnState = 'handshaking';
  private room: GameRoom | null = null;
  private playerId: number | null = null;
  private token = '';
  private nick = '';
  /** Na serwerze tylko skrót: z opisu nagrania nie da się odtworzyć klucza gracza. */
  pilotId: string | null = null;
  /** Numer ostatniej prośby o powtórkę; nowsza przerywa wysyłanie poprzedniej. */
  private replayRequest = 0;
  private violations = 0;
  private missedPongs = 0;
  // uchwyt otwartego wiersza sesji w MySQL (logowanie „kto/kiedy gra"); null = brak/domknięty
  private dbSession: DbSession | null = null;
  // okno rate-limitu ramek INPUT
  private inputWindowStartMs = 0;
  private inputWindowCount = 0;
  // okno rate-limitu wiadomości kontrolnych
  private ctrlWindowStartMs = 0;
  private ctrlWindowCount = 0;

  constructor(
    private readonly socket: WebSocket,
    private readonly lobby: Lobby,
    private readonly log: Logger,
    readonly remote: string,
    // logger sesji do MySQL (opcjonalny — bez niego zachowanie bez zmian; wyłączony w testach/dev)
    private readonly dbLogger?: DbLogger,
    /** Nagrania walk; brak = serwer nie nagrywa. */
    private readonly replays?: ReplayStore,
  ) {
    socket.on('message', (data: RawData, isBinary: boolean) => {
      try {
        if (isBinary) this.onBinary(data);
        else this.onText(data);
      } catch (err) {
        // żaden pojedynczy pakiet nie może wywrócić obsługi połączenia
        this.log.warn({ remote: this.remote, err: errMsg(err) }, 'błąd obsługi pakietu');
        this.flagViolation();
      }
    });
    socket.on('pong', () => (this.missedPongs = 0));
    socket.on('close', () => this.cleanup());
    socket.on('error', (err: Error) => {
      this.log.warn({ remote: this.remote, err: err.message }, 'błąd socketu');
    });
  }

  // --- RoomMember: rozsyłka z pokoju ---

  sendControl(msg: ControlMessage): void {
    if (this.socket.readyState === this.socket.OPEN) this.socket.send(JSON.stringify(msg));
  }

  sendSnapshotBytes(bytes: Uint8Array): void {
    if (this.socket.readyState === this.socket.OPEN) this.socket.send(bytes);
  }

  /** RoomMember.close: serwer zamyka to połączenie (np. świeży reconnect przejął slot i domyka
   *  stare „zombie"). 'close' socketu odpali cleanup → detachMember(…, this), które strażnik
   *  pominie, bo slot trzyma już nowe połączenie. */
  close(): void {
    this.socket.close();
  }

  /**
   * Pyta, czy po drugiej stronie ktoś jest (odpowiada sama przeglądarka, także w karcie w tle). Zerwane łącze nie zawsze
   * się zamyka: bez tego gracz zostawałby w pokoju jako połączony, aż zauważy to TCP, czyli nawet kilkanaście minut.
   */
  checkAlive(): void {
    if (this.missedPongs >= MAX_MISSED_PONGS) {
      this.log.info({ remote: this.remote }, 'połączenie milczy — rozłączam');
      this.socket.terminate();
      return;
    }
    this.missedPongs++;
    this.socket.ping();
  }

  // --- tekst: handshake + wiadomości lobby ---

  private onText(data: RawData): void {
    const text = data.toString();
    // legacy keepalive wskaźnika net-status w kliencie (dev) — dozwolony zawsze
    if (text === 'ping') {
      this.socket.send('pong');
      return;
    }
    const msg = parseControlMessage(text);
    if (!msg) {
      this.log.warn({ remote: this.remote }, 'nieznana ramka tekstowa — odrzucono');
      this.flagViolation();
      return;
    }
    if (this.state === 'handshaking') {
      if (msg.t !== 'hello') {
        this.log.warn({ remote: this.remote }, 'oczekiwano hello — odrzucono');
        this.flagViolation();
        return;
      }
      if (isPilotKey(msg.pilotKey)) {
        this.pilotId = createHash('sha256').update(msg.pilotKey).digest('hex').slice(0, 32);
      }
      this.handleHello(msg.v, msg.nick, msg.token);
      return;
    }
    if (!this.allowControlByRate()) {
      this.log.warn({ remote: this.remote }, 'przekroczony rate limit wiadomości lobby');
      this.flagViolation();
      return;
    }
    this.handleLobby(msg);
  }

  private handleHello(version: number, rawNick: unknown, token: unknown): void {
    if (version !== PROTOCOL_VERSION) {
      const err: ErrorMessage = {
        t: 'error',
        code: 'version',
        message: `niezgodna wersja protokołu: serwer ${String(PROTOCOL_VERSION)}, klient ${String(version)}`,
      };
      this.log.warn({ remote: this.remote, clientV: version }, 'odrzucono — niezgodna wersja protokołu');
      this.socket.send(JSON.stringify(err));
      this.socket.close();
      return;
    }
    this.nick = sanitizeNick(rawNick);

    // próba reconnectu po istniejącym tokenie (ten sam slot w pokoju, okno 60 s)
    if (typeof token === 'string' && token.length > 0) {
      const resumed = this.lobby.tryReconnect(token, this);
      if (resumed) {
        this.token = token;
        this.room = resumed.room;
        this.playerId = resumed.playerId;
        this.nick = resumed.room.nick(resumed.playerId) ?? this.nick;
        this.state = 'inRoom';
        this.beginDbSession(resumed.room);
        this.sendWelcome();
        this.sendRoomJoined(resumed.room, resumed.playerId);
        this.log.info({ remote: this.remote, code: resumed.room.code, playerId: resumed.playerId }, 'reconnect gracza');
        return;
      }
    }

    this.token = this.lobby.newSessionToken();
    this.state = 'lobby';
    this.sendWelcome();
    this.log.info({ remote: this.remote, nick: this.nick }, 'gracz w lobby');
  }

  private handleLobby(msg: ControlMessage): void {
    switch (msg.t) {
      case 'hello':
        return; // powtórny hello — ignoruj
      case 'listRooms':
        this.sendControl({ t: 'roomList', rooms: this.lobby.list() });
        return;
      case 'listReplays':
        this.sendReplayList();
        return;
      case 'deleteReplays':
        if (this.pilotId && Array.isArray(msg.ids)) this.replays?.remove(this.pilotId, msg.ids);
        this.sendReplayList();
        return;
      case 'getReplay':
        // w pokoju to samo łącze niesie snapshoty, a megabajty powtórki by je wstrzymały
        if (this.state === 'lobby') void this.sendReplay(msg.id);
        return;
      case 'createRoom': {
        if (this.state === 'inRoom') return;
        const bots = clampBotCount(msg.bots);
        const difficulty = validDifficulty(msg.difficulty);
        // mode klampuje connection (clampMatchMode) — surowa wartość bezpieczna (faza 18;
        // niezmiennik nr 11: brak zaufania do klienta)
        this.enterNewRoom(() =>
          this.lobby.createRoom(
            this.nick,
            this.token,
            this,
            bots,
            difficulty,
            clampMatchMode(msg.mode),
            msg.observe === true,
            msg.hidden === true,
          ),
        );
        return;
      }
      case 'quickPlay':
        if (this.state === 'inRoom') return;
        this.enterNewRoom(() => this.lobby.quickPlay(this.nick, this.token, this));
        return;
      case 'joinRoom': {
        if (this.state === 'inRoom') return;
        const result = this.lobby.joinRoom(msg.code, this.nick, this.token, this, msg.observe === true);
        if (!result.ok) {
          this.sendControl({ t: 'error', code: result.code, message: result.message });
          return;
        }
        this.enterRoom(result.room, result.playerId);
        return;
      }
      case 'selectPlane': {
        // wybór samolotu w poczekalni (faza 19b); clampPlaneType broni przed wartością z sieci
        // (niezmiennik nr 11). Poza pokojem ignorowany.
        if (this.state !== 'inRoom' || !this.room || this.playerId === null) return;
        this.room.selectPlane(this.playerId, clampPlaneType(msg.plane));
        return;
      }
      case 'selectTeam': {
        // wybór drużyny w poczekalni (rozdzielenie drużyna↔samolot 2026-06-25). Klampujemy team do
        // [0,TEAM_COUNT) (niezm. nr 11: brak zaufania do klienta); spoza zakresu / nie-liczba → ignoruj.
        if (this.state !== 'inRoom' || !this.room || this.playerId === null) return;
        const team = typeof msg.team === 'number' && Number.isInteger(msg.team) ? msg.team : -1;
        if (team < 0 || team >= TEAM_COUNT) return;
        this.room.selectTeam(this.playerId, team);
        return;
      }
      case 'setObserver': {
        if (this.state !== 'inRoom' || !this.room || this.playerId === null) return;
        this.room.setObserver(this.playerId, msg.observe === true);
        return;
      }
      case 'setReady': {
        // gracz oznacza gotowość do startu (system „Gotów" 2026-06-26). Tylko w pokoju; serwer
        // zeruje gotowość przy zmianie samolotu/drużyny i na starcie. Wartość bool — bez klampu zakresu.
        if (this.state !== 'inRoom' || !this.room || this.playerId === null) return;
        this.room.setReady(this.playerId, msg.ready === true);
        return;
      }
      case 'setOffscreenArrows': {
        // gracz rozgłasza swoją osobistą pomoc HUD „strzałki wskazujące" (2026-07-19), by tabela wyników
        // pokazała, kto jej używa. Tylko w pokoju; wartość bool — bez klampu zakresu (niezm. nr 11).
        if (this.state !== 'inRoom' || !this.room || this.playerId === null) return;
        this.room.setOffscreenArrows(this.playerId, msg.enabled === true);
        return;
      }
      case 'updateRoom': {
        // host zmienia ustawienia pokoju w poczekalni (tryb/boty/poziom). Tylko host; serwer
        // klampuje wartości (niezm. nr 11), a GameRoom egzekwuje stan 'waiting'. Pola opcjonalne:
        // klampujemy tylko te obecne, by „brak pola" nie wymuszał 0 botów / domyślnego poziomu.
        if (this.state !== 'inRoom' || !this.room || this.playerId === null) return;
        if (this.room.hostId !== this.playerId) {
          this.sendControl({ t: 'error', code: 'notHost', message: 'tylko host może zmienić ustawienia pokoju' });
          return;
        }
        this.room.applyRoomSettings({
          mode: msg.mode !== undefined ? clampMatchMode(msg.mode) : undefined,
          bots: typeof msg.bots === 'number' ? clampBotCount(msg.bots) : undefined,
          difficulty: msg.difficulty !== undefined ? validDifficulty(msg.difficulty) : undefined,
        });
        return;
      }
      case 'addBot': {
        // host dodaje bota do slotu (lobby slotowe RTS 2026-06-26). Tylko host; pokój egzekwuje stan
        // 'waiting' i pojemność. team/difficulty klampowane (niezm. nr 11). W FFA team=null (bez drużyny).
        if (this.state !== 'inRoom' || !this.room || this.playerId === null) return;
        if (this.room.hostId !== this.playerId) {
          this.sendControl({ t: 'error', code: 'notHost', message: 'tylko host może dodawać boty' });
          return;
        }
        // plane obecne → klamp do znanego typu (niezm. nr 11); brak → undefined = serwer losuje typ
        const plane = msg.plane !== undefined ? clampPlaneType(msg.plane) : undefined;
        this.room.hostAddBot(clampTeam(msg.team), validDifficulty(msg.difficulty), plane);
        return;
      }
      case 'removeBot': {
        // host usuwa konkretnego bota (lobby slotowe RTS). Tylko host; pokój ignoruje nie-bota / poza 'waiting'.
        if (this.state !== 'inRoom' || !this.room || this.playerId === null) return;
        if (this.room.hostId !== this.playerId) {
          this.sendControl({ t: 'error', code: 'notHost', message: 'tylko host może usuwać boty' });
          return;
        }
        const botId = validBotId(msg.botId);
        if (botId !== null) this.room.hostRemoveBot(botId);
        return;
      }
      case 'editBot': {
        // host przenosi bota między drużynami i/lub zmienia jego poziom (lobby slotowe RTS). Tylko host;
        // oba pola opcjonalne — null = bez zmian (pokój klampuje team do trybu/zakresu, difficulty do listy).
        if (this.state !== 'inRoom' || !this.room || this.playerId === null) return;
        if (this.room.hostId !== this.playerId) {
          this.sendControl({ t: 'error', code: 'notHost', message: 'tylko host może edytować boty' });
          return;
        }
        const botId = validBotId(msg.botId);
        if (botId === null) return;
        const team = msg.team !== undefined ? clampTeam(msg.team) : null;
        const difficulty = msg.difficulty !== undefined ? validDifficulty(msg.difficulty) : null;
        this.room.hostEditBot(botId, team, difficulty);
        return;
      }
      case 'chatSend': {
        // czat poczekalni: sanityzacja serwerowa (sanitizeChat) + rate limit (allowControlByRate
        // wyżej). Pusta po sanityzacji → cicho pomijamy. Poza pokojem ignorowany.
        if (this.state !== 'inRoom' || !this.room || this.playerId === null) return;
        const text = sanitizeChat(msg.text);
        if (text.length > 0) this.room.broadcastChat(this.playerId, text);
        return;
      }
      case 'startMatch': {
        if (this.state !== 'inRoom' || !this.room || this.playerId === null) return;
        if (this.room.hostId !== this.playerId) {
          this.sendControl({ t: 'error', code: 'notHost', message: 'tylko host może wystartować mecz' });
          return;
        }
        this.room.start();
        return;
      }
      case 'endMatch': {
        // host kończy CAŁY mecz (gra z samymi botami) → powrót do poczekalni. Egzekwujemy regułę
        // serwerowo (defense in depth): tylko host i tylko gdy NIE ma innych ludzi (humanCount ≤ 1) —
        // inaczej nie przerywamy gry pozostałym (klient w tym wypadku użyje leaveMatch).
        if (this.state !== 'inRoom' || !this.room || this.playerId === null) return;
        if (this.room.hostId !== this.playerId) {
          this.sendControl({ t: 'error', code: 'notHost', message: 'tylko host może zakończyć mecz' });
          return;
        }
        if (this.room.humanCount > 1) return; // są inni ludzie — ignoruj (powrót do poczekalni przez leaveMatch)
        this.room.abortMatch();
        return;
      }
      case 'leaveMatch':
        // gracz wycofuje się z meczu, zostając w pokoju (poczekalnia); mecz trwa dla pozostałych
        if (this.state !== 'inRoom' || !this.room || this.playerId === null) return;
        this.room.withdrawToLobby(this.playerId);
        return;
      case 'returnToWaiting':
        // gracz zamknął tabelę wyników → pokój wraca do poczekalni (każdy zamyka SAM, 2026-06-27).
        // Idempotentne i bez wymogu hosta: dowolny członek budzi pokój ended→waiting. No-op poza 'ended'.
        if (this.state !== 'inRoom' || !this.room || this.playerId === null) return;
        this.room.returnToWaiting();
        return;
      case 'leaveRoom':
        this.leaveRoom();
        return;
      default:
        return; // wiadomości serwer→klient nie powinny tu trafiać
    }
  }

  private sendReplayList(): void {
    this.sendControl({
      t: 'replayList',
      recording: this.replays !== undefined,
      replays: (this.pilotId && this.replays?.list(this.pilotId)) || [],
    });
  }

  /** Wysyła plik po kawałku, każdy dopiero po odebraniu poprzedniego, żeby całość nie leżała w pamięci. */
  private async sendReplay(id: string): Promise<void> {
    const request = ++this.replayRequest;
    const file = this.pilotId ? this.replays?.open(this.pilotId, id) : null;
    if (!file) {
      this.sendControl({ t: 'error', code: 'noReplay', message: 'nie ma takiej powtórki' });
      return;
    }
    this.sendControl({ t: 'replayStart', id, bytes: file.bytes });
    try {
      for await (const chunk of file.chunks) {
        if (request !== this.replayRequest || this.socket.readyState !== this.socket.OPEN) return;
        const frame = Buffer.concat([Buffer.of(MSG_REPLAY), chunk]);
        await new Promise<void>((resolve) => this.socket.send(frame, () => resolve()));
      }
    } catch (err) {
      this.log.warn({ remote: this.remote, id, err: errMsg(err) }, 'nie udało się wysłać powtórki');
      this.sendControl({ t: 'error', code: 'noReplay', message: 'nie udało się wczytać powtórki' });
    }
  }

  /** Gdy na nowy pokój nie ma miejsca, gracz dostaje odmowę i zostaje w lobby. */
  private enterNewRoom(open: () => { room: GameRoom; playerId: number }): void {
    let entered;
    try {
      entered = open();
    } catch (err) {
      if (!(err instanceof ServerFullError)) throw err;
      this.log.warn({ remote: this.remote }, 'limit pokoi — odmowa nowego');
      this.sendControl({ t: 'error', code: 'serverFull', message: err.message });
      return;
    }
    this.enterRoom(entered.room, entered.playerId);
  }

  private enterRoom(room: GameRoom, playerId: number): void {
    this.room = room;
    this.playerId = playerId;
    this.state = 'inRoom';
    this.beginDbSession(room);
    this.sendRoomJoined(room, playerId);
    room.broadcastRoomUpdate();
    this.log.info({ remote: this.remote, code: room.code, playerId }, 'gracz wszedł do pokoju');
  }

  /** Otwiera wiersz sesji w MySQL przy wejściu do pokoju (best-effort; brak loggera → no-op). */
  private beginDbSession(room: GameRoom): void {
    this.dbSession?.end(); // domknij ewentualną poprzednią (obrona — nie powinno się zdarzyć)
    this.dbSession =
      this.dbLogger?.beginSession({ nick: this.nick, ip: this.remote, roomCode: room.code, mode: room.mode }) ?? null;
  }

  /** Domyka wiersz sesji (wyjście do lobby albo rozłączenie). Idempotentne. */
  private endDbSession(): void {
    this.dbSession?.end();
    this.dbSession = null;
  }

  private leaveRoom(): void {
    if (this.playerId === null) return;
    const code = this.room?.code;
    this.endDbSession();
    this.lobby.leave(this.token, this.playerId);
    this.room = null;
    this.playerId = null;
    this.state = 'lobby';
    // nowy token: stara sesja zamknięta, klient już do niej nie wróci
    this.token = this.lobby.newSessionToken();
    this.sendWelcome();
    this.log.info({ remote: this.remote, code }, 'gracz wyszedł z pokoju do lobby');
  }

  private sendWelcome(): void {
    const welcome: WelcomeMessage = {
      t: 'welcome',
      protocolVersion: PROTOCOL_VERSION,
      physicsHz: PHYSICS_HZ,
      snapshotHz: SNAPSHOT_HZ,
      sessionToken: this.token,
    };
    this.socket.send(JSON.stringify(welcome));
  }

  private sendRoomJoined(room: GameRoom, playerId: number): void {
    const msg: RoomJoinedMessage = {
      t: 'roomJoined',
      code: room.code,
      youId: playerId,
      hostId: room.hostId ?? playerId,
      state: room.state,
      mode: room.mode, // klient: render trybu (drużynowy pokazuje selektor drużyny; samolot niezależnie)
      difficulty: room.difficulty, // poczekalnia: selektor poziomu botów (host)
      players: room.roomPlayers(),
      observers: room.roomObservers(),
    };
    this.sendControl(msg);
    // kontekst rozmowy dla nowego gracza: ostatnie wiadomości czatu jako zwykłe ChatMessage
    for (const chat of room.recentChat()) this.sendControl(chat);
  }

  // --- ramki binarne (INPUT) ---

  private onBinary(data: RawData): void {
    if (this.state !== 'inRoom' || !this.room || this.playerId === null) {
      this.log.warn({ remote: this.remote }, 'ramka binarna poza pokojem — odrzucono');
      this.flagViolation();
      return;
    }
    if (this.room.state !== 'playing') {
      // input przed startem meczu — cicho ignoruj (klient mógł wyprzedzić matchStarted)
      return;
    }
    if (!this.allowInputByRate()) {
      this.log.warn({ remote: this.remote }, 'przekroczony rate limit INPUT — pakiet odrzucony');
      this.flagViolation();
      return;
    }
    const view = toDataView(data);
    if (!view || view.byteLength !== INPUT_BYTES) {
      this.log.warn({ remote: this.remote, bytes: view?.byteLength ?? -1 }, 'INPUT: zły rozmiar — odrzucono');
      this.flagViolation();
      return;
    }
    let frame;
    try {
      frame = decodeInput(view);
    } catch (err) {
      this.log.warn({ remote: this.remote, err: errMsg(err) }, 'INPUT: błąd dekodowania — odrzucono');
      this.flagViolation();
      return;
    }
    const problem = validateInputFrame(frame);
    if (problem) {
      this.log.warn({ remote: this.remote, problem }, 'INPUT: wartości poza zakresem — odrzucono');
      this.flagViolation();
      return;
    }
    this.violations = 0; // poprawny pakiet zeruje licznik nadużyć
    this.room.applyInput(this.playerId, frame);
  }

  /** Token okienkowy: ≤ MAX_INPUTS_PER_SEC ramek INPUT na sekundę. */
  private allowInputByRate(): boolean {
    const now = Date.now();
    if (now - this.inputWindowStartMs >= 1000) {
      this.inputWindowStartMs = now;
      this.inputWindowCount = 0;
    }
    this.inputWindowCount++;
    return this.inputWindowCount <= MAX_INPUTS_PER_SEC;
  }

  private allowControlByRate(): boolean {
    const now = Date.now();
    if (now - this.ctrlWindowStartMs >= 1000) {
      this.ctrlWindowStartMs = now;
      this.ctrlWindowCount = 0;
    }
    this.ctrlWindowCount++;
    return this.ctrlWindowCount <= MAX_CONTROL_PER_SEC;
  }

  private flagViolation(): void {
    if (++this.violations >= MAX_VIOLATIONS) {
      this.log.warn({ remote: this.remote }, 'zbyt wiele nadużyć — rozłączam');
      this.socket.close();
    }
  }

  private cleanup(): void {
    if (this.state === 'closed') return;
    this.state = 'closed';
    // domknij wiersz sesji przy rozłączeniu (krótki blip + reconnect da nowy wiersz — świadome, drobne)
    this.endDbSession();
    // NIE usuwamy gracza od razu — trzymamy slot na reconnect (okno 60 s, lobby.maintain
    // posprząta po wygaśnięciu). Połączenie znika z pokoju jako RoomMember.
    if (this.room && this.playerId !== null) {
      // przekaż `this` — detachMember odpina slot tylko, jeśli to wciąż TO połączenie go trzyma
      // (świeży reconnect mógł już przejąć slot; spóźniony close zombie nie może go wtedy kopnąć)
      this.room.detachMember(this.playerId, Date.now(), this);
      this.log.info({ remote: this.remote, code: this.room.code, playerId: this.playerId }, 'gracz rozłączony (slot trzymany na reconnect)');
    }
  }
}

function toDataView(data: RawData): DataView | null {
  if (data instanceof ArrayBuffer) return new DataView(data);
  if (ArrayBuffer.isView(data)) return new DataView(data.buffer, data.byteOffset, data.byteLength);
  return null; // Buffer[] (fragmenty) — nie używamy w protokole binarnym
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
