import type {
  MatchEndedMessage,
  RoomJoinedMessage,
  RoomObserver,
  RoomPlayer,
  RoomState,
  RoomUpdateMessage,
} from '@air-combat/shared';
import type { MenuScreen } from '../menu/menu-nav';
import { withPlayer, type RoomView } from '../menu/room-view';
import type { SoloSetup } from '../menu/solo-setup';

// Przejścia między menu, poczekalnią, meczem i powtórką: stan i zdarzenie wchodzą, nowy stan i lista czynności wychodzi.
// Bez DOM, bez sieci i bez zegara; czynności wykonuje `Session`.

/** `start` = strona po odświeżeniu czeka, aż serwer powie, czy wracamy do meczu. */
export type Phase = 'start' | 'menu' | 'playing' | 'replay';

/** Wejście do pokoju, na które gracz kliknął. */
export type RoomRequest =
  | { kind: 'solo'; setup: SoloSetup }
  | { kind: 'create'; observe: boolean }
  | { kind: 'join'; code: string; observe: boolean };

export interface Flow {
  readonly phase: Phase;
  readonly room: RoomView | null;
  /** Czeka na połączenie. */
  readonly request: RoomRequest | null;
  /** „Walka z botami” wysłała serię wiadomości i czeka na mecz; poczekalnia się wtedy nie pokazuje. */
  readonly soloStarting: boolean;
  /** Kod pokoju założonego przez „Walkę z botami”: po meczu wraca się do jej ustawień, a nie do poczekalni. */
  readonly soloRoom: string | null;
  /** Powrót do meczu starym tokenem: po odświeżeniu strony albo po zerwaniu łącza. */
  readonly resuming: 'reload' | 'drop' | null;
  /** Gracz wycofał się do poczekalni, choć mecz trwa; nic go do tego meczu nie wciąga z powrotem. */
  readonly withdrawn: boolean;
  /** Mecz się rozstrzygnął, a gracz jeszcze spada albo czyta tabelę. Zamyka ją tylko on sam. */
  readonly ended: boolean;
  /** Serwer zapowiedział zamknięcie, więc nie ma do czego wracać. */
  readonly serverGone: boolean;
}

export type FlowEvent =
  /** `connected` = połączenie z obecnym pseudonimem już stoi. */
  | { on: 'request'; request: RoomRequest; connected: boolean }
  | { on: 'welcome'; token: string; sentToken: string | null }
  | { on: 'joined'; msg: RoomJoinedMessage; token: string | null }
  | { on: 'update'; msg: RoomUpdateMessage }
  | { on: 'matchStarted' }
  | { on: 'matchEnded'; msg: MatchEndedMessage }
  | { on: 'refused'; code: string; message: string }
  | { on: 'shutdown' }
  /** Łącze zerwane nie przez nas. */
  | { on: 'closed'; hasToken: boolean }
  /** Skończył się czas na ponawianie. */
  | { on: 'gaveUp' }
  /** Po odświeżeniu strony serwer milczy. */
  | { on: 'silence' }
  /** Gracz przeszedł na inny ekran menu. */
  | { on: 'screen' }
  | { on: 'menu'; screen: MenuScreen; item?: string }
  | { on: 'leave'; screen: MenuScreen }
  /** „Zakończ” w pauzie i na pasku po zestrzeleniu. */
  | { on: 'endMission' }
  | { on: 'closeResults' }
  /** Obserwator wraca z poczekalni do trwającej walki. */
  | { on: 'watch' }
  | { on: 'replay' }
  /** Zmiana pokazana od razu, zanim potwierdzi ją serwer. */
  | { on: 'edit'; id: number; change: Partial<RoomPlayer> };

export type Todo =
  | { do: 'saveToken'; token: string }
  | { do: 'saveSoloRoom'; code: string | null }
  | { do: 'connect' }
  | { do: 'reconnect' }
  | { do: 'stopReconnect' }
  | { do: 'send'; request: RoomRequest }
  | { do: 'askLists' }
  | { do: 'leaveRoom' }
  | { do: 'leaveMatch' }
  | { do: 'endMatch' }
  /** Pokój po meczu stoi na tabeli wyników, dopóki ktoś nie poprosi o poczekalnię; prośbę wolno powtórzyć. */
  | { do: 'wakeRoom' }
  | { do: 'greetRoom' }
  | { do: 'showMenu'; screen: MenuScreen; item?: string }
  | { do: 'showRoom'; room: RoomView }
  | { do: 'refreshRoom'; room: RoomView }
  /** Zawsze nowy mecz od czystego stanu. */
  | { do: 'showMatch'; room: RoomView }
  | { do: 'showResults'; msg: MatchEndedMessage }
  | { do: 'announceObservers'; nicks: string[] }
  | { do: 'showRefusal'; code: string; message: string }
  | { do: 'dropResults' };

