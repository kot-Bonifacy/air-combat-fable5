import { describe, expect, it, vi } from 'vitest';
import type { Recording, ReplaySummary } from '@air-combat/shared';
import { ReplaySession, type ReplayStage } from './replay-session';

/** 20 s z samolotami 3, 5 i 8; 5 znika po 10 s. */
function recording(): Recording {
  const bytesOf = (ids: number[], tick: number): DataView => {
    const view = new DataView(new ArrayBuffer(10 + ids.length * 36));
    view.setUint8(0, 2);
    view.setUint32(1, tick, true);
    view.setUint8(9, ids.length);
    ids.forEach((id, i) => {
      view.setUint8(10 + i * 36, id);
      view.setInt16(10 + i * 36 + 20, 32767, true);
    });
    return view;
  };
  const snapshots = Array.from({ length: 601 }, (_, i) => ({ tick: i * 2, view: bytesOf(i < 300 ? [3, 5, 8] : [3, 8], i * 2) }));
  return { header: {} as Recording['header'], snapshots, events: [], controls: [] };
}

function session(youId: number | null = 5): { replay: ReplaySession; stage: ReplayStage; stepped: [number, boolean][] } {
  const stepped: [number, boolean][] = [];
  const stage: ReplayStage = {
    restage: vi.fn(),
    silence: vi.fn(),
    step: (dtS, quiet) => {
      stepped.push([dtS, quiet]);
      replay.line.advance(dtS, () => {});
    },
  };
  const replay = new ReplaySession(recording(), { youId } as ReplaySummary, stage);
  return { replay, stage, stepped };
}

describe('sterowanie powtórką', () => {
  it('tempo mnoży czas, a pauza go zatrzymuje i ucisza', () => {
    const { replay, stage, stepped } = session();
    replay.changeSpeed(1);
    expect(replay.frame(0.1)).toBeCloseTo(0.2);
    replay.togglePlay();
    expect(stage.silence).toHaveBeenCalled();
    expect(replay.frame(0.1)).toBe(0);
    expect(stepped.at(-1)).toEqual([0, true]);
    for (let i = 0; i < 9; i++) replay.changeSpeed(1);
    expect(replay.speed).toBe(4);
    for (let i = 0; i < 9; i++) replay.changeSpeed(-1);
    expect(replay.speed).toBe(0.25);
  });

  it('na końcu staje, a następne odtwarzanie zaczyna od początku', () => {
    const { replay } = session();
    replay.seek(19.95, true);
    replay.frame(0.1);
    expect([replay.line.ended, replay.playing]).toEqual([true, false]);
    replay.togglePlay();
    expect([replay.line.timeS, replay.playing]).toEqual([0, true]);
  });

  it('skok odgrywa po cichu ostatnie chwile i trafia dokładnie w cel', () => {
    const { replay, stepped } = session();
    replay.seek(7.3, true);
    expect(replay.line.timeS).toBeCloseTo(7.3, 9);
    expect(stepped.length).toBe(75);
    expect(stepped.every(([, quiet]) => quiet)).toBe(true);
    stepped.length = 0;
    replay.seek(3, false);
    expect(stepped).toEqual([]);
    replay.seek(-4, true);
    expect(replay.line.timeS).toBe(0);
  });

  it('powtórka walki tylko oglądanej zaczyna od pierwszego samolotu', () => {
    const { replay } = session(null);
    replay.frame(0.1);
    expect(replay.viewedId).toBe(3);
  });

  it('zmienia samolot po kolei, a gdy oglądany zniknie, przechodzi na następny', () => {
    const { replay } = session();
    replay.changePilot(1);
    expect(replay.viewedId).toBe(8);
    replay.changePilot(1);
    expect(replay.viewedId).toBe(3);
    replay.viewedId = 5;
    replay.seek(12, true);
    expect([3, 8]).toContain(replay.viewedId);
  });
});
