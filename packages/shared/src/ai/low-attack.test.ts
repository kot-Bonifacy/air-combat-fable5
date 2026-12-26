import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { lowAttackMinAimY, type SurfaceAt } from './low-attack';

const FLOOR_M = 60;
const VELOCITY = new Vector3(0, 0, 110);
const FLAT: SurfaceAt = () => 0;

function minAimY(altitudeM: number, surfaceAt: SurfaceAt = FLAT, lossM = 0, aim = new Vector3(0, -0.2, 1)): number | null {
  return lowAttackMinAimY(altitudeM, VELOCITY, aim.normalize(), surfaceAt, lossM, FLOOR_M, 1);
}

describe('lowAttackMinAimY', () => {
  it('nad równiną pozwala nurkować tym stromiej, im większy zapas', () => {
    const low = minAimY(90);
    const high = minAimY(250);
    expect(low).toBeLessThan(0);
    expect(high).toBeLessThan(low ?? 0);
  });

  it('bez zapasu na wyrwanie oddaje sterowanie zwykłemu unikaniu ziemi', () => {
    expect(minAimY(50)).toBeNull();
    expect(minAimY(200, FLAT, 150)).toBeNull();
  });

  it('przed łagodnym wzniesieniem każe się wznosić, przed stromym zboczem rezygnuje', () => {
    expect(minAimY(130, (_x, _z, d) => 0.1 * d)).toBeGreaterThan(0);
    expect(minAimY(100, (_x, _z, d) => 0.6 * d)).toBeNull();
  });

  it('w szybkim nurkowaniu liczy grań, do której doleci, zanim wyrwie', () => {
    const ridge: SurfaceAt = (_x, _z, d) => (d >= 800 ? 200 : 0);
    const diving = (vy: number, lossM: number): number | null =>
      lowAttackMinAimY(500, new Vector3(0, vy, 125), new Vector3(0, -0.2, 1).normalize(), ridge, lossM, FLOOR_M, 1);
    expect(diving(-10, 20)).not.toBeNull();
    expect(diving(-90, 280)).toBeNull();
  });

  it('w zakręcie widzi zbocze po stronie, w którą skręca', () => {
    const slopeOnLeft: SurfaceAt = (dirX, _z, d) => (dirX > 0.5 ? 0.6 * d : 0);
    expect(minAimY(100, slopeOnLeft)).not.toBeNull();
    expect(minAimY(100, slopeOnLeft, 0, new Vector3(1, 0, 0.3))).toBeNull();
  });
});
