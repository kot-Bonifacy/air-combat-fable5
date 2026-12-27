import { BOT_CONFIG, BOT_CONFIG_RAW, loadBotConfig, type BotDifficulty, type DifficultyLevel } from '@air-combat/shared';

// As zamrożony w wersji z 2026-12-27 (docs/bot-as-v3.md, §4): stały przeciwnik i punkt odniesienia dla zmian w T2–T6.
// Kopia obejmuje tylko ustawienia, a kod jest wspólny z bieżącym asem. Każde nowe zachowanie musi więc mieć pole w difficulty.json,
// w którym 0 (albo brak pola) znaczy „wyłączone”. Pilnuje tego `frozen-levels.test.ts`.

/** Jednostki jak w difficulty.json. */
const FROZEN_ACE_RAW = {
  reactionTimeS: 0.1,
  aimErrorDeg: 0.3,
  maxG: 9.0,
  throttle: 1.0,
  fireRangeM: 550,
  fireConeDeg: 4.5,
  hitReactionDelayS: 0.35,
  separationRangeM: 70,
  headOnAvoidRangeM: 1200,
  headOnMissM: 100,
  headOnAttackEdge: 2.6,
  headOnFireRangeM: 900,
  headOnBreakS: 1.5,
  awarenessRangeM: 800,
  breakTurnDeg: 80,
  jinkRangeM: 550,
  reverseRangeM: 400,
  regainTurnDeg: 35,
  fullGunSolution: 1,
  noseLeadS: 0.7,
  presentTimeHits: 1,
  attackDiveDeg: 60,
  chaseRangeM: 120,
  slopeEscape: 1,
  knowsAmmo: 1,
  targetHoldS: 2,
  useWep: 1,
  rollAuthorityMinFrac: 0.5,
  overshootGuardClosureMs: 55,
  burstFireRangeM: 400,
  leadGravityFrac: 1.0,
  steadyAimFrac: 1.0,
  wingmanRangeM: 1000,
  detectRangeM: 2000,
  disengageRangeM: 2200,
  noticeDelayS: 2,
  lowEnergyFrac: 0.75,
  recoveredEnergyFrac: 1.0,
  patrolSpeedFrac: 1.38,
  pullGain: 3,
  fireTargetRadiusM: 8,
  breakawayRangeM: 1850,
  styleSpeedGain: 0.3,
  coverRangeM: 1000,
  patrolAboveM: 300,
  approachMaxS: 25,
  zoomSpeedEdgeMs: 45,
  zoomRangeM: 1200,
  lowAttackFloorM: 60,
};

/** Co T2 i T3 zmieniły w zamrożonym asie. */
const AFTER_T3 = {
  headOnAttackEdge: 0.1,
  headOnBreakS: 1.0,
  headOnBreakMissM: 300,
  headOnNoseDeg: 80,
  headOnFloorM: 120,
  breakawayRangeM: 1500,
};

/** Co zmienił T4. */
const AFTER_T4 = { headOnBreakS: 0.7, wingmanRangeM: 0, fightsDamaged: 1 };

/** Co zmienił T5. */
const AFTER_T5 = { trialRangeM: 1500, trialPeriodS: 0.2 };

/** Poziom „as” z podmienionymi polami; nazwy i jednostki jak w difficulty.json, nieznane pole to błąd. */
export function aceWith(patch: Readonly<Record<string, number>>): BotDifficulty {
  return loadAce({ ...BOT_CONFIG_RAW.levels.as, ...patch });
}

export function frozenAce(): BotDifficulty {
  return loadAce(FROZEN_ACE_RAW);
}

/** Zamrożony as, który nie schodzi z czołówki i strzela do końca: zastępuje gracza, który nie ustępuje (T2). */
export function stubbornAce(): BotDifficulty {
  return loadAce({ ...FROZEN_ACE_RAW, headOnAttackEdge: 0.1 });
}

/** As po T3: od T4 to on jest punktem odniesienia i najsilniejszym przeciwnikiem w zestawie. */
export function frozenAceT3(): BotDifficulty {
  return loadAce({ ...FROZEN_ACE_RAW, ...AFTER_T3 });
}

/** As po T4, czyli same reguły, bez prób manewrów: punkt odniesienia dla T5. */
export function frozenAceT4(): BotDifficulty {
  return loadAce({ ...FROZEN_ACE_RAW, ...AFTER_T3, ...AFTER_T4 });
}

/** As po T5: próby manewrów, ale w strefie krąży jeszcze ciasno i wolno. Punkt odniesienia dla T7. */
export function frozenAceT5(): BotDifficulty {
  return loadAce({ ...FROZEN_ACE_RAW, ...AFTER_T3, ...AFTER_T4, ...AFTER_T5 });
}

function loadAce(as: Record<string, number>): BotDifficulty {
  return loadBotConfig({ ...BOT_CONFIG_RAW, levels: { ...BOT_CONFIG_RAW.levels, as } }, 'wariant asa').levels.as;
}

/** Uruchamia `run` z podmienionymi poziomami botów; tylko do sond i testów. */
export function withLevels<T>(replaced: Partial<Record<DifficultyLevel, BotDifficulty>>, run: () => T): T {
  const original = { ...BOT_CONFIG.levels };
  Object.assign(BOT_CONFIG.levels, replaced);
  try {
    return run();
  } finally {
    Object.assign(BOT_CONFIG.levels, original);
  }
}
