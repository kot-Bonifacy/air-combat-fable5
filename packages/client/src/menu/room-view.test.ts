import type { RoomPlayer, RoomSummary } from '@air-combat/shared';
import { describe, expect, it } from 'vitest';
import { cleanRoomCode, openRooms, roomStatus, withPlayer, type RoomView } from './room-view';

function pilot(id: number, over: Partial<RoomPlayer> = {}): RoomPlayer {
  return { id, nick: `P${String(id)}`, planeType: 'spitfire', faction: 0, isBot: false, ready: false, ...over };
}

function room(over: Partial<RoomView> = {}): RoomView {
  return { code: 'KXRT', state: 'waiting', mode: 'team', players: [pilot(0)], hostId: 0, youId: 0, ...over };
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
    const players = Array.from({ length: 8 }, (_, id) => pilot(id));
    expect(roomStatus(room({ players, state: 'playing' }))).toMatchObject({ full: true, inProgress: true });
    expect(roomStatus(room())).toMatchObject({ full: false, inProgress: false });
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
  const summary = (code: string, playerCount: number, state: RoomSummary['state'] = 'waiting'): RoomSummary => ({
    code,
    playerCount,
    maxPlayers: 8,
    state,
    mode: 'ffa',
  });

  it('pokazuje poczekalnie z wolnym miejscem, od najpełniejszej', () => {
    const rooms = [summary('BBBB', 1), summary('CCCC', 3), summary('AAAA', 1), summary('DDDD', 8), summary('EEEE', 2, 'playing')];
    expect(openRooms(rooms).map((r) => r.code)).toEqual(['CCCC', 'AAAA', 'BBBB']);
  });

  it('czyści wpisany kod', () => {
    expect(cleanRoomCode('kx rt')).toBe('KXRT');
    expect(cleanRoomCode('kod: ab2c')).toBe('KDAB');
    expect(cleanRoomCode('O0I1')).toBe('');
  });
});
