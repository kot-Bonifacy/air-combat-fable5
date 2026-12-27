import { describe, expect, it } from 'vitest';
import { A6M2_ZERO, BF109_E, SPITFIRE_MK2, type PlaneConfig } from '../planes/loader';
import { BOT_CONFIG } from './difficulty';
import { createGeometry, type AirCombatGeometry } from './geometry';
import { firepowerDps, headOnEdge, isHeadOnCourse } from './matchup';

// docs/bot-as-v2.md, §13: as porównuje siłę ognia i wytrzymałość obu samolotów w czołówce.

const MIN_EDGE = BOT_CONFIG.levels.as.headOnAttackEdge;
const PLANES = [SPITFIRE_MK2, BF109_E, A6M2_ZERO];
const ammoOf = (plane: PlaneConfig): { ammoRemaining: number }[] =>
  plane.armament.groups.map(() => ({ ammoRemaining: 60 }));

describe('przewaga w czołówce', () => {
  it('sprawny as strzela w czołówce w każdej parze samolotów (decyzja usera 2026-12-27)', () => {
    for (const own of PLANES) for (const enemy of PLANES) expect(headOnEdge(own, enemy)).toBeGreaterThan(2 * MIN_EDGE);
  });

  it('Zero ma działka jak Bf 109, ale jest kruche, więc jego przewaga jest mniejsza', () => {
    expect(firepowerDps(A6M2_ZERO.armament)).toBeGreaterThan(3 * firepowerDps(SPITFIRE_MK2.armament));
    expect(headOnEdge(A6M2_ZERO, SPITFIRE_MK2)).toBeLessThan(headOnEdge(BF109_E, SPITFIRE_MK2));
  });

  it('identyczne samoloty nie mają przewagi, a zamiana stron ją odwraca', () => {
    expect(headOnEdge(A6M2_ZERO, A6M2_ZERO)).toBeCloseTo(1, 9);
    expect(headOnEdge(SPITFIRE_MK2, BF109_E) * headOnEdge(BF109_E, SPITFIRE_MK2)).toBeCloseTo(1, 9);
  });

  it('bez nabojów do działek albo z uszkodzonym samolotem Bf 109 traci przewagę', () => {
    const full = headOnEdge(BF109_E, SPITFIRE_MK2);
    const ammo = ammoOf(BF109_E);
    expect(headOnEdge(BF109_E, SPITFIRE_MK2, ammo)).toBeCloseTo(full, 9);
    const cannon = BF109_E.armament.groups.findIndex((g) => g.damagePerHit > 10);
    ammo[cannon] = { ammoRemaining: 0 };
    expect(headOnEdge(BF109_E, SPITFIRE_MK2, ammo)).toBeLessThan(1);
    expect(headOnEdge(BF109_E, SPITFIRE_MK2, undefined, 0.5)).toBeCloseTo(full / 2, 9);
  });

  it('nieznany typ wroga = brak przewagi', () => {
    expect(headOnEdge(BF109_E, undefined)).toBe(0);
  });
});

describe('kurs czołowy', () => {
  const geom = (over: Partial<AirCombatGeometry>): AirCombatGeometry =>
    Object.assign(createGeometry(), {
      rangeM: 1200, attackerOffBoresightRad: 0.2, targetOffBoresightRad: 0.1, aspectRad: 3, closureMs: 250, ...over,
    });

  it('tylko gdy wróg leci na asa, zbliżają się szybko i as zdąży wycelować', () => {
    expect(isHeadOnCourse(geom({}))).toBe(true);
    expect(isHeadOnCourse(geom({ targetOffBoresightRad: 0.8 }))).toBe(false);
    expect(isHeadOnCourse(geom({ targetOffBoresightRad: 0.8 }), 1.4)).toBe(true); // as obraca się, zanim wróg wyceluje (T3)
    expect(isHeadOnCourse(geom({ closureMs: 40 }))).toBe(false);
    expect(isHeadOnCourse(geom({ attackerOffBoresightRad: 1.6 }))).toBe(false);
  });
});
