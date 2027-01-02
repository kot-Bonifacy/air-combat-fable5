import { PORT, type RoomPlayer } from '@air-combat/shared';
import type { MenuScreen } from '../menu/menu-nav';
import type { RoomActions } from '../menu/room-screen';
import type { RoomView } from '../menu/room-view';
import type { RoomsActions } from '../menu/rooms-screen';
import { soloBots } from '../menu/solo-setup';
import { NetClient, defaultServerUrl } from '../net/net-client';
import { loadNick, loadPilotKey, loadPlane, loadSolo, loadSoloRoom, savePlane, saveSoloRoom } from '../player-settings';
import { Connection, loadToken, saveToken } from './connection';
import { inSoloRoom, otherHumansPresent, startFlow, step, type Flow, type FlowEvent, type RoomRequest, type Todo } from './flow';

// Pokój i mecz od strony sieci: wiadomości i kliknięcia zamienia na zdarzenia dla `flow.ts`, a z jego odpowiedzi woła serwer
// i ekrany. Sceny ani HUD-u nie zna.

/** Ekrany gry. Gdy się pokazują, `phase` i `room` są już nowe. */
export interface SessionScreens {
  showMenu(screen: MenuScreen, item?: string): void;
  /** Poczekalnia; zamyka mecz, jeśli trwał. */
  showRoom(room: RoomView): void;
  refreshRoom(room: RoomView): void;
  /** Nowy mecz, także wtedy, gdy na ekranie jest jeszcze poprzedni. */
  showMatch(room: RoomView): void;
  showResults(msg: Extract<Todo, { do: 'showResults' }>['msg']): void;
  /** Serwer się zamyka: wyników już nie będzie czym zamknąć. */
  dropResults(): void;
  /** Weszliśmy do pokoju; zaraz przyjdzie historia czatu. */
  clearChat(): void;
  announceObservers(nicks: readonly string[]): void;
  showRefusal(code: string, message: string): void;
  /** Łącze padło, zanim cokolwiek z tym zrobiono. */
  onClosed(): void;
  /** Strzałki do samolotów poza ekranem: pokój pokazuje, kto z nich korzysta. */
  readonly offscreenArrows: boolean;
}

/** Wiadomości, które nie zmieniają ekranu, idą prosto do gry. */
export type ServerFeed = Pick<
  NetClient,
  'onSnapshot' | 'onEvents' | 'onStandings' | 'onChat' | 'onRoomList' | 'onReplayList' | 'onReplayStart' | 'onReplayChunk'
>;

/** Kłopot z łączem do pokazania graczowi. */
export type Trouble = { kind: 'retrying'; leftS: number } | { kind: 'error' | 'closed'; text: string };

/** Serwer sam nie przysyła listy pokoi; odpowiedź mierzy też ping w menu. */
const ROOM_POLL_INTERVAL_MS = 3000;
/** Tyle [ms] po odświeżeniu strony czekamy na odpowiedź, zanim pokaże się menu. */
export const RESUME_SILENCE_MS = 1500;

type ClientFactory = (nick: string, token: string | null) => NetClient;
const openClient: ClientFactory = (nick, token) => new NetClient(defaultServerUrl(PORT), nick, token, loadPilotKey());

