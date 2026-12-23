import { describe, expect, it } from 'vitest';
import { loadGraphicsQuality, pixelRatioFor } from './graphics-quality';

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

  it('bez zapisu wybiera preset średni', () => {
    expect(loadGraphicsQuality()).toBe('medium');
  });
});
