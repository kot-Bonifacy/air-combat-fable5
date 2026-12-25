import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import {
  A6M2_ZERO,
  Instructor,
  SPITFIRE_MK2,
  copyPlaneState,
  createPilotDemands,
  createSimPlane,
  createTerrain,
  surfaceHeightM,
  validatePlaneState,
} from '../index';
import {
  createHiddenPilotState,
  restoreHiddenPilotState,
  saveHiddenPilotState,
  stepPilotedPlane,
  stepWreckPiloted,
  type PilotCommand,
} from './piloted-plane';

// Replay reconciliation (faza-09.md) opiera się na tym, że stepPilotedPlane to czysta
// funkcja (stan + ukryty stan maszyn + input) → stan: ta sama sekwencja inputów z tego
// samego punktu startowego daje BIT-W-BIT ten sam wynik. Każdy ukryty stan globalny
// (losowanie, Date.now, mutowane scratch współdzielone między obiektami) = bug.

const FORWARD_Z = new Vector3(0, 0, 1);
const terrain = createTerrain();

/** Świeży samolot na typowym spawnie (poziomo, 800 m, 120 m/s ku środkowi). */
function freshSim() {
  const sim = createSimPlane();
  const s = sim.state;
  const dir = new Vector3(0, 0, -1);
  s.position.set(8000, 800, 0);
  s.velocity.copy(dir).multiplyScalar(120);
  s.orientation.copy(new Quaternion().setFromUnitVectors(FORWARD_Z, dir));
  s.throttle = 0.8;
  s.iasMs = 120;
  s.life = 'alive';
  return { sim, instructor: new Instructor(), demands: createPilotDemands() };
}

function cmd(over: Partial<PilotCommand> = {}): PilotCommand {
  return { throttle: 0.9, pitchUp: 0, rollRight: 0, yawRight: 0, wep: false, flaps: 0, gear: false, aimX: 0, aimY: 0, aimZ: 1, ...over };
}

function run(commands: readonly PilotCommand[]) {
  const { sim, instructor, demands } = freshSim();
  for (const c of commands) {
    stepPilotedPlane(sim, instructor, SPITFIRE_MK2, demands, c, terrain, 1 / 60, 'test');
  }
  return sim.state;
}

describe('WEP (fizyka v2 R2): bramkowanie dopalacza w stepPilotedPlane', () => {
  function wepAfter(plane: typeof SPITFIRE_MK2, throttle: number, wep: boolean): boolean {
    const { sim, instructor, demands } = freshSim();
    stepPilotedPlane(sim, instructor, plane, demands, cmd({ throttle, wep }), terrain, 1 / 60, 'test');
    return sim.state.wepActive;
  }

  it('wep=true przy pełnym gazie i samolocie z WEP (Spitfire) → state.wepActive', () => {
    expect(wepAfter(SPITFIRE_MK2, 1, true)).toBe(true);
  });

  it('wep=false → nieaktywny nawet przy pełnym gazie', () => {
    expect(wepAfter(SPITFIRE_MK2, 1, false)).toBe(false);
  });

  it('gaz poniżej progu WEP_MIN_THROTTLE → nieaktywny mimo wep=true', () => {
    expect(wepAfter(SPITFIRE_MK2, 0.9, true)).toBe(false);
  });

  it('samolot bez WEP (A6M2 Zero, wepBoostFrac=0) → nieaktywny mimo wep=true i pełnego gazu', () => {
    expect(wepAfter(A6M2_ZERO, 1, true)).toBe(false);
  });

  it('komenda null (bez pilota) → dopalacz wyłączony', () => {
    const { sim, instructor, demands } = freshSim();
    // najpierw włącz WEP, potem null musi go zdjąć
    stepPilotedPlane(sim, instructor, SPITFIRE_MK2, demands, cmd({ throttle: 1, wep: true }), terrain, 1 / 60, 'test');
    expect(sim.state.wepActive).toBe(true);
    stepPilotedPlane(sim, instructor, SPITFIRE_MK2, demands, null, terrain, 1 / 60, 'test');
    expect(sim.state.wepActive).toBe(false);
  });
});

