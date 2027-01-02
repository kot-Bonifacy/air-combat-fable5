import { describe, expect, it } from 'vitest';
import {
  PROTOCOL_VERSION,
  RECORD_FRAME,
  REPLAY_VERSION,
  createPlaneState,
  encodeEvents,
  encodeJsonRecord,
  encodeRecord,
  encodeRecordingStart,
  encodeSnapshot,
  readRecording,
  type ControlMessage,
  type GameEvent,
  type Recording,
  type SnapshotEntitySource,
} from '@air-combat/shared';
import { createInterpolatedState } from '../net/interpolation';
import { ReplayTimeline } from './replay-timeline';

/** Samolot lecący 90 m/s wzdłuż +Z. */
function plane(id: number, timeS: number): SnapshotEntitySource {
  const state = createPlaneState();
  state.position.set(id * 100, 500, 90 * timeS);
  state.velocity.set(0, 0, 90);
  return {
    id,
    state,
    health: { hp: 100, maxHp: 100 },
    fire: { ammoRemaining: 10 },
    ammoMax: 10,
    fireSecondary: null,
    ammoSecondaryMax: 0,
    planeType: 'spitfire',
    damage: { levels: [], fire: { onFire: false } },
    service: { servicing: false },
  };
}

const kill: GameEvent = { kind: 'kill', killerId: 1, victimId: 2, cause: 'air' };
const down: GameEvent = { kind: 'aaDestroyed', index: 3, killerId: 1 };
const standings = (kills: number): ControlMessage =>
  ({ t: 'standings', mode: 'ffa', rows: [{ id: 1, kills }], zone: {}, aaDestroyed: [] }) as unknown as ControlMessage;

/** 10 s walki dwóch samolotów; drugi znika po 8 s, w 4. sekundzie pada zestrzelenie, w 6. stanowisko. */
function recording(): Recording {
  const parts: Uint8Array[] = [
    encodeRecordingStart({ protocol: PROTOCOL_VERSION, replay: REPLAY_VERSION, map: 'island', terrainSeed: 1, roomCode: 'ABCD', startedAt: '' }),
    encodeJsonRecord({ t: 'roomUpdate', players: [{ id: 1, nick: 'Ania' }, { id: 2, nick: 'Jan' }] }),
  ];
  const frame = (length: number, write: (view: DataView) => number): void => {
    const buffer = new Uint8Array(length);
    const used = write(new DataView(buffer.buffer));
    parts.push(encodeRecord(RECORD_FRAME, buffer.slice(0, used)));
  };
  for (let i = 0; i <= 300; i++) {
    const timeS = i / 30;
    const planes = [plane(1, timeS), ...(timeS < 8 ? [plane(2, timeS)] : [])];
    frame(200, (view) => encodeSnapshot(view, 1000 + i * 2, 0, -1, planes));
    if (i === 120) frame(20, (view) => encodeEvents(view, [kill]));
    if (i === 180) frame(20, (view) => encodeEvents(view, [down]));
    if (i % 15 === 0) parts.push(encodeJsonRecord(standings(i >= 120 ? 1 : 0)));
  }
  parts.push(encodeJsonRecord({ t: 'roomUpdate', players: [{ id: 1, nick: 'Ania' }] }));
  const file = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let o = 0;
  for (const part of parts) {
    file.set(part, o);
    o += part.length;
  }
  return readRecording(file);
}

describe('oś czasu powtórki', () => {
  const kills = (t: ReplayTimeline): number | undefined => t.standings?.rows[0]?.kills;

  it('odtwarza położenia między snapshotami i kończy na ostatnim', () => {
    const line = new ReplayTimeline(recording());
    const out = createInterpolatedState();
    expect(line.durationS).toBe(10);
    line.advance(1 / 90, () => {});
    expect(line.sample(1, out)).toBe(true);
    expect(out.position.z).toBeCloseTo(1, 2);
    line.advance(100, () => {});
    expect(line.ended).toBe(true);
    line.sample(1, out);
    expect(out.position.z).toBeCloseTo(900, 2);
    expect(line.sample(2, out)).toBe(false);
  });

  it('każde zdarzenie przychodzi raz, w swojej chwili, przy dowolnym tempie', () => {
    for (const dtS of [1 / 240, 1 / 60, 0.4]) {
      const line = new ReplayTimeline(recording());
      const seen: [string, number][] = [];
      while (!line.ended) line.advance(dtS, (events) => seen.push(...events.map((e): [string, number] => [e.kind, line.timeS])));
      expect(seen.map(([kind]) => kind)).toEqual(['kill', 'aaDestroyed']);
      expect(seen[0]![1]).toBeGreaterThanOrEqual(4);
      expect(seen[0]![1]).toBeLessThanOrEqual(4 + dtS + 1e-9);
    }
  });

  it('skok w dowolną stronę daje ten sam stan co dojście tam po kolei', () => {
    const line = new ReplayTimeline(recording());
    const [walked, jumped] = [createInterpolatedState(), createInterpolatedState()];
    const steady = new ReplayTimeline(recording());
    steady.advance(5.51, () => {});
    steady.sample(2, walked);
    for (const from of [0, 9.7]) {
      line.seek(from);
      line.seek(5.51);
      line.sample(2, jumped);
      expect(jumped).toEqual(walked);
      expect(kills(line)).toBe(kills(steady));
      expect(line.destroyedEmplacements()).toEqual(steady.destroyedEmplacements());
    }
    // zdarzenie sprzed skoku nie wraca, a to po nim przychodzi
    const seen: string[] = [];
    line.advance(1, (events) => seen.push(...events.map((e) => e.kind)));
    expect(seen).toEqual(['aaDestroyed']);
    expect(line.destroyedEmplacements()).toEqual(new Set([3]));
    line.seek(2);
    expect(kills(line)).toBe(0);
    expect(line.destroyedEmplacements().size).toBe(0);
  });

  it('zna zestrzelenia z góry, a pilot, który wyszedł, zostaje na liście', () => {
    const line = new ReplayTimeline(recording());
    expect(line.kills).toEqual([{ timeS: 4, kill }]);
    line.seek(10);
    expect(line.roster.map((p) => p.nick)).toEqual(['Ania', 'Jan']);
    line.seek(-5);
    expect(line.timeS).toBe(0);
  });
});
