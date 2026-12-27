import { emplacementBasePositions, SEA_LEVEL_M, type Terrain } from '@air-combat/shared';
import { type DrawnTerrain, drawnTerrainHeightM } from './wreck-pose';

// Rozmieszczenie lasu i podział na poziomy szczegółów — czysta logika bez WebGL (rysuje `forest.ts`).
// Drzewa są ozdobą po stronie klienta: bez kolizji i bez synchronizacji w sieci.

/** Kolejność drzew = kolejność klatek w atlasie impostorów (tools/blender/trees.py). */
export const TREE_NAMES = [
  'fir_a',
  'fir_b',
  'fir_c',
  'pine_a',
  'pine_b',
  'pine_c',
  'broadleaf',
] as const;
/** Pierwsze `CONIFER_COUNT` drzew to iglaki, reszta liściaste. */
const CONIFER_COUNT = 6;

/** Od tej odległości [m] wchodzi LOD1, a dalej impostor (docs/grafika-v2-blender.md §4). */
export const TREE_LOD_DISTANCES_M = [220, 900] as const;
/** Histereza progów — drzewo na granicy nie przeskakuje przy każdym przeliczeniu. */
const LOD_HYSTERESIS = 0.06;

/** Bok kafla lasu [m]: kafel poza kadrem nie jest rysowany. */
export const TILE_SIZE_M = 400;

/** Pas wysokości terenu, w którym sadzimy: nad plażą i poniżej linii skały (~440 m w shaderze). */
const MIN_TERRAIN_H = SEA_LEVEL_M + 18;
const MAX_TERRAIN_H = 380;
/** Maks. nachylenie (tan kąta) — drzewa na łagodnych stokach, nie na klifach. */
const MAX_SLOPE = 0.55;
/** Powyżej tej wysokości [m] rosną prawie same iglaki. */
const BROADLEAF_MAX_H = 200;
const PLACEMENT_HALF_M = 3_000;
const SCALE_JITTER = 0.25;
/** Najmniejszy odstęp pni [m] — korony (5–15 m) zachodzą na siebie, ale pnie się nie zlewają. */
const MIN_SPACING_M = 6.5;
/** Zagajnik: liczba drzew i średnia powierzchnia na drzewo [m²]. */
const GROVE_TREES_MIN = 40;
const GROVE_TREES_MAX = 420;
const GROVE_AREA_PER_TREE_M2 = 130;
/** Wokół stanowisk AA drzewa są wycięte [m], żeby nie zarastały luf. */
const CLEARING_M = 14;
const SEED = 0x0f0235;

export interface Tree {
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
  /** Mnożnik jasności — sąsiednie drzewa nie są identyczne. */
  tint: number;
  /** Indeks w TREE_NAMES. */
  kind: number;
}

/** Kafel = ciągły zakres drzew [start, end) i sfera otaczająca. */
export interface Tile {
  start: number;
  end: number;
  x: number;
  y: number;
  z: number;
  radius: number;
}

/** mulberry32 — deterministyczny RNG: ten sam las u wszystkich graczy. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function plantable(terrain: Terrain, x: number, z: number): boolean {
  const h = terrain.heightAt(x, z);
  if (h < MIN_TERRAIN_H || h > MAX_TERRAIN_H) return false;
  const d = 24;
  const dhx = terrain.heightAt(x + d, z) - terrain.heightAt(x - d, z);
  const dhz = terrain.heightAt(x, z + d) - terrain.heightAt(x, z - d);
  return Math.hypot(dhx, dhz) / (2 * d) <= MAX_SLOPE;
}

/**
 * Drzewa zagajnik po zagajniku, aż do `count`. Mniejsza liczba daje POCZĄTEK tej samej listy, więc niższy
 * preset ma mniej zagajników, ale każdy tak samo gęsty (rzadkie pojedyncze drzewa nie wyglądają jak las). Miejsca wybiera
 * teren gry, a rysowany daje tylko wysokość pnia: las jest taki sam na każdym poziomie.
 */
export function plantForest(terrain: DrawnTerrain, count: number): Tree[] {
  const rng = mulberry32(SEED);
  const trees: Tree[] = [];
  const cells = new Map<string, Tree[]>();
  const guns = emplacementBasePositions(terrain);
  const cellKey = (cx: number, cz: number): string => `${String(cx)},${String(cz)}`;
  const crowded = (x: number, z: number): boolean => {
    const cx = Math.floor(x / MIN_SPACING_M);
    const cz = Math.floor(z / MIN_SPACING_M);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const t of cells.get(cellKey(cx + i, cz + j)) ?? [])
          if (Math.hypot(t.x - x, t.z - z) < MIN_SPACING_M) return true;
    return false;
  };

  for (let guard = 0; trees.length < count && guard < 4_000; guard++) {
    const cx = (rng() * 2 - 1) * PLACEMENT_HALF_M;
    const cz = (rng() * 2 - 1) * PLACEMENT_HALF_M;
    if (!plantable(terrain, cx, cz)) continue;
    const size = GROVE_TREES_MIN + rng() * rng() * (GROVE_TREES_MAX - GROVE_TREES_MIN);
    // elipsa o losowym wydłużeniu i kierunku — zagajniki nie są kołami
    const stretch = 1 + rng() * 1.2;
    const radius = Math.sqrt((size * GROVE_AREA_PER_TREE_M2) / Math.PI);
    const dir = rng() * Math.PI;
    const broadleafShare = terrain.heightAt(cx, cz) > BROADLEAF_MAX_H ? 0.06 : rng() * 0.6;
    for (let k = 0; k < size && trees.length < count; k++) {
      const ang = rng() * Math.PI * 2;
      const r = radius * rng() ** 0.6; // gęściej w środku, postrzępiony brzeg
      const u = Math.cos(ang) * r * stretch;
      const v = (Math.sin(ang) * r) / stretch;
      const x = cx + u * Math.cos(dir) - v * Math.sin(dir);
      const z = cz + u * Math.sin(dir) + v * Math.cos(dir);
      const rotY = rng() * Math.PI * 2;
      const scale = 1 + (rng() * 2 - 1) * SCALE_JITTER;
      const tint = 0.85 + rng() * 0.3;
      const broad = rng() < broadleafShare;
      const kind = broad
        ? CONIFER_COUNT + Math.floor(rng() * (TREE_NAMES.length - CONIFER_COUNT))
        : Math.floor(rng() * CONIFER_COUNT);
      if (!plantable(terrain, x, z) || crowded(x, z)) continue;
      if (guns.some((g) => Math.hypot(g.x - x, g.z - z) < CLEARING_M)) continue;
      const tree = { x, y: drawnTerrainHeightM(terrain, x, z), z, rotY, scale, tint, kind };
      trees.push(tree);
      const key = cellKey(Math.floor(x / MIN_SPACING_M), Math.floor(z / MIN_SPACING_M));
      const cell = cells.get(key);
      if (cell) cell.push(tree);
      else cells.set(key, [tree]);
    }
  }
  return trees;
}

