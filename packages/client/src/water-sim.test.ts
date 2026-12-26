import { describe, expect, it } from 'vitest';
import { dueCascades, fftPlan, refreshPeriodS } from './water-sim';
import { waterDisc } from './water';

describe('fale na karcie', () => {
  it.each([64, 128, 256])('przebiegi FFT składają się na całą siatkę %i', (n) => {
    expect(fftPlan(n).reduce((a, b) => a * b, 1)).toBe(n);
  });

  it('odrzuca siatkę, która nie jest potęgą dwójki', () => {
    expect(() => fftPlan(96)).toThrow();
  });

  it('liczy najwyżej dwie skale na klatkę, najbardziej spóźnione najpierw', () => {
    expect(dueCascades([0.02, 0.05, 0.03], 5)).toEqual([1, 2]);
  });

  it('z wysokości przelicza fale rzadziej, a przy wodzie co klatkę', () => {
    for (const i of [0, 1, 2]) {
      expect(refreshPeriodS(i, 10)).toBeLessThan(1 / 200);
      expect(refreshPeriodS(i, 2000)).toBeGreaterThan(1 / 15);
    }
    expect(dueCascades([1 / 60, 1 / 60, 1 / 60], 2000)).toEqual([]);
  });

  it('tafla jest zwrócona do góry i sięga horyzontu', () => {
    const geometry = waterDisc({ rings: 12, sectors: 16 });
    const [position, index] = [geometry.getAttribute('position'), geometry.getIndex()!];
    let farthest = 0;
    for (let i = 0; i < position.count; i++) farthest = Math.max(farthest, Math.hypot(position.getX(i), position.getZ(i)));
    expect(farthest).toBeGreaterThan(22_000);
    for (let t = 0; t < index.count; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => index.getX(t + k)) as [number, number, number];
      const [ux, uz] = [position.getX(b) - position.getX(a), position.getZ(b) - position.getZ(a)];
      const [vx, vz] = [position.getX(c) - position.getX(a), position.getZ(c) - position.getZ(a)];
      expect(uz * vx - ux * vz).toBeGreaterThan(0);
    }
  });
});
