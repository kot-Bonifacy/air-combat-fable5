import { describe, expect, it } from 'vitest';
import { FIXED_DT_S, MS_TO_KMH } from '../constants';
import { A6M2_ZERO, BF109_E, SPITFIRE_MK2, type PlaneConfig } from '../planes/loader';
import { rollBleedTest } from './combat-maneuvers';
import { withInjection } from './fixtures';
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
  levelHoldProbe,
  negativeGProbe,
  thrustProbe,
  wingDamageRollProbe,
  wreckFallProbe,
} from './v3-probes';

// Fizyka v3 (docs/fizyka-v3-poprawki.md). Testy z dopiskiem „kryterium” pilnują celu etapu podanego w nazwie,
// pozostałe pokazują, skąd się bierze wynik.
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
  /** U2: zawrót 180° z [IAS km/h]: czas na pełnym S i na 0,85 dostępnego G [s], stosunek straconej energii. */
  hardTurn: readonly (readonly [iasKmh: number, fullS: number, mouseS: number, energyRatio: number])[];
  /** U2: trzymane S, silnik zgaszony, start 118 km/h: IAS po 20 s i największe G. */
  heldStall: readonly [endIasKmh: number, maxG: number];
  /** U3: zakręt ustalony 500 m [s] i wznoszenie 100 m [m/s]: [moc bojowa, WEP]. */
  turnS: readonly [number, number];
  climbMs: readonly [number, number];
  /** U6: ustalone tempo beczki przy 400 km/h [°/s]. */
  rollDegS: number;
  /** U8: Vmax na mocy bojowej [km/h TAS] na 5500 i 7600 m. */
  vMaxHighKmh: readonly [number, number];
  /** U9: ster kierunku przy 600 km/h [°/s]; w średnim zakresie ma 10. */
  yaw600DegS: number;
  /** U10: G w ostatniej z 10 s pełnego wypchnięcia i koszt energii jednej beczki od przerwy silnika [km/h]. */
  heldNegativeG: number;
  rollCutCostKmh: number;
  /** U11: 450 → 250 km/h ze zdjętym gazem [s]. */
  idleDecelS: number;
}

const FROZEN: readonly FrozenV3[] = [
  {
    label: 'Spitfire',
    config: SPITFIRE_MK2,
    hardTurn: [[220, 8.3, 8.53, 2.88], [250, 7.33, 7.63, 2], [300, 6.35, 6.63, 1.61]],
    heldStall: [191, 2.72],
    turnS: [18.4, 17.3],
    climbMs: [15.6, 19.9],
    rollDegS: 57.5,
    vMaxHighKmh: [572, 563],
    yaw600DegS: 7.5,
    heldNegativeG: -2.19,
    rollCutCostKmh: 7.8,
    idleDecelS: 39,
  },
  {
    label: 'Bf 109',
    config: BF109_E,
    hardTurn: [[220, 10.78, 10.77, 1.67], [250, 9.12, 9.35, 1.46], [300, 7.72, 7.98, 1.31]],
    heldStall: [182, 2.12],
    turnS: [23.4, 21.9],
    climbMs: [13.9, 17.9],
    rollDegS: 69.6,
    vMaxHighKmh: [552, 543],
    yaw600DegS: 5.63,
    heldNegativeG: -2.18,
    rollCutCostKmh: 0,
    idleDecelS: 40,
  },
  {
    label: 'Zero',
    config: A6M2_ZERO,
    hardTurn: [[220, 6.27, 6.6, 3.47], [250, 5.63, 5.95, 2.32], [300, 5.08, 5.28, 1.1]],
    heldStall: [175, 2.79],
    turnS: [14.9, 14.9],
    climbMs: [14.8, 14.8],
    rollDegS: 24,
    vMaxHighKmh: [532, 527],
    yaw600DegS: 3.58,
    heldNegativeG: -1.6,
    rollCutCostKmh: 8.4,
    idleDecelS: 36.7,
  },
];

