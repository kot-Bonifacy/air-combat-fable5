import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { applyNeutralToneMapping } from './tone-mapping';

describe('applyNeutralToneMapping', () => {
  it('poniżej kompresji tylko odejmuje stałe przesunięcie (barwa zachowana)', () => {
    const c = applyNeutralToneMapping(new Color().setRGB(0.5, 0.4, 0.3));
    expect(c.r).toBeCloseTo(0.46);
    expect(c.g).toBeCloseTo(0.36);
    expect(c.b).toBeCloseTo(0.26);
  });

  it('jasne światła ściska poniżej 1 i zachowuje kolejność jasności', () => {
    const c = applyNeutralToneMapping(new Color().setRGB(4, 2, 1));
    expect(c.r).toBeLessThan(1);
    expect(c.r).toBeGreaterThan(c.g);
    expect(c.g).toBeGreaterThan(c.b);
  });

  it('czerń zostaje czernią', () => {
    const c = applyNeutralToneMapping(new Color(0));
    expect(c.r + c.g + c.b).toBe(0);
  });
});
