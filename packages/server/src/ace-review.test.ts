import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createIsland, FIXED_DT_S, PHYSICS_HZ, SNAPSHOT_HZ, readRecording, type Recording, type StandingRow } from '@air-combat/shared';
import { Vector3 } from 'three';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { attackSide, reviewAce, totalReview } from './ace-review';
import { FightRecorder } from './fight-recording';
import { GameRoom, type RoomMember } from './game-room';

// Analiza nagrań (docs/bot-as-v3.md, T7) ma się zgadzać z tym, co policzył serwer. Gracz leci tu do strefy i nie strzela, więc w stratach asa ludzi zastępują boty.

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'as-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true });
});

const MAX_S = 240;

function record(setUp: (room: GameRoom) => void, seed: number): { recording: Recording; rows: StandingRow[] } {
  const room = new GameRoom('ABCD', createIsland(seed));
  room.recorder = new FightRecorder({ dir, roomCode: 'ABCD', map: room.map });
  let rows: StandingRow[] = [];
  const viewer: RoomMember = {
    sendControl: (msg) => {
      if (msg.t === 'standings' || msg.t === 'matchEnded') rows = msg.rows;
    },
    sendSnapshotBytes: () => {},
  };
  const human = room.addPlayer('Ania', 'token', viewer);
  setUp(room);
  room.start();
  const own = room.snapshotEntities().find((e) => e.id === human)?.state.position;
  const scratch = new Uint8Array(4096);
  for (let t = 0; t < MAX_S * PHYSICS_HZ && room.state === 'playing'; t++) {
    // nad strefę na środku mapy, bo tam lecą boty, i powyżej góry
    const aim = new Vector3(-(own?.x ?? 0), 0, -(own?.z ?? 0)).normalize();
    room.applyInput(human, {
      sequence: t + 1, ackServerTick: room.tick, throttle: 0.8, pitchUp: 0, rollRight: 0, yawRight: 0,
      fire: false, wep: false, flaps: 0, gear: false, aimX: aim.x, aimY: (1500 - (own?.y ?? 0)) / 2000, aimZ: aim.z,
    });
    room.step(FIXED_DT_S);
    if (t % (PHYSICS_HZ / SNAPSHOT_HZ) === 0) room.sendSnapshots(scratch);
  }
  room.broadcastStandings();
  if (room.state === 'playing') room.abortMatch();
  const file = readdirSync(dir)[0] ?? '';
  const recording = readRecording(readFileSync(join(dir, file)));
  rmSync(join(dir, file));
  return { recording, rows };
}

it('kierunek ognia zależy od tego, dokąd leci trafiony', () => {
  expect(attackSide(0.1)).toBe('z tyłu');
  expect(attackSide(Math.PI / 2)).toBe('z boku');
  expect(attackSide(3)).toBe('z przodu');
});

it('as strąca gracza, który się nie broni, i niczego nie traci', () => {
  const { recording } = record((room) => room.addBot('as', 'bf109'), 5);
  const review = reviewAce(recording);
  expect(review).toMatchObject({ fights: 1, humanShots: 0, losses: [] });
  expect(review.wins).toContainEqual({ cause: 'air', ace: 'bf109', human: 'spitfire' });
  expect(review.aceHits).toBeGreaterThan(0);
  expect(review.contactS).toBeGreaterThan(0);
});

it('straty i zestrzelenia zgadzają się z tabelą serwera', () => {
  const total = totalReview(
    [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => {
      const { recording, rows } = record((room) => {
        room.addBot('as', 'spitfire');
        for (let i = 0; i < 3; i++) room.addBot('trudny', 'zero');
      }, seed);
      const review = reviewAce(recording, () => true);
      const deaths = (is: (row: StandingRow) => boolean): number => rows.filter(is).reduce((sum, r) => sum + r.deaths, 0);
      const roster = recording.controls.flatMap(({ value }) => (value.t === 'roomUpdate' ? value.players : []));
      const ace = roster.find((p) => p.botDifficulty === 'as')?.id;
      expect(review.losses).toHaveLength(deaths((r) => r.id === ace));
      expect(review.wins.length).toBeLessThanOrEqual(deaths((r) => r.id !== ace));
      return review;
    }),
  );
  expect(total.fights).toBe(8);
  const shot = total.losses.filter((l) => l.cause === 'air');
  expect(shot.length).toBeGreaterThan(0);
  for (const loss of shot) {
    expect(loss.by).toEqual({ nick: expect.any(String) as string, plane: 'zero' });
    expect(loss.hits).toBeGreaterThan(0);
    expect(loss.first?.rangeM).toBeLessThan(1500);
    expect(loss.first?.atS).toBeLessThanOrEqual(loss.atS);
  }
}, 60_000);
