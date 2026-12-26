import { BOT_CONFIG, type BotDifficulty, type DifficultyLevel } from '@air-combat/shared';

// Dawny poziom „trudny” (do 2026-12-26), już nie do wyboru w grze. Zostaje napastnikiem odniesienia w sondzie obrony, żeby
// wyniki dało się porównywać z tabelami w docs/bot-as-v2.md.

/** Miejsce w konfiguracji, które na czas sondy zajmuje dawny „trudny”. */
export const OLD_HARD_SLOT = 'normalny' satisfies DifficultyLevel;

const DEG_TO_RAD = Math.PI / 180;

/** Uruchamia `run` z dawnym „trudnym” pod nazwą `OLD_HARD_SLOT`; tylko do sond i testów. */
export function withOldHard<T>(run: () => T): T {
  const original = BOT_CONFIG.levels[OLD_HARD_SLOT];
  const oldHard: BotDifficulty = {
    ...original,
    reactionTimeS: 0.15,
    aimErrorRad: 0.5 * DEG_TO_RAD,
    maxG: 8,
    throttle: 1,
    fireRangeM: 550,
    fireConeRad: 4 * DEG_TO_RAD,
    hitReactionDelayS: 0.5,
    steadyAimFrac: 1,
  };
  BOT_CONFIG.levels[OLD_HARD_SLOT] = oldHard;
  try {
    return run();
  } finally {
    BOT_CONFIG.levels[OLD_HARD_SLOT] = original;
  }
}
