import { describe, expect, it } from 'vitest';
import { NO_DAMAGE_MODIFIERS, computeDamageModifiers } from '../combat/damage-model';
import { FIXED_DT_S, MS_TO_KMH } from '../constants';
import { createPilotDemands } from '../instructor/instructor';
import { createSimPlane, pilotStep } from '../physics/pilot-step';
import { A6M2_ZERO, BF109_E, SPITFIRE_MK2, type PlaneConfig } from '../planes/loader';
import { bestSteadyClimbPoint, sustainedTurnTest, topSpeedTest } from './maneuvers';
import {
  aimStepProbe,
  controlOnsetProbe,
  controlRatesProbe,
  damageLevels,
  hardTurnProbe,
  heldStallProbe,
  idleDecelProbe,
  invertedHandsOffProbe,
  negativeGProbe,
  thrustProbe,
  wingDamageRollProbe,
  wingOffWreckProbe,
} from './v3-probes';

// Stan SPRZED poprawek fizyki v3 (etap L0, docs/fizyka-v3-poprawki.md). Te testy utrwalają BŁĘDY,
// nie cele: etap podany w nazwie ma je świadomie przestawić na swoje kryterium z §6 dokumentu.
// U1 pilnuje client/net/reconcile-probe.test.ts, U5 server/ace-duels-*.test.ts.

/** Pasmo ±3 % wokół zamrożonej wartości (symulacja jest deterministyczna). */
function expectFrozen(actual: number, frozen: number, label: string): void {
  expect(Math.abs(actual - frozen), `${label}: ${String(actual)} zamiast ${String(frozen)}`).toBeLessThan(
    Math.abs(frozen) * 0.03,
  );
}

interface FrozenV3 {
  label: string;
  config: PlaneConfig;
  /** U2: zawrót 180° z [IAS km/h]: czas na pełnym S i na 0,95 dostępnego G [s]. */
  hardTurn: readonly (readonly [iasKmh: number, fullS: number, properS: number])[];
  /** U2: trzymane S, silnik zgaszony, start 118 km/h: IAS po 20 s i największe G. */
  heldStall: readonly [endIasKmh: number, maxG: number];
  /** U3: zakręt ustalony 500 m [s] i wznoszenie 100 m [m/s]: [moc bojowa, WEP]. */
  turnS: readonly [number, number];
  climbMs: readonly [number, number];
  /** U4: największe przestrzelenie przy celu 2° w bok, 400 km/h [°]. */
  overshoot2Deg: number;
  /** U4: czas ustalenia na celu 3° w górę, 550 km/h [s]. */
  aimUp550S: number;
  /** U6: G w pierwszym ticku S, G w pierwszym ticku po przerzuceniu na W, tempo beczki [°/s]. */
  onset: readonly [firstG: number, reversalG: number, rollDegS: number];
  /** U8: Vmax [km/h TAS] na 5500 m: [moc bojowa, WEP]; na 7600 m moc bojowa. */
  vMax5500Kmh: readonly [number, number];
  vMax7600Kmh: number;
  /** U9: lotki przy zerowej prędkości [°/s]. */
  rollAtZeroDegS: number;
  /** U10: średnie G przez 10 s pełnego wypchnięcia. */
  negativeMeanG: number;
  /** U11: 450 → 250 km/h ze zdjętym gazem [s]. */
  idleDecelS: number;
}

const FROZEN: readonly FrozenV3[] = [
  {
    label: 'Spitfire',
    config: SPITFIRE_MK2,
    hardTurn: [[220, 7.82, 7.95], [250, 7.42, 7.07], [300, 6.42, 6.1]],
    heldStall: [258, 4.76],
    turnS: [18.4, 18.4],
    climbMs: [15.6, 16.7],
    overshoot2Deg: 1.9,
    aimUp550S: 4.83,
    onset: [8, -4, 57.5],
    vMax5500Kmh: [566, 612],
    vMax7600Kmh: 458,
    rollAtZeroDegS: 32,
    negativeMeanG: -3.64,
    idleDecelS: 54.8,
  },
  {
    label: 'Bf 109',
    config: BF109_E,
    hardTurn: [[220, 9.57, 10.38], [250, 8.97, 8.95], [300, 7.87, 7.57]],
    heldStall: [226, 3.23],
    turnS: [23.3, 23.4],
    climbMs: [13.9, 15.7],
    overshoot2Deg: 1.99,
    aimUp550S: 4.55,
    onset: [8, -4, 69.6],
    vMax5500Kmh: [515, 559],
    vMax7600Kmh: 433,
    rollAtZeroDegS: 38,
    negativeMeanG: -3.33,
    idleDecelS: 56.2,
  },
  {
    label: 'Zero',
    config: A6M2_ZERO,
    hardTurn: [[220, 6.42, 6.03], [250, 5.48, 5.42], [300, 4.75, 4.85]],
    heldStall: [225, 4.87],
    turnS: [14.9, 14.9],
    climbMs: [14.8, 14.8],
    overshoot2Deg: 1.34,
    aimUp550S: 4.92,
    onset: [7, -3.5, 24],
    vMax5500Kmh: [479, 479],
    vMax7600Kmh: 429,
    rollAtZeroDegS: 50,
    negativeMeanG: -2.31,
    idleDecelS: 49.8,
  },
];

