import { describe, expect, it } from 'vitest';
import { loadGraphicsQuality, pixelRatioFor, QUALITY_PRESETS } from './graphics-quality';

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

  it('bez zapisu wybiera preset średni', () => {
    expect(loadGraphicsQuality()).toBe('medium');
  });
});
