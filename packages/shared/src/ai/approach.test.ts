import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { getForward } from '../math/frame';
import { createPlaneState, type PlaneState } from '../physics/state';
import { SPITFIRE_MK2 as spitfire } from '../planes/loader';
import { Approach, predictPosition } from './approach';
import { BOT_CONFIG } from './difficulty';
import { computeGeometry, createGeometry, type AirCombatGeometry } from './geometry';
import { Breakaway } from './style';

const DT_S = 0.1;
const as = BOT_CONFIG.levels.as;

/** Samolot w poziomie na kursie `courseRad` (0 = +Z). */
function flying(x: number, y: number, z: number, speedMs: number, courseRad: number): PlaneState {
  const s = createPlaneState();
  s.life = 'alive';
  s.position.set(x, y, z);
  s.velocity.set(Math.sin(courseRad) * speedMs, 0, Math.cos(courseRad) * speedMs);
  s.orientation.set(0, Math.sin(courseRad / 2), 0, Math.cos(courseRad / 2));
  s.iasMs = speedMs;
  return s;
}

function geometry(self: PlaneState, target: PlaneState): AirCombatGeometry {
  const geom = createGeometry();
  computeGeometry(
    self.position, getForward(self.orientation, new Vector3()), self.velocity,
    target.position, getForward(target.orientation, new Vector3()), target.velocity, geom,
  );
  return geom;
}

describe('przewidywanie toru wroga', () => {
  it('lot prosty: droga = prędkość × czas, a punkt wejścia leży za ogonem', () => {
    const p = predictPosition(new Vector3(0, 2000, 0), new Vector3(0, 0, 100), 0, 10, 600, new Vector3());
    expect(p.x).toBeCloseTo(0, 6);
    expect(p.y).toBeCloseTo(2000, 6);
    expect(p.z).toBeCloseTo(400, 6);
  });

  it('zakręt: zgadza się z torem całkowanym krok po kroku', () => {
    const turnRadS = 0.25;
    const at = new Vector3(0, 2000, 0);
    let courseRad = 0;
    for (let i = 0; i < 5000; i++) {
      at.x += Math.sin(courseRad) * 0.1;
      at.z += Math.cos(courseRad) * 0.1;
      courseRad += turnRadS * 0.001;
    }
    const p = predictPosition(new Vector3(0, 2000, 0), new Vector3(0, 0, 100), turnRadS, 5, 0, new Vector3());
    expect(p.distanceTo(at)).toBeLessThan(1);
  });
});

describe('podejście asa', () => {
  const crossing = (): [PlaneState, PlaneState] => [
    flying(0, 2300, 0, 120, 0),
    flying(-600, 2000, 1500, 110, Math.PI / 2 + 0.6), // leci w poprzek i trochę na asa
  ];

  it('ustawia się między zasięgiem wzroku a zasięgiem walki i kończy poniżej 800 m', () => {
    const approach = new Approach(as);
    const [self, target] = crossing();
    expect(approach.update(self, target, geometry(self, target), [], DT_S)).toBe(true);
    target.position.set(0, 2000, 700);
    expect(approach.update(self, target, geometry(self, target), [], DT_S)).toBe(false);
    // raz zakończone nie wraca do tego samego wroga, dopóki as nie odejdzie i nie zacznie od nowa
    target.position.set(-600, 2000, 1500);
    expect(approach.update(self, target, geometry(self, target), [], DT_S)).toBe(false);
    approach.reset();
    expect(approach.update(self, target, geometry(self, target), [], DT_S)).toBe(true);
  });

  it('celuje za ogon tam, gdzie wróg dopiero będzie, i zniża się po prędkość', () => {
    const approach = new Approach(as);
    const [self, target] = crossing();
    approach.update(self, target, geometry(self, target), [], DT_S);
    const aim = approach.steer(self, spitfire, target, target.position, 2000, new Vector3());
    expect(aim.length()).toBeCloseTo(1, 6);
    expect(aim.y).toBeLessThan(0);
    const nowRad = Math.atan2(target.position.x, target.position.z);
    expect(Math.atan2(aim.x, aim.z)).toBeGreaterThan(nowRad + 0.05); // wróg leci w stronę +X
  });

  it('nie ustawia się, gdy już jest za wrogiem, wróg sam atakuje albo sojusznik już walczy', () => {
    const behind = flying(0, 2000, 1500, 110, 0);
    const self = flying(0, 2000, 0, 120, 0);
    expect(new Approach(as).update(self, behind, geometry(self, behind), [], DT_S)).toBe(false);
    const attacking = flying(0, 2000, 1000, 110, Math.PI);
    expect(new Approach(as).update(self, attacking, geometry(self, attacking), [], DT_S)).toBe(false);
    const [ace, target] = crossing();
    const ally = flying(-600, 2000, 1100, 110, 0);
    expect(new Approach(as).update(ace, target, geometry(ace, target), [ally], DT_S)).toBe(false);
  });

  it('trudny nie podchodzi', () => {
    const [self, target] = crossing();
    expect(new Approach(BOT_CONFIG.levels.trudny).update(self, target, geometry(self, target), [], DT_S)).toBe(false);
  });
});

describe('boom and zoom', () => {
  /** As minął wroga; obaj w tym samym samolocie, więc styl samolotu nie każe odchodzić. */
  const passed = (speedMs: number): [PlaneState, PlaneState] => [
    flying(0, 2000, 300, speedMs, 0),
    flying(0, 2000, 0, 80, Math.PI),
  ];

  it('as odchodzi tylko przy dużej przewadze prędkości, trudny wcale', () => {
    const leaves = (level: 'trudny' | 'as', speedMs: number): boolean => {
      const [self, target] = passed(speedMs);
      return new Breakaway(BOT_CONFIG.levels[level]).update(self, target, 0, geometry(self, target), DT_S);
    };
    expect(leaves('as', 140)).toBe(true);
    expect(leaves('as', 110)).toBe(false);
    expect(leaves('trudny', 140)).toBe(false);
  });

  it('idzie stromo w górę i kończy na zoomRangeM', () => {
    const [self, target] = passed(150);
    const breakaway = new Breakaway(as);
    breakaway.update(self, target, 0, geometry(self, target), DT_S);
    const aim = breakaway.steer(self, spitfire, target.position, 2000, new Vector3());
    expect(Math.asin(aim.y)).toBeGreaterThan(0.5);
    self.position.z = as.zoomRangeM + 50;
    expect(breakaway.update(self, target, 0, geometry(self, target), DT_S)).toBe(false);
  });
});
