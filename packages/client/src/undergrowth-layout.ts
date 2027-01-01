import { createRng } from '@air-combat/shared';

// Trawa, paprocie i kamyki (docs/grafika-v3-rtx.md, etap W11), czysta logika bez WebGL: jeden wzór kwadratu 8 × 8 m powtarza się
// w siatce świata wokół kamery, a czy w danym miejscu coś rośnie, sprawdza dopiero karta w mapie gruntu (ground-survey.ts).
// Każda kępa ma własny zasięg i przed nim płynnie maleje do zera, więc gęstość spada z odległością bez żadnego progu.

/** Bok kwadratu [m]. */
export const PATCH_M = 8;
/** Na tym ułamku własnego zasięgu kępa zaczyna maleć (to samo w undergrowth-material.ts). */
export const FADE_FROM = 0.55;
/** Jak szybko maleje gęstość za `fullM`: liczba kęp na metr ~ odległość^(−THINNING). */
const THINNING = 1.5;
/** Pasma odległości; dalsze rysują krótszy początek listy kęp. */
export const BANDS = 5;

export interface Spread {
  /** Ile w jednym kwadracie. */
  count: number;
  /** Do tej odległości stoją wszystkie [m]. */
  fullM: number;
  /** Dalej nie ma nic [m]. */
  reachM: number;
}

export type Growth = 'grass' | 'fern' | 'stone';
export type UndergrowthDetail = Record<Growth, Spread>;

/** Według `undergrowth` z presetu; 0 = brak. */
export const UNDERGROWTH: readonly (UndergrowthDetail | null)[] = [
  null,
  {
    grass: { count: 130, fullM: 32, reachM: 150 },
    fern: { count: 14, fullM: 24, reachM: 60 },
    stone: { count: 40, fullM: 28, reachM: 110 },
  },
  {
    grass: { count: 160, fullM: 46, reachM: 300 },
    fern: { count: 20, fullM: 32, reachM: 130 },
    stone: { count: 70, fullM: 40, reachM: 200 },
  },
];

/** Zasięg [m] kępy o miejscu `rank` (0..1) na liście od najdalej widocznych; `spread` 0..1 rozmywa skraj całego kręgu. */
export function reachOf(rank: number, spread: number, { reachM, fullM }: Spread): number {
  return Math.min(fullM * Math.max(rank, 1e-6) ** (-1 / THINNING), reachM * (0.7 + 0.3 * spread));
}

/** Wielkość kępy (0..1) w odległości `awayM`; to samo liczy shader. */
export function lifeAt(awayM: number, ownReachM: number): number {
  const t = Math.min(1, Math.max(0, (awayM / ownReachM - FADE_FROM) / (1 - FADE_FROM)));
  return 1 - t * t * (3 - 2 * t);
}

/** Od jakiej odległości [m] zaczyna się każde pasmo. */
export const bandEdges = ({ grass: { reachM, fullM } }: UndergrowthDetail): number[] =>
  Array.from({ length: BANDS }, (_, k) => (k === 0 ? 0 : fullM * (reachM / fullM) ** ((k - 1) / (BANDS - 1))));

/** Kępa: miejsce w kwadracie względem środka [m], zasięg [m], losowa liczba 0..1, obrót i wielkość. */
export interface Sprout {
  x: number;
  z: number;
  reachM: number;
  seed: number;
  turn: number;
  size: number;
}

/** Kępy jednego kwadratu, od najdalej widocznych; miejsca równomierne (ciąg o małej rozbieżności), więc każdy początek listy też. */
export function sproutPatch(spread: Spread, seed: number): Sprout[] {
  const { count } = spread;
  const rng = createRng(seed);
  const [x0, z0] = [rng(), rng()];
  return Array.from({ length: count }, (_, i) => {
    const [u, v] = [(x0 + i * 0.7548776662) % 1, (z0 + i * 0.5698402909) % 1];
    return {
      x: (u - 0.5 + (0.6 * (rng() - 0.5)) / Math.sqrt(count)) * PATCH_M,
      z: (v - 0.5 + (0.6 * (rng() - 0.5)) / Math.sqrt(count)) * PATCH_M,
      reachM: reachOf((i + 0.5) / count, rng(), spread),
      seed: rng(),
      turn: rng() * 2 * Math.PI,
      size: rng(),
    };
  }).sort((a, b) => b.reachM - a.reachM);
}

/** Ile pierwszych kęp trzeba narysować od danej odległości. */
export const visibleFrom = (sprouts: readonly Sprout[], fromM: number): number => sprouts.filter((s) => s.reachM > fromM).length;
