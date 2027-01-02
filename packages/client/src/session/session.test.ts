import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomJoinedMessage, RoomState } from '@air-combat/shared';
import type { NetClient } from '../net/net-client';
import { saveNick } from '../player-settings';
import { AUTO_RECONNECT_WINDOW_MS, RECONNECT_RETRY_MS, loadToken, saveToken } from './connection';
import { RESUME_SILENCE_MS, Session, type ServerFeed, type SessionScreens } from './session';

/** Przeglądarka i serwer z atrap; `log` zapisuje po kolei, co gra wysłała i pokazała. */
function setUp() {
  const log: string[] = [];
  const clients: NetClient[] = [];
  const createClient = (nick: string, token: string | null): NetClient => {
    log.push(`połączenie ${nick} ${token ?? '-'}`);
    const known: Record<string, unknown> = { status: 'connecting', sessionToken: null, statusMessage: 'padło' };
    known.close = () => void (known.status = 'closed');
    const client = new Proxy(known, {
      get: (target, key: string) => (key in target || key.startsWith('on') ? target[key] : () => void log.push(key)),
    }) as unknown as NetClient;
    clients.push(client);
    return client;
  };
  const show =
    (name: string) =>
    (...args: unknown[]): void =>
      void log.push([name, ...args.filter((a) => typeof a === 'string')].join(' '));
  const screens: SessionScreens = {
    showMenu: show('menu'),
    showRoom: show('poczekalnia'),
    refreshRoom: show('pokój'),
    showMatch: show('mecz'),
    showResults: show('wyniki'),
    dropResults: show('bez wyników'),
    clearChat: () => {},
    announceObservers: show('widz'),
    showRefusal: show('odmowa'),
    onClosed: () => {},
    offscreenArrows: false,
  };
  const onStandings = vi.fn();
  const session = new Session(screens, { onStandings } as unknown as ServerFeed, createClient);
  const server = {
    get client(): NetClient {
      return clients[clients.length - 1]!;
    },
    welcome(sessionToken: string): void {
      Object.assign(server.client, { status: 'connected', sessionToken });
      server.client.onWelcome?.({ t: 'welcome', sessionToken } as Parameters<NonNullable<NetClient['onWelcome']>>[0]);
    },
    joined(state: RoomState): void {
      server.client.onRoomJoined?.({ code: 'ABCD', youId: 1, hostId: 1, state, mode: 'ffa', players: [], observers: [] } as unknown as RoomJoinedMessage);
    },
    drop(): void {
      server.client.status = 'closed';
      server.client.onClose?.();
    },
  };
  /** Co zaszło od poprzedniego pytania. */
  const news = (): string[] => log.splice(0);
  return { session, server, clients, news, onStandings };
}

/** Gracz w trwającym meczu. */
function inMatch() {
  const game = setUp();
  game.session.start();
  game.server.welcome('t1');
  game.session.roomsActions.joinRoom('ABCD', false);
  game.server.joined('playing');
  game.news();
  return game;
}

function fakeStorage(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  } as Storage;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('localStorage', fakeStorage());
  vi.stubGlobal('sessionStorage', fakeStorage());
  saveNick('Ania');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('start strony', () => {
  it('bez tokenu: ekran tytułowy i połączenie w tle', () => {
    const { session, news } = setUp();
    session.start();
    expect(news()).toEqual(['menu title', 'połączenie Ania -']);
    expect(session.trouble).toBeNull();
  });

  it('z tokenem czeka na serwer, a gdy ten milczy, pokazuje ekran tytułowy', () => {
    saveToken('stary');
    const { session, news } = setUp();
    session.start();
    vi.advanceTimersByTime(RESUME_SILENCE_MS - 1);
    expect(news()).toEqual(['połączenie Ania stary']);
    vi.advanceTimersByTime(1);
    expect(news()).toContain('menu title');
  });
});

describe('wejście do pokoju', () => {
  it('w trakcie łączenia nie otwiera drugiego połączenia, a wysyła się po powitaniu', () => {
    const { session, server, news, clients } = setUp();
    session.start();
    session.roomsActions.createRoom(false);
    session.roomsActions.joinRoom('ABCD', false);
    expect(clients).toHaveLength(1);
    news();
    server.welcome('t1');
    expect(news()).toEqual(['requestRoomList', 'requestReplays', 'joinRoom', 'selectPlane']);
  });

  it('nowy pseudonim to nowe połączenie', () => {
    const { session, server, news, clients } = setUp();
    session.start();
    server.welcome('t1');
    saveNick('Jan');
    news();
    session.roomsActions.createRoom(false);
    expect(news()).toEqual(['połączenie Jan t1']);
    expect(clients[0]!.status).toBe('closed');
  });

  it('„Walka z botami” wysyła wszystko jedną serią', () => {
    const { session, server, news } = setUp();
    session.start();
    server.welcome('t1');
    news();
    session.startSolo();
    const sent = news();
    expect(sent[0]).toBe('createRoom');
    expect(sent.at(-1)).toBe('startMatch');
    expect(sent.length).toBeLessThanOrEqual(13);
  });

  it('wiadomości meczu idą prosto do gry', () => {
    const { server, onStandings } = inMatch();
    server.client.onStandings?.({} as Parameters<NonNullable<NetClient['onStandings']>>[0]);
    expect(onStandings).toHaveBeenCalledOnce();
  });
});

it('listę pokoi odpytuje tylko w menu poza pokojem', () => {
  const { session, news } = inMatch();
  vi.advanceTimersByTime(10_000);
  expect(news()).toEqual([]);
  session.leave('main');
  news();
  vi.advanceTimersByTime(3000);
  expect(news()).toEqual(['requestRoomList']);
});

describe('zerwane łącze w meczu', () => {
  it('ponawia tym samym tokenem, aż wróci do meczu', () => {
    const { session, server, news, clients } = inMatch();
    server.drop();
    vi.advanceTimersByTime(RECONNECT_RETRY_MS);
    expect(news()).toEqual(['połączenie Ania t1', 'połączenie Ania t1']);
    expect(session.trouble).toEqual({ kind: 'retrying', leftS: 11 });
    server.welcome('t1');
    server.joined('playing');
    expect(news()).toEqual(['setOffscreenArrows', 'mecz']);
    expect(session.trouble).toBeNull();
    vi.advanceTimersByTime(AUTO_RECONNECT_WINDOW_MS);
    expect(clients).toHaveLength(3);
  });

  it('obcy token z nieudanej próby nie psuje następnych', () => {
    const { server, news } = inMatch();
    server.drop();
    server.welcome('obcy');
    expect(loadToken()).toBe('t1');
    vi.advanceTimersByTime(RECONNECT_RETRY_MS);
    expect(news().at(-1)).toBe('połączenie Ania t1');
  });

  it('po wyczerpaniu czasu zostaje komunikat z przyciskiem', () => {
    const { session, server, clients } = inMatch();
    server.drop();
    vi.advanceTimersByTime(AUTO_RECONNECT_WINDOW_MS);
    expect(session.trouble).toEqual({ kind: 'closed', text: 'padło' });
    const tried = clients.length;
    vi.advanceTimersByTime(60_000);
    expect(clients).toHaveLength(tried);
  });

  it('zamknięcie serwera: bez ponawiania', () => {
    const { server, news, clients } = inMatch();
    server.client.onServerShutdown?.({ t: 'serverShutdown' } as Parameters<NonNullable<NetClient['onServerShutdown']>>[0]);
    server.drop();
    vi.advanceTimersByTime(60_000);
    expect(news()).toEqual(['bez wyników']);
    expect(clients).toHaveLength(1);
  });
});
