import { describe, expect, it } from 'vitest';
import { gearLockSamples, gearMotorSamples, rollingSamples, touchdownSamples } from './landing-sounds';

const RATE = 48_000;
const rms = (x: Float32Array): number => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const step = (x: Float32Array): number => {
  let m = 0;
  for (let i = 1; i < x.length; i++) m = Math.max(m, Math.abs(x[i]! - x[i - 1]!));
  return m;
};

describe('dźwięki lądowania', () => {
  it.each([touchdownSamples, gearLockSamples, gearMotorSamples, rollingSamples])('próbki skończone, w zakresie i słyszalne', (synth) => {
    const x = synth(RATE);
    expect(x.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.9001)).toBe(true);
    expect(rms(x)).toBeGreaterThan(0.04);
  });

  it.each([touchdownSamples, gearLockSamples])('jednorazowy zaczyna się i kończy ciszą', (synth) => {
    const x = synth(RATE);
    expect(Math.abs(x[0]!)).toBeLessThan(0.02);
    expect(Math.abs(x.at(-1)!)).toBeLessThan(0.02);
  });

  it.each([gearMotorSamples, rollingSamples])('pętla nie ma skoku na szwie', (synth) => {
    const x = synth(RATE);
    expect(Math.abs(x[0]! - x.at(-1)!)).toBeLessThanOrEqual(step(x));
  });
});
