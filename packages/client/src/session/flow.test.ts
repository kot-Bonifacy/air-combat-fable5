import { describe, expect, it } from 'vitest';
import type { MatchEndedMessage, RoomJoinedMessage, RoomObserver, RoomPlayer, RoomState, RoomUpdateMessage } from '@air-combat/shared';
import { sanitizeSolo } from '../menu/solo-setup';
import { startFlow, step, type Flow, type FlowEvent, type Todo } from './flow';

const ME = 1;
const CODE = 'ABCD';

function pilot(id: number, isBot = false): RoomPlayer {
  return { id, nick: `p${String(id)}`, isBot, faction: id } as RoomPlayer;
}

const ALONE = [pilot(ME), pilot(2, true)];
const WITH_JAN = [pilot(ME), pilot(3)];

function joined(state: RoomState, players = ALONE, observers: RoomObserver[] = []): FlowEvent {
  const msg: RoomJoinedMessage = { t: 'roomJoined', code: CODE, youId: ME, hostId: ME, state, mode: 'ffa', difficulty: 'normalny', players, observers };
  return { on: 'joined', msg, token: 'miejsce' };
}

function update(state: RoomState, players = ALONE, observers: RoomObserver[] = []): FlowEvent {
  const msg: RoomUpdateMessage = { t: 'roomUpdate', hostId: ME, state, mode: 'ffa', difficulty: 'normalny', players, observers };
  return { on: 'update', msg };
}

const ENDED: FlowEvent = { on: 'matchEnded', msg: { t: 'matchEnded' } as MatchEndedMessage };
const CLOSED: FlowEvent = { on: 'closed', hasToken: true };
const SOLO: FlowEvent = { on: 'request', request: { kind: 'solo', setup: sanitizeSolo(null) }, connected: true };
const JOIN: FlowEvent = { on: 'request', request: { kind: 'join', code: CODE, observe: false }, connected: false };

/** Przechodzi przez zdarzenia; `todo` to czynności po ostatnim. */
function play(flow: Flow, ...events: FlowEvent[]): { flow: Flow; todo: readonly Todo[]; names: string[] } {
  let todo: readonly Todo[] = [];
  for (const event of events) ({ flow, todo } = step(flow, event));
  return { flow, todo, names: todo.map((t) => (t.do === 'showMenu' ? `${t.do} ${t.screen}` : t.do)) };
}

/** Gracz w menu głównym, połączony. */
const MENU = play(startFlow(false, null), { on: 'menu', screen: 'main' }, { on: 'welcome', token: 'nowy', sentToken: null }).flow;
const inMatch = (players = ALONE): Flow => play(MENU, joined('waiting', players), update('playing', players)).flow;
const inSoloMatch = play(MENU, SOLO, joined('waiting'), update('playing')).flow;

describe('wejście do pokoju i meczu', () => {
  it('poczekalnia, a po starcie mecz; druga wiadomość o tym samym starcie nic nie robi', () => {
    const room = play(MENU, joined('waiting'));
    expect(room.names).toEqual(['saveToken', 'greetRoom', 'showRoom']);
    const match = play(room.flow, update('playing'));
    expect(match.names).toEqual(['showMatch']);
    expect(match.flow.phase).toBe('playing');
    expect(play(match.flow, { on: 'matchStarted' }).names).toEqual([]);
    expect(play(match.flow, update('playing')).names).toEqual([]);
  });

  it('bez pokoju wiadomości o nim przepadają', () => {
    for (const event of [update('playing'), { on: 'matchStarted' }, ENDED] as const) expect(play(MENU, event)).toMatchObject({ flow: MENU, todo: [] });
  });

  it('bez połączenia wejście czeka na nie, a potem wysyła się raz', () => {
    const waiting = play(MENU, JOIN);
    expect(waiting.names).toEqual(['connect']);
    const sent = play(waiting.flow, { on: 'welcome', token: 'nowy', sentToken: null });
    expect(sent.names).toEqual(['saveToken', 'askLists', 'send']);
    expect(play(sent.flow, { on: 'welcome', token: 'nowy', sentToken: null }).names).not.toContain('send');
  });

  it('przejście na inny ekran menu anuluje oczekujące wejście', () => {
    const { flow } = play(MENU, { ...SOLO, connected: false }, { on: 'screen' });
    expect(flow).toMatchObject({ request: null, soloStarting: false });
    expect(play(flow, { on: 'welcome', token: 'nowy', sentToken: null }).names).not.toContain('send');
  });

  it('ekran zmieniony po wysłaniu nie przerywa „Walki z botami”', () => {
    expect(play(MENU, SOLO, { on: 'screen' }).flow.soloStarting).toBe(true);
  });

  it('odmowa serwera kończy czekanie', () => {
    const refused = play(MENU, SOLO, { on: 'refused', code: 'full', message: 'pełny' });
    expect(refused.names).toEqual(['showRefusal']);
    expect(refused.flow.soloStarting).toBe(false);
  });

  it('zmiana w poczekalni widać od razu', () => {
    const { flow, names } = play(MENU, joined('waiting'), { on: 'edit', id: ME, change: { ready: true } });
    expect(names).toEqual(['refreshRoom']);
    expect(flow.room?.players[0]?.ready).toBe(true);
  });
});

