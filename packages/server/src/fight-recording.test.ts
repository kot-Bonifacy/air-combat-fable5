import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createIsland,
  FIXED_DT_S,
  MSG_SNAPSHOT,
  PHYSICS_HZ,
  SNAPSHOT_HZ,
  decodeSnapshot,
  encodeRecordingStart,
  readRecording,
  type RecordingHeader,
  type ReplaySummary,
  type Snapshot,
} from '@air-combat/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FightRecorder } from './fight-recording';
import { GameRoom, type RoomMember } from './game-room';
import { Lobby } from './lobby';
import { ReplayStore } from './replay-store';

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'walka-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true });
});

const scratch = new Uint8Array(4096);
const ANIA = 'a'.repeat(32);
const JAN = 'b'.repeat(32);

function run(room: GameRoom, seconds: number): void {
  for (let t = 0; t < seconds * PHYSICS_HZ; t++) {
    room.step(FIXED_DT_S);
    if (t % (PHYSICS_HZ / SNAPSHOT_HZ) === 0) room.sendSnapshots(scratch);
    if (t % 30 === 0) room.broadcastStandings();
  }
}

function member(sent: string[] = [], pilotId: string | null = null): RoomMember {
  return {
    pilotId,
    sendControl: (msg) => sent.push(JSON.stringify(msg)),
    sendSnapshotBytes: (bytes) => sent.push(Buffer.from(bytes).toString('base64')),
  };
}

/** Człowiek bez sterów i dwa boty, które walczą ze sobą; zwraca wszystko, co dostał gracz, i końcowe położenia. */
function play(seconds: number, attach: (room: GameRoom) => void): { sent: string[]; end: number[][]; room: GameRoom } {
  const sent: string[] = [];
  const room = new GameRoom('ABCD', createIsland(5));
  attach(room);
  room.addPlayer('Ania', 'token', member(sent, ANIA));
  room.addBot('as', 'bf109');
  room.addBot('trudny', 'spitfire');
  room.start();
  run(room, seconds);
  return { sent, end: room.snapshotEntities().map((e) => e.state.position.toArray()), room };
}

function record(room: GameRoom): void {
  room.recorder = new FightRecorder({ dir, roomCode: 'ABCD', map: room.map });
}

function files(extension: string): string[] {
  return readdirSync(dir).filter((f) => f.endsWith(extension));
}

function onlyFile(): Uint8Array {
  const [file, ...rest] = files('.walka');
  expect(rest).toHaveLength(0);
  return readFileSync(join(dir, file ?? ''));
}

describe('rejestrator walki', () => {
  it('nie zmienia lotu ani tego, co dostaje gracz', () => {
    const without = play(90, () => {});
    const withRecorder = play(90, record);
    expect(withRecorder.end).toEqual(without.end);
    expect(withRecorder.sent).toEqual(without.sent);
  });

  it('nagranie oddaje skład, położenia, strzały i trafienia', () => {
    const { room, sent } = play(90, record);
    room.abortMatch(); // koniec meczu domyka plik
    const { header, snapshots, events, controls } = readRecording(onlyFile());
    expect(header).toMatchObject({ terrainSeed: 5, roomCode: 'ABCD' });

    const roster = controls.flatMap(({ value }) => (value.t === 'roomUpdate' ? value.players : []));
    expect(roster).toContainEqual(expect.objectContaining({ nick: 'Ania', isBot: false }));
    expect(roster).toContainEqual(expect.objectContaining({ planeType: 'bf109', botDifficulty: 'as' }));

    // dokładnie te same chwile i położenia, które dostał gracz
    const seen = sent.flatMap((raw) => {
      if (raw.startsWith('{')) return [];
      const bytes = Buffer.from(raw, 'base64');
      return bytes[0] === MSG_SNAPSHOT ? [decodeSnapshot(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength))] : [];
    });
    expect(seen.length).toBeGreaterThan(10 * SNAPSHOT_HZ);
    const poses = (list: readonly Snapshot[]): unknown[] =>
      list.map((s) => [s.serverTick, s.entities.map((e) => [e.id, e.position, e.velocity, e.orientation])]);
    expect(poses(snapshots.map((s) => decodeSnapshot(s.view)))).toEqual(poses(seen));
    expect(snapshots.map((s) => s.tick)).toEqual(seen.map((s) => s.serverTick));

    const kinds = new Set(events.flatMap(({ value }) => value.map((e) => e.kind)));
    expect(kinds).toContain('muzzle');
    expect(kinds).toContain('hit');
  });

  it('zapisuje nazwę mapy, a nagranie sprzed map powstało na wyspie', () => {
    const { room } = play(1, record);
    room.abortMatch();
    const { header } = readRecording(onlyFile());
    expect(header.map).toBe(room.map.name);
    const old: Partial<RecordingHeader> = { ...header };
    delete old.map;
    expect(readRecording(encodeRecordingStart(old as RecordingHeader)).header).toEqual({ ...old, map: 'island' });
  });

  it('czyta plik urwany w połowie rekordu i odrzuca obcy plik', () => {
    play(10, record);
    const file = onlyFile();
    const count = (bytes: Uint8Array): number => {
      const { snapshots, events, controls } = readRecording(bytes);
      return snapshots.length + events.length + controls.length;
    };
    expect(count(file.subarray(0, file.length - 7))).toBe(count(file) - 1);
    expect(() => readRecording(new Uint8Array(64))).toThrow('nie jest nagranie');
  });

  it('błąd zapisu nie przerywa meczu', () => {
    const messages: string[] = [];
    const broken = new FightRecorder({
      dir: join(dir, 'zły\0katalog'),
      roomCode: 'ABCD',
      map: { name: 'island', seed: 5 },
      onInfo: (msg) => messages.push(msg),
    });
    expect(() => play(3, (room) => (room.recorder = broken))).not.toThrow();
    expect(messages.join()).toContain('nagrywanie przerwane');
  });
});

