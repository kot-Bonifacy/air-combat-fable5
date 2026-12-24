import { describe, expect, it } from 'vitest';
import { MS_TO_KMH } from '../constants';
import { A6M2_ZERO, BF109_E, SPITFIRE_MK2 } from '../planes/loader';
import { aileronsStiffened, pullOutLossM } from './pull-out';

const DEG = Math.PI / 180;

/** Strata wysokości przy zadanej TAS [km/h], kącie nurkowania i przechyle [°]. */
function loss(plane: typeof SPITFIRE_MK2, tasKmh: number, diveDeg: number, bankDeg: number): number {
  const v = tasKmh / MS_TO_KMH;
  return pullOutLossM(plane, 1000, v, -v * Math.sin(diveDeg * DEG), bankDeg * DEG);
}

describe('prognoza wyprowadzenia z nurkowania', () => {
  it('bez opadania nie ma straty', () => {
    expect(pullOutLossM(SPITFIRE_MK2, 1000, 120, 0, 2)).toBe(0);
    expect(pullOutLossM(SPITFIRE_MK2, 1000, 120, 10, 0)).toBe(0);
  });

  it('rośnie z prędkością, kątem nurkowania i przechyłem', () => {
    for (const plane of [SPITFIRE_MK2, BF109_E, A6M2_ZERO]) {
      expect(loss(plane, 500, 30, 0)).toBeGreaterThan(loss(plane, 350, 30, 0));
      expect(loss(plane, 450, 45, 0)).toBeGreaterThan(loss(plane, 450, 25, 0));
      expect(loss(plane, 450, 30, 150)).toBeGreaterThan(loss(plane, 450, 30, 0) + 100);
    }
  });

  it('Zero na plecach traci dużo więcej niż Spitfire: lotki sztywnieją mu w trakcie obrotu', () => {
    expect(loss(A6M2_ZERO, 450, 40, 150)).toBeGreaterThan(1.5 * loss(SPITFIRE_MK2, 450, 40, 150));
  });
});

describe('sztywne lotki', () => {
  it('rozpoznaje sztywność od prędkości, a nie słabe lotki przy małej prędkości', () => {
    expect(aileronsStiffened(600 / MS_TO_KMH, SPITFIRE_MK2)).toBe(true);
    expect(aileronsStiffened(420 / MS_TO_KMH, A6M2_ZERO)).toBe(true);
    for (const plane of [SPITFIRE_MK2, BF109_E, A6M2_ZERO]) {
      expect(aileronsStiffened(90 / MS_TO_KMH, plane)).toBe(false);
      expect(aileronsStiffened(260 / MS_TO_KMH, plane)).toBe(false);
    }
  });
});
