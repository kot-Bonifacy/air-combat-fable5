import { Vector3 } from 'three';
import type { ForceContribution } from '../physics/forces';
import type { PlaneState } from '../physics/state';
import { inducedDragFactor, type PlaneConfig } from '../planes/loader';

/**
 * Opór z biegunowej (fizyka-lotu.md rozdz. 5.2): D = q·S·Cd przeciwnie do v̂, gdzie
 *   Cd = Cd0 + K·Cl²  +  dragHighClK·Cl⁴  +  cdExtra
 * 1. K·Cl² — opór indukowany (biegunowa paraboliczna).
 * 2. dragHighClK·Cl⁴ — ZAGIĘCIE biegunowej blisko Cl_max: znikome przy małym Cl
 *    (lot poziomy/nurkowanie/łagodny zakręt — V_max i wznoszenie nietknięte), rośnie
 *    szybko w ciasnym zakręcie. Bez tego stałe K zaniża opór wysokiego Cl → zakręty
 *    „za tanie" (diagnoza 2026-06-26: samoloty trzymały energię w ciasnym zakręcie zbyt dobrze).
 * 3. cdExtra — dodatkowy Cd spoza biegunowej skrzydła, liczony przez pilotStep: opór wychylonych
 *    sterów (fizyka v2 R1, §6.1), oderwanych strug w przeciągnięciu (fizyka v3 L4: `postStallCdAdd` ×
 *    głębokość przeciągnięcia) i śmigła bez mocy (v3 L6: `idlePropCd`).
 *
 * Cl przychodzi z modułu nośnej przez parametry — moduły sił nie importują siebie nawzajem.
 */
export function dragForce(
  state: PlaneState,
  plane: PlaneConfig,
  qPa: number,
  cl: number,
  cdExtra = 0,
): ForceContribution {
  const force = new Vector3();
  const speed = state.velocity.length();
  if (speed > 0) {
    const clSq = cl * cl;
    const cd =
      plane.cd0 +
      inducedDragFactor(plane) * clSq +
      plane.dragHighClK * clSq * clSq +
      cdExtra;
    const dragN = qPa * plane.wingAreaM2 * cd;
    force.copy(state.velocity).multiplyScalar(-dragN / speed);
  }
  return { name: 'opór', force };
}