describe('stepPilotedPlane — determinizm i replay', () => {
  it('ta sama sekwencja inputów z tego samego startu → identyczny stan (bit-w-bit)', () => {
    const commands = Array.from({ length: 120 }, (_, i) =>
      cmd({ pitchUp: 0, rollRight: Math.sin(i / 10) * 0.6, aimZ: 1, aimY: Math.sin(i / 20) * 0.3 }),
    );
    const a = run(commands);
    const b = run(commands);
    expect(a.position.toArray()).toEqual(b.position.toArray());
    expect(a.velocity.toArray()).toEqual(b.velocity.toArray());
    expect(a.orientation.toArray()).toEqual(b.orientation.toArray());
  });

  it('komenda null trzyma lot prosto bez NaN przez długą symulację', () => {
    const { sim, instructor, demands } = freshSim();
    for (let i = 0; i < 600; i++) {
      stepPilotedPlane(sim, instructor, SPITFIRE_MK2, demands, null, terrain, 1 / 60, 'null');
    }
    validatePlaneState(sim.state, 'null long');
    // lot prosto: nos zostaje mniej więcej poziomy (neutralne żądania, brak skrętu)
    const nose = new Vector3(0, 0, 1).applyQuaternion(sim.state.orientation);
    expect(Math.abs(nose.y)).toBeLessThan(0.15);
  });

  it('replay od stanu pośredniego = kontynuacja ciągłej symulacji', () => {
    // własność reconciliation: stan(M) → replay(N kolejnych inputów) = stan(M+N) ciągłe.
    // Tu replay startuje z PEŁNEGO sim (widoczny + ukryty stan), więc równość jest dokładna.
    const all = Array.from({ length: 100 }, (_, i) => cmd({ rollRight: Math.cos(i / 7) * 0.5 }));
    const continuous = run(all);

    const head = all.slice(0, 60);
    const tail = all.slice(60);
    const { sim, instructor, demands } = freshSim();
    for (const c of head) stepPilotedPlane(sim, instructor, SPITFIRE_MK2, demands, c, terrain, 1 / 60, 't');
    for (const c of tail) stepPilotedPlane(sim, instructor, SPITFIRE_MK2, demands, c, terrain, 1 / 60, 't');

    expect(sim.state.position.toArray()).toEqual(continuous.position.toArray());
    expect(sim.state.orientation.toArray()).toEqual(continuous.orientation.toArray());
  });
});

describe('HiddenPilotState (v3 L1): stan spoza snapshotu do cofnięcia przed replayem', () => {
  /** Wejście w przeciągnięcie i zmęczenie pilota, potem mysz (filtry instruktora) i pchanie (gaźnik, redout). */
  function commandAt(t: number): PilotCommand {
    if (t >= 130 && t < 230) return cmd({ throttle: 1, wep: true, pitchUp: -1 });
    if (t < 70) return cmd({ throttle: 1, wep: true, pitchUp: 1 });
    if (t < 110) return cmd({ throttle: 1, wep: true, aimX: 0.5, aimY: 0.3, aimZ: -0.8 });
    return cmd({ throttle: 1, wep: true, pitchUp: 1, rollRight: 0.3 });
  }

  // punkt zapisu: w trakcie przeciągnięcia przed zwałem, w locie na myszy, tuż po powrocie do klawiatury,
  // przy pustym gaźniku
  it.each([40, 100, 115, 215])('przywrócony w ticku %d daje bitowo ten sam dalszy lot', (saveAt) => {
    const a = freshSim();
    a.sim.state.velocity.multiplyScalar(0.55); // wolno, żeby pełne S przeciągało
    const b = freshSim();
    const saved = createHiddenPilotState();
    const step = (p: ReturnType<typeof freshSim>, t: number): void => {
      stepPilotedPlane(p.sim, p.instructor, SPITFIRE_MK2, p.demands, commandAt(t), terrain, 1 / 60, 'test');
    };
    // b ma za sobą inny lot, więc jego ukryty stan jest „brudny”
    for (let t = 0; t < 90; t++) step(b, 0);
    let stalled = false;
    for (let t = 0; t < saveAt; t++) {
      step(a, t);
      stalled ||= a.sim.state.stalled;
    }
    expect(stalled).toBe(true);
    saveHiddenPilotState(a.sim, a.instructor, saved);
    copyPlaneState(a.sim.state, b.sim.state); // część znana ze snapshotu
    // poza snapshotem: muszą wrócić z ukrytego stanu
    b.sim.state.engineHeatFrac = 0;
    b.sim.state.fuelFeedFrac = 1;
    b.sim.state.pullResponseG = 0;
    b.sim.state.rollResponseRadS = 0;
    restoreHiddenPilotState(b.sim, b.instructor, saved);
    for (let t = saveAt; t < saveAt + 120; t++) {
      step(a, t);
      step(b, t);
    }
    expect(b.sim.state).toEqual(a.sim.state);
    expect(b.sim.gLoadEffects).toEqual(a.sim.gLoadEffects);
    expect(b.sim.stallEffects).toEqual(a.sim.stallEffects);
  });
});

