import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { GRAVITY_MS2 } from '../constants';
import { createPlaneState, type PlaneState } from '../physics/state';
import { SPITFIRE_MK2 } from '../planes/loader';
import { createLeadSolution, solveLead, type LeadSolution } from './lead';
import { SALVO_S, SalvoLedger, createSalvo, fireSalvo, salvoDamage } from './salvo';

// docs/bot-as-v3.md, T5: seria trafia tylko wtedy, gdy samolot jest w chwili dolotu tam, dokąd leciała.

const TARGET = new Vector3(0, 2000, 400);
const HIT_RADIUS_M = 6;

function shooterAt(y: number): PlaneState {
  const s = createPlaneState();
  s.position.set(0, y, 0);
  s.velocity.set(0, 0, 120);
  return s;
}

function leadOn(shooter: PlaneState, target: Vector3): LeadSolution {
  const lead = createLeadSolution();
  return solveLead(shooter.position, shooter.velocity, target, new Vector3(), 744, lead, GRAVITY_MS2);
}

it('celna seria trafia w punkt celowania, a mija samolot, który z niego zszedł', () => {
  const shooter = shooterAt(2000);
  const salvo = createSalvo();
  expect(fireSalvo(shooter, TARGET, leadOn(shooter, TARGET), SPITFIRE_MK2, undefined, salvo)).toBe(true);
  const hit = salvoDamage(salvo, TARGET, HIT_RADIUS_M);
  expect(hit).toBeGreaterThan(0.5 * salvo.damage);
  expect(salvoDamage(salvo, TARGET.clone().setX(20), HIT_RADIUS_M)).toBeLessThan(0.01 * hit);
  // przesunięcie wzdłuż toru pocisku nic nie zmienia
  expect(salvoDamage(salvo, TARGET.clone().setZ(410), HIT_RADIUS_M)).toBeGreaterThan(0.9 * hit);
});

it('nie ma serii poza zasięgiem, z nosem daleko od celu ani bez nabojów', () => {
  const shooter = shooterAt(2000);
  const far = new Vector3(0, 2000, 1500);
  const aside = new Vector3(300, 2000, 300);
  const empty = SPITFIRE_MK2.armament.groups.map(() => ({ ammoRemaining: 0 }));
  expect(fireSalvo(shooter, far, leadOn(shooter, far), SPITFIRE_MK2, undefined, createSalvo())).toBe(false);
  expect(fireSalvo(shooter, aside, leadOn(shooter, aside), SPITFIRE_MK2, undefined, createSalvo())).toBe(false);
  expect(fireSalvo(shooter, TARGET, leadOn(shooter, TARGET), SPITFIRE_MK2, empty, createSalvo())).toBe(false);
});

it('pamięta serie w locie i zapomina je po dolocie', () => {
  const self = shooterAt(2000);
  const enemy = shooterAt(2000);
  enemy.position.copy(TARGET);
  enemy.velocity.set(0, 0, -120);
  enemy.orientation.set(0, 1, 0, 0); // nosem na asa
  const ledger = new SalvoLedger();
  const lead = leadOn(self, TARGET);
  const update = (fired: boolean): void =>
    ledger.update(self, SPITFIRE_MK2, undefined, lead, fired, enemy, enemy.position, SPITFIRE_MK2, SALVO_S);
  update(true);
  expect(ledger.toEnemy).toHaveLength(1);
  expect(ledger.toSelf).toHaveLength(1);
  enemy.orientation.set(0, 0, 0, 1); // odwrócił się: nowych serii nie ma, a stara doleci
  for (let i = 0; i < 20; i++) update(false);
  expect(ledger.toEnemy).toHaveLength(0);
  expect(ledger.toSelf).toHaveLength(0);
});
