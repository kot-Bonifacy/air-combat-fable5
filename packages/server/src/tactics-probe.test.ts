import { createRng } from '@air-combat/shared';
import { describe, expect, it } from 'vitest';
import { aceWith, frozenAce, frozenAceT3 } from './frozen-ace';
import {
  FIGHTS_PER_SEED,
  allFields,
  bootstrapDifference,
  runSeed,
  seedDifferences,
  summarize,
  type FightResult,
} from './tactics-probe';

// Sonda taktyki (docs/bot-as-v3.md, T1). Całe tabele liczy `npm run taktyka`; tu pilnujemy rachunków i kilku walk.

const fight = (points: FightResult['points'], winS: number | null = null): FightResult => ({
  points, winS, crashed: false, collided: false, errors: 0,
});

describe('statystyka', () => {
  it('walka bez wygranej liczy się w średnim czasie jako limit', () => {
    const s = summarize([[fight(1, 20), fight(-1)], [fight(0), fight(1, 40)]], 300);
    expect(s).toMatchObject({ won: 2, lost: 1, unresolved: 1, medianWinS: 40 });
    expect(s.meanTimeS).toBeCloseTo((20 + 300 + 300 + 40) / 4);
  });

  it('różnice liczą się parami, osobno dla każdego ziarna', () => {
    const base = [[[fight(1, 5), fight(-1)], [fight(0), fight(0)]]];
    const candidate = [[[fight(1, 5), fight(1, 9)], [fight(-1), fight(0)]]];
    expect(seedDifferences(base, candidate, (f) => f.points)).toEqual([1, -0.5]);
  });

  it('przedział obejmuje zero w ok. 95 % porównań bez prawdziwej różnicy i wykrywa prawdziwą', () => {
    const rng = createRng(7);
    const noise = (): number => rng() + rng() + rng() + rng() - 2;
    let covered = 0;
    let detected = 0;
    for (let i = 0; i < 200; i++) {
      const same = bootstrapDifference(Array.from({ length: 20 }, noise));
      if (same.low <= 0 && same.high >= 0) covered++;
      if (bootstrapDifference(Array.from({ length: 20 }, () => noise() + 0.6)).low > 0) detected++;
    }
    expect(covered / 200).toBeGreaterThan(0.88);
    expect(detected / 200).toBeGreaterThan(0.95);
  }, 30_000);
});

describe('walki', () => {
  it('zestaw ma 108 pól z botami, 60 z grupami i 12 celów z klawiatury', () => {
    const fields = allFields();
    expect(fields.filter((f) => f.kind === 'bots')).toHaveLength(108);
    expect(fields.filter((f) => f.kind === 'group')).toHaveLength(60);
    expect(fields.filter((f) => f.kind === 'keyboard')).toHaveLength(12);
  });

  it('to samo ziarno daje ten sam wynik, a zmienione ustawienie asa inny', () => {
    const field = { kind: 'bots', ace: 'zero', enemy: 'spitfire', level: 'as', enemies: 2 } as const;
    const first = runSeed(field, 1, frozenAce());
    expect(first).toHaveLength(FIGHTS_PER_SEED);
    expect(first.every((f) => f.errors === 0)).toBe(true);
    expect(runSeed(field, 1, frozenAce())).toEqual(first);
    expect(runSeed(field, 1, aceWith({ maxG: 3 }))).not.toEqual(first);
  }, 30_000);

  it('wynik grupy to różnica strat, a as przeciw samemu sobie wychodzi w sumie na zero', () => {
    const field = { kind: 'group', ace: 'zero', enemy: 'zero', level: 'po-t3', size: 2 } as const;
    const fights = [1, 2, 3].flatMap((seed) => runSeed(field, seed, frozenAceT3()));
    expect(fights.every((f) => [-1, -0.5, 0, 0.5, 1].includes(f.points) && f.errors === 0)).toBe(true);
    // każde ustawienie jest rozegrane z obu stron, więc zyski i straty się znoszą
    expect(fights.reduce((sum, f) => sum + f.points, 0)).toBe(0);
  }, 30_000);

  it('literówka w nazwie pola wariantu to błąd, a nie wariant bez zmian', () => {
    expect(() => aceWith({ breakawayRange: 0 })).toThrow(/breakawayRange/);
  });
});
