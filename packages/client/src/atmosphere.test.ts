import { DataUtils } from 'three';
import { describe, expect, it } from 'vitest';
import { atmosphere, luminance, paintSkyMap, SKY_MAP_SIZE, skyMapUv, tinted } from './atmosphere';
import { fogAmount } from './sky-shader';

const air = atmosphere();
const HORIZON = 0.02;

describe('niebo', () => {
  it('jest granatowe w górze, jasne przy horyzoncie i cieplejsze od strony słońca', () => {
    const [zenith, away, sunward] = [air.radiance(1, 0), air.radiance(HORIZON, -1), air.radiance(HORIZON, 1)];
    expect(zenith[2] / zenith[0]).toBeGreaterThan(3);
    expect(luminance(away)).toBeGreaterThan(3 * luminance(zenith));
    expect(sunward[0] / sunward[2]).toBeGreaterThan(1.2 * (away[0] / away[2]));
    expect(luminance(sunward)).toBeGreaterThan(luminance(away));
  });

  it('daje ciepłe słońce i niebieskie światło rozproszone, słabsze od słońca', () => {
    expect(air.sun[0]).toBeGreaterThan(air.sun[1]);
    expect(air.sun[1]).toBeGreaterThan(air.sun[2]);
    expect(luminance(air.sun)).toBeCloseTo(1, 6);
    expect(air.sky[2]).toBeGreaterThan(2 * air.sky[0]);
    expect(luminance(air.sky)).toBeLessThan(0.2);
    const { r, g, b } = tinted(air.sky, 0.4);
    expect(luminance([r, g, b])).toBeCloseTo(0.4, 6);
  });

  it('tekstura oddaje model: barwa spod odczytu shadera zgadza się z policzoną wprost', () => {
    const data = paintSkyMap(air);
    const [w, h] = SKY_MAP_SIZE;
    expect([...data].every((v) => Number.isFinite(DataUtils.fromHalfFloat(v)))).toBe(true);
    const read = (up: number, across: number): number => {
      const [u, v] = skyMapUv(up, across);
      const [x, y] = [u * (w - 1), v * (h - 1)];
      const at = (ix: number, iy: number): number =>
        DataUtils.fromHalfFloat(data[(Math.min(iy, h - 1) * w + Math.min(ix, w - 1)) * 4 + 1]!);
      const [ix, iy] = [Math.floor(x), Math.floor(y)];
      const row = (j: number): number => at(ix, j) + (at(ix + 1, j) - at(ix, j)) * (x - ix);
      return row(iy) + (row(iy + 1) - row(iy)) * (y - iy);
    };
    const gain = read(1, 0) / air.radiance(1, 0)[1];
    for (const up of [0, 0.03, 0.1, 0.42, 0.8, 1])
      for (const across of [-1, -0.3, 0.4, 0.95, 1])
        expect(read(up, across) / gain / air.radiance(up, across)[1]).toBeCloseTo(1, 1);
  });
});

describe('mgła', () => {
  /** Mgła sprzed etapu W2: `smoothstep` od 2,5 do 12,5 km. */
  const before = (m: number): number => {
    const x = Math.min(Math.max((m - 2_500) / 10_000, 0), 1);
    return x * x * (3 - 2 * x);
  };

  it('nie chowa wroga wcześniej niż dawna', () => {
    for (const height of [0, 500, 3_000])
      for (let m = 300; m <= 12_000; m += 300) expect(fogAmount(m, height)[1]).toBeLessThan(before(m) + 0.035);
  });

  it('na krańcu morza jest pełna z każdej wysokości, a po drodze niebieszczeje', () => {
    for (const height of [0, 1_000, 5_000]) {
      expect(Math.min(...fogAmount(55_000, height))).toBeGreaterThan(0.995);
      const [r, g, b] = fogAmount(7_000, height);
      expect(r).toBeLessThan(g);
      expect(g).toBeLessThan(b);
    }
  });
});