export class Session {
  private flow: Flow = startFlow(loadToken() !== null, loadSoloRoom());
  private readonly connection: Connection;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly screens: SessionScreens,
    private readonly feed: ServerFeed,
    createClient: ClientFactory = openClient,
  ) {
    this.connection = new Connection(
      (nick, token) => this.wire(createClient(nick, token), token),
      () => this.dispatch({ on: 'gaveUp' }),
    );
  }

  /** Wraca do meczu sprzed odświeżenia strony albo pokazuje ekran tytułowy i łączy się w tle (lista pokoi, ping). */
  start(): void {
    if (this.flow.resuming) setTimeout(() => this.dispatch({ on: 'silence' }), RESUME_SILENCE_MS);
    else this.openMenu('title');
    this.connection.open(loadNick());
  }

  get net(): NetClient | null {
    return this.connection.client;
  }

  get phase(): Flow['phase'] {
    return this.flow.phase;
  }

  get room(): RoomView | null {
    return this.flow.room;
  }

  get soloStarting(): boolean {
    return this.flow.soloStarting;
  }

  get solo(): boolean {
    return inSoloRoom(this.flow);
  }

  get withHumans(): boolean {
    return otherHumansPresent(this.flow);
  }

  /** Samo menu działa bez serwera i pokazuje stan na dolnym pasku; kłopot jest dopiero, gdy gracz czegoś chciał. */
  get trouble(): Trouble | null {
    const { net, flow } = this;
    if (flow.resuming === 'drop') return { kind: 'retrying', leftS: this.connection.retryLeftS };
    if (!net || (flow.phase === 'menu' && !flow.room && !flow.request && !flow.soloStarting)) return null;
    return net.status === 'error' || net.status === 'closed' ? { kind: net.status, text: net.statusMessage } : null;
  }

  // --- kliknięcia ---

  startSolo(): void {
    this.request({ kind: 'solo', setup: loadSolo() });
  }

  readonly roomsActions: RoomsActions = {
    createRoom: (observe) => this.request({ kind: 'create', observe }),
    joinRoom: (code, observe) => this.request({ kind: 'join', code, observe }),
  };

  readonly roomActions: RoomActions = {
    startMatch: () => this.net?.startMatch(),
    leaveRoom: () => this.leave('multiplayer'),
    setObserver: (observe) => {
      this.net?.setObserver(observe);
      if (observe) return;
      // nowe miejsce pilota: serwer zna o nim tylko pseudonim
      this.net?.selectPlane(loadPlane());
      this.net?.setOffscreenArrows(this.screens.offscreenArrows);
    },
    watchMatch: () => this.dispatch({ on: 'watch' }),
    selectPlane: (plane) => {
      savePlane(plane);
      this.net?.selectPlane(plane);
      this.editMe({ planeType: plane, ready: false });
    },
    selectTeam: (team) => {
      this.net?.selectTeam(team);
      this.editMe({ faction: team, ready: false });
    },
    setReady: (ready) => {
      this.net?.setReady(ready);
      this.editMe({ ready });
    },
    setMode: (mode) => this.net?.updateRoom({ mode }), // podział na drużyny zna dopiero serwer
    addBot: (team, difficulty, plane) => this.net?.addBot(team ?? undefined, difficulty, plane ?? undefined),
    removeBot: (botId) => this.net?.removeBot(botId),
    editBot: (botId, { team, difficulty }) => {
      this.net?.editBot(botId, { team, difficulty });
      this.edit(botId, {
        ...(team === undefined ? {} : { faction: team }),
        ...(difficulty === undefined ? {} : { botDifficulty: difficulty }),
      });
    },
    sendChat: (text) => this.net?.sendChat(text),
  };

  /** Wychodzi z pokoju. */
  leave(screen: MenuScreen): void {
    this.dispatch({ on: 'leave', screen });
  }

  /** Koniec lotu: z samymi botami kończy cały mecz, z ludźmi tylko wycofuje gracza, a walka z botami wraca do swoich ustawień. */
  endMission(): void {
    this.dispatch({ on: 'endMission' });
  }

  closeResults(): void {
    this.dispatch({ on: 'closeResults' });
  }

  /** Ekran menu poza pokojem. */
  openMenu(screen: MenuScreen, item?: string): void {
    this.dispatch({ on: 'menu', screen, item });
  }

  enterReplay(): void {
    this.dispatch({ on: 'replay' });
  }

  /** Wołać po każdej zmianie ekranu menu. */
  noteScreen(): void {
    this.dispatch({ on: 'screen' });
  }

  // --- wykonanie ---

  private request(request: RoomRequest): void {
    this.dispatch({ on: 'request', request, connected: this.connection.connectedAs(loadNick()) });
  }

  private edit(id: number, change: Partial<RoomPlayer>): void {
    this.dispatch({ on: 'edit', id, change });
  }

  private editMe(change: Partial<RoomPlayer>): void {
    if (this.room) this.edit(this.room.youId, change);
  }

  private dispatch(event: FlowEvent): void {
    const { flow, todo } = step(this.flow, event);
    this.flow = flow;
    for (const item of todo) this.run(item);
    this.poll();
  }

  private run(todo: Todo): void {
    const { net, screens } = this;
    switch (todo.do) {
      case 'saveToken':
        return saveToken(todo.token);
      case 'saveSoloRoom':
        return saveSoloRoom(todo.code);
      case 'connect':
        return this.connection.open(loadNick());
      case 'reconnect':
        return this.connection.reconnect();
      case 'stopReconnect':
        return this.connection.stopReconnect();
      case 'send':
        return this.send(todo.request);
      case 'askLists':
        net?.requestRoomList();
        net?.requestReplays();
        return;
      case 'leaveRoom':
        return net?.leaveRoom();
      case 'leaveMatch':
        return net?.leaveMatch();
      case 'endMatch':
        return net?.endMatch();
      case 'wakeRoom':
        return net?.returnToWaiting();
      case 'greetRoom':
        net?.setOffscreenArrows(screens.offscreenArrows); // nowe miejsce w pokoju ma je wyłączone
        return screens.clearChat();
      case 'showMenu':
        return screens.showMenu(todo.screen, todo.item);
      case 'showRoom':
        return screens.showRoom(todo.room);
      case 'refreshRoom':
        return screens.refreshRoom(todo.room);
      case 'showMatch':
        return screens.showMatch(todo.room);
      case 'showResults':
        return screens.showResults(todo.msg);
      case 'dropResults':
        return screens.dropResults();
      case 'announceObservers':
        return screens.announceObservers(todo.nicks);
      case 'showRefusal':
        return screens.showRefusal(todo.code, todo.message);
    }
  }

  /** Serwer wykonuje wiadomości po kolei. „Walka z botami” to najwyżej 13 naraz przy limicie serwera 20 na sekundę. */
  private send(request: RoomRequest): void {
    const { net } = this;
    if (!net) return;
    if (request.kind === 'join') net.joinRoom(request.code, request.observe);
    else if (request.kind === 'create') net.createRoom(0, undefined, 'ffa', request.observe);
    else net.createRoom(0, request.setup.difficulty, request.setup.mode, request.setup.observe, true);
    net.selectPlane(loadPlane());
    if (request.kind !== 'solo') return;
    for (const bot of soloBots(request.setup, Math.random)) net.addBot(bot.team, bot.difficulty, bot.plane);
    net.startMatch();
  }

  private wire(client: NetClient, sentToken: string | null): NetClient {
    Object.assign(client, this.feed);
    client.onWelcome = (msg) => this.dispatch({ on: 'welcome', token: msg.sessionToken, sentToken });
    client.onRoomJoined = (msg) => this.dispatch({ on: 'joined', msg, token: client.sessionToken });
    client.onRoomUpdate = (msg) => this.dispatch({ on: 'update', msg });
    client.onMatchStarted = () => this.dispatch({ on: 'matchStarted' });
    client.onMatchEnded = (msg) => this.dispatch({ on: 'matchEnded', msg });
    client.onLobbyError = (code, message) => this.dispatch({ on: 'refused', code, message });
    client.onServerShutdown = () => this.dispatch({ on: 'shutdown' });
    client.onClose = () => {
      this.screens.onClosed();
      this.dispatch({ on: 'closed', hasToken: loadToken() !== null });
    };
    return client;
  }

  /** Odpytuje o listę pokoi, dopóki gracz jest w menu poza pokojem. */
  private poll(): void {
    const wanted = this.phase === 'menu' && !this.room;
    if (wanted === (this.pollTimer !== null)) return;
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
      return;
    }
    this.net?.requestRoomList();
    this.pollTimer = setInterval(() => this.net?.requestRoomList(), ROOM_POLL_INTERVAL_MS);
  }
}
