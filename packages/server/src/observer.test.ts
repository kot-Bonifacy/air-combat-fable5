import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createIsland,
  FIXED_DT_S,
  MAX_OBSERVERS_PER_ROOM,
  MAX_PLAYERS_PER_ROOM,
  MSG_SNAPSHOT,
  PHYSICS_HZ,
  SNAPSHOT_HZ,
  decodeSnapshot,
  type ControlMessage,
  type Snapshot,
} from '@air-combat/shared';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { GameRoom, type RoomMember } from './game-room';
import { Lobby } from './lobby';
import { ReplayStore } from './replay-store';

// Obserwator (docs/obserwator-i-5v5.md): człowiek w pokoju bez samolotu. Symulacja nie może go zauważyć.

interface Watcher extends RoomMember {
  controls: ControlMessage[];
  snapshots: Snapshot[];
}

function watcher(pilotId: string | null = null): Watcher {
  const controls: ControlMessage[] = [];
  const snapshots: Snapshot[] = [];
  return {
    pilotId,
    controls,
    snapshots,
    sendControl: (msg) => controls.push(msg),
    sendSnapshotBytes: (bytes) => {
      if (bytes[0] === MSG_SNAPSHOT) snapshots.push(decodeSnapshot(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)));
    },
  };
}

const scratch = new Uint8Array(4096);
function run(room: GameRoom, seconds: number): void {
  for (let t = 0; t < seconds * PHYSICS_HZ; t++) {
    room.step(FIXED_DT_S);
    if (t % (PHYSICS_HZ / SNAPSHOT_HZ) === 0) room.sendSnapshots(scratch);
    if (t % 30 === 0) room.broadcastStandings();
  }
}

function fiveOnFive(room: GameRoom): void {
  room.applyRoomSettings({ mode: 'team' });
  for (let i = 0; i < 5; i++) for (const team of [0, 1]) room.hostAddBot(team, 'as', i % 2 ? 'zero' : 'bf109');
}

describe('obserwator w pokoju', () => {
  it('gospodarz bez samolotu ogląda 5 na 5 botów i dostaje wszystkie samoloty jako cudze', () => {
    const room = new GameRoom('ABCD', createIsland(5));
    const host = watcher();
    const id = room.addObserver('Ania', 'tok', host);
    expect(room.hostId).toBe(id);
    fiveOnFive(room);
    expect([room.playerCount, room.humanCount]).toEqual([10, 1]);
    room.start();
    run(room, 2);
    expect(host.snapshots).toHaveLength(2 * SNAPSHOT_HZ);
    const { entities } = host.snapshots.at(-1)!;
    expect(entities).toHaveLength(10);
    expect(entities.every((e) => !e.isLocal && e.id !== id)).toBe(true);
    expect(room.buildStandings().map((r) => r.id)).not.toContain(id);
  });

  it('jego obecność niczego nie zmienia w walce', () => {
    const fly = (observed: boolean): number[][] => {
      const room = new GameRoom('ABCD', createIsland(5));
      room.addPlayer('Ania', 'tok', watcher());
      for (let i = 0; i < 4; i++) room.addBot('as');
      if (observed) room.addObserver('Jan', 'tok2', watcher());
      room.start();
      run(room, 60);
      return room.snapshotEntities().map((e) => e.state.position.toArray());
    };
    expect(fly(true)).toEqual(fly(false));
  });

  it('w poczekalni można zmieniać rolę, a numer i gospodarz zostają', () => {
    const room = new GameRoom('ABCD');
    const id = room.addPlayer('Ania', 'tok', watcher());
    room.setObserver(id, true);
    expect([room.playerCount, room.roomObservers(), room.hostId]).toEqual([0, [{ id, nick: 'Ania' }], id]);
    room.start();
    expect(room.state).toBe('waiting'); // nie ma czego oglądać
    room.setObserver(id, false);
    expect([room.roomPlayers().map((p) => p.id), room.roomObservers(), room.hostId]).toEqual([[id], [], id]);
    room.addBot('as');
    room.start();
    room.setObserver(id, true);
    expect(room.roomObservers()).toEqual([]); // nie w trakcie meczu
  });

  it('nie wróci za stery, gdy boty zajęły wszystkie miejsca', () => {
    const room = new GameRoom('ABCD');
    const id = room.addObserver('Ania', 'tok', watcher());
    fiveOnFive(room);
    room.setObserver(id, false);
    expect(room.roomObservers()).toHaveLength(1);
    expect(room.playerCount).toBe(MAX_PLAYERS_PER_ROOM);
  });

  it('po zerwaniu połączenia wraca na swoje miejsce, a po wygaśnięciu okna znika', () => {
    const room = new GameRoom('ABCD');
    room.addPlayer('Ania', 'a', watcher());
    const id = room.addObserver('Jan', 'b', watcher());
    room.detachMember(id, 0);
    expect(room.reconnectByToken('b', watcher())?.id).toBe(id);
    room.detachMember(id, 0);
    expect(room.pruneExpiredReconnects(60_000, 60_000)).toEqual(['b']);
    expect(room.roomObservers()).toEqual([]);
  });

  it('gdy wyjdzie ostatni pilot, mecz bez samolotów się kończy, a pokój zostaje z obserwatorem', () => {
    const room = new GameRoom('ABCD');
    const pilot = room.addPlayer('Ania', 'a', watcher());
    const id = room.addObserver('Jan', 'b', watcher());
    room.start();
    room.removePlayer(pilot);
    expect([room.state, room.hostId, room.humanCount]).toEqual(['waiting', id, 1]);
  });

  it('może pisać na czacie', () => {
    const room = new GameRoom('ABCD');
    const seen = watcher();
    room.broadcastChat(room.addObserver('Jan', 'b', seen), 'cześć');
    expect(seen.controls).toContainEqual(expect.objectContaining({ t: 'chat', nick: 'Jan', text: 'cześć' }));
  });
});

