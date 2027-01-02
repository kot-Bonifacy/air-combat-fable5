import { planeConfigOf, type PlaneType } from '@air-combat/shared';
import { PLANE_LOOKS } from '../planes';
import type { PlaneLook } from '../planes/plane-look';

// Osiągi na ekranie „Samoloty” i skala ich słupków.

export interface PlaneFacts extends Readonly<PlaneLook['facts']> {
  /** Punkty wytrzymałości płatowca. */
  toughness: number;
}

export function planeFactsOf(type: PlaneType): PlaneFacts {
  return { ...PLANE_LOOKS[type].facts, toughness: planeConfigOf(type).hpPool };
}

/** Końce słupków [pusty, pełny]: skala wspólna dla samolotów, ucięta, żeby było widać różnice. */
const BAR_RANGE: Record<keyof PlaneFacts, readonly [number, number]> = {
  speedKmh: [400, 560],
  turnS: [30, 12],
  climbMs: [8, 18],
  toughness: [40, 130],
};

/** Długość słupka 0..1; dłuższy zawsze znaczy lepszy. */
export function barFrac(fact: keyof PlaneFacts, value: number): number {
  const [empty, full] = BAR_RANGE[fact];
  return Math.min(1, Math.max(0, (value - empty) / (full - empty)));
}