describe('„Walka z botami”', () => {
  it('nigdy nie pokazuje poczekalni', () => {
    const seen = new Set<string>();
    let flow = MENU;
    for (const event of [SOLO, joined('waiting'), update('waiting'), update('playing'), { on: 'matchStarted' }, ENDED, update('waiting'), { on: 'closeResults' }] as FlowEvent[]) {
      const next = play(flow, event);
      flow = next.flow;
      for (const name of next.names) seen.add(name);
    }
    expect(seen).not.toContain('showRoom');
    expect(flow).toMatchObject({ phase: 'menu', room: null });
  });

  it('drugie kliknięcie w czasie startu nic nie wysyła', () => {
    expect(play(MENU, SOLO, SOLO).names).toEqual([]);
  });

  it.each([{ on: 'endMission' }, { on: 'closeResults' }] as const)('po „$on” wraca do ustawień walki', (event) => {
    expect(play(inSoloMatch, event).names).toEqual(['leaveRoom', 'showMenu solo']);
  });

  it('przerwana przez serwer też wraca do ustawień', () => {
    expect(play(inSoloMatch, update('waiting')).names).toEqual(['leaveRoom', 'showMenu solo']);
  });

  it('po odświeżeniu strony pokój dalej jest jej pokojem, a każdy inny już nie', () => {
    const reloaded = startFlow(true, CODE);
    const back = play(reloaded, { on: 'welcome', token: 'stary', sentToken: 'stary' }, joined('playing'));
    expect(back.names).toEqual(['saveToken', 'greetRoom', 'showMatch']);
    expect(play(back.flow, { on: 'endMission' }).names).toEqual(['leaveRoom', 'showMenu solo']);
    const other = play({ ...MENU, soloRoom: 'WXYZ' }, joined('waiting'));
    expect(other.todo).toContainEqual({ do: 'saveSoloRoom', code: null });
    expect(other.names).toContain('showRoom');
  });
});

describe('koniec lotu i wyniki', () => {
  it('z samymi botami kończy mecz wszystkim, a do poczekalni prowadzi serwer', () => {
    const end = play(inMatch(), { on: 'endMission' });
    expect(end.names).toEqual(['endMatch']);
    expect(play(end.flow, update('waiting')).names).toEqual(['showRoom']);
  });

  it('z ludźmi wycofuje tylko gracza', () => {
    expect(play(inMatch(WITH_JAN), { on: 'endMission' }).names).toEqual(['leaveMatch', 'showRoom']);
    const watched = play(MENU, joined('waiting'), update('playing', ALONE, [{ id: 7, nick: 'Ewa' }]), { on: 'endMission' });
    expect(watched.names).toEqual(['leaveMatch', 'showRoom']);
  });

  it('wiadomość „mecz trwa” nie wciąga gracza, który się wycofał', () => {
    const { flow } = play(inMatch(WITH_JAN), { on: 'endMission' });
    expect(play(flow, update('playing', WITH_JAN)).names).toEqual(['refreshRoom']);
    expect(play(flow, ENDED).names).toEqual([]);
    const over = play(flow, update('ended', WITH_JAN), update('waiting', WITH_JAN));
    expect(over.names).toEqual(['refreshRoom']);
    expect(play(over.flow, update('playing', WITH_JAN)).names).toEqual(['showMatch']); // następny mecz już tak
  });

  it('powrót pokoju do poczekalni nie zamyka tabeli, którą gracz jeszcze czyta', () => {
    const reading = play(inMatch(WITH_JAN), ENDED);
    expect(reading.names).toEqual(['showResults']);
    const roomBack = play(reading.flow, update('ended', WITH_JAN), update('waiting', [pilot(ME)]));
    expect(roomBack.names).toEqual([]);
    const closed = play(roomBack.flow, { on: 'closeResults' });
    expect(closed.names).toEqual(['wakeRoom', 'showRoom']);
    expect(closed.flow.room).toMatchObject({ state: 'waiting', players: [pilot(ME)] });
  });

  it('nowy mecz wciąga gracza z tabeli wyników', () => {
    const { flow } = play(inMatch(WITH_JAN), ENDED, update('waiting', WITH_JAN), update('playing', WITH_JAN));
    const next = play(flow, { on: 'matchStarted' });
    expect(next.names).toEqual(['showMatch']);
    expect(next.flow.ended).toBe(false);
  });

  it('obserwator wraca do walki, a gdy już się skończyła, budzi poczekalnię', () => {
    const { flow } = play(inMatch(WITH_JAN), { on: 'endMission' });
    expect(play(flow, { on: 'watch' }).names).toEqual(['showMatch']);
    expect(play(flow, update('ended', WITH_JAN), { on: 'watch' }).names).toEqual(['wakeRoom']);
  });

  it('pilot dowiaduje się o nowym obserwatorze, raz i nie o sobie', () => {
    const ewa = { id: 7, nick: 'Ewa' };
    const seen = play(inMatch(), update('playing', ALONE, [ewa, { id: ME, nick: 'ja' }]));
    expect(seen.todo).toEqual([{ do: 'announceObservers', nicks: ['Ewa'] }]);
    expect(play(seen.flow, update('playing', ALONE, [ewa])).names).toEqual([]);
  });
});