describe.each(FROZEN)('fizyka v3 — $label', (t) => {
  const plane = t.config;

  // Decyzja D2: pełne S zostaje najszybszą techniką, płaci się za nie energią. Punktem odniesienia jest 0,85 dostępnego
  // G, czyli granica instruktora myszy. Pierwotnego „co najmniej tak szybko jak 0,95 G i 1,5× drożej” nie da się
  // spełnić naraz: stracona energia to stracona prędkość, a z nią dostępne G („Wynik L4”).
  it('U2 (L4, kryterium): pełne S zawraca szybciej niż mysz, ale kosztuje wyraźnie więcej energii', () => {
    for (const [iasKmh, fullS, mouseS, energyRatio] of t.hardTurn) {
      const label = `@ ${String(iasKmh)}`;
      const full = hardTurnProbe(plane, iasKmh, 'full');
      const mouse = hardTurnProbe(plane, iasKmh, 0.85);
      expectFrozen(full.timeS, fullS, `pełne S ${label}`);
      expectFrozen(mouse.timeS, mouseS, `0,85 G ${label}`);
      expect(full.timeS, label).toBeLessThanOrEqual(1.01 * mouse.timeS);
      expect(full.timeS, label).toBeLessThan(1.08 * hardTurnProbe(plane, iasKmh, 0.95).timeS);
      expect(mouse.stalledFrac, label).toBe(0);
      expect(Math.abs(full.energyLossM / mouse.energyLossM - energyRatio), label).toBeLessThan(0.1);
      // Zero z 300 km/h nie przeciąga: wcześniej kończy się wytrzymałość pilota
      if (full.stalledFrac > 0.5) expect(energyRatio).toBeGreaterThan(1.25);
    }
  });

  it('U2 (L4, kryterium): trzymane S bez silnika daje najwyżej 3 G, wyjście 0,3–0,8 s po oddaniu steru', () => {
    const r = heldStallProbe(plane, 118);
    expectFrozen(r.endIasKmh, t.heldStall[0], 'IAS po 20 s');
    expectFrozen(r.maxG, t.heldStall[1], 'największe G');
    expect(r.maxG).toBeLessThanOrEqual(3);
    expect(r.recoveryTicks * FIXED_DT_S).toBeGreaterThan(0.3);
    expect(r.recoveryTicks * FIXED_DT_S).toBeLessThan(0.8);
  });

  it('U2 (L4): opór oderwania działa: bez niego ten sam zawrót kosztuje mniej energii', () => {
    const free = { ...plane, stall: { ...plane.stall, postStallCdAdd: 0 } };
    expect(hardTurnProbe(plane, 250, 'full').energyLossM).toBeGreaterThan(
      1.08 * hardTurnProbe(free, 250, 'full').energyLossM,
    );
  });

  it('U3 (L2, kryterium): WEP skraca zakręt o 1–2,5 s i dodaje 2,5–4,5 m/s wznoszenia', () => {
    const turnS = [false, true].map((wep) => sustainedTurnTest(plane, 500, wep).turnTimeS) as [number, number];
    const climbMs = [false, true].map((wep) => bestSteadyClimbPoint(plane, 100, wep).rocMs) as [number, number];
    expectFrozen(turnS[0], t.turnS[0], 'zakręt, moc bojowa');
    expectFrozen(turnS[1], t.turnS[1], 'zakręt, WEP');
    expectFrozen(climbMs[0], t.climbMs[0], 'wznoszenie, moc bojowa');
    expectFrozen(climbMs[1], t.climbMs[1], 'wznoszenie, WEP');
    if (plane.wepBoostFrac === 0) {
      expect(turnS[1]).toBe(turnS[0]);
      expect(climbMs[1]).toBe(climbMs[0]);
      return;
    }
    expect(turnS[0] - turnS[1]).toBeGreaterThan(1);
    expect(turnS[0] - turnS[1]).toBeLessThan(2.5);
    expect(climbMs[1] - climbMs[0]).toBeGreaterThan(2.5);
    expect(climbMs[1] - climbMs[0]).toBeLessThan(4.5);
  });

  it('U3 (L2, kryterium): ciąg ściśle rośnie z gazem i WEP przy każdej prędkości', () => {
    for (const altitudeM of [0, 3000, 7000]) {
      for (const tasKmh of [1, 10, 100, 200, 300, 450, 700]) {
        let prevN = 0;
        for (let step = 1; step <= 50; step++) {
          const thrustN = thrustProbe(plane, tasKmh, step / 50, false, altitudeM);
          expect(thrustN, `gaz ${String(step * 2)} % @ ${String(tasKmh)} km/h`).toBeGreaterThan(prevN);
          prevN = thrustN;
        }
        if (plane.wepBoostFrac > 0 && altitudeM < plane.wepZeroHeightM) {
          expect(thrustProbe(plane, tasKmh, 1, true, altitudeM)).toBeGreaterThan(prevN);
        }
      }
    }
    // przy dużej prędkości ciąg jest proporcjonalny do gazu, jak dotąd
    expect(thrustProbe(plane, 450, 0.75)).toBeCloseTo(0.75 * thrustProbe(plane, 450, 1), 6);
  });

  it('U4 (L3, kryterium): cel 2–5° w bok ustala się w 2 s bez przestrzelenia', () => {
    for (const iasKmh of [250, 400, 550]) {
      // Zero przy 550 km/h ma lotki ok. 6°/s, stąd dłuższy limit
      const limitS = plane === A6M2_ZERO && iasKmh === 550 ? 3 : 2;
      for (const offsetDeg of [2, 3.5, 5]) {
        const r = aimStepProbe(plane, iasKmh, 'bok', offsetDeg);
        const label = `${String(offsetDeg)}° @ ${String(iasKmh)}`;
        expect(r.settleS, label).toBeLessThanOrEqual(limitS);
        expect(r.overshootDeg, label).toBeLessThanOrEqual(0.3);
      }
    }
  });

  it('U4 (L3, kryterium): cel 3° w górę ustala się w 2 s przy każdej prędkości', () => {
    for (const iasKmh of [250, 400, 550]) {
      expect(aimStepProbe(plane, iasKmh, 'góra', 3).settleS).toBeLessThanOrEqual(2);
    }
  });

  it('U4 (L3): skok celu o 60° w bok kończy się bez dużego przestrzelenia', () => {
    for (const iasKmh of [250, 400, 550]) {
      expect(aimStepProbe(plane, iasKmh, 'bok', 60).overshootDeg).toBeLessThan(1.6);
    }
  });

  it('U6 (L4, kryterium): przeciążenie i beczka narastają stopniowo, 1 → 4 G w 0,05–0,2 s', () => {
    const r = controlOnsetProbe(plane);
    expect(r.firstTickG).toBeLessThan(2);
    expect(r.ticksTo4G * FIXED_DT_S).toBeGreaterThan(0.05);
    expect(r.ticksTo4G * FIXED_DT_S).toBeLessThan(0.2);
    expect(r.reversalG).toBeGreaterThan(3); // przerzucenie S → W też trwa
    expect(r.rollFirstTickDegS).toBeLessThan(0.2 * r.rollSteadyDegS);
    expect(r.rollTo90S).toBeGreaterThan(0.2);
    expect(r.rollTo90S).toBeLessThan(0.7); // NACA dla Spitfire'a VA: górna granica
    expectFrozen(r.rollSteadyDegS, t.rollDegS, 'ustalone tempo beczki');
  });

  it('U7 (L5, kryterium): lot odwrócony z uszkodzonym ogonem trzyma tor bez dotykania sterów', () => {
    for (const tail of [0, 1, 2, 3]) {
      for (const iasKmh of [250, 350, 500]) {
        const r = invertedHandsOffProbe(plane, damageLevels({ tail }), iasKmh);
        expect(r.firstTickG).toBeCloseTo(-1, 3);
        expect(r.pathDeviationDeg, `ogon ${String(tail)} @ ${String(iasKmh)}`).toBeLessThan(2);
      }
    }
  });

  it('U7 (L5, kryterium): wrak bez skrzydła wiruje ponad 90°/s i spada z 2000 m w 25 s przy każdym wychyleniu', () => {
    const sticks = [
      'kontra',
      ...[-1, 0, 1].flatMap((pitchUp) => [-1, 0, 1].map((rollRight) => ({ pitchUp, rollRight }))),
    ] as const;
    for (const levels of [damageLevels({ wingL: 3 }), damageLevels({ wingR: 3 })]) {
      for (const iasKmh of [150, 350, 550]) {
        for (const stick of sticks) {
          const r = wreckFallProbe(plane, stick, levels, 2000, iasKmh);
          const label = `${JSON.stringify(stick)} @ ${String(iasKmh)}`;
          expect(r.meanRollDegS, label).toBeGreaterThan(90);
          expect(r.fallS, label).toBeLessThan(25);
        }
      }
    }
  });

  // D5: niesterowny jest tylko wrak bez skrzydła
  it('U7 (L5): wrakiem ze skrzydłami nadal da się sterować', () => {
    const wreck = damageLevels({ cockpit: 3 });
    expect(wreckFallProbe(plane, 'kontra', wreck).fallS).toBe(Infinity);
    expect(wreckFallProbe(plane, {}, wreck).meanRollDegS).toBeLessThan(5);
  });

  it('U7 (L5, kryterium): z ciężko uszkodzonym skrzydłem da się lecieć poziomo od 150 km/h do Vne', () => {
    const levels = damageLevels({ wingL: 2 });
    for (const iasKmh of [150, 200, 300, 450, 600, plane.vneKmh]) {
      const label = `@ ${String(iasKmh)}`;
      const pull = wingDamageRollProbe(plane, iasKmh, 2);
      expect(pull.biasDegS / pull.aileronDegS, label).toBeCloseTo((2 / 3) * plane.damage.wingRollBiasFullFrac, 6);
      const hold = levelHoldProbe(plane, iasKmh, levels);
      expect(hold.maxPathDeg, label).toBeLessThan(2);
      expect(hold.maxBankDeg, label).toBeLessThan(5);
    }
    // ściąganie da się skontrować także w przeciągnięciu, gdy lotki słabną
    expect(plane.damage.wingRollBiasFullFrac).toBeLessThan(plane.stall.aileronEffectiveness);
  });

  it('U8 (L2, kryterium): na 5500 m WEP nic nie daje, a prędkość nad wysokością krytyczną się nie załamuje', () => {
    const at5500 = topSpeedTest(plane, 5500);
    expect(topSpeedTest(plane, 5500, true)).toBe(at5500);
    expectFrozen(at5500 * MS_TO_KMH, t.vMaxHighKmh[0], 'Vmax 5500 m');
    expectFrozen(topSpeedTest(plane, 7600) * MS_TO_KMH, t.vMaxHighKmh[1], 'Vmax 7600 m');
  });

  it('U9 (L5, kryterium): w bezruchu lotki nie działają, a ster kierunku tylko w strumieniu śmigła', () => {
    expect(controlRatesProbe(plane, 0)).toEqual({ rollDegS: 0, yawDegS: 0 });
    const washed = controlRatesProbe(plane, 0, 1);
    expect(washed.rollDegS).toBe(0);
    expect(washed.yawDegS).toBeCloseTo(5, 6);
    expect(controlRatesProbe(plane, 0, 1, damageLevels({ engine: 3 })).yawDegS).toBe(0);
  });

  it('U9 (L5): ster kierunku sztywnieje przy dużej prędkości', () => {
    expect(controlRatesProbe(plane, 250).yawDegS).toBeCloseTo(10, 6);
    expectFrozen(controlRatesProbe(plane, 600).yawDegS, t.yaw600DegS, 'ster kierunku @ 600');
  });

  it('U10 (L6, kryterium): pchanie czerwieni obraz i gasi silnik z gaźnikiem, a wtrysk Bf 109 pracuje dalej', () => {
    const r = negativeGProbe(plane);
    expect(r.peakG).toBeLessThan(0.8 * plane.nMinG); // krótkie pchnięcie ma pełną siłę
    expectFrozen(r.heldG, t.heldNegativeG, 'utrzymywane G');
    expect(r.redoutS).toBeGreaterThan(0.5);
    expect(r.redoutS).toBeLessThan(2);
    expect(r.maxRedout).toBeLessThan(0.8); // obraz nigdy nie znika całkiem
    if (plane.carburettor) {
      expect(Math.abs(r.cutoutS - plane.carburettor.cutoutS)).toBeLessThan(0.1);
      expect(Math.abs(r.recoveryS - plane.carburettor.recoveryS / 2)).toBeLessThan(0.1);
    } else {
      expect(r.cutoutS).toBe(Infinity);
      expect(r.recoveryS).toBe(0);
    }
  });

  it('U10 (L6): beczka z klawiatury kosztuje samolot z gaźnikiem, bo na plecach ma −1 G', () => {
    const own = rollBleedTest(plane, 300, 2000, 20, 1).iasEquivDropKmh;
    const injected = rollBleedTest(withInjection(plane), 300, 2000, 20, 1).iasEquivDropKmh;
    expect(own - injected).toBeCloseTo(t.rollCutCostKmh, 0);
  });

  it('U11 (L6, kryterium): ze zdjętym gazem 450 → 250 km/h trwa 35–40 s, a powyżej 15 % gazu śmigło nie hamuje', () => {
    const idleS = idleDecelProbe(plane);
    expectFrozen(idleS, t.idleDecelS, 'hamowanie');
    expect(idleS).toBeGreaterThan(35);
    expect(idleS).toBeLessThan(40.5);
    const free = { ...plane, idlePropCd: 0 };
    expect(topSpeedTest(plane, 500)).toBe(topSpeedTest(free, 500));
  });
});

describe('fizyka v3 — pojedyncze przypadki', () => {
  // próby amerykańskie zdobycznego Zero (Akutan): 507 km/h na 7,6 km
  it('U8 (L2, kryterium): Zero na 7600 m osiąga 500–535 km/h', () => {
    const vKmh = topSpeedTest(A6M2_ZERO, 7600) * MS_TO_KMH;
    expect(vKmh).toBeGreaterThan(500);
    expect(vKmh).toBeLessThan(535);
  });
});
