import { PLANE_TYPES, type PlaneType } from '@air-combat/shared';
import { describe, expect, it } from 'vitest';
import { gunneryProbe, type TargetManeuver } from './gunnery-probe';

// docs/bot-as-v2.md, A3: as startuje 350–700 m za Spitfire'em sterowanym z klawiatury, który się broni.

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);

/** Najmniej zestrzeleń na 20 prób; ostry wiraż w 60 s, reszta w 40 s. */
const MIN_KILLS: Record<PlaneType, Partial<Record<TargetManeuver, number>>> = {
  spitfire: { prosto: 18, wiraż: 15, nożyce: 15, beczka: 15, 'ostry wiraż': 8 },
  bf109: { prosto: 18, wiraż: 15, nożyce: 10, beczka: 12, 'ostry wiraż': 8 },
  zero: { prosto: 18, wiraż: 8, nożyce: 10, beczka: 10, 'ostry wiraż': 8 },
};

describe.each(PLANE_TYPES)('atak asa w %s', (type) => {
  it.each(Object.entries(MIN_KILLS[type]))('cel: %s, co najmniej %i zestrzeleń na 20', (maneuver, min) => {
    const limitS = maneuver === 'ostry wiraż' ? 60 : 40;
    const stats = gunneryProbe('as', type, maneuver as TargetManeuver, SEEDS, limitS);
    expect(stats.kills).toBeGreaterThanOrEqual(min);
  }, 60_000);
});

// Zero ma Vne 630 km/h, więc za nurkującym Spitfire'em nie zdąży; pilnujemy tylko dwóch szybszych
it.each(['spitfire', 'bf109'] as const)('as w %s zestrzeliwuje nurkujący cel w połowie prób do 20 s', (type) => {
  const { killTimesS } = gunneryProbe('as', type, 'nurkowanie', SEEDS);
  expect(killTimesS.filter((s) => s <= 20).length).toBeGreaterThanOrEqual(SEEDS.length / 2);
}, 60_000);
