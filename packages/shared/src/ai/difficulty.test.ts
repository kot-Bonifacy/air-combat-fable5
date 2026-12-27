import { describe, expect, it } from 'vitest';
import { SPOT_RANGE_M } from '../constants';
import { AiConfigError } from '../errors';
import { BOT_CONFIG, DIFFICULTY_LEVELS, effectiveTuning, loadBotConfig } from './difficulty';

function validTuning(): Record<string, unknown> {
  return {
    detectRangeM: 2500,
    disengageRangeM: 3500,
    threatConeDeg: 35,
    threatBehindDeg: 90,
    threatRangeM: 900,
    offensiveConeDeg: 22,
    offensiveRangeM: 700,
    minRangeM: 90,
    minFireRangeM: 60,
    lowEnergyIasKmh: 200,
    recoveredEnergyIasKmh: 330,
    cruiseThrottle: 0.85,
    evadeBreakDeg: 70,
    evadeJinkDeg: 22,
    evadeJinkPeriodS: 1.6,
    extendDiveDeg: 12,
    waypointReachedM: 450,
    groundSafetyMarginM: 300,
    groundHardFloorM: 140,
    groundLookAheadS: 4,
    groundClimbDeg: 25,
    maxDiveDeg: 28,
  };
}

function validLevel(): Record<string, unknown> {
  return { reactionTimeS: 0.3, aimErrorDeg: 1.3, maxG: 6, throttle: 0.92, fireRangeM: 450, fireConeDeg: 3.5 };
}

function validRaw(): Record<string, unknown> {
  return {
    tuning: validTuning(),
    levels: { latwy: validLevel(), normalny: validLevel(), trudny: validLevel(), as: validLevel() },
  };
}

/** Pokrętła, które mają tylko trudny (dawny as) i as; słabsze poziomy latają i strzelają jak dawniej. */
const ACE_KNOBS = [
  'separationRangeM', 'headOnAvoidRangeM', 'awarenessRangeM', 'breakTurnRad', 'jinkRangeM', 'reverseRangeM', 'regainTurnRad',
  'fullGunSolution', 'noseLeadS', 'presentTimeHits', 'attackDiveRad', 'chaseRangeM', 'slopeEscape', 'knowsAmmo', 'targetHoldS',
  'useWep', 'rollAuthorityMinFrac', 'overshootGuardClosureMs', 'burstFireRangeM', 'leadGravityFrac', 'steadyAimFrac',
  'detectRangeM', 'disengageRangeM', 'lowEnergyFrac', 'recoveredEnergyFrac', 'patrolSpeedFrac', 'pullGain',
  'fireTargetRadiusM', 'breakawayRangeM', 'styleSpeedGain', 'coverRangeM',
] as const;

