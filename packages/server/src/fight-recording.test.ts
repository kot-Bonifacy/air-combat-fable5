import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  FIXED_DT_S,
  MSG_SNAPSHOT,
  PHYSICS_HZ,
  SNAPSHOT_HZ,
  decodeSnapshot,
  type Snapshot,
} from '@air-combat/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FightRecorder, readRecording } from './fight-recording';
import { GameRoom, type RoomMember } from './game-room';

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'walka-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true });
});

const scratch = new Uint8Array(4096);

/** Człowiek bez sterów i dwa boty, które walczą ze sobą; zwraca wszystko, co dostał gracz, i końcowe położenia. */
function play(seconds: number, recorder: RoomMember | null): { sent: string[]; end: number[][]; room: GameRoom } {
  const sent: string[] = [];
  const room = new GameRoom('ABCD', 5);
  room.recorder = recorder;
  room.addPlayer('Pilot', 'token', {
    sendControl: (msg) => sent.push(JSON.stringify(msg)),
    sendSnapshotBytes: (bytes) => sent.push(Buffer.from(bytes).toString('base64')),
  });
  room.addBot('as', 'bf109');
  room.addBot('trudny', 'spitfire');
  room.start();
  for (let t = 0; t < seconds * PHYSICS_HZ; t++) {
    room.step(FIXED_DT_S);
    if (t % (PHYSICS_HZ / SNAPSHOT_HZ) === 0) room.sendSnapshots(scratch);
  }
  return { sent, end: room.snapshotEntities().map((e) => e.state.position.toArray()), room };
}

function onlyFile(): Uint8Array {
  const files = readdirSync(dir);
  expect(files).toHaveLength(1);
  return readFileSync(join(dir, files[0] ?? ''));
}

describe('rejestrator walki', () => {
  it('nie zmienia lotu ani tego, co dostaje gracz', () => {
    const without = play(90, null);
    const withRecorder = play(90, new FightRecorder(dir, 'ABCD', 5));
    expect(withRecorder.end).toEqual(without.end);
    expect(withRecorder.sent).toEqual(without.sent);
  });

  it('nagranie oddaje skład, położenia, strzały i trafienia', () => {
    const { room, sent } = play(90, new FightRecorder(dir, 'ABCD', 5));
    room.abortMatch(); // koniec meczu domyka plik
    const { header, items } = readRecording(onlyFile());
    expect(header).toMatchObject({ terrainSeed: 5, roomCode: 'ABCD' });

    const roster = items.flatMap((i) => (i.kind === 'control' && i.message.t === 'roomUpdate' ? i.message.players : []));
    expect(roster).toContainEqual(expect.objectContaining({ nick: 'Pilot', isBot: false }));
    expect(roster).toContainEqual(expect.objectContaining({ planeType: 'bf109', botDifficulty: 'as' }));

    const snapshots = items.flatMap((i) => (i.kind === 'snapshot' ? [i.snapshot] : []));
    // dokładnie te same chwile i położenia, które dostał gracz
    const seen = sent.flatMap((raw) => {
      if (raw.startsWith('{')) return [];
      const bytes = Buffer.from(raw, 'base64');
      return bytes[0] === MSG_SNAPSHOT ? [decodeSnapshot(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength))] : [];
    });
    expect(seen.length).toBeGreaterThan(10 * SNAPSHOT_HZ);
    const poses = (list: readonly Snapshot[]): unknown[] =>
      list.map((s) => [s.serverTick, s.entities.map((e) => [e.id, e.position, e.velocity, e.orientation])]);
    expect(poses(snapshots)).toEqual(poses(seen));

    const events = items.flatMap((i) => (i.kind === 'events' ? i.events : []));
    expect(events.some((e) => e.kind === 'muzzle')).toBe(true);
    expect(events.some((e) => e.kind === 'hit')).toBe(true);
  });

  it('czyta plik urwany w połowie rekordu i odrzuca obcy plik', () => {
    play(10, new FightRecorder(dir, 'ABCD', 5));
    const file = onlyFile();
    const whole = readRecording(file).items.length;
    const cut = readRecording(file.subarray(0, file.length - 7)).items.length;
    expect(cut).toBe(whole - 1);
    expect(() => readRecording(new Uint8Array(64))).toThrow('nie jest nagranie');
  });

  it('błąd zapisu nie przerywa meczu', () => {
    const messages: string[] = [];
    const recorder = new FightRecorder(join(dir, 'zły\0katalog'), 'ABCD', 5, (msg) => messages.push(msg));
    expect(() => play(3, recorder)).not.toThrow();
    expect(messages.join()).toContain('nagrywanie przerwane');
  });
});
