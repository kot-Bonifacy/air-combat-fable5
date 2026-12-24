import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { cloudCover, driftClouds, placeClouds } from './clouds';

describe('chmury', () => {
  it('stoją tam, gdzie przed zmianą wyglądu (przygaszają znacznik wroga)', () => {
    const puffs = placeClouds();
    expect(puffs).toHaveLength(130);
    // liczby z kodu sprzed etapu G4
    const [first, last] = [puffs[0]!, puffs.at(-1)!];
    expect(first.position.toArray().map((v) => Number(v.toFixed(2)))).toEqual([4479, 1536.99, -4917.16]);
    expect(first.sizeM).toBeCloseTo(971.23, 2);
    expect(last.position.toArray().map((v) => Number(v.toFixed(2)))).toEqual([9766.05, 699.5, -4633.15]);
    const sum = puffs.reduce((acc, p) => acc.add(p.position), new Vector3());
    expect(sum.x).toBeCloseTo(62_669.99, 0);
    expect(sum.y).toBeCloseTo(151_990.14, 0);
    expect(sum.z).toBeCloseTo(-321_298.04, 0);
    for (const p of puffs) expect(p.coverRadiusM).toBeCloseTo(p.sizeM * 0.32, 9);
  });

  it('krycie: pełne w środku kłębu, połowa w pół promienia, zero poza nim', () => {
    const puff = placeClouds()[0]!;
    const at = (part: number): number =>
      cloudCover([puff], puff.position.clone().add(new Vector3(0, puff.coverRadiusM * part, 0)));
    expect(at(0)).toBe(1);
    expect(at(0.5)).toBeCloseTo(0.5, 9);
    expect(at(1.01)).toBe(0);
  });

  it('dryfują z wiatrem i zawijają się na brzegu pola', () => {
    const puffs = placeClouds();
    const before = puffs.map((p) => p.position.clone());
    driftClouds(puffs, 10);
    let wrapped = 0;
    puffs.forEach((p, i) => {
      const dx = p.position.x - before[i]!.x;
      if (dx < 0) wrapped++;
      else expect(dx).toBeCloseTo(110, 6);
      expect(p.position.y).toBe(before[i]!.y);
    });
    for (let k = 0; k < 400; k++) driftClouds(puffs, 10);
    for (const p of puffs) expect(Math.max(p.position.x, p.position.z)).toBeLessThanOrEqual(11_000);
    expect(wrapped).toBeLessThan(10);
  });
});
