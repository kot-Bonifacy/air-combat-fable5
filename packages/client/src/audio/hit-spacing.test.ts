import { describe, expect, it } from 'vitest';
import { HitSpacing } from './hit-spacing';

describe('HitSpacing', () => {
  it('paczkę trafień z jednej chwili rozkłada w czasie, a nadmiar pomija', () => {
    const spacing = new HitSpacing(0.03, 0.05);
    const delays = Array.from({ length: 8 }, () => spacing.delay(10, () => 0.5));
    expect(delays[0]).toBe(0);
    expect(delays[1]).toBeCloseTo(0.03);
    expect(delays.slice(2)).toEqual([null, null, null, null, null, null]);
  });

  it('po przerwie trafienie gra od razu', () => {
    const spacing = new HitSpacing(0.03, 0.05);
    spacing.delay(10);
    expect(spacing.delay(11)).toBe(0);
  });
});
