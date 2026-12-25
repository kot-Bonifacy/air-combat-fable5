import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FIXED_DT_S, GRAVITY_MS2 } from '../constants';
import { createPilotDemands } from '../instructor/instructor';
import { createPlaneState, type PlaneState } from '../physics/state';
import { createSimPlane, pilotStep } from '../physics/pilot-step';
import { A6M2_ZERO, BF109_E, SPITFIRE_MK2, type PlaneConfig } from '../planes/loader';
import { Bot } from './bot';
import { headOnAim } from './defense';
import { BOT_CONFIG, type DifficultyLevel } from './difficulty';

// Obrona asa mierzona TOREM LOTU, nie nazwą stanu (docs/bot-as-v2.md, A1): test pytający tylko o stan `evade`
// przepuścił zryw, który nie skręcał.

const THINK_TICKS = 6; // decyzje 10 Hz, jak na serwerze
const NOSE = new Vector3(0, 0, 1);
const PLANES: readonly (readonly [string, PlaneConfig])[] = [
  ['Spitfire', SPITFIRE_MK2],
  ['Bf 109', BF109_E],
  ['Zero', A6M2_ZERO],
];

function pointAt(s: PlaneState, target: Vector3, speedMs: number): void {
  const dir = new Vector3().subVectors(target, s.position).normalize();
  s.orientation.setFromUnitVectors(NOSE, dir);
  s.velocity.copy(dir).multiplyScalar(speedMs);
}

interface DefenseResult {
  /** Zmiana kierunku lotu od początku próby [°]. */
  turnDeg: number;
  meanG: number;
  /** Kiedy as pierwszy raz ciągnął 3 G [s]; Infinity = wcale. */
  threeGAtS: number;
  /** Strona skrętu: +1 w prawo, −1 w lewo. */
  side: number;
}

/**
 * As leci poziomo, napastnik trzyma stały kąt od jego poziomego kierunku (`bearingDeg`, + w prawo), wzniesienie
 * i odległość, i stale w niego celuje.
 */
function defend(
  plane: PlaneConfig,
  bearingDeg: number,
  options: {
    level?: DifficultyLevel; speedKmh?: number; durationS?: number; rangeM?: number; elevationDeg?: number; seed?: number;
  } = {},
): DefenseResult {
  const { level = 'as', speedKmh = 350, durationS = 5, rangeM = 400, elevationDeg = 0, seed = 7 } = options;
  const sim = createSimPlane();
  const self = sim.state;
  self.position.set(0, 3000, 0);
  self.velocity.set(0, 0, speedKmh / 3.6);
  self.iasMs = speedKmh / 3.6 / 1.16;
  self.throttle = 1;
  const attacker = createPlaneState();
  const bot = new Bot(BOT_CONFIG.tuning, BOT_CONFIG.levels[level], seed);
  bot.reset(self);
  const demands = createPilotDemands();
  const situation = { enemies: [attacker], traffic: [attacker] };
  const elevationRad = (elevationDeg * Math.PI) / 180;
  const yaw = new Quaternion();
  const start = self.velocity.clone().normalize();
  const before = new Vector3();
  let sumG = 0;
  let threeGAtS = Infinity;
  const ticks = Math.round(durationS / FIXED_DT_S);
  for (let t = 0; t < ticks; t++) {
    const course = Math.atan2(self.velocity.x, self.velocity.z);
    yaw.setFromAxisAngle(new Vector3(0, 1, 0), course - (bearingDeg * Math.PI) / 180);
    attacker.position
      .set(0, Math.sin(elevationRad), Math.cos(elevationRad))
      .applyQuaternion(yaw)
      .multiplyScalar(rangeM)
      .add(self.position);
    pointAt(attacker, self.position, 100);
    if (t % THINK_TICKS === 0) {
      const out = bot.update(
        self, plane, attacker, { surfaceHeightM: 0 }, FIXED_DT_S * THINK_TICKS, demands, false, situation,
      );
      self.throttle = out.throttle;
    }
    before.copy(self.velocity);
    pilotStep(sim, plane, demands, FIXED_DT_S);
    // przeciążenie = przyspieszenie bez grawitacji
    const g = before.subVectors(self.velocity, before).divideScalar(FIXED_DT_S).setY(before.y + GRAVITY_MS2).length();
    sumG += g / GRAVITY_MS2;
    if (g >= 3 * GRAVITY_MS2 && threeGAtS === Infinity) threeGAtS = t * FIXED_DT_S;
  }
  const end = self.velocity.clone().normalize();
  return {
    turnDeg: (start.angleTo(end) * 180) / Math.PI,
    meanG: sumG / ticks,
    threeGAtS,
    side: -Math.sign(self.position.x),
  };
}

describe.each(PLANES)('zryw asa, %s', (_name, plane) => {
  it.each([95, 110, 135, 160, 180, -95, -135])('napastnik %d° od nosa: zwrot o co najmniej 90° w 5 s i średnio 3 G', (bearing) => {
    const r = defend(plane, bearing);
    expect(r.turnDeg).toBeGreaterThan(90);
    expect(r.meanG).toBeGreaterThan(3);
    // w stronę napastnika; dokładnie z tyłu strona jest losowa
    if (bearing !== 180) expect(r.side).toBe(Math.sign(bearing));
  });

  it('3 G w ciągu 1,5 s od wejścia wroga w zasięg, z boku, z tyłu, z góry i z dołu', () => {
    const speeds = plane === A6M2_ZERO ? [300, 350] : [300, 350, 400, 450];
    for (const speedKmh of speeds) {
      for (const bearing of [90, 120, 150, 180]) {
        for (const elevationDeg of [-60, -30, 0, 30, 60]) {
          const r = defend(plane, bearing, { speedKmh, elevationDeg, rangeM: 790, durationS: 2 });
          expect(r.threeGAtS, `${String(speedKmh)} km/h, ${String(bearing)}°, ${String(elevationDeg)}°`).toBeLessThan(1.5);
        }
      }
    }
  });
});

