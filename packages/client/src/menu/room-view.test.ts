import { MAX_PLAYERS_PER_ROOM, type RoomPlayer, type RoomSummary } from '@air-combat/shared';
import { describe, expect, it } from 'vitest';
import { cleanRoomCode, firstRoomItem, openRooms, roomStatus, withPlayer, type RoomView } from './room-view';

function pilot(id: number, over: Partial<RoomPlayer> = {}): RoomPlayer {
  return { id, nick: `P${String(id)}`, planeType: 'spitfire', faction: 0, isBot: false, ready: false, ...over };
}

function room(over: Partial<RoomView> = {}): RoomView {
  return { code: 'KXRT', state: 'waiting', mode: 'team', players: [pilot(0)], observers: [], hostId: 0, youId: 0, ...over };
}

describe('stan pokoju', () => {
  it('gotowość liczy samych gości: bez gospodarza, botów i rozłączonych', () => {
    const players = [
      pilot(0),
      pilot(1, { ready: true }),
      pilot(2),
      pilot(3, { disconnected: true }),
      pilot(4, { isBot: true, ready: true }),
    ];
    expect(roomStatus(room({ players }))).toMatchObject({ guests: 2, ready: 1, isHost: true });
  });

  it('pusta drużyna blokuje start tylko w trybie drużynowym', () => {
    expect(roomStatus(room()).emptyTeam).toBe(true);
    expect(roomStatus(room({ mode: 'ffa' })).emptyTeam).toBe(false);
    expect(roomStatus(room({ players: [pilot(0), pilot(1, { faction: 1 })] })).emptyTeam).toBe(false);
  });

  it('pełny pokój i trwający mecz', () => {
    const players = Array.from({ length: MAX_PLAYERS_PER_ROOM }, (_, id) => pilot(id));
    expect(roomStatus(room({ players, state: 'playing' }))).toMatchObject({ full: true, inProgress: true });
    expect(roomStatus(room())).toMatchObject({ full: false, inProgress: false });
  });

  it('obserwator nie liczy się do gości, a bez pilotów nie ma czego zaczynać', () => {
    const observers = [{ id: 0, nick: 'P0' }];
    const alone = roomStatus(room({ mode: 'ffa', players: [], observers }));
    expect(alone).toMatchObject({ observing: true, isHost: true, noPilots: true, guests: 0 });
    const withPilot = roomStatus(room({ mode: 'ffa', players: [pilot(1)], observers }));
    expect(withPilot).toMatchObject({ observing: true, noPilots: false, guests: 1 });
    expect(roomStatus(room())).toMatchObject({ observing: false, noPilots: false });
  });

  it('po wejściu zaznacza dodanie bota, dopóki gospodarz nie ma z kim walczyć', () => {
    const enemy = pilot(1, { faction: 1, isBot: true });
    expect(firstRoomItem(room({ mode: 'ffa' }))).toBe('addBot');
    expect(firstRoomItem(room({ mode: 'ffa', players: [pilot(0), enemy] }))).toBe('primary');
    expect(firstRoomItem(room())).toBe('addBot1'); // pusta jest drużyna B
    expect(firstRoomItem(room({ players: [enemy] }))).toBe('addBot0');
    expect(firstRoomItem(room({ players: [pilot(0), enemy] }))).toBe('primary');
    // te osoby nie mają przycisku „Dodaj bota”
    expect(firstRoomItem(room({ youId: 5 }))).toBe('primary');
    expect(firstRoomItem(room({ state: 'playing' }))).toBe('primary');
  });

  it('zmiana jednego pilota nie rusza pozostałych', () => {
    const before = room({ players: [pilot(0), pilot(1)] });
    const after = withPlayer(before, 1, { planeType: 'zero' });
    expect(after.players[1]).toEqual(pilot(1, { planeType: 'zero' }));
    expect(after.players[0]).toBe(before.players[0]);
    expect(before.players[1]!.planeType).toBe('spitfire');
  });
});

describe('lista pokoi', () => {
  const summary = (code: string, playerCount: number, state: RoomSummary['state'] = 'waiting', observersFull = false): RoomSummary => ({
    code,
    playerCount,
    maxPlayers: 8,
    state,
    mode: 'ffa',
    observersFull,
  });

  const offers = (rooms: RoomSummary[], observe: boolean): string[] =>
    openRooms(rooms, observe).map((r) => `${r.code}${r.observe ? '*' : ''}`);

  it('pilot widzi poczekalnie z wolnym miejscem, od najpełniejszej, a trwające walki może tylko oglądać', () => {
    const rooms = [
      summary('EEEE', 2, 'playing'),
      summary('BBBB', 1),
      summary('CCCC', 3),
      summary('AAAA', 1),
      summary('DDDD', 8),
      summary('FFFF', 4, 'ended'),
      summary('GGGG', 4, 'playing', true),
    ];
    expect(offers(rooms, false)).toEqual(['CCCC', 'AAAA', 'BBBB', 'EEEE*']);
  });

  it('obserwator wejdzie też do pełnej poczekalni, byle miała miejsce dla niego', () => {
    const rooms = [summary('AAAA', 1), summary('DDDD', 8), summary('HHHH', 2, 'waiting', true)];
    expect(offers(rooms, true)).toEqual(['DDDD*', 'AAAA*']);
  });

  it('czyści wpisany kod', () => {
    expect(cleanRoomCode('kx rt')).toBe('KXRT');
    expect(cleanRoomCode('kod: ab2c')).toBe('KDAB');
    expect(cleanRoomCode('O0I1')).toBe('');
  });
});