describe('wejście jako obserwator', () => {
  it('wpuszcza do pełnego pokoju, aż skończą się miejsca dla widzów', () => {
    const lobby = new Lobby();
    const { room } = lobby.createRoom('Ania', 'tok', watcher(), MAX_PLAYERS_PER_ROOM);
    expect(room.playerCount).toBe(MAX_PLAYERS_PER_ROOM); // boty nie zajęły miejsca ponad limit
    expect(lobby.joinRoom(room.code, 'Jan', 'pilot', watcher())).toMatchObject({ ok: false, code: 'full' });
    for (let i = 0; i < MAX_OBSERVERS_PER_ROOM; i++) {
      expect(lobby.joinRoom(room.code, 'Jan', `o${String(i)}`, watcher(), true).ok).toBe(true);
    }
    expect(lobby.joinRoom(room.code, 'Jan', 'za dużo', watcher(), true)).toMatchObject({ ok: false, code: 'full' });
    expect(lobby.list()).toEqual([]); // nie ma już po co go pokazywać
  });

  it('prywatnej walki z botami nie ma na liście, a szybka gra do niej nie wpuszcza', () => {
    const lobby = new Lobby();
    const { room } = lobby.createRoom('Ania', 'tok', watcher(), 3, 'as', 'ffa', false, true);
    expect(lobby.list()).toEqual([]);
    expect(lobby.quickPlay('Jan', 'tok2', watcher()).room).not.toBe(room);
    expect(lobby.joinRoom(room.code, 'Jan', 'tok3', watcher(), true).ok).toBe(true); // kod działa
  });

  it('pokój z samym obserwatorem żyje i znika razem z nim', () => {
    const lobby = new Lobby();
    const { room, playerId } = lobby.createRoom('Ania', 'tok', watcher(), 3, 'as', 'ffa', true);
    expect(room.roomObservers()).toHaveLength(1);
    lobby.maintain(0);
    expect(lobby.roomCount).toBe(1);
    lobby.leave('tok', playerId);
    expect(lobby.roomCount).toBe(0);
  });
});

describe('powtórka dla obserwatora', () => {
  it('trafia na jego listę bez własnego pilota, a pilot tej samej walki ma ją jako swoją', () => {
    const dir = mkdtempSync(join(tmpdir(), 'widz-'));
    try {
      const store = new ReplayStore(dir);
      const room = new GameRoom('ABCD', createIsland(5));
      store.attach(room);
      const pilot = room.addPlayer('Ania', 'a', watcher('ania'));
      for (let i = 0; i < 3; i++) room.addBot('as');
      room.start();
      run(room, 10);
      room.addObserver('Jan', 'b', watcher('jan')); // doszedł w trakcie
      room.addObserver('Ania', 'c', watcher('ania')); // druga karta tej samej przeglądarki
      run(room, 10);
      room.abortMatch();
      expect(store.list('jan')).toMatchObject([{ youId: null, playable: true }]);
      expect(store.list('jan')[0]!.durationS).toBeCloseTo(20, 0); // cała walka, nie od wejścia
      expect(store.list('ania')).toMatchObject([{ youId: pilot }]);
      expect(new ReplayStore(dir).list('jan')).toHaveLength(1); // także po restarcie serwera
      store.remove('jan', [store.list('jan')[0]!.id]);
      expect([store.list('jan').length, store.list('ania').length]).toEqual([0, 1]);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

describe('start 5 na 5', () => {
  it('każda drużyna zaczyna na swojej połowie, a żadna wyżej', () => {
    const room = new GameRoom('ABCD', createIsland(5));
    room.addObserver('Ania', 'tok', watcher());
    fiveOnFive(room); // dodawane na przemian, więc kolejność w pokoju miesza drużyny
    room.start();
    const teams = [0, 1].map((team) =>
      room.snapshotEntities().filter((e) => room.factionOf(e.id) === team).map((e) => e.state.position.clone()),
    );
    const heights = teams.map((t) => t.map((p) => Math.round(p.y)).sort((a, b) => a - b));
    expect(heights[0]).toHaveLength(5);
    expect(heights[0]).toEqual(heights[1]);
    const [a, b] = teams.map((t) => t.reduce((sum, p) => sum.add(p), new Vector3()).setY(0).normalize());
    expect(a!.dot(b!)).toBeCloseTo(-1, 6);
    const all = teams.flat();
    for (const p of all) for (const q of all) if (p !== q) expect(p.distanceTo(q)).toBeGreaterThan(4000);
  });
});