describe('czas decyzji', () => {
  /** Pierwsza decyzja [s] po wejściu wroga w zasięg, w której żądania pilota różnią się od lotu bez tego wroga. */
  function reactionS(bearingDeg: number, elevationDeg: number): number {
    const el = (elevationDeg * Math.PI) / 180;
    const az = (bearingDeg * Math.PI) / 180;
    const dir = new Vector3(-Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    const make = () => {
      const self = createPlaneState();
      self.position.set(0, 3000, 0);
      self.velocity.set(0, 0, 100);
      self.iasMs = 86;
      const bot = new Bot(BOT_CONFIG.tuning, BOT_CONFIG.levels.as, 3);
      bot.reset(self);
      return { self, bot, demands: createPilotDemands() };
    };
    const [withThreat, without] = [make(), make()];
    const prey = createPlaneState();
    prey.position.set(0, 3000, 500);
    prey.velocity.set(0, 0, 100);
    const attacker = createPlaneState();
    const dtS = FIXED_DT_S * THINK_TICKS;
    for (let i = 0; i < 20; i++) {
      attacker.position.copy(dir).multiplyScalar(i < 10 ? 850 : 795).add(withThreat.self.position);
      pointAt(attacker, withThreat.self.position, 120);
      for (const [p, enemies] of [[withThreat, [prey, attacker]], [without, [prey]]] as const) {
        p.bot.update(p.self, SPITFIRE_MK2, prey, { surfaceHeightM: 0 }, dtS, p.demands, false, { enemies, traffic: [] });
      }
      const changed = Math.abs(withThreat.demands.rollRateRadS - without.demands.rollRateRadS) > 0.1 ||
        Math.abs(withThreat.demands.nDemandG - without.demands.nDemandG) > 0.2;
      if (changed) return i < 10 ? -1 : (i - 10 + 1) * dtS;
    }
    return Infinity;
  }

  it('as goniący kogoś innego reaguje najwyżej 0,2 s po wejściu wroga w 800 m, z boku, z tyłu, z góry i z dołu', () => {
    for (const bearing of [70, 90, 135, 180, -135, -90, -70]) {
      for (const elevation of [-60, -30, 0, 30, 60]) {
        const s = reactionS(bearing, elevation);
        expect(s, `${String(bearing)}°, ${String(elevation)}°`).toBeGreaterThan(0);
        expect(s, `${String(bearing)}°, ${String(elevation)}°`).toBeLessThanOrEqual(0.2 + 1e-9);
      }
    }
  });
});

describe('zryw a poziom trudności', () => {
  it('strona zrywu przed napastnikiem dokładnie z tyłu nie jest z góry znana', () => {
    const sides = Array.from({ length: 12 }, (_, seed) => defend(SPITFIRE_MK2, 180, { seed: seed + 1, durationS: 3 }).side);
    expect(new Set(sides).size).toBe(2);
  });

  it('trudny lata jak dotąd: z napastnikiem na szóstej prawie nie skręca (D2)', () => {
    expect(defend(SPITFIRE_MK2, 180, { level: 'trudny' }).turnDeg).toBeLessThan(30);
  });
});

describe('unik czołówki', () => {
  it('dwa samoloty naprzeciw siebie rozchodzą się w pionie i w przeciwne strony', () => {
    const a = new Vector3(0, 3000, 0);
    const b = new Vector3(0, 2990, 600);
    const aimA = headOnAim(a, b, true, new Vector3());
    const aimB = headOnAim(b, a, false, new Vector3());
    expect(aimA.y).toBeGreaterThan(0.2);
    expect(aimB.y).toBeLessThan(0);
    expect(aimA.x * aimB.x).toBeLessThan(0);
  });

  it.each(PLANES)('%s mija przeciwnika, który leci prosto na niego, wyżej albo niżej', (_name, plane) => {
    for (const aboveM of [-30, 0.5, 30]) {
      for (const speedMs of [100, 140]) {
        const sim = createSimPlane();
        const self = sim.state;
        self.position.set(0, 3000, 0);
        self.velocity.set(0, 0, speedMs);
        self.iasMs = speedMs;
        self.throttle = 1;
        const other = createPlaneState();
        other.position.set(0, 3000 + aboveM, 1100);
        pointAt(other, new Vector3(0, 3000 + aboveM, 0), speedMs);
        const bot = new Bot(BOT_CONFIG.tuning, BOT_CONFIG.levels.as, 5);
        bot.reset(self);
        const demands = createPilotDemands();
        const situation = { enemies: [other], traffic: [other] };
        let missM = Infinity;
        for (let t = 0; t < 6 / FIXED_DT_S; t++) {
          if (t % THINK_TICKS === 0) {
            bot.update(self, plane, other, { surfaceHeightM: 0 }, FIXED_DT_S * THINK_TICKS, demands, false, situation);
          }
          pilotStep(sim, plane, demands, FIXED_DT_S);
          other.position.addScaledVector(other.velocity, FIXED_DT_S);
          missM = Math.min(missM, self.position.distanceTo(other.position));
        }
        expect(missM, `${String(aboveM)} m, ${String(speedMs)} m/s`).toBeGreaterThan(35);
      }
    }
  });
});