describe.each(FROZEN)('stan sprzed fizyki v3 — $label', (t) => {
  const plane = t.config;

  // Przed L1 ziarno zwału sondy zawsze pogłębiało przechył, więc pełne S wygrywało o 1–2 s. Teraz przy
  // wejściu ze ślizgiem opada skrzydło zewnętrzne. Przeciągnięcie nadal nie kosztuje nośnej.
  it('U2 (L4): zawrót na pełnym S prawie dorównuje ciągnięciu na granicy, choć samolot jest przeciągnięty', () => {
    for (const [iasKmh, fullS, properS] of t.hardTurn) {
      const full = hardTurnProbe(plane, iasKmh, 'full');
      const proper = hardTurnProbe(plane, iasKmh, 0.95);
      expectFrozen(full.timeS, fullS, `pełne S @ ${String(iasKmh)}`);
      expectFrozen(proper.timeS, properS, `0,95 G @ ${String(iasKmh)}`);
      expect(full.timeS).toBeLessThan(1.08 * proper.timeS);
      expect(full.stalledFrac).toBeGreaterThan(0.5);
      expect(proper.stalledFrac).toBe(0);
      // koszt energii: cel L4 to co najmniej 1,5×
      expect(full.energyLossM / proper.energyLossM).toBeLessThan(1.6);
    }
  });

  it('U2 (L4): przeciągnięty samolot bez silnika rozpędza się i ciągnie kilka G; wyjście w 1 ticku', () => {
    const r = heldStallProbe(plane, 118);
    expectFrozen(r.endIasKmh, t.heldStall[0], 'IAS po 20 s');
    expectFrozen(r.maxG, t.heldStall[1], 'największe G');
    expect(r.recoveryTicks).toBe(1);
  });

  it('U2 (L4): opór oderwania dragStallK nie zmienia lotu', () => {
    const reference = hardTurnProbe(plane, 250, 'full');
    for (const dragStallK of [0, 5]) {
      expect(hardTurnProbe({ ...plane, dragStallK }, 250, 'full')).toEqual(reference);
    }
  });

  it('U3 (L2): WEP nie skraca zakrętu i prawie nie poprawia wznoszenia', () => {
    expectFrozen(sustainedTurnTest(plane, 500).turnTimeS, t.turnS[0], 'zakręt, moc bojowa');
    expectFrozen(sustainedTurnTest(plane, 500, true).turnTimeS, t.turnS[1], 'zakręt, WEP');
    expectFrozen(bestSteadyClimbPoint(plane, 100).rocMs, t.climbMs[0], 'wznoszenie, moc bojowa');
    expectFrozen(bestSteadyClimbPoint(plane, 100, true).rocMs, t.climbMs[1], 'wznoszenie, WEP');
  });

  it('U3 (L2): przy małej prędkości ciąg nie zależy od gazu ani WEP', () => {
    const max = plane.staticThrustN;
    expect(thrustProbe(plane, 10, 0.05)).toBeCloseTo(max, 6);
    expect(thrustProbe(plane, 100, 0.5)).toBeCloseTo(max, 6);
    expect(thrustProbe(plane, 200, 0.75)).toBeCloseTo(max, 6);
    expect(thrustProbe(plane, 200, 1, true)).toBeCloseTo(max, 6);
    // przy dużej prędkości gaz działa normalnie
    expect(thrustProbe(plane, 450, 0.75)).toBeCloseTo(0.75 * thrustProbe(plane, 450, 1), 6);
  });

  it('U4 (L3): cel 2° w bok — kołysanie, brak ustalenia w 10 s przy 400 km/h', () => {
    const r = aimStepProbe(plane, 400, 'bok', 2);
    expect(r.settleS).toBe(Infinity);
    expectFrozen(r.overshootDeg, t.overshoot2Deg, 'przestrzelenie');
    expect(r.maxBankDeg).toBeGreaterThan(20);
  });

  it('U4 (L3): cel 3° w górę — nos dociąga tym wolniej, im szybciej leci samolot', () => {
    const slow = aimStepProbe(plane, 250, 'góra', 3).settleS;
    const fast = aimStepProbe(plane, 550, 'góra', 3).settleS;
    expectFrozen(fast, t.aimUp550S, 'ustalenie @ 550');
    expect(fast).toBeGreaterThan(3 * slow);
  });

  it('U6 (L4): przeciążenie i beczka osiągają pełną wartość w jednym ticku', () => {
    const r = controlOnsetProbe(plane);
    expectFrozen(r.firstTickG, t.onset[0], 'pierwszy tick S');
    expect(r.ticksTo4G).toBe(1);
    expectFrozen(r.reversalG, t.onset[1], 'przerzucenie S → W');
    expectFrozen(r.rollFirstTickDegS, t.onset[2], 'pierwszy tick lotek');
    expect(r.rollReversalDegS).toBeCloseTo(-r.rollFirstTickDegS, 1);
  });

  it('U7 (L5): lot odwrócony z uszkodzonym ogonem ucieka z toru bez dotykania sterów', () => {
    const healthy = invertedHandsOffProbe(plane, null);
    expect(healthy.firstTickG).toBeCloseTo(-1, 3);
    expect(healthy.pathDeviationDeg).toBeLessThan(0.5);
    const damaged = invertedHandsOffProbe(plane, damageLevels({ tail: 3 }));
    expectFrozen(damaged.firstTickG, 0.3, 'G z uszkodzonym ogonem');
    expectFrozen(damaged.pathDeviationDeg, 18.8, 'odchylenie toru');
  });

  it('U7 (L5): wrak bez skrzydła utrzymuje się w powietrzu ponad minutę, a sam wiruje tylko 34°/s', () => {
    const flown = wingOffWreckProbe(plane, true);
    expect(flown.fallS).toBe(Infinity);
    expect(flown.finalSinkMs).toBeLessThan(25);
    expectFrozen(wingOffWreckProbe(plane, false).meanRollDegS, 34.4, 'obrót bez sterowania');
  });

  it('U7 (L5): ściąganie od skrzydła nie zależy od prędkości', () => {
    for (const iasKmh of [200, 450, 600]) {
      expectFrozen(wingDamageRollProbe(plane, iasKmh, 2).biasDegS, 22.9, `ściąganie @ ${String(iasKmh)}`);
    }
  });

  it('U8 (L2): WEP działa na 5500 m, a na 7600 m moc jest już mocno obcięta', () => {
    expectFrozen(topSpeedTest(plane, 5500) * MS_TO_KMH, t.vMax5500Kmh[0], 'Vmax 5500 m');
    expectFrozen(topSpeedTest(plane, 5500, true) * MS_TO_KMH, t.vMax5500Kmh[1], 'Vmax 5500 m, WEP');
    expectFrozen(topSpeedTest(plane, 7600) * MS_TO_KMH, t.vMax7600Kmh, 'Vmax 7600 m');
  });

  it('U9 (L5): stery działają przy zerowej prędkości, a ster kierunku nie sztywnieje', () => {
    const still = controlRatesProbe(plane, 0);
    expectFrozen(still.rollDegS, t.rollAtZeroDegS, 'lotki @ 0');
    for (const iasKmh of [0, 200, 600]) {
      expectFrozen(controlRatesProbe(plane, iasKmh).yawDegS, 10, `ster kierunku @ ${String(iasKmh)}`);
    }
  });

  it('U10 (L6): 10 s pełnego wypchnięcia nie męczy pilota i nie przerywa silnika', () => {
    const r = negativeGProbe(plane);
    expectFrozen(r.meanG, t.negativeMeanG, 'średnie G');
    expect(r.maxBlackout).toBe(0);
    expect(r.minReserve).toBe(1);
    expect(r.minThrustRatio).toBeCloseTo(1, 6);
  });

  it('U11 (L6): ze zdjętym gazem 450 → 250 km/h trwa prawie minutę', () => {
    expectFrozen(idleDecelProbe(plane), t.idleDecelS, 'hamowanie');
  });
});

