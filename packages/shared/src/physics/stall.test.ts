import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FIXED_DT_S, MS_TO_KMH } from '../constants';
import { getRight } from '../math/frame';
import { createRng } from '../math/rng';
import { BF109_E, SPITFIRE_MK2 } from '../planes/loader';
import { createSimPlane, pilotStep } from './pilot-step';
import { createPlaneState, type PlaneState } from './state';
import { StallMachine, createStallEffects, createStallState, wingDropDirection } from './stall';

const plane = SPITFIRE_MK2;

function machineAt(): { machine: StallMachine; effects: ReturnType<typeof createStallEffects> } {
  return { machine: new StallMachine(), effects: createStallEffects() };
}

/** Trzyma zadany clRatio przez `seconds`. */
function hold(
  machine: StallMachine,
  effects: ReturnType<typeof createStallEffects>,
  clRatio: number,
  seconds: number,
  dropDirection: -1 | 1 = 1,
): void {
  for (let i = 0; i < Math.round(seconds / FIXED_DT_S); i++) {
    machine.update(clRatio, dropDirection, plane, FIXED_DT_S, effects);
  }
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

  it('przekroczenie clMax: przeciągnięcie narasta w ułamku sekundy, lotki słabną stopniowo, brak wymuszania nosa', () => {
    const { machine, effects } = machineAt();
    machine.update(1.1, 1, plane, FIXED_DT_S, effects);
    expect(effects.phase).toBe('buffet'); // jeden tick to dopiero drgania
    expect(effects.buffetIntensity).toBe(1);
    expect(effects.aileronFactor).toBeGreaterThan(0.95);
    hold(machine, effects, 1.1, 0.2);
    expect(effects.phase).toBe('stalled');
    const half = effects.aileronFactor;
    hold(machine, effects, 1.1, 1);
    expect(effects.depth).toBeGreaterThan(0.95);
    expect(effects.aileronFactor).toBeLessThan(half);
    expect(effects.aileronFactor).toBeCloseTo(plane.stall.aileronEffectiveness, 1);
    // przed wingDropDelayS żaden "twardy" obrót nie jest wymuszany (nos opada
    // naturalnie za torem, nie skryptem)
    expect(effects.rollRateOffsetRadS).toBe(0);
  });

  it('wing drop dopiero po wingDropDelayS trzymania przeciągnięcia', () => {
    const { machine, effects } = machineAt();
    hold(machine, effects, 1.2, plane.stall.wingDropDelayS);
    expect(effects.rollRateOffsetRadS).toBe(0); // opóźnienie liczy się od fazy 'stalled', nie od pociągnięcia
    hold(machine, effects, 1.2, 0.5);
    expect((effects.rollRateOffsetRadS * 180) / Math.PI).toBeCloseTo(plane.stall.wingDropRateDegS, 1);
  });

  it('strona zwału ustala się przy wejściu i nie zmienia się w trakcie przeciągnięcia', () => {
    const { machine, effects } = machineAt();
    hold(machine, effects, 1.2, 0.3, -1);
    expect(effects.phase).toBe('stalled');
    hold(machine, effects, 1.2, plane.stall.wingDropDelayS + 0.5, 1);
    expect(effects.rollRateOffsetRadS).toBeLessThan(0);
  });

  it('zapis i przywrócenie stanu: dalszy przebieg identyczny', () => {
    const { machine, effects } = machineAt();
    const saved = createStallState();
    hold(machine, effects, 1.2, plane.stall.wingDropDelayS, -1);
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

  it('procedura "oddać drążek": wyjście z przeciągnięcia trwa 0,3–0,8 s, potem pełne lotki i licznik zwału od zera', () => {
    const { machine, effects } = machineAt();
    hold(machine, effects, 1.3, plane.stall.wingDropDelayS + 1);
    expect(effects.rollRateOffsetRadS).toBeGreaterThan(0);
    let ticks = 0;
    while (effects.phase === 'stalled') {
      machine.update(0.7, 1, plane, FIXED_DT_S, effects);
      ticks++;
    }
    expect(ticks * FIXED_DT_S).toBeGreaterThan(0.3);
    expect(ticks * FIXED_DT_S).toBeLessThan(0.8);
    expect(effects.rollRateOffsetRadS).toBe(0);
    hold(machine, effects, 0.7, 4);
    expect(effects.phase).toBe('normal');
    expect(effects.depth).toBe(0); // zanik dochodzi do zera, nie wisi w nieskończoność
    expect(effects.aileronFactor).toBe(1);

    hold(machine, effects, 1.3, plane.stall.wingDropDelayS);
    expect(effects.rollRateOffsetRadS).toBe(0);
  });

  it('przeciągnięcie na ujemnym Cl (pchanie): pełne skutki symetrycznie (|clRatio|)', () => {
    const { machine, effects } = machineAt();
    const pulled = machineAt();
    hold(machine, effects, -1.1, 0.5);
    hold(pulled.machine, pulled.effects, 1.1, 0.5);
    expect(effects.phase).toBe('stalled');
    expect(effects).toEqual(pulled.effects);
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
    hold(machine, effects, Infinity, 0.5);
    expect(effects.phase).toBe('stalled');
    for (const value of [effects.depth, effects.buffetIntensity, effects.aileronFactor, effects.rollRateOffsetRadS]) {
      expect(Number.isFinite(value)).toBe(true);
    }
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

describe('przeciągnięcie w pełnym kroku (v3 L4)', () => {
  /** Zakręt na pełnym S od `iasKmh`; zwraca, czy samolot się przeciągnął, zanim zwolnił do `untilKmh`. */
  function stallsAbove(iasKmh: number, untilKmh: number): boolean {
    const sim = createSimPlane();
    sim.state.position.set(0, 1000, 0);
    sim.state.velocity.set(0, 0, iasKmh / MS_TO_KMH / 0.953);
    sim.state.iasMs = iasKmh / MS_TO_KMH;
    sim.state.throttle = 0.5;
    sim.state.orientation.setFromAxisAngle(new Vector3(0, 0, 1), (75 * Math.PI) / 180);
    const demands = { nDemandG: plane.nMaxG, rollRateRadS: 0, yawRateRadS: 0 };
    for (let i = 0; i < 20 / FIXED_DT_S && sim.state.iasMs * MS_TO_KMH > untilKmh; i++) {
      pilotStep(sim, plane, demands, FIXED_DT_S);
      if (sim.state.stalled) return true;
    }
    return false;
  }

  it('zmęczony pilot, który nie wyciąga już pełnego G, nie przeciąga skrzydła z zapasem nośnej', () => {
    // przy 300 km/h skrzydło daje 6,6 G, a pilot po kilku sekundach najwyżej ok. 5 G
    expect(stallsAbove(450, 290)).toBe(false);
    expect(stallsAbove(240, 150)).toBe(true);
  });
});