describe('powtórki na serwerze', () => {
  const summary = (list: readonly ReplaySummary[]): ReplaySummary => {
    expect(list).toHaveLength(1);
    return list[0]!;
  };

  it('skończona walka trafia na listę jej uczestników i nikogo więcej', () => {
    const store = new ReplayStore(dir);
    const { room } = play(40, (r) => store.attach(r));
    expect(store.list(ANIA)).toEqual([]); // trwa
    room.abortMatch();
    const replay = summary(store.list(ANIA));
    expect(replay).toMatchObject({ mode: 'ffa', reason: null, playable: true });
    expect(replay.durationS).toBeCloseTo(40, 0);
    expect(replay.bytes).toBe(onlyFile().byteLength);
    expect(replay.pilots).toHaveLength(3);
    expect(replay.pilots.find((p) => p.id === replay.youId)?.nick).toBe('Ania');
    expect(replay.pilots.filter((p) => p.isBot).map((p) => p.botDifficulty)).toEqual(['as', 'trudny']);
    expect(JSON.stringify(replay)).not.toContain(ANIA);
    expect(store.list(JAN)).toEqual([]);
    expect(store.open(JAN, replay.id)).toBeNull();
  });

  it('wyjście z pokoju w trakcie walki domyka nagranie razem z ostatnią sekundą', () => {
    const store = new ReplayStore(dir);
    const lobby = new Lobby(5, undefined, undefined, (room) => store.attach(room));
    const { room, playerId } = lobby.createRoom('Ania', 'token', member([], ANIA));
    room.addBot('as');
    room.start();
    run(room, 20.5);
    lobby.leave('token', playerId);
    expect(lobby.roomCount).toBe(0);
    expect(summary(store.list(ANIA)).pilots.map((p) => p.nick)).toContain('Ania');
    expect(readRecording(onlyFile()).snapshots).toHaveLength(20.5 * SNAPSHOT_HZ);
  });

  it('walka przerwana zaraz po starcie nie zostaje', () => {
    const store = new ReplayStore(dir);
    play(5, (r) => store.attach(r)).room.abortMatch();
    expect(store.list(ANIA)).toEqual([]);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('lista przetrwa ponowne uruchomienie serwera, a nagranie z innej wersji gry jest zablokowane', () => {
    const store = new ReplayStore(dir);
    play(20, (r) => store.attach(r)).room.abortMatch();
    expect(new ReplayStore(dir).list(ANIA)).toEqual(store.list(ANIA));

    const path = join(dir, files('.json')[0]!);
    const info = JSON.parse(readFileSync(path, 'utf8')) as { replay: number };
    rmSync(path);
    expect(new ReplayStore(dir).list(ANIA)).toEqual([]); // plik bez opisu
    writeFileSync(path, JSON.stringify({ ...info, replay: info.replay - 1 }));
    const old = new ReplayStore(dir);
    expect(summary(old.list(ANIA)).playable).toBe(false);
    old.remove(ANIA, [summary(old.list(ANIA)).id]);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('usunięta powtórka znika u jednego gracza, a plik dopiero po usunięciu u wszystkich', () => {
    const store = new ReplayStore(dir);
    const room = new GameRoom('ABCD', createIsland(5));
    store.attach(room);
    room.addPlayer('Ania', 't1', member([], ANIA));
    room.addPlayer('Jan', 't2', member([], JAN));
    room.start();
    run(room, 16);
    room.abortMatch();
    const { id } = summary(store.list(ANIA));
    store.remove('c'.repeat(32), [id]);
    store.remove(ANIA, [id, 'nieznana']);
    expect(store.list(ANIA)).toEqual([]);
    expect(new ReplayStore(dir).list(ANIA)).toEqual([]);
    expect(store.list(JAN)).toHaveLength(1);
    store.remove(JAN, [id]);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('po przekroczeniu limitu znikają najstarsze', () => {
    const record20s = (code: string, limit: number): ReplayStore => {
      const store = new ReplayStore(dir, limit);
      const room = new GameRoom(code, createIsland(5));
      store.attach(room);
      room.addPlayer('Ania', 'token', member([], ANIA));
      room.start();
      run(room, 20);
      room.abortMatch();
      return store;
    };
    const first = record20s('AAAA', Infinity).list(ANIA)[0]!;
    record20s('BBBB', Infinity);
    const store = record20s('CCCC', first.bytes * 2.5);
    expect(store.list(ANIA).map((r) => r.id.slice(-4))).toEqual(['CCCC', 'BBBB']);
    expect(files('.walka')).toHaveLength(2);
    expect(files('.json')).toHaveLength(2);
  });
});
