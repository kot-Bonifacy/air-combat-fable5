import { describe, expect, it } from 'vitest';
import { GRAPHICS_QUALITIES, loadGraphicsQuality, pixelRatioFor, QUALITY_PRESETS } from './graphics-quality';

describe('presety jakości', () => {
  it('ogranicza pixelRatio ekranu HiDPI wg presetu', () => {
    expect(pixelRatioFor('low', 2)).toBe(1);
    expect(pixelRatioFor('medium', 2)).toBe(1.5);
    expect(pixelRatioFor('high', 3)).toBe(2);
  });

  it('nie renderuje powyżej natywnej rozdzielczości', () => {
    expect(pixelRatioFor('high', 1)).toBe(1);
    expect(pixelRatioFor('medium', 1.25)).toBe(1.25);
  });

  it('preset niski nie ma cieni', () => {
    expect(QUALITY_PRESETS.low.shadowMapPx).toBe(0);
  });

  it('każdy wyższy poziom daje co najmniej tyle samo', () => {
    const presets = GRAPHICS_QUALITIES.map((q) => QUALITY_PRESETS[q]);
    presets.slice(1).forEach((next, i) => {
      const lower = presets[i]!;
      for (const key of Object.keys(lower) as (keyof typeof lower)[]) {
        const sign = key === 'terrainStepM' ? -1 : 1; // rozstaw siatki: mniej znaczy dokładniej
        expect(sign * Number(next[key]), key).toBeGreaterThanOrEqual(sign * Number(lower[key]));
      }
    });
  });

  it('bez zapisu wybiera preset wysoki', () => {
    expect(loadGraphicsQuality()).toBe('high');
  });
});