// stepWreckPiloted (faza 16): wspólna ścieżka spadającego wraku dla serwera i predykcji
// klienta. Wrak: silnik martwy (throttle=0), brak instruktora/myszy — gracz steruje wprost
// wychyleniami (command niezerowe), bot leci neutralnie (command=null). Niezmiennik
// reconciliation: determinizm jak w stepPilotedPlane.
describe('stepWreckPiloted — spadający wrak', () => {
  function runWreck(commands: readonly (PilotCommand | null)[]) {
    const { sim, demands } = freshSim();
    sim.state.life = 'dying';
    sim.state.lifeTimerS = 0;
    for (const c of commands) {
      stepWreckPiloted(sim, SPITFIRE_MK2, demands, c, terrain, 1 / 60, 'test-wrak');
    }
    return sim.state;
  }

  it('ta sama sekwencja wychyleń → identyczny stan (determinizm replay)', () => {
    const commands = Array.from({ length: 90 }, (_, i) => cmd({ rollRight: Math.sin(i / 9) * 0.7, pitchUp: 0.4 }));
    const a = runWreck(commands);
    const b = runWreck(commands);
    expect(a.position.toArray()).toEqual(b.position.toArray());
    expect(a.orientation.toArray()).toEqual(b.orientation.toArray());
  });

  it('wymusza throttle 0 (silnik martwy) i opada przy neutralnym wraku bota (command=null)', () => {
    const start = freshSim().sim.state.position.y;
    const s = runWreck(Array.from({ length: 120 }, () => null));
    expect(s.throttle).toBe(0);
    expect(s.position.y).toBeLessThan(start); // wrak opadł
    validatePlaneState(s, 'wrak null');
  });

  it('gracz steruje wrakiem (lotki działają): przechył różny od neutralnego opadu', () => {
    const rolled = runWreck(Array.from({ length: 50 }, () => cmd({ rollRight: 1 })));
    const neutral = runWreck(Array.from({ length: 50 }, () => null));
    // pełne lotki w wraku dają inny przechył niż czysty opad bez sterowania
    expect(rolled.orientation.angleTo(neutral.orientation)).toBeGreaterThan(0.2);
  });

  it('po dotknięciu ziemi zwraca wreckImpact i przechodzi w „dead"', () => {
    const { sim, demands } = freshSim();
    const surf = surfaceHeightM(terrain, sim.state.position.x, sim.state.position.z);
    sim.state.position.y = surf + 40; // nisko nad ziemią → wrak szybko uderzy
    sim.state.life = 'dying';
    sim.state.lifeTimerS = 0;
    let impact = -1;
    for (let i = 0; i < 600 && impact < 0; i++) {
      if (stepWreckPiloted(sim, SPITFIRE_MK2, demands, null, terrain, 1 / 60, 't') === 'wreckImpact') impact = i;
    }
    expect(impact).toBeGreaterThanOrEqual(0);
    expect(sim.state.life).toBe('dead');
  });
});
