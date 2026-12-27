import {
  DIFFICULTY_LEVELS,
  MAX_PLAYERS_PER_ROOM,
  PLANE_TYPES,
  type DifficultyLevel,
  type MatchMode,
  type PlaneType,
} from '@air-combat/shared';

// Ustawienia „Walki z botami” bez DOM i bez sieci.

export interface SoloSetup {
  /** true = gracz tylko ogląda, a na jego miejscu leci jeszcze jeden bot. Liczby niżej nadal nie liczą gracza. */
  observe: boolean;
  mode: MatchMode;
  enemies: number;
  /** Tylko w trybie drużynowym. */
  allies: number;
  difficulty: DifficultyLevel;
  /** null = każdy bot dostaje wylosowany samolot. */
  botPlane: PlaneType | null;
}

export interface BotOrder {
  team?: number;
  difficulty: DifficultyLevel;
  plane: PlaneType;
}

/** Bez gracza, który zajmuje jedno miejsce, albo bez bota, który go zastępuje. */
export const MAX_SOLO_BOTS = MAX_PLAYERS_PER_ROOM - 1;
/** Drużyna gracza: pierwszy w nowym pokoju zawsze trafia do niej. */
const OWN_TEAM = 0;
const ENEMY_TEAM = 1;

export const DEFAULT_SOLO: SoloSetup = {
  observe: false,
  mode: 'ffa',
  enemies: 3,
  allies: 1,
  difficulty: 'normalny',
  botPlane: null,
};

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  return typeof raw === 'number' && Number.isInteger(raw) ? Math.min(max, Math.max(min, raw)) : fallback;
}

/** Odczyt z localStorage: każde pole osobno, nieznane wartości zastępuje domyślna. */
export function sanitizeSolo(raw: unknown): SoloSetup {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return withMode(
    {
      observe: r['observe'] === true,
      mode: 'ffa',
      enemies: clampInt(r['enemies'], 1, MAX_SOLO_BOTS, DEFAULT_SOLO.enemies),
      allies: clampInt(r['allies'], 0, MAX_SOLO_BOTS - 1, DEFAULT_SOLO.allies),
      difficulty: DIFFICULTY_LEVELS.find((level) => level === r['difficulty']) ?? DEFAULT_SOLO.difficulty,
      botPlane: PLANE_TYPES.find((type) => type === r['botPlane']) ?? null,
    },
    r['mode'] === 'team' ? 'team' : 'ffa',
  );
}

export function withMode(setup: SoloSetup, mode: MatchMode): SoloSetup {
  const allies = mode === 'team' ? Math.min(setup.allies, MAX_SOLO_BOTS - setup.enemies) : setup.allies;
  return { ...setup, mode, allies };
}

/** Zmiana liczby przeciwników; gdy brakuje miejsc, ubywa sojuszników. */
export function stepEnemies(setup: SoloSetup, step: -1 | 1): SoloSetup {
  const enemies = clampInt(setup.enemies + step, 1, MAX_SOLO_BOTS, 1);
  return withMode({ ...setup, enemies }, setup.mode);
}

/** Zmiana liczby sojuszników; gdy brakuje miejsc, ubywa przeciwników (jeden zostaje zawsze). */
export function stepAllies(setup: SoloSetup, step: -1 | 1): SoloSetup {
  const allies = clampInt(setup.allies + step, 0, MAX_SOLO_BOTS - 1, 0);
  return { ...setup, allies, enemies: Math.min(setup.enemies, MAX_SOLO_BOTS - allies) };
}

/**
 * Boty do zamówienia na serwerze. Samoloty losuje klient: serwer losuje je z numeru bota, więc w świeżym pokoju
 * skład byłby za każdym razem ten sam. `random` zwraca [0, 1).
 */
export function soloBots(setup: SoloSetup, random: () => number): BotOrder[] {
  const { observe, mode, difficulty, botPlane } = setup;
  const stand = observe ? 1 : 0; // bot na miejscu gracza
  const bot = (team?: number): BotOrder => ({
    ...(team === undefined ? {} : { team }),
    difficulty,
    plane: botPlane ?? PLANE_TYPES[Math.floor(random() * PLANE_TYPES.length)]!,
  });
  if (mode !== 'team') return Array.from({ length: setup.enemies + stand }, () => bot());
  return [
    ...Array.from({ length: setup.allies + stand }, () => bot(OWN_TEAM)),
    ...Array.from({ length: setup.enemies }, () => bot(ENEMY_TEAM)),
  ];
}
