import { describe, expect, it } from 'vitest';
import { A6M2_ZERO, BF109_E, SPITFIRE_MK2, type PlaneConfig } from '../planes/loader';
import { BOT_CONFIG } from './difficulty';
import { createGeometry, type AirCombatGeometry } from './geometry';
import { firepowerDps, firepowerRatio, headOnEdge, isHeadOnCourse } from './matchup';

// docs/bot-as-v2.md, §13: as porównuje siłę ognia i wytrzymałość obu samolotów, zanim zdecyduje się na czołówkę.

const MIN_EDGE = BOT_CONFIG.levels.as.headOnAttackEdge;
const ammoOf = (plane: PlaneConfig): { ammoRemaining: number }[] =>
  plane.armament.groups.map(() => ({ ammoRemaining: 60 }));

describe('przewaga w czołówce', () => {
  it('na czołówkę z botem idzie tylko Bf 109 ze Spitfire’em (decyzje usera 2026-12-26)', () => {
    const goes: string[] = [];
    for (const [ownName, own] of Object.entries({ spitfire: SPITFIRE_MK2, bf109: BF109_E, zero: A6M2_ZERO })) {
      for (const [enemyName, enemy] of Object.entries({ spitfire: SPITFIRE_MK2, bf109: BF109_E, zero: A6M2_ZERO })) {
        if (headOnEdge(own, enemy) >= MIN_EDGE) goes.push(`${ownName}-${enemyName}`);
      }
    }
    expect(goes).toEqual(['bf109-spitfire']);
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
    const ammo = ammoOf(BF109_E);
    expect(headOnEdge(BF109_E, SPITFIRE_MK2, ammo)).toBeGreaterThanOrEqual(MIN_EDGE);
    const cannon = BF109_E.armament.groups.findIndex((g) => g.damagePerHit > 10);
    ammo[cannon] = { ammoRemaining: 0 };
    expect(headOnEdge(BF109_E, SPITFIRE_MK2, ammo)).toBeLessThan(1);
    expect(headOnEdge(BF109_E, SPITFIRE_MK2, undefined, 0.5)).toBeLessThan(MIN_EDGE);
  });

  it('nieznany typ wroga = brak przewagi', () => {
    expect(headOnEdge(BF109_E, undefined)).toBe(0);
  });
});

describe('czołówka z człowiekiem (§14)', () => {
  const MIN_FIREPOWER = BOT_CONFIG.levels.as.headOnHumanFirepower;

  it('as ustępuje tylko w Spitfirze samolotom z działkami', () => {
    const yields: string[] = [];
    for (const [ownName, own] of Object.entries({ spitfire: SPITFIRE_MK2, bf109: BF109_E, zero: A6M2_ZERO })) {
      for (const [enemyName, enemy] of Object.entries({ spitfire: SPITFIRE_MK2, bf109: BF109_E, zero: A6M2_ZERO })) {
        if (firepowerRatio(own, enemy) < MIN_FIREPOWER) yields.push(`${ownName}-${enemyName}`);
      }
    }
    expect(yields).toEqual(['spitfire-bf109', 'spitfire-zero']);
  });

  it('bez nabojów do działek as ustępuje takiemu samemu samolotowi', () => {
    const ammo = ammoOf(A6M2_ZERO);
    expect(firepowerRatio(A6M2_ZERO, A6M2_ZERO, ammo)).toBeCloseTo(1, 9);
    ammo[A6M2_ZERO.armament.groups.findIndex((g) => g.damagePerHit > 10)] = { ammoRemaining: 0 };
    expect(firepowerRatio(A6M2_ZERO, A6M2_ZERO, ammo)).toBeLessThan(MIN_FIREPOWER);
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
    expect(isHeadOnCourse(geom({ closureMs: 40 }))).toBe(false);
    expect(isHeadOnCourse(geom({ attackerOffBoresightRad: 1.6 }))).toBe(false);
  });
});
