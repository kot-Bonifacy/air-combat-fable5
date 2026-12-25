import type { DifficultyLevel, MatchMode } from '@air-combat/shared';
import { t, type MessageKey } from './i18n';

// Zlokalizowane nazwy wartości, wspólne dla menu i tabeli wyników.

const DIFFICULTY_KEY: Record<DifficultyLevel, MessageKey> = {
  latwy: 'diff.latwy',
  normalny: 'diff.normalny',
  trudny: 'diff.trudny',
  as: 'diff.as',
};
const TEAM_KEYS: readonly MessageKey[] = ['team.a', 'team.b'];

export function difficultyLabelOf(level: DifficultyLevel): string {
  return t(DIFFICULTY_KEY[level]);
}

export function modeLabelOf(mode: MatchMode): string {
  return t(mode === 'team' ? 'mode.team' : 'mode.ffa');
}

export function teamLabelOf(faction: number): string {
  const key = TEAM_KEYS[faction];
  return key ? t(key) : t('team.n', { n: faction + 1 });
}
