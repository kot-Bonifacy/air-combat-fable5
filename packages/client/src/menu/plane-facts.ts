import { planeConfigOf, type PlaneType } from '@air-combat/shared';

// Osiągi na ekranie „Samoloty”, na mocy bojowej, z docs/fizyka-v3-raport.md. Po strojeniu fizyki rozjazd z harnessem
// wykrywa scripts/plane-facts.test.ts.

export interface PlaneFacts {
  /** Prędkość na 3000 m [km/h]. */
  speedKmh: number;
  /** Pełny zakręt na 500 m [s]; mniej = lepiej. */
  turnS: number;
  /** Wznoszenie przy ziemi [m/s]. */
  climbMs: number;
  /** Punkty wytrzymałości płatowca. */
  toughness: number;
}

const MEASURED: Record<PlaneType, Omit<PlaneFacts, 'toughness'>> = {
  spitfire: { speedKmh: 528, turnS: 18.4, climbMs: 15.6 },
  bf109: { speedKmh: 539, turnS: 23.4, climbMs: 13.9 },
  zero: { speedKmh: 499, turnS: 15.0, climbMs: 14.8 },
};

export function planeFactsOf(type: PlaneType): PlaneFacts {
  return { ...MEASURED[type], toughness: planeConfigOf(type).hpPool };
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
