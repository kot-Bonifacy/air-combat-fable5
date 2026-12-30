import type { DifficultyLevel, MatchMode } from '@air-combat/shared';
import type { GraphicsQuality } from './graphics-quality';
import { t, type MessageKey } from './i18n';

// Zlokalizowane nazwy wartości, wspólne dla menu i tabeli wyników.

const DIFFICULTY_KEY: Record<DifficultyLevel, MessageKey> = {
  latwy: 'diff.latwy',
  normalny: 'diff.normalny',
  trudny: 'diff.trudny',
  as: 'diff.as',
};
const QUALITY_KEY: Record<GraphicsQuality, MessageKey> = {
  low: 'quality.low',
  medium: 'quality.medium',
  high: 'quality.high',
  ultra: 'quality.ultra',
};
const TEAM_KEYS: readonly MessageKey[] = ['team.a', 'team.b'];

export function difficultyLabelOf(level: DifficultyLevel): string {
  return t(DIFFICULTY_KEY[level]);
}

export function qualityLabelOf(quality: GraphicsQuality): string {
  return t(QUALITY_KEY[quality]);
}

export function modeLabelOf(mode: MatchMode): string {
  return t(mode === 'team' ? 'mode.team' : 'mode.ffa');
}

export function teamLabelOf(faction: number): string {
  const key = TEAM_KEYS[faction];
  return key ? t(key) : t('team.n', { n: faction + 1 });
}

export function roleLabelOf(observe: boolean): string {
  return t(observe ? 'role.observer' : 'role.pilot');
}

const BOT_PREFIX = '[BOT] ';

/** Nazwa pilota w HUD-zie: bez przedrostka, który serwer dokleja botom. */
export function pilotNameOf(nick: string, isBot: boolean): string {
  return isBot && nick.startsWith(BOT_PREFIX) ? nick.slice(BOT_PREFIX.length) : nick;
}
