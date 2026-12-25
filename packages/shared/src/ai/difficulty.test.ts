import { describe, expect, it } from 'vitest';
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

/** Pokrętła ataku z docs/bot-as-v2.md, A3: decyzją usera (D2) tylko as. */
const ACE_ATTACK_KNOBS = [
  'fullGunSolution', 'noseLeadS', 'presentTimeHits', 'attackDiveRad', 'chaseRangeM', 'slopeEscape', 'knowsAmmo', 'targetHoldS',
] as const;

/** Pokrętła stylu i tempa walki z A4: też tylko as. */
const ACE_STYLE_KNOBS = [
  'lowEnergyFrac', 'recoveredEnergyFrac', 'patrolSpeedFrac', 'pullGain', 'fireTargetRadiusM', 'breakawayRangeM', 'styleSpeedGain',
  'coverRangeM',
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

  it('BOT_CONFIG: tylko „as" ma włączone zachowania asa; as strzelecko lepszy od trudnego', () => {
    for (const lvl of ['latwy', 'normalny', 'trudny'] as const) {
      expect(BOT_CONFIG.levels[lvl].separationRangeM).toBe(0);
      expect(BOT_CONFIG.levels[lvl].headOnAvoidRangeM).toBe(0);
      expect(BOT_CONFIG.levels[lvl].awarenessRangeM).toBe(0);
      expect(BOT_CONFIG.levels[lvl].breakTurnRad).toBe(0);
      expect(BOT_CONFIG.levels[lvl].jinkRangeM).toBe(0);
      expect(BOT_CONFIG.levels[lvl].reverseRangeM).toBe(0);
      expect(BOT_CONFIG.levels[lvl].regainTurnRad).toBe(0);
      expect(BOT_CONFIG.levels[lvl].useWep).toBe(0);
      // niższe poziomy NIE kompensują grawitacji (pociski padają pod cel na dalekim dystansie)
      expect(BOT_CONFIG.levels[lvl].leadGravityFrac).toBe(0);
      for (const key of [...ACE_ATTACK_KNOBS, ...ACE_STYLE_KNOBS]) expect(BOT_CONFIG.levels[lvl][key]).toBe(0);
    }
    // nowy instruktor (fizyka v3, L3) tylko u trudnego i asa: słabsze poziomy nie mają strzelać celniej
    expect(BOT_CONFIG.levels.latwy.steadyAimFrac).toBe(0);
    expect(BOT_CONFIG.levels.normalny.steadyAimFrac).toBe(0);
    expect(BOT_CONFIG.levels.trudny.steadyAimFrac).toBe(1);
    expect(BOT_CONFIG.levels.as.steadyAimFrac).toBe(1);
    const as = BOT_CONFIG.levels.as;
    expect(as.separationRangeM).toBeGreaterThan(0);
    expect(as.headOnAvoidRangeM).toBeGreaterThan(0);
    expect(as.awarenessRangeM).toBe(800); // decyzja usera: nie do zaskoczenia poniżej 800 m
    expect(as.breakTurnRad).toBeGreaterThan(0);
    expect(as.jinkRangeM).toBeGreaterThan(0);
    expect(as.reverseRangeM).toBeGreaterThan(0);
    expect(as.regainTurnRad).toBeGreaterThan(0);
    expect(as.useWep).toBeGreaterThan(0);
    expect(as.rollAuthorityMinFrac).toBeGreaterThan(0);
    for (const key of [...ACE_ATTACK_KNOBS, ...ACE_STYLE_KNOBS]) expect(as[key]).toBeGreaterThan(0);
    expect(as.leadGravityFrac).toBeGreaterThan(0); // as celuje z uwzględnieniem grawitacji
    expect(as.aimErrorRad).toBeLessThan(BOT_CONFIG.levels.trudny.aimErrorRad);
    expect(as.reactionTimeS).toBeLessThan(BOT_CONFIG.levels.trudny.reactionTimeS);
    // priorytet strefy (user 2026-07-12): wróg dalej niż 1000 m → patrol = lot do strefy
    expect(as.detectRangeM).toBe(1000);
    expect(as.disengageRangeM).toBeGreaterThan(as.detectRangeM); // histereza
  });

  it('odrzuca knob asa poza zakresem sanity', () => {
    const bad = validRaw();
    (bad['levels'] as { as: Record<string, unknown> }).as['useWep'] = 1.5;
    expect(() => loadBotConfig(bad)).toThrow(AiConfigError);
  });
});

describe('effectiveTuning', () => {
  it('bez override zwraca oryginał (ta sama referencja — zero alokacji)', () => {
    expect(effectiveTuning(BOT_CONFIG.tuning, BOT_CONFIG.levels.trudny)).toBe(BOT_CONFIG.tuning);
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
