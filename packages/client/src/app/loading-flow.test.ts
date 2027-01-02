import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QUALITY_SETTLE_MS, QualitySwitch } from './graphics';
import { LOADING_STALL_MS, LoadingFlow } from './loading-flow';

/** Ekran wczytywania na atrapach; `frame` to jedna klatka, oddaje, czy ją narysować. */
function setUp({ quality = 'high' as 'low' | 'high' } = {}) {
  const log: string[] = [];
  let compiled = (): void => {};
  const host = {
    screen: { start: () => void log.push('zasłoń'), hide: () => void log.push('odsłoń'), setProgress: () => {} },
    quality: {
      current: quality,
      pending: false,
      apply: () => {
        log.push('przebudowa');
        host.quality.pending = false;
        flow.noteNewShaders();
      },
    },
    undecided: false,
    parts: { ground: 1, forest: 1, clouds: 1, planes: 1 },
    inMatch: false,
    compileShaders: () => {
      log.push('shadery');
      return new Promise<void>((done) => (compiled = done));
    },
  };
  const flow: LoadingFlow = new LoadingFlow(host);
  let nowMs = 0;
  const frame = (ms = 16): boolean => flow.advance((nowMs += ms));
  return { host, flow, frame, log, finishShaders: async () => (compiled(), await Promise.resolve()) };
}

describe('ekran wczytywania', () => {
  it('pierwszą klatkę rysuje po kompilacji shaderów, a znika dopiero po niej', async () => {
    const { frame, log, finishShaders } = setUp();
    expect([frame(), frame(), frame(), frame()]).toEqual([false, false, false, false]);
    expect(log).toEqual(['shadery']);
    await finishShaders();
    expect(frame()).toBe(true);
    expect(log).not.toContain('odsłoń');
    expect(frame()).toBe(true);
    expect(log).toContain('odsłoń');
  });

  it('na „niskiej” i przy gotowych shaderach nie kompiluje', async () => {
    const low = setUp({ quality: 'low' });
    expect([low.frame(), low.frame()]).toEqual([false, true]);
    const game = setUp();
    game.frame();
    game.frame();
    await game.finishShaders();
    while (!game.log.includes('odsłoń')) game.frame();
    game.flow.start();
    expect([game.frame(), game.frame()]).toEqual([false, true]);
    expect(game.log.filter((l) => l === 'shadery')).toHaveLength(1);
  });

  it('czeka na brakujące części, a po 12 s bez postępu pokazuje, co ma; w meczu nigdy bez samolotów', () => {
    const { host, frame } = setUp();
    host.parts.forest = 0.5;
    expect([frame(), frame(5000), frame(5000)]).toEqual([false, false, false]);
    expect([frame(LOADING_STALL_MS), frame()]).toEqual([false, true]);

    const fight = setUp();
    fight.host.inMatch = true;
    fight.host.parts.planes = 0;
    for (let i = 0; i < 5; i++) expect(fight.frame(LOADING_STALL_MS)).toBe(false);
  });

  it('nic nie rusza, dopóki nie wiadomo, co wczytywać', () => {
    const { host, frame, log } = setUp({ quality: 'low' });
    host.undecided = true;
    for (let i = 0; i < 5; i++) expect(frame()).toBe(false);
    host.undecided = false;
    expect([frame(), frame()]).toEqual([false, true]);
    expect(log).toEqual([]);
  });

  it('inny poziom grafiki: przebudowa dopiero klatkę po zasłonięciu, potem shadery od nowa', () => {
    const { host, frame, log } = setUp();
    host.quality.pending = true;
    expect(frame()).toBe(false);
    expect(log).toEqual([]);
    expect(frame()).toBe(false);
    expect(log).toEqual(['przebudowa']);
    frame();
    frame();
    expect(log).toEqual(['przebudowa', 'shadery']);
  });
});

describe('wybór poziomu grafiki', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('zasłania scenę raz, po ostatnim naciśnięciu', () => {
    const cover = vi.fn();
    const rebuild = vi.fn();
    const quality = new QualitySwitch(cover, rebuild);
    const before = quality.current;
    quality.choose('low');
    vi.advanceTimersByTime(QUALITY_SETTLE_MS - 1);
    quality.choose('ultra');
    vi.advanceTimersByTime(QUALITY_SETTLE_MS - 1);
    expect(cover).not.toHaveBeenCalled();
    expect([quality.current, quality.chosen, quality.pending]).toEqual([before, 'ultra', true]);
    vi.advanceTimersByTime(1);
    expect(cover).toHaveBeenCalledOnce();
    expect(rebuild).not.toHaveBeenCalled();
    quality.apply();
    expect(rebuild).toHaveBeenCalledWith('ultra');
    expect(quality.pending).toBe(false);
  });

  it('wyjście z ustawień nie czeka, a powrót do tego samego poziomu niczego nie przebudowuje', () => {
    const cover = vi.fn();
    const quality = new QualitySwitch(cover, () => {});
    const before = quality.current;
    quality.choose('ultra');
    quality.settle();
    expect(cover).toHaveBeenCalledOnce();
    quality.choose(before);
    vi.advanceTimersByTime(QUALITY_SETTLE_MS);
    expect(cover).toHaveBeenCalledOnce();
  });
});