describe('stan sprzed fizyki v3 — pojedyncze przypadki', () => {
  it('U7 (L5): Zero przy 450 km/h ma mniej lotek niż ściągania od skrzydła', () => {
    const r = wingDamageRollProbe(A6M2_ZERO, 450, 2);
    expect(r.aileronDegS).toBeLessThan(0.6 * r.biasDegS);
  });

  it('U7 (L5): ranny pilot jest oznaczony, ale leci jak zdrowy', () => {
    const levels = damageLevels({ cockpit: 2 });
    const mods = computeDamageModifiers(levels, SPITFIRE_MK2.damage, { ...NO_DAMAGE_MODIFIERS });
    expect(mods.pilotWounded).toBe(true);

    const [healthy, wounded] = [null, levels].map((damage) => {
      const sim = createSimPlane();
      sim.state.position.set(0, 1000, 0);
      sim.state.velocity.set(0, 0, 110);
      sim.state.iasMs = 110;
      sim.damageLevels = damage;
      const demands = { ...createPilotDemands(), nDemandG: 3, rollRateRadS: 0.5 };
      for (let i = 0; i < 120; i++) pilotStep(sim, SPITFIRE_MK2, demands, FIXED_DT_S);
      return sim.state.position;
    });
    expect(wounded).toEqual(healthy);
  });
});