describe('powrót do meczu', () => {
  it('po zerwaniu łącza zaczyna od czystego stanu', () => {
    const dropped = play(inMatch(), CLOSED);
    expect(dropped.names).toEqual(['reconnect']);
    expect(dropped.flow.phase).toBe('playing'); // na ekranie zostaje mecz
    const back = play(dropped.flow, { on: 'welcome', token: 'miejsce', sentToken: 'miejsce' }, joined('playing'));
    expect(back.names).toEqual(['saveToken', 'stopReconnect', 'greetRoom', 'showMatch']);
    expect(back.flow.resuming).toBeNull();
  });

  it('kolejne nieudane próby nie zaczynają ponawiania od nowa', () => {
    const { flow } = play(inMatch(), CLOSED);
    expect(play(flow, CLOSED).names).toEqual([]);
    expect(play(flow, { on: 'gaveUp' }, CLOSED).names).toEqual(['reconnect']);
  });

  it('świeży token nie nadpisuje zapisanego, dopóki nie wejdziemy do pokoju', () => {
    const { flow } = play(inMatch(), CLOSED);
    const pushedOut = play(flow, { on: 'welcome', token: 'obcy', sentToken: 'miejsce' });
    expect(pushedOut.names).toEqual([]);
    expect(pushedOut.flow.resuming).toBe('drop');
    expect(play(MENU, joined('waiting')).todo).toContainEqual({ do: 'saveToken', token: 'miejsce' });
  });

  it('pokój, który w tym czasie skończył mecz, budzi się do poczekalni', () => {
    const back = play(inMatch(), CLOSED, joined('ended'));
    expect(back.names).toEqual(['saveToken', 'stopReconnect', 'greetRoom', 'wakeRoom', 'showRoom']);
    expect(back.flow.room?.state).toBe('waiting');
  });

  it('zamknięcie serwera wyłącza automatyczny powrót', () => {
    const gone = play(inMatch(), { on: 'shutdown' });
    expect(gone.names).toEqual(['stopReconnect', 'dropResults']);
    expect(play(gone.flow, CLOSED).names).toEqual([]);
    expect(play(inMatch(), CLOSED, { on: 'shutdown' }).flow.resuming).toBeNull();
  });

  it('poza meczem i bez tokenu nie ma dokąd wracać', () => {
    for (const flow of [MENU, play(MENU, joined('waiting')).flow]) expect(play(flow, CLOSED).names).toEqual([]);
    expect(play(inMatch(), { on: 'closed', hasToken: false }).names).toEqual([]);
  });
});

describe('odświeżenie strony', () => {
  const RELOADED = startFlow(true, null);

  it('serwer pamięta gracza: od razu mecz, bez menu po drodze', () => {
    const welcome = play(RELOADED, { on: 'welcome', token: 'stary', sentToken: 'stary' });
    expect(welcome.names).toEqual(['askLists']);
    expect(play(welcome.flow, joined('playing')).names).toEqual(['saveToken', 'greetRoom', 'showMatch']);
  });

  it('serwer nie pamięta: ekran tytułowy, a stary token zostaje', () => {
    const welcome = play(RELOADED, { on: 'welcome', token: 'nowy', sentToken: 'stary' });
    expect(welcome.names).toEqual(['showMenu title', 'askLists']);
    expect(welcome.flow.resuming).toBeNull();
  });

  it('serwer milczy: ekran tytułowy, a spóźniona odpowiedź go nie otwiera drugi raz', () => {
    const silent = play(RELOADED, { on: 'silence' });
    expect(silent.names).toEqual(['showMenu title']);
    expect(play(silent.flow, { on: 'welcome', token: 'nowy', sentToken: 'stary' }).names).toEqual(['askLists']);
    expect(play(inMatch(), { on: 'silence' }).names).toEqual([]);
  });
});

it('powtórka nie ma pokoju, a wyjście z niej prowadzi do menu', () => {
  const replay = play(MENU, { on: 'replay' });
  expect(replay).toMatchObject({ flow: { phase: 'replay' }, todo: [] });
  expect(play(replay.flow, CLOSED).names).toEqual([]);
  expect(play(replay.flow, { on: 'menu', screen: 'replays', item: 'replay5' }).todo).toEqual([{ do: 'showMenu', screen: 'replays', item: 'replay5' }]);
});
