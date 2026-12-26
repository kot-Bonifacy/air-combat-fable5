import { describe, expect, it } from 'vitest';
import { CASCADES, FULL_GRID, LOOP_S, paintSpectrum, waveEnergy, waveOmega, WIND_ANGLE, WIND_MS } from './water-spectrum';

const sea = (n: number) => CASCADES.map((_, i) => paintSpectrum(i, n));
const total = (values: number[]): number => values.reduce((a, b) => a + b, 0);

describe('spektrum morza', () => {
  it.each([FULL_GRID / 2, FULL_GRID])('ma wysokość i stromość morza przy umiarkowanym wietrze (siatka %i)', (n) => {
    const parts = sea(n);
    const significantM = 4 * Math.sqrt(total(parts.map((s) => s.heightVariance)));
    expect(significantM).toBeGreaterThan(1.3);
    expect(significantM).toBeLessThan(2.3);
    // Cox i Munk: 0,003 + 0,00512·wiatr dla wszystkich zmarszczek; najkrótsze dokłada shader
    const slopes = total(parts.map((s) => s.slopeVariance));
    const measured = 0.003 + 0.00512 * WIND_MS;
    expect(slopes).toBeGreaterThan(0.4 * measured);
    expect(slopes).toBeLessThan(0.8 * measured);
  });

  it('mniejsza siatka daje to samo morze', () => {
    const [small, full] = [sea(FULL_GRID / 2), sea(FULL_GRID)];
    small.forEach((s, i) => expect(s.slopeVariance / full[i]!.slopeVariance).toBeCloseTo(1, 1));
  });

  it('skale stykają się bez dziur i nakładania, a najkrótsza fala mieści się w siatce', () => {
    CASCADES.forEach(({ tileM, shortestM }, i) => {
      if (i) expect(CASCADES[i]!.longestM).toBe(CASCADES[i - 1]!.shortestM);
      expect(shortestM).toBeGreaterThan((2.5 * tileM) / FULL_GRID);
    });
  });

  it('fale biegną z wiatrem', () => {
    const at = (turn: number): number => waveEnergy(0.14 * Math.cos(WIND_ANGLE + turn), 0.14 * Math.sin(WIND_ANGLE + turn));
    expect(at(0)).toBeGreaterThan(3 * at(1.2));
    expect(at(0)).toBeGreaterThan(50 * at(Math.PI));
  });

  it('piksel niesie falę k i sprzężoną falę −k', () => {
    const n = 64;
    const { pixels } = paintSpectrum(1, n);
    const [i, j] = [9, 60];
    const [a, b] = [(j * n + i) * 4, ((n - j) * n + (n - i)) * 4];
    expect(Math.hypot(pixels[a]!, pixels[a + 1]!)).toBeGreaterThan(0);
    expect(pixels[a + 2]).toBe(pixels[b]);
    expect(pixels[a + 3]).toBe(-pixels[b + 1]!);
  });

  it('po LOOP_S każda fala wraca do tej samej fazy', () => {
    for (const k of [0.05, 0.7, 11]) {
      const turns = (waveOmega(k) * LOOP_S) / (2 * Math.PI);
      expect(turns).toBeCloseTo(Math.round(turns), 6);
    }
  });
});