describe('loadBotConfig', () => {
  it('BOT_CONFIG ładuje się i ma wszystkie poziomy', () => {
    for (const lvl of DIFFICULTY_LEVELS) {
      expect(BOT_CONFIG.levels[lvl]).toBeDefined();
    }
  });

  it('konwersja jednostek °→rad i km/h→m/s', () => {
    const cfg = loadBotConfig(validRaw());
    expect(cfg.tuning.threatConeRad).toBeCloseTo((35 * Math.PI) / 180, 9);
    expect(cfg.tuning.lowEnergyIasMs).toBeCloseTo(200 / 3.6, 9);
    expect(cfg.tuning.recoveredEnergyIasMs).toBeCloseTo(330 / 3.6, 9);
    expect(cfg.levels.normalny.aimErrorRad).toBeCloseTo((1.3 * Math.PI) / 180, 9);
    expect(cfg.levels.trudny.fireConeRad).toBeCloseTo((3.5 * Math.PI) / 180, 9);
  });

  it('degradacja jest monotoniczna: trudniejszy = celniejszy i szybszy w reakcji', () => {
    expect(BOT_CONFIG.levels.latwy.aimErrorRad).toBeGreaterThan(BOT_CONFIG.levels.normalny.aimErrorRad);
    expect(BOT_CONFIG.levels.normalny.aimErrorRad).toBeGreaterThan(BOT_CONFIG.levels.trudny.aimErrorRad);
    expect(BOT_CONFIG.levels.latwy.reactionTimeS).toBeGreaterThan(BOT_CONFIG.levels.trudny.reactionTimeS);
    expect(BOT_CONFIG.levels.latwy.maxG).toBeLessThan(BOT_CONFIG.levels.trudny.maxG);
  });

  it('odrzuca wartość poza zakresem sanity', () => {
    const bad = validRaw();
    (bad['tuning'] as Record<string, unknown>)['detectRangeM'] = 50; // za mało
    expect(() => loadBotConfig(bad)).toThrow(AiConfigError);
  });

  it('odrzuca nieznane pole (literówka)', () => {
    const bad = validRaw();
    (bad['levels'] as { normalny: Record<string, unknown> }).normalny['maksG'] = 6;
    expect(() => loadBotConfig(bad)).toThrow(AiConfigError);
  });

  it('odrzuca brakujący poziom trudności', () => {
    const bad = validRaw();
    delete (bad['levels'] as Record<string, unknown>)['trudny'];
    expect(() => loadBotConfig(bad)).toThrow(AiConfigError);
  });

  it('poziom bez knobów asa dostaje 0 (wyłączone) — zgodność wstecz', () => {
    const cfg = loadBotConfig(validRaw());
    expect(cfg.levels.normalny.separationRangeM).toBe(0);
    expect(cfg.levels.normalny.awarenessRangeM).toBe(0);
    expect(cfg.levels.normalny.useWep).toBe(0);
    expect(cfg.levels.normalny.detectRangeM).toBe(0);
  });

  it('BOT_CONFIG: zachowania asa mają tylko „trudny" i „as"; oba są celniejsze od normalnego', () => {
    const { latwy, normalny, trudny, as } = BOT_CONFIG.levels;
    for (const level of [latwy, normalny]) {
      for (const key of ACE_KNOBS) expect(level[key], key).toBe(0);
    }
    for (const level of [trudny, as]) {
      for (const key of ACE_KNOBS) expect(level[key], key).toBeGreaterThan(0);
      expect(level.awarenessRangeM).toBe(800); // decyzja usera: nie do zaskoczenia poniżej 800 m
      expect(level.disengageRangeM).toBeGreaterThan(level.detectRangeM); // histereza
      expect(level.aimErrorRad).toBeLessThan(normalny.aimErrorRad);
      expect(level.reactionTimeS).toBeLessThan(normalny.reactionTimeS);
    }
  });

  it('tylko as zbiera przewagę przed walką i stosuje boom and zoom (§12)', () => {
    const { latwy, normalny, trudny, as } = BOT_CONFIG.levels;
    for (const key of ['patrolAboveM', 'patrolTurnRad', 'approachMaxS', 'zoomSpeedEdgeMs', 'zoomRangeM', 'headOnMissM', 'lowAttackFloorM'] as const) {
      for (const level of [latwy, normalny, trudny]) expect(level[key], key).toBe(0);
      expect(as[key], key).toBeGreaterThan(0);
    }
    expect(as.zoomRangeM).toBeGreaterThan(as.awarenessRangeM); // inaczej po odejściu nie byłoby nowego podejścia
    expect(as.zoomRangeM).toBeLessThan(as.disengageRangeM);
  });

  it('tylko as strzela w czołówce i schodzi z niej w ostatniej chwili (bot-as-v3.md, T2)', () => {
    const { latwy, normalny, trudny, as } = BOT_CONFIG.levels;
    for (const key of [
      'headOnAttackEdge', 'headOnFireRangeM', 'headOnBreakS', 'headOnBreakMissM', 'headOnNoseRad', 'headOnFloorM',
    ] as const) {
      for (const level of [latwy, normalny, trudny]) expect(level[key], key).toBe(0);
      expect(as[key], key).toBeGreaterThan(0);
    }
    expect(as.headOnFireRangeM).toBeGreaterThan(as.fireRangeM); // kto pierwszy trafi, ten przeżywa
  });

  it('tylko as walczy mimo ciężkich uszkodzeń i nie wyznacza skrzydłowego, który nie strzela (bot-as-v3.md, T4)', () => {
    const { latwy, normalny, trudny, as } = BOT_CONFIG.levels;
    for (const level of [latwy, normalny, trudny]) expect(level.fightsDamaged).toBe(0);
    expect(as.fightsDamaged).toBe(1);
    expect(as.wingmanRangeM).toBe(0);
    expect(trudny.wingmanRangeM).toBeGreaterThan(0);
  });

  it('as różni się od trudnego zasięgiem ataku i zawahaniem (decyzja usera 2026-12-26)', () => {
    const { latwy, normalny, trudny, as } = BOT_CONFIG.levels;
    expect(trudny.detectRangeM).toBe(1000); // dalej leci do strefy
    expect(as.detectRangeM).toBe(SPOT_RANGE_M);
    expect(as.noticeDelayS).toBe(2);
    for (const level of [latwy, normalny, trudny]) expect(level.noticeDelayS).toBe(0);
  });

  it('odrzuca knob asa poza zakresem sanity', () => {
    const bad = validRaw();
    (bad['levels'] as { as: Record<string, unknown> }).as['useWep'] = 1.5;
    expect(() => loadBotConfig(bad)).toThrow(AiConfigError);
  });
});

describe('effectiveTuning', () => {
  it('bez override zwraca oryginał (ta sama referencja — zero alokacji)', () => {
    expect(effectiveTuning(BOT_CONFIG.tuning, BOT_CONFIG.levels.normalny)).toBe(BOT_CONFIG.tuning);
  });

  it('as nadpisuje progi wykrycia, resztę tuning zostawia', () => {
    const eff = effectiveTuning(BOT_CONFIG.tuning, BOT_CONFIG.levels.as);
    expect(eff).not.toBe(BOT_CONFIG.tuning);
    expect(eff.detectRangeM).toBe(BOT_CONFIG.levels.as.detectRangeM);
    expect(eff.disengageRangeM).toBe(BOT_CONFIG.levels.as.disengageRangeM);
    expect(eff.threatRangeM).toBe(0); // zagrożenia ocenia threat.ts
    expect(eff.cruiseThrottle).toBe(BOT_CONFIG.tuning.cruiseThrottle);
  });
});
