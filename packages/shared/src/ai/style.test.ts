import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { createPlaneState, type PlaneState } from '../physics/state';
import { A6M2_ZERO, BF109_E, SPITFIRE_MK2 } from '../planes/loader';
import { turnSpeedMs } from './defense';
import { BOT_CONFIG } from './difficulty';
import { createGeometry, type AirCombatGeometry } from './geometry';
import { Breakaway, cruiseClimbRad, prefersSpeed, staysInTurn, turnFightEdge } from './style';

const ACE = BOT_CONFIG.levels.as;
const DT_S = 0.1;

function flying(speedMs: number): PlaneState {
  const s = createPlaneState();
  s.position.set(0, 3000, 0);
  s.velocity.set(0, 0, speedMs);
  s.iasMs = speedMs;
  s.life = 'alive';
  return s;
}

/** Tuż po minięciu na przeciwnych kursach: oba nosy od siebie, dystans szybko rośnie. */
function afterPass(over: Partial<AirCombatGeometry> = {}): AirCombatGeometry {
  return Object.assign(createGeometry(), {
    rangeM: 200, attackerOffBoresightRad: 2.8, targetOffBoresightRad: 2.8, aspectRad: 2.8, closureMs: -180, ...over,
  });
}

describe('styl walki: różnica między samolotami', () => {
  it('Zero krąży najchętniej, Bf 109 najmniej, Spitfire pośrodku', () => {
    expect(A6M2_ZERO.turnFighting).toBeGreaterThan(SPITFIRE_MK2.turnFighting);
    expect(SPITFIRE_MK2.turnFighting).toBeGreaterThan(BF109_E.turnFighting);
  });

  it('ten sam Spitfire walczy na prędkość z Zero, a kołowo z Bf 109', () => {
    expect(prefersSpeed(turnFightEdge(SPITFIRE_MK2, A6M2_ZERO))).toBe(true);
    const edge = turnFightEdge(SPITFIRE_MK2, BF109_E);
    expect(prefersSpeed(edge)).toBe(false);
    expect(staysInTurn(edge, 300, turnSpeedMs(SPITFIRE_MK2), SPITFIRE_MK2)).toBe(true);
  });

  it('ten sam samolot albo nieznany typ: zwykła walka', () => {
    for (const enemy of [BF109_E, undefined]) {
      const edge = turnFightEdge(BF109_E, enemy);
      expect(prefersSpeed(edge)).toBe(false);
      expect(staysInTurn(edge, 300, 90, BF109_E)).toBe(false);
    }
  });

  it('lepszy w zakręcie wychodzi z koła, gdy samolot już prawie nie skręca albo wróg jest daleko', () => {
    const speed = turnSpeedMs(A6M2_ZERO);
    expect(staysInTurn(1, 300, 0.5 * speed, A6M2_ZERO)).toBe(false);
    expect(staysInTurn(1, 1200, speed, A6M2_ZERO)).toBe(false);
  });
});

describe('Breakaway — odejście szybszego samolotu', () => {
  const EDGE = turnFightEdge(BF109_E, A6M2_ZERO);

  it('po minięciu odchodzi aż do breakawayRangeM i dopiero tam kończy', () => {
    const b = new Breakaway(ACE);
    const [self, target] = [flying(100), flying(100)];
    expect(b.update(self, target, EDGE, afterPass(), DT_S)).toBe(true);
    // wróg zawrócił i celuje, ale jest już za daleko, żeby trafić
    const chased = { targetOffBoresightRad: 0.1, closureMs: -20 };
    expect(b.update(self, target, EDGE, afterPass({ rangeM: 1500, ...chased }), DT_S)).toBe(true);
    expect(b.update(self, target, EDGE, afterPass({ rangeM: ACE.breakawayRangeM + 1, ...chased }), DT_S)).toBe(false);
  });

  it('nie zaczyna, gdy ma wroga przed nosem, gdy sam lepiej kręci i gdy różnica jest mała', () => {
    const [self, target] = [flying(100), flying(100)];
    expect(new Breakaway(ACE).update(self, target, EDGE, afterPass({ attackerOffBoresightRad: 0.3 }), DT_S)).toBe(false);
    expect(new Breakaway(ACE).update(self, target, 1, afterPass(), DT_S)).toBe(false);
    const small = turnFightEdge(BF109_E, SPITFIRE_MK2);
    expect(new Breakaway(ACE).update(self, target, small, afterPass(), DT_S)).toBe(false);
    // przy małej różnicy odchodzi tylko wyraźnie szybszy
    expect(new Breakaway(ACE).update(flying(120), target, small, afterPass(), DT_S)).toBe(true);
  });

  it('przerywa, gdy wróg z bliska ma go na celowniku', () => {
    const b = new Breakaway(ACE);
    const [self, target] = [flying(100), flying(100)];
    b.update(self, target, EDGE, afterPass(), DT_S);
    expect(b.update(self, target, EDGE, afterPass({ rangeM: 500, targetOffBoresightRad: 0.2 }), DT_S)).toBe(false);
  });

  it('przerywa, gdy po kilkunastu sekundach nie zyskuje dystansu', () => {
    const b = new Breakaway(ACE);
    const [self, target] = [flying(100), flying(100)];
    b.update(self, target, EDGE, afterPass(), DT_S);
    const stuck = afterPass({ rangeM: 700, targetOffBoresightRad: 0.2, closureMs: 0 });
    let heldS = 0;
    while (heldS < 60 && b.update(self, target, EDGE, stuck, DT_S)) heldS += DT_S;
    expect(heldS).toBeGreaterThan(5);
    expect(heldS).toBeLessThan(20);
  });

  it('leci od wroga: szybki wznosi się, wolny lekko nurkuje, a nisko nad ziemią nie zniża się', () => {
    const b = new Breakaway(ACE);
    const enemy = new Vector3(0, 3000, -300);
    const aim = new Vector3();
    const speed = turnSpeedMs(BF109_E);
    b.steer(flying(1.5 * speed), BF109_E, enemy, 3000, aim);
    expect(aim.length()).toBeCloseTo(1, 6);
    expect(aim.z).toBeGreaterThan(0.8);
    expect(aim.y).toBeGreaterThan(0.1);
    expect(b.steer(flying(0.8 * speed), BF109_E, enemy, 3000, aim).y).toBeLessThan(-0.05);
    expect(b.steer(flying(0.8 * speed), BF109_E, enemy, 200, aim).y).toBeCloseTo(0, 6);
  });
});

it('cruiseClimbRad: poniżej prędkości przelotowej as nie wznosi się, z nadwyżką coraz stromiej', () => {
  const cruise = ACE.patrolSpeedFrac * turnSpeedMs(BF109_E);
  expect(cruiseClimbRad(0.9 * cruise, BF109_E, ACE.patrolSpeedFrac)).toBeLessThan(0);
  expect(cruiseClimbRad(cruise, BF109_E, ACE.patrolSpeedFrac)).toBeCloseTo(0, 6);
  expect(cruiseClimbRad(1.1 * cruise, BF109_E, ACE.patrolSpeedFrac)).toBeGreaterThan(0.2);
});
