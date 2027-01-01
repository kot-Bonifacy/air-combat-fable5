import { describe, expect, it } from 'vitest';
import { BarLevel, LoadProgress, waitingFor, type Loaded } from './loading-progress';

const NOTHING: Loaded = { ground: 0, forest: 0, clouds: 0, planes: 0, graphics: 0 };
const ALL: Loaded = { ground: 1, forest: 1, clouds: 1, planes: 1, graphics: 1 };

describe('postęp wczytywania', () => {
  it('pierwsze wejście idzie od zera do jedynki', () => {
    const p = new LoadProgress();
    expect(p.update(NOTHING, 0)).toBe(0);
    const half = p.update({ ...NOTHING, ground: 1, forest: 1 }, 10);
    expect(half).toBeGreaterThan(0.3);
    expect(half).toBeLessThan(0.7);
    expect(p.update(ALL, 20)).toBeCloseTo(1);
  });

  it('start meczu liczy tylko to, czego brakuje, więc zaczyna od zera', () => {
    const p = new LoadProgress();
    expect(p.update({ ...ALL, planes: 0, graphics: 0 }, 0)).toBe(0);
    const planes = p.update({ ...ALL, planes: 0.5, graphics: 0 }, 1);
    expect(planes).toBeGreaterThan(0);
    expect(p.update({ ...ALL, graphics: 0 }, 2)).toBeGreaterThan(planes);
  });

  it('nie cofa się, gdy przybędzie samolotów', () => {
    const p = new LoadProgress();
    p.update(NOTHING, 0);
    const before = p.update({ ...NOTHING, planes: 1 }, 1);
    expect(p.update({ ...NOTHING, planes: 0.5 }, 2)).toBe(before);
  });

  it('mierzy czas bez postępu i zaczyna od nowa po `reset`', () => {
    const p = new LoadProgress();
    expect(p.idleMs(500)).toBe(0);
    p.update(NOTHING, 1000);
    p.update(NOTHING, 5000);
    expect(p.idleMs(5000)).toBe(4000);
    p.update({ ...NOTHING, clouds: 1 }, 6000);
    expect(p.idleMs(6500)).toBe(500);
    p.reset();
    expect(p.idleMs(9000)).toBe(0);
    expect(p.update({ ...ALL, graphics: 0 }, 9000)).toBe(0);
  });

  it('nazywa pierwszą brakującą część', () => {
    expect(waitingFor(NOTHING)).toBe('ground');
    expect(waitingFor({ ...ALL, planes: 0.5, graphics: 0 })).toBe('planes');
    expect(waitingFor(ALL)).toBeNull();
  });
});

describe('wypełnienie paska', () => {
  const unused = (): number => {
    throw new Error('niepotrzebny odczyt paska');
  };

  it('rośnie od miejsca, do którego doszedł przed startem gry', () => {
    const bar = new BarLevel();
    bar.continueFrom(0.2);
    expect(bar.update(0, false, unused)).toBeCloseTo(0.2);
    expect(bar.update(0.5, false, unused)).toBeCloseTo(0.6);
    expect(bar.update(1, false, unused)).toBeCloseTo(1);
  });

  it('nie cofa się przy następnym etapie ani po ostatnim odcinku', () => {
    const bar = new BarLevel();
    expect(bar.update(0.5, false, unused)).toBe(0.5);
    bar.continueFrom(0.5);
    expect(bar.update(0, false, unused)).toBe(0.5);
    expect(bar.update(0.7, true, unused)).toBe(0.97);
    expect(bar.update(0.7, false, () => 0.9)).toBe(0.9);
  });

  it('nowe wczytywanie zaczyna od pustego', () => {
    const bar = new BarLevel();
    bar.update(1, true, unused);
    bar.clear();
    expect(bar.update(0, false, unused)).toBe(0);
  });
});