/** Układa drzewa kaflami (w miejscu) i zwraca kafle. `marginM` = zapas sfery na wysokość i koronę drzewa. */
export function tileForest(trees: Tree[], marginM: number): Tile[] {
  const tileOf = (t: Tree): number =>
    (Math.floor(t.z / TILE_SIZE_M) + 512) * 1024 + Math.floor(t.x / TILE_SIZE_M) + 512;
  trees.sort((a, b) => tileOf(a) - tileOf(b));
  const tiles: Tile[] = [];
  for (let start = 0; start < trees.length; ) {
    const id = tileOf(trees[start]!);
    let end = start;
    while (end < trees.length && tileOf(trees[end]!) === id) end++;
    const own = trees.slice(start, end);
    const mid = (pick: (t: Tree) => number): number => {
      const values = own.map(pick);
      return (Math.min(...values) + Math.max(...values)) / 2;
    };
    const [x, y, z] = [mid((t) => t.x), mid((t) => t.y), mid((t) => t.z)];
    const reach = Math.max(...own.map((t) => Math.hypot(t.x - x, t.y - y, t.z - z)));
    tiles.push({ start, end, x, y, z, radius: reach + marginM });
    start = end;
  }
  return tiles;
}

/** Mapa cienia lasu na gruncie: kwadrat ±FOREST_SHADOW_HALF_M wokół środka wyspy. */
export const FOREST_SHADOW_PX = 1024;
export const FOREST_SHADOW_HALF_M = 3_200;
/** Długość cienia [m]; prawdziwy (słońce ok. 25° nad horyzontem) byłby dłuższy, ale zlałby się w smugi. */
const SHADOW_LENGTH_M = 26;
const SHADOW_RADIUS_M = 7;

/**
 * Rysuje cienie drzew do mapy (0 = słońce, 255 = pełny cień): pod każdym drzewem krótka smuga w stronę
 * przeciwną do słońca. `sunX`/`sunZ` = kierunek DO słońca. Wiersz 0 = najmniejsze z.
 */
export function paintForestShadow(
  trees: readonly Tree[],
  sunX: number,
  sunZ: number,
  out: Uint8Array,
): void {
  out.fill(0);
  const pxPerM = FOREST_SHADOW_PX / (2 * FOREST_SHADOW_HALF_M);
  const len = Math.hypot(sunX, sunZ) || 1;
  const r = SHADOW_RADIUS_M * pxPerM;
  for (const t of trees) {
    for (const along of [0, 0.35, 0.7, 1]) {
      const d = along * SHADOW_LENGTH_M * t.scale;
      const cx = (t.x - (sunX / len) * d + FOREST_SHADOW_HALF_M) * pxPerM - 0.5;
      const cz = (t.z - (sunZ / len) * d + FOREST_SHADOW_HALF_M) * pxPerM - 0.5;
      const strength = 1 - 0.45 * along;
      for (let j = Math.ceil(cz - 2 * r); j <= cz + 2 * r; j++)
        for (let i = Math.ceil(cx - 2 * r); i <= cx + 2 * r; i++) {
          if (i < 0 || j < 0 || i >= FOREST_SHADOW_PX || j >= FOREST_SHADOW_PX) continue;
          const falloff = Math.exp(-((i - cx) ** 2 + (j - cz) ** 2) / (r * r));
          const o = j * FOREST_SHADOW_PX + i;
          // cienie nakładają się jak kolejne warstwy, więc nigdy nie przekraczają pełnego
          out[o] = 255 - (255 - out[o]!) * (1 - 0.55 * strength * falloff);
        }
    }
  }
}

/** Poziom szczegółów dla odległości: 0, 1 albo 2 (impostor), z histerezą względem obecnego. */
export function treeLod(distanceM: number, current: number): number {
  let lod = 0;
  TREE_LOD_DISTANCES_M.forEach((limit, i) => {
    // obecny poziom trzyma się trochę dalej, niż wynika z progu
    const edge = current > i ? limit * (1 - LOD_HYSTERESIS) : limit * (1 + LOD_HYSTERESIS);
    if (distanceM > edge) lod = i + 1;
  });
  return lod;
}