export interface Step {
  readonly flow: Flow;
  readonly todo: readonly Todo[];
}

/** `resume` = jest token z poprzedniej wizyty na stronie. */
export function startFlow(resume: boolean, soloRoom: string | null): Flow {
  return {
    phase: 'start',
    room: null,
    request: null,
    soloStarting: false,
    soloRoom,
    resuming: resume ? 'reload' : null,
    withdrawn: false,
    ended: false,
    serverGone: false,
  };
}

export function inSoloRoom({ room, soloRoom }: Flow): boolean {
  return room !== null && room.code === soloRoom;
}

/** Czy oprócz nas jest w pokoju inny człowiek: wtedy koniec lotu nie kończy im meczu. */
export function otherHumansPresent({ room }: Flow): boolean {
  if (!room) return false;
  return room.observers.length + room.players.filter((p) => !p.isBot).length > 1;
}

export function step(flow: Flow, event: FlowEvent): Step {
  switch (event.on) {
    case 'request':
      return request(flow, event.request, event.connected);
    case 'welcome':
      return welcome(flow, event.token, event.sentToken);
    case 'joined':
      return joined(flow, event.msg, event.token);
    case 'update':
      return updated(flow, event.msg);
    case 'matchStarted':
      // gracz z tabeli wyników wchodzi do nowego meczu; poza tym `roomUpdate` mógł już tu doprowadzić
      if (!flow.room || (flow.phase === 'playing' && !flow.ended)) return stay(flow);
      return toMatch(flow, flow.room);
    case 'matchEnded':
      // wycofany jest już w poczekalni, więc wyników nie dostaje
      if (!flow.room || flow.phase !== 'playing') return stay(flow);
      return stay({ ...flow, ended: true }, { do: 'showResults', msg: event.msg });
    case 'refused':
      return stay({ ...flow, soloStarting: false }, { do: 'showRefusal', code: event.code, message: event.message });
    case 'shutdown':
      return stay(
        { ...flow, serverGone: true, ended: false, resuming: flow.resuming === 'drop' ? null : flow.resuming },
        { do: 'stopReconnect' },
        { do: 'dropResults' },
      );
    case 'closed':
      // bez tokenu i poza meczem zostaje komunikat z przyciskiem; w trakcie ponawiania kolejną próbę rusza zegar
      if (flow.serverGone || flow.resuming === 'drop' || flow.phase !== 'playing' || !event.hasToken) return stay(flow);
      return stay({ ...flow, resuming: 'drop' }, { do: 'reconnect' });
    case 'gaveUp':
      return stay({ ...flow, resuming: null });
    case 'silence':
      return flow.phase === 'start' ? toMenu(flow, 'title') : stay(flow);
    case 'screen':
      // gracz przeszedł dalej, zanim serwer odpowiedział: nie wciągaj go potem do pokoju
      return stay(flow.request ? { ...flow, request: null, soloStarting: false } : flow);
    case 'menu':
      return toMenu(flow, event.screen, event.item);
    case 'leave':
      return leave(flow, event.screen);
    case 'endMission':
      if (inSoloRoom(flow)) return leave(flow, 'solo');
      if (flow.room && otherHumansPresent(flow)) return after([{ do: 'leaveMatch' }], toRoom({ ...flow, withdrawn: true }, flow.room));
      return stay(flow, { do: 'endMatch' }); // do poczekalni zaprowadzi odpowiedź serwera
    case 'closeResults':
      if (!flow.room) return toMenu(flow, 'main');
      return inSoloRoom(flow) ? leave(flow, 'solo') : wake(flow, flow.room);
    case 'watch':
      // walka właśnie się skończyła: serwer odpowie poczekalnią przed następną
      return flow.room?.state === 'playing' ? toMatch(flow, flow.room) : stay(flow, { do: 'wakeRoom' });
    case 'replay':
      return stay({ ...flow, phase: 'replay' });
    case 'edit': {
      if (!flow.room) return stay(flow);
      const room = withPlayer(flow.room, event.id, event.change);
      return stay({ ...flow, room }, { do: 'refreshRoom', room });
    }
  }
}

function stay(flow: Flow, ...todo: Todo[]): Step {
  return { flow, todo };
}

function after(first: readonly Todo[], { flow, todo }: Step): Step {
  return { flow, todo: [...first, ...todo] };
}

function toMenu(flow: Flow, screen: MenuScreen, item?: string): Step {
  return stay(
    { ...flow, phase: 'menu', room: null, request: null, soloStarting: false, withdrawn: false, ended: false },
    { do: 'showMenu', screen, item },
  );
}

function leave(flow: Flow, screen: MenuScreen): Step {
  return after([{ do: 'leaveRoom' }], toMenu(flow, screen));
}

