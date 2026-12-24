import { DIFFICULTY_LEVELS } from '@air-combat/shared';
import { describe, expect, it } from 'vitest';
import { gunneryProbe, hitsPerMinute } from './gunnery-probe';

// Celność botów w prawdziwym pokoju (docs/fizyka-v3-poprawki.md, L3). Zmiana instruktora albo AI nie może po
// cichu zrobić strzelców z łatwego i normalnego: górne granice to stan sprzed L3 plus 20 %.

const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1);

describe('celność botów, Spitfire', () => {
  const rates = DIFFICULTY_LEVELS.map((level) => ({
    straight: hitsPerMinute(gunneryProbe(level, 'spitfire', 'prosto', SEEDS)),
    weaving: hitsPerMinute(gunneryProbe(level, 'spitfire', 'esy', SEEDS)),
  }));
  const [easy, normal, hard, ace] = rates;

  it('każdy kolejny poziom do „trudnego” trafia częściej', () => {
    expect(easy!.straight).toBeLessThan(normal!.straight);
    expect(normal!.straight).toBeLessThan(hard!.straight);
    expect(easy!.weaving).toBeLessThan(hard!.weaving);
    expect(ace!.weaving).toBeGreaterThan(normal!.weaving);
  });

  it('łatwy i normalny nie są celniejsze niż przed L3 (+20 %)', () => {
    expect(easy!.straight).toBeLessThan(1.2 * 78.7);
    expect(easy!.weaving).toBeLessThan(1.2 * 9.3);
    expect(normal!.straight).toBeLessThan(1.2 * 247.7);
    expect(normal!.weaving).toBeLessThan(1.2 * 3.3);
  });
}, 60_000);
