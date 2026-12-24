import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FIXED_DT_S } from '../constants';
import { getRight } from '../math/frame';
import { createRng } from '../math/rng';
import { BF109_E, SPITFIRE_MK2 } from '../planes/loader';
import { createPlaneState, type PlaneState } from './state';
import { StallMachine, createStallEffects, createStallState, wingDropDirection } from './stall';

const plane = SPITFIRE_MK2;

function machineAt(): { machine: StallMachine; effects: ReturnType<typeof createStallEffects> } {
  return { machine: new StallMachine(), effects: createStallEffects() };
}

describe('RNG mulberry32', () => {
  it('ten sam seed → identyczna sekwencja; inny seed → inna', () => {
    const a = createRng(123);
    const b = createRng(123);
    const c = createRng(124);
    const seqA = [a(), a(), a()];
    const seqB = [b(), b(), b()];
    const seqC = [c(), c(), c()];
    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
  });

  it('wartości w [0, 1)', () => {
    const rng = createRng(7);
    for (let i = 0; i < 1000; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('maszyna stanów przeciągnięcia (6.5)', () => {
  it('normal poniżej progu buffetu — zero efektów', () => {
    const { machine, effects } = machineAt();
    machine.update(0.5, 1, plane, FIXED_DT_S, effects);
    expect(effects.phase).toBe('normal');
    expect(effects.buffetIntensity).toBe(0);
    expect(effects.aileronFactor).toBe(1);
    expect(effects.rollRateOffsetRadS).toBe(0);
  });

  it('buffet ostrzega PRZED przeciągnięciem, intensywność narasta do 1', () => {
    const { machine, effects } = machineAt();
    const onset = plane.stall.buffetOnsetRatio;
    machine.update(onset + 0.001, 1, plane, FIXED_DT_S, effects);
    expect(effects.phase).toBe('buffet');
    expect(effects.buffetIntensity).toBeGreaterThan(0);
    expect(effects.buffetIntensity).toBeLessThan(0.1);
    expect(effects.aileronFactor).toBe(1); // lotki pełne aż do faktycznego przeciągnięcia

    machine.update(0.999, 1, plane, FIXED_DT_S, effects);
    expect(effects.phase).toBe('buffet');
    expect(effects.buffetIntensity).toBeGreaterThan(0.9);
  });

  it('przekroczenie clMax → stalled: lotki ~30%, pełny buffet, brak wymuszania nosa', () => {
    const { machine, effects } = machineAt();
    machine.update(1.1, 1, plane, FIXED_DT_S, effects);
    expect(effects.phase).toBe('stalled');
    expect(effects.buffetIntensity).toBe(1);
    expect(effects.aileronFactor).toBe(plane.stall.aileronEffectiveness);
    // przed wingDropDelayS żaden "twardy" obrót nie jest wymuszany (nos opada
    // naturalnie za torem, nie skryptem)
    expect(effects.rollRateOffsetRadS).toBe(0);
  });

  it('wing drop dopiero po wingDropDelayS trzymania przeciągnięcia', () => {
    const { machine, effects } = machineAt();
    // margines 2 ticków z obu stron progu — akumulacja dt jest zmiennoprzecinkowa
    const ticksToDelay = Math.ceil(plane.stall.wingDropDelayS / FIXED_DT_S);
    for (let i = 0; i < ticksToDelay - 2; i++) {
      machine.update(1.2, 1, plane, FIXED_DT_S, effects);
    }
    expect(effects.rollRateOffsetRadS).toBe(0); // tuż przed progiem — jeszcze nie
    for (let i = 0; i < 4; i++) machine.update(1.2, 1, plane, FIXED_DT_S, effects);
    expect((effects.rollRateOffsetRadS * 180) / Math.PI).toBeCloseTo(plane.stall.wingDropRateDegS, 6);
  });

  it('strona zwału ustala się przy wejściu i nie zmienia się w trakcie przeciągnięcia', () => {
    const { machine, effects } = machineAt();
    const ticks = Math.ceil(plane.stall.wingDropDelayS / FIXED_DT_S) + 5;
    machine.update(1.2, -1, plane, FIXED_DT_S, effects);
    for (let i = 0; i < ticks; i++) machine.update(1.2, 1, plane, FIXED_DT_S, effects);
    expect(effects.rollRateOffsetRadS).toBeLessThan(0);
  });

  it('zapis i przywrócenie stanu: dalszy przebieg identyczny', () => {
    const { machine, effects } = machineAt();
    const saved = createStallState();
    for (let i = 0; i < 40; i++) machine.update(1.2, -1, plane, FIXED_DT_S, effects);
    machine.saveState(saved);
    const run = (): number[] => {
      const out: number[] = [];
      for (let i = 0; i < 40; i++) out.push(machine.update(1.2, 1, plane, FIXED_DT_S, effects).rollRateOffsetRadS);
      return out;
    };
    const first = run();
    expect(first[0]).toBe(0);
    expect(first.at(-1)).toBeLessThan(0);
    machine.restoreState(saved);
    expect(run()).toEqual(first);
  });

  it('procedura "oddać drążek": spadek żądania → wyjście z przeciągnięcia i reset timera', () => {
    const { machine, effects } = machineAt();
    for (let i = 0; i < 30; i++) machine.update(1.3, 1, plane, FIXED_DT_S, effects);
    machine.update(0.7, 1, plane, FIXED_DT_S, effects);
    expect(effects.phase).toBe('normal');
    expect(effects.aileronFactor).toBe(1);
    expect(effects.rollRateOffsetRadS).toBe(0);

    // ponowne wejście: timer wing dropu liczy od zera
    for (let i = 0; i < 30; i++) machine.update(1.3, 1, plane, FIXED_DT_S, effects);
    expect(effects.rollRateOffsetRadS).toBe(0);
  });

  it('przeciągnięcie na ujemnym Cl (pchanie): pełne skutki symetrycznie (|clRatio|)', () => {
    const { machine, effects } = machineAt();
    machine.update(-1.1, 1, plane, FIXED_DT_S, effects);
    expect(effects.phase).toBe('stalled');
    expect(effects.buffetIntensity).toBe(1);
    expect(effects.aileronFactor).toBe(plane.stall.aileronEffectiveness);
  });

  it('buffet działa też na ujemnym Cl (progi na |clRatio|)', () => {
    const { machine, effects } = machineAt();
    machine.update(-(plane.stall.buffetOnsetRatio + 0.001), 1, plane, FIXED_DT_S, effects);
    expect(effects.phase).toBe('buffet');
    expect(effects.buffetIntensity).toBeGreaterThan(0);
    expect(effects.aileronFactor).toBe(1);
  });

  it('q→0 (zawiśnięcie na śmigle): clRatio=∞ → stalled bez NaN', () => {
    const { machine, effects } = machineAt();
    machine.update(Infinity, 1, plane, FIXED_DT_S, effects);
    expect(effects.phase).toBe('stalled');
    expect(Number.isFinite(effects.rollRateOffsetRadS)).toBe(true);
  });
});

describe('strona zwału ze stanu samolotu (v3 L1)', () => {
  const DEG = Math.PI / 180;
  /** Lot na +Z: ślizg = składowa prędkości ku prawemu skrzydłu (świat −X), przechył w prawo = +roll. */
  function flying(slipRightDeg: number, bankRightDeg: number): PlaneState {
    const s = createPlaneState();
    s.velocity.set(-60 * Math.sin(slipRightDeg * DEG), 0, 60 * Math.cos(slipRightDeg * DEG));
    s.orientation.setFromAxisAngle(new Vector3(0, 0, 1), bankRightDeg * DEG);
    return s;
  }

  it('przechył w teście ma właściwy znak', () => {
    expect(getRight(flying(0, 20).orientation).y).toBeLessThan(0); // prawe skrzydło nisko
  });

  it('ślizg decyduje przed przechyłem: opada skrzydło przeciwne do kierunku ślizgu', () => {
    expect(wingDropDirection(flying(3, 0), plane)).toBe(-1);
    expect(wingDropDirection(flying(-3, 0), plane)).toBe(1);
    expect(wingDropDirection(flying(3, 10), plane)).toBe(-1);
  });

  it('bez ślizgu opada niższe skrzydło', () => {
    expect(wingDropDirection(flying(0, 20), plane)).toBe(1);
    expect(wingDropDirection(flying(0, -20), plane)).toBe(-1);
  });

  it('lot symetryczny i szum poniżej progu: strona momentu śmigła danego typu', () => {
    for (const noise of [-0.1, 0, 0.1]) {
      expect(wingDropDirection(flying(noise, noise), SPITFIRE_MK2)).toBe(-1);
      expect(wingDropDirection(flying(noise, noise), BF109_E)).toBe(1);
    }
  });

  it('zerowa prędkość nie daje NaN', () => {
    expect(wingDropDirection(createPlaneState(), plane)).toBe(-1);
  });
});