/** Walka z botami nie ma poczekalni, więc zamiast niej są jej ustawienia. */
function toRoom(flow: Flow, room: RoomView): Step {
  if (inSoloRoom({ ...flow, room })) return leave(flow, 'solo');
  return stay({ ...flow, phase: 'menu', room, request: null, ended: false }, { do: 'showRoom', room });
}

/** Budzi pokój stojący na tabeli wyników i od razu pokazuje poczekalnię, żeby nie mignęła jako „mecz w toku”. */
function wake(flow: Flow, room: RoomView): Step {
  return after([{ do: 'wakeRoom' }], toRoom(flow, { ...room, state: 'waiting' }));
}

function toMatch(flow: Flow, room: RoomView): Step {
  return stay(
    { ...flow, phase: 'playing', room, soloStarting: false, withdrawn: false, ended: false, serverGone: false },
    { do: 'showMatch', room },
  );
}

function request(flow: Flow, wanted: RoomRequest, connected: boolean): Step {
  if (wanted.kind === 'solo' && flow.soloStarting) return stay(flow);
  const next = { ...flow, soloStarting: wanted.kind === 'solo' };
  return connected ? stay(next, { do: 'send', request: wanted }) : stay({ ...next, request: wanted }, { do: 'connect' });
}

function welcome(flow: Flow, token: string, sentToken: string | null): Step {
  const todo: Todo[] = [];
  let next = flow;
  // Przy wznawianiu świeży token znaczy, że serwer nie znalazł naszego miejsca. Zapisany zepsułby kolejne próby, bo nie prowadzi
  // do żadnego pokoju; po zerwaniu w meczu próbę powtórzy zegar.
  if (!flow.resuming) todo.push({ do: 'saveToken', token });
  else if (flow.resuming === 'reload') {
    next = { ...flow, resuming: null };
    if (token !== sentToken && flow.phase === 'start') {
      const menu = toMenu(next, 'title');
      next = menu.flow;
      todo.push(...menu.todo);
    }
  }
  if (!next.room) todo.push({ do: 'askLists' }); // ekran powtórek mógł się otworzyć przed połączeniem
  if (next.request) todo.push({ do: 'send', request: next.request });
  return { flow: { ...next, request: null }, todo };
}

function joined(flow: Flow, msg: RoomJoinedMessage, token: string | null): Step {
  const { code, state, mode, players, observers, hostId, youId } = msg;
  const room: RoomView = { code, state, mode, players, observers, hostId, youId };
  const soloRoom = flow.soloStarting || code === flow.soloRoom ? code : null;
  const returned = flow.resuming === 'drop';
  const next: Flow = { ...flow, room, soloRoom, resuming: returned ? null : flow.resuming };
  const todo: Todo[] = [];
  // Ten token prowadzi do naszego miejsca w pokoju. Bez zapisu F5 po nieudanym wznowieniu wracałoby starym tokenem, a w pokoju
  // zostawałby duch gracza.
  if (token) todo.push({ do: 'saveToken', token });
  if (soloRoom !== flow.soloRoom) todo.push({ do: 'saveSoloRoom', code: soloRoom });
  if (returned) todo.push({ do: 'stopReconnect' });
  todo.push({ do: 'greetRoom' });
  if (state === 'playing') return flow.phase === 'playing' && !returned ? { flow: next, todo } : after(todo, toMatch(next, room));
  if (flow.soloStarting) return { flow: next, todo };
  return after(todo, state === 'ended' ? wake(next, room) : toRoom(next, room));
}

function updated(flow: Flow, { state, mode, players, observers, hostId }: RoomUpdateMessage): Step {
  if (!flow.room) return stay(flow);
  const room: RoomView = { ...flow.room, state, mode, players, observers, hostId };
  const next: Flow = { ...flow, room, withdrawn: flow.withdrawn && state !== 'waiting' };
  return byRoomState(next, room, state, newObservers(flow.room, observers));
}

function byRoomState(flow: Flow, room: RoomView, state: RoomState, arrived: string[]): Step {
  const inMatch = flow.phase === 'playing';
  if (state === 'playing') {
    if (inMatch) return arrived.length > 0 ? stay(flow, { do: 'announceObservers', nicks: arrived }) : stay(flow);
    return flow.withdrawn ? stay(flow, { do: 'refreshRoom', room }) : toMatch(flow, room);
  }
  // koniec meczu przychodzi osobną wiadomością; do poczekalni mógł wrócić ktoś inny, a ten gracz jeszcze czyta tabelę
  if (state === 'ended' || flow.ended) return stay(flow);
  return inMatch ? toRoom(flow, room) : stay(flow, { do: 'refreshRoom', room });
}

function newObservers(before: RoomView, now: readonly RoomObserver[]): string[] {
  return now.filter(({ id }) => id !== before.youId && !before.observers.some((o) => o.id === id)).map((o) => o.nick);
}
