import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ARENA_SIZE_M } from '../constants';
import { createPlaneState, type PlaneState } from '../physics/state';
import { assessThreat, createThreat } from './threat';

const NOSE = new Vector3(0, 0, 1);
const RANGE_M = 800;

/** Wróg w podanym punkcie, nosem odchylony o `noseOffDeg` od asa stojącego w (0, 3000, 0). */
function enemyAt(x: number, y: number, z: number, noseOffDeg = 0, speedMs = 120): PlaneState {
  const s = createPlaneState();
  s.position.set(x, 3000 + y, z);
  const toSelf = new Vector3(-x, -y, -z).normalize();
  const axis = Math.abs(toSelf.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  const dir = toSelf.applyAxisAngle(axis, (noseOffDeg * Math.PI) / 180);
  s.orientation.setFromUnitVectors(NOSE, dir);
  s.velocity.copy(dir).multiplyScalar(speedMs);
  return s;
}

function ace(): PlaneState {
  const s = createPlaneState();
  s.position.set(0, 3000, 0);
  s.velocity.set(0, 0, 110);
  return s;
}

describe('ocena zagrożeń', () => {
  it('widzi celującego wroga do 800 m z każdej strony, dalszego nie', () => {
    for (const [x, y, z] of [[0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0.6, 0, -0.8]] as const) {
      const near = enemyAt(x * 790, y * 790, z * 790);
      expect(assessThreat(ace(), NOSE, [near], RANGE_M, createThreat()).enemy).toBe(near);
      const far = enemyAt(x * 810, y * 810, z * 810);
      expect(assessThreat(ace(), NOSE, [far], RANGE_M, createThreat()).enemy).toBeNull();
    }
  });

  it('dzieli kierunki na przód, bok i tył, a wróg głęboko pod asem liczy się jak z tyłu', () => {
    const sector = (e: PlaneState) => assessThreat(ace(), NOSE, [e], RANGE_M, createThreat()).sector;
    expect(sector(enemyAt(0, 0, 500))).toBe('front');
    expect(sector(enemyAt(500, 0, 0))).toBe('side');
    expect(sector(enemyAt(0, 500, 0))).toBe('side');
    expect(sector(enemyAt(0, 0, -500))).toBe('rear');
    expect(sector(enemyAt(0, -500, 0))).toBe('rear');
  });

  it('pomija wroga odwróconego, a trwające zagrożenie kończy później, niż je zaczyna', () => {
    const turned = enemyAt(0, 0, -400, 70);
    expect(assessThreat(ace(), NOSE, [turned], RANGE_M, createThreat()).enemy).toBeNull();
    const known = createThreat();
    known.enemy = turned;
    expect(assessThreat(ace(), NOSE, [turned], RANGE_M, known).enemy).toBe(turned);
    expect(assessThreat(ace(), NOSE, [enemyAt(0, 0, -400, 120)], RANGE_M, createThreat()).enemy).toBeNull();
  });

  it('groźniejszy wygrywa z bliższym', () => {
    const closeButTurned = enemyAt(300, 0, 0, 55);
    const aiming = enemyAt(0, 0, -500);
    expect(assessThreat(ace(), NOSE, [closeButTurned, aiming], RANGE_M, createThreat()).enemy).toBe(aiming);
  });

  it('nie przeskakuje między równie groźnymi napastnikami', () => {
    const first = enemyAt(0, 0, -500);
    const second = enemyAt(30, 0, -480);
    const threat = createThreat();
    threat.enemy = first;
    expect(assessThreat(ace(), NOSE, [second, first], RANGE_M, threat).enemy).toBe(first);
  });

  it('widzi wroga za szwem mapy', () => {
    const self = ace();
    self.position.z = -ARENA_SIZE_M / 2 + 100;
    const behind = enemyAt(0, 0, -400);
    behind.position.z = ARENA_SIZE_M / 2 - 300;
    expect(assessThreat(self, NOSE, [behind], RANGE_M, createThreat()).enemy).toBe(behind);
  });
});
