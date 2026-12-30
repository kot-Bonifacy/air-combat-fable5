import {
  createRng,
  emplacementBasePositions,
  RUNWAY_HALF_LENGTH_M,
  SEA_LEVEL_M,
  type Terrain,
  worldToAirfield,
} from '@air-combat/shared';
import { RELIEF_HALF_M, RELIEF_NODES, RELIEF_STEP_M } from './island-relief';
import { type DrawnTerrain, drawnTerrainHeightM } from './wreck-pose';

// Rozmieszczenie drzew, krzewów i głazów oraz progi szczegółów (docs/grafika-v3-rtx.md, etap W10) — czysta logika bez WebGL,
// rysuje `forest.ts`. Rośliny są ozdobą po stronie klienta: bez kolizji i bez synchronizacji w sieci.

/** Kolejność drzew = kolejność klatek w atlasie obrazków (tools/blender/flora.py). */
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
export const BUSH_NAMES = ['bush_a', 'bush_b', 'bush_c'] as const;
export const BOULDER_NAMES = ['boulder_a', 'boulder_b', 'boulder_c', 'boulder_d'] as const;
/** Wszystkie modele; `Plant.kind` to indeks w tej tablicy. */
export const PLANT_NAMES = [...TREE_NAMES, ...BUSH_NAMES, ...BOULDER_NAMES] as const;
const FIRST_BUSH = TREE_NAMES.length;
const FIRST_BOULDER = FIRST_BUSH + BUSH_NAMES.length;

/**
 * Do jakiej odległości [m] sięga poziom bliski, średni i daleki. Dalej drzewa są obrazkami, a krzewy i głazy znikają.
 * 0 = tego poziomu nie ma (i nie pobiera się jego plików).
 */
export type LevelLimits = readonly [near: number, mid: number, far: number];

export interface PlantDetail {
  trees: LevelLimits;
  /** Krzewy i głazy. */
  small: LevelLimits;
  /** Krzewów na każde drzewo zagajnika. */
  bushesPerTree: number;
  boulders: number;
  /** Bok atlasów [tys. px]. */
  atlas: 1 | 2;
  /** Bok mapy cieni na gruncie [px]. */
  shadowPx: number;
}

/** Według `plantDetail` z presetu. „Niska” ma średni poziom tylko tuż przy kamerze, bo to trzy razy więcej trójkątów niż w G1. */
export const PLANT_DETAIL: readonly [PlantDetail, PlantDetail, PlantDetail, PlantDetail] = [
  { trees: [0, 25, 110], small: [0, 0, 0], bushesPerTree: 0, boulders: 0, atlas: 1, shadowPx: 2048 },
  { trees: [0, 25, 160], small: [0, 50, 350], bushesPerTree: 0, boulders: 2_000, atlas: 2, shadowPx: 4096 },
  { trees: [30, 80, 320], small: [30, 90, 400], bushesPerTree: 0.25, boulders: 4_000, atlas: 2, shadowPx: 4096 },
  { trees: [45, 110, 450], small: [35, 95, 450], bushesPerTree: 0.25, boulders: 8_000, atlas: 2, shadowPx: 8192 },
];

/** Na tym ułamku odległości przed progiem i za nim oba poziomy przenikają się piksel po pikselu. */
export const LEVEL_BLEND = 0.12;

/** Udział dalszego poziomu przy progu `limitM`; to samo liczy shader (`farShare` w plant-material.ts). */
export function farShare(distanceM: number, limitM: number): number {
  if (limitM <= 0) return 1;
  return Math.min(1, Math.max(0, (distanceM / limitM - 1 + LEVEL_BLEND) / (2 * LEVEL_BLEND)));
}

/** Odległości [m], między którymi poziom (0–2) może się pokazać, gdy kamera przesunie się jeszcze o `marginM`; null = nigdy. */
export function levelSpan(limits: LevelLimits, level: 0 | 1 | 2, marginM: number): [fromM: number, toM: number] | null {
  if (limits[level] <= 0) return null;
  const from = level === 0 ? 0 : limits[(level - 1) as 0 | 1];
  return [from * (1 - LEVEL_BLEND) - marginM, limits[level] * (1 + LEVEL_BLEND) + marginM];
}

/** Bok kafla lasu [m]: kafle za daleko i poza kadrem odpadają w całości. */
export const TILE_SIZE_M = 100;

/** Pas wysokości terenu, w którym sadzimy: nad plażą i poniżej linii skały. */
const MIN_TERRAIN_H = SEA_LEVEL_M + 18;
const MAX_TERRAIN_H = 400;
/** Maks. nachylenie (tan kąta) — drzewa na łagodnych stokach, nie na klifach. */
const MAX_SLOPE = 0.6;
/** Powyżej tej wysokości [m] rosną prawie same iglaki. */
const BROADLEAF_MAX_H = 200;
/** Najwyższy udział skały i piargu w gruncie pod drzewem [0..15]. */
const MAX_BARE = 4;
const PLACEMENT_HALF_M = 3_000;
/** Wszystkie rośliny i ich cienie mieszczą się w kwadracie o tylu metrach w każdą stronę od środka wyspy. */
export const FOREST_SHADOW_HALF_M = 3_200;
const SCALE_JITTER = 0.25;
/** Najmniejszy odstęp pni [m] — korony (5–15 m) zachodzą na siebie, ale pnie się nie zlewają. */
const MIN_SPACING_M = 4.4;
/** Zagajnik: liczba drzew i średnia powierzchnia na drzewo [m²]. */
const GROVE_TREES_MIN = 40;
const GROVE_TREES_MAX = 800;
const GROVE_AREA_PER_TREE_M2 = 52;
/** Wokół stanowisk AA drzewa są wycięte [m], żeby nie zarastały luf. */
const CLEARING_M = 14;
/** Wolny pas pod torem podejścia: od progu tyle metrów, połowa szerokości przy progu i jej przyrost na metr. */
const APPROACH = { lengthM: 2_500, halfWidthM: 75, spread: 0.1 } as const;
const SEED = 0x0f1069; // jedno z najlepszych na czterdzieści: rzadkie skupiska zagajników, a to one wyznaczają najdłuższą klatkę

export interface Plant {
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
  /** Mnożnik jasności — sąsiednie drzewa nie są identyczne. */
  tint: number;
  /** Indeks w PLANT_NAMES. */
  kind: number;
}

/** Kafel = ciągły zakres roślin [start, end) i sfera otaczająca. */
export interface Tile {
  start: number;
  end: number;
  x: number;
  y: number;
  z: number;
  radius: number;
}

/** Skała i piarg z `island-cover-v2.bin` (tools/island-relief.ts): bajt na węzeł rzeźby, po 4 bity. */
export type GroundCover = Uint8Array;

export function coverAt(cover: GroundCover, x: number, z: number): { bare: number; scree: number } {
  const [ix, iz] = [x, z].map((v) => Math.round((v + RELIEF_HALF_M) / RELIEF_STEP_M)) as [number, number];
  const byte = cover[iz * RELIEF_NODES + ix] ?? 0;
  return { bare: byte >> 4, scree: byte & 15 };
}

function slopeAt(terrain: Terrain, x: number, z: number): number {
  const d = 24;
  const dhx = terrain.heightAt(x + d, z) - terrain.heightAt(x - d, z);
  const dhz = terrain.heightAt(x, z + d) - terrain.heightAt(x, z - d);
  return Math.hypot(dhx, dhz) / (2 * d);
}

function underApproach(x: number, z: number): boolean {
  const { along, across } = worldToAirfield(x, z);
  const beyond = Math.abs(along) - RUNWAY_HALF_LENGTH_M;
  return beyond < APPROACH.lengthM && Math.abs(across) < APPROACH.halfWidthM + APPROACH.spread * Math.max(0, beyond);
}

/** Warunki dla drzew i krzewów, od najtańszego. */
function plantable(terrain: Terrain, cover: GroundCover, x: number, z: number): boolean {
  const h = terrain.heightAt(x, z);
  if (h < MIN_TERRAIN_H || h > MAX_TERRAIN_H) return false;
  const { bare, scree } = coverAt(cover, x, z);
  // poniżej 60 m n.p.m. „piarg” z maski to rośliny na piasku, więc nie przeszkadza
  if (bare + (h > 60 ? scree : 0) > MAX_BARE) return false;
  return slopeAt(terrain, x, z) <= MAX_SLOPE && !underApproach(x, z);
}

/** Zajęte miejsca: pole o boku odstęp/√2 mieści najwyżej jeden pień, więc wystarczy zwykła tablica. */
class Trunks {
  private readonly cellM = MIN_SPACING_M / Math.SQRT2;
  private readonly side = Math.ceil((2 * FOREST_SHADOW_HALF_M) / this.cellM);
  private readonly cells = new Int32Array(this.side * this.side);
  private readonly at: Plant[] = [];

  private cell(v: number): number {
    return Math.floor((v + FOREST_SHADOW_HALF_M) / this.cellM);
  }

  add(plant: Plant): void {
    this.at.push(plant);
    this.cells[this.cell(plant.z) * this.side + this.cell(plant.x)] = this.at.length;
  }

  near(x: number, z: number, distanceM: number): boolean {
    const reach = Math.ceil(distanceM / this.cellM);
    const [cx, cz] = [this.cell(x), this.cell(z)];
    for (let j = cz - reach; j <= cz + reach; j++)
      for (let i = cx - reach; i <= cx + reach; i++) {
        const id = this.cells[j * this.side + i]!;
        if (id === 0) continue; // prawie zawsze; odczyt spoza tablicy byłby dziesięć razy wolniejszy
        const t = this.at[id - 1]!;
        if ((t.x - x) ** 2 + (t.z - z) ** 2 < distanceM * distanceM) return true;
      }
    return false;
  }
}

/** Elipsa o losowym wydłużeniu i kierunku — zagajniki nie są kołami. */
interface Grove {
  x: number;
  z: number;
  size: number;
  radius: number;
  stretch: number;
  dir: number;
}

function inGrove(g: Grove, angle: number, r: number): [x: number, z: number] {
  const u = Math.cos(angle) * r * g.stretch;
  const v = (Math.sin(angle) * r) / g.stretch;
  return [g.x + u * Math.cos(g.dir) - v * Math.sin(g.dir), g.z + u * Math.sin(g.dir) + v * Math.cos(g.dir)];
}

export interface Planting {
  trees: Plant[];
  bushes: Plant[];
  boulders: Plant[];
}

/** Wysokość podstawy: krzew i głaz są niskie i szerokie, więc na stoku wchodzą głębiej, żeby nie wisiały od strony doliny. */
export function plantHeightM(terrain: DrawnTerrain, plant: Pick<Plant, 'x' | 'z' | 'kind' | 'scale'>): number {
  const { x, z, kind, scale } = plant;
  const h = drawnTerrainHeightM(terrain, x, z);
  if (kind < FIRST_BUSH) return h; // pień sam sięga pół metra pod ziemię
  const reach = (kind < FIRST_BOULDER ? 0.5 : 1.1) * scale;
  const at = (dx: number, dz: number): number => drawnTerrainHeightM(terrain, x + dx * reach, z + dz * reach);
  return Math.min(h, (at(1, 0) + at(-1, 0)) / 2, (at(0, 1) + at(0, -1)) / 2) - 0.5 * Math.hypot(at(1, 0) - at(-1, 0), at(0, 1) - at(0, -1)) * 0.6;
}

/**
 * Drzewa zagajnik po zagajniku, aż do `treeCount`, krzewy na ich skrajach i głazy na stokach. Mniejsza liczba daje POCZĄTEK tej
 * samej listy, więc niższy preset ma mniej zagajników, ale każdy tak samo gęsty (rzadkie pojedyncze drzewa nie wyglądają jak
 * las). Miejsca wybiera teren gry, a rysowany daje tylko wysokość: las jest taki sam na każdym poziomie.
 */
export function plantIsland(
  terrain: DrawnTerrain,
  cover: GroundCover,
  treeCount: number,
  { bushesPerTree, boulders: boulderCount }: Pick<PlantDetail, 'bushesPerTree' | 'boulders'> = PLANT_DETAIL[0],
): Planting {
  const rng = createRng(SEED);
  const guns = emplacementBasePositions(terrain);
  const byGun = (x: number, z: number): boolean => guns.some((g) => Math.hypot(g.x - x, g.z - z) < CLEARING_M);
  const trunks = new Trunks();
  const groves: Grove[] = [];
  const trees: Plant[] = [];
  const planted = (x: number, z: number, rotY: number, scale: number, tint: number, kind: number): Plant => {
    const plant = { x, y: 0, z, rotY, scale, tint, kind };
    plant.y = plantHeightM(terrain, plant);
    return plant;
  };

  for (let guard = 0; trees.length < treeCount && guard < 20_000; guard++) {
    const x0 = (rng() * 2 - 1) * PLACEMENT_HALF_M;
    const z0 = (rng() * 2 - 1) * PLACEMENT_HALF_M;
    if (!plantable(terrain, cover, x0, z0)) continue;
    const size = GROVE_TREES_MIN + rng() * rng() * (GROVE_TREES_MAX - GROVE_TREES_MIN);
    const grove = {
      x: x0,
      z: z0,
      size,
      stretch: 1 + rng() * 1.2,
      radius: Math.sqrt((size * GROVE_AREA_PER_TREE_M2) / Math.PI),
      dir: rng() * Math.PI,
    };
    groves.push(grove);
    const broadleafShare = terrain.heightAt(x0, z0) > BROADLEAF_MAX_H ? 0.06 : rng() * 0.6;
    for (let k = 0; k < size && trees.length < treeCount; k++) {
      const [x, z] = inGrove(grove, rng() * Math.PI * 2, grove.radius * rng() ** 0.6); // gęściej w środku, postrzępiony brzeg
      const rotY = rng() * Math.PI * 2;
      const scale = 1 + (rng() * 2 - 1) * SCALE_JITTER;
      const tint = 0.85 + rng() * 0.3;
      const broad = rng() < broadleafShare;
      const kind = broad
        ? CONIFER_COUNT + Math.floor(rng() * (TREE_NAMES.length - CONIFER_COUNT))
        : Math.floor(rng() * CONIFER_COUNT);
      if (Math.max(Math.abs(x), Math.abs(z)) > PLACEMENT_HALF_M) continue;
      if (trunks.near(x, z, MIN_SPACING_M) || !plantable(terrain, cover, x, z) || byGun(x, z)) continue;
      const tree = planted(x, z, rotY, scale, tint, kind);
      trees.push(tree);
      trunks.add(tree);
    }
  }

  const bushes: Plant[] = [];
  if (bushesPerTree > 0)
    groves.forEach((grove, i) => {
      const own = createRng(SEED + 1 + i); // osobno na zagajnik, żeby ich krzewy nie zależały od poziomu
      for (let k = 0; k < grove.size * bushesPerTree; k++) {
        const [x, z] = inGrove(grove, own() * Math.PI * 2, grove.radius * (0.8 + 0.45 * own()));
        const [rotY, scale, tint] = [own() * Math.PI * 2, 0.7 + 0.7 * own(), 0.85 + 0.3 * own()];
        const kind = FIRST_BUSH + Math.floor(own() * BUSH_NAMES.length);
        if (Math.max(Math.abs(x), Math.abs(z)) > PLACEMENT_HALF_M) continue;
        if (trunks.near(x, z, 1.8) || !plantable(terrain, cover, x, z) || byGun(x, z)) continue;
        bushes.push(planted(x, z, rotY, scale, tint, kind));
      }
    });

  const boulders: Plant[] = [];
  const roll = createRng(SEED - 1);
  for (let guard = 0; boulders.length < boulderCount && guard < 200_000; guard++) {
    const x0 = (roll() * 2 - 1) * PLACEMENT_HALF_M;
    const z0 = (roll() * 2 - 1) * PLACEMENT_HALF_M;
    const chance = roll();
    const h0 = terrain.heightAt(x0, z0);
    if (h0 < MIN_TERRAIN_H) continue;
    const { bare, scree } = coverAt(cover, x0, z0);
    // leżą na piargu i pod ścianami, a na łące pojedyncze; na samej skale nie widać ich na tle
    if (chance > (h0 > 60 ? 0.06 * scree : 0) + (bare > 1 && bare < 11 ? 0.5 : 0) + 0.02) continue;
    const slope = slopeAt(terrain, x0, z0);
    if (slope < 0.12 || slope > 0.95) continue;
    const biggest = 0.8 + 2 * roll() ** 3;
    for (let k = Math.floor(1 + 7 * roll() ** 2); k > 0 && boulders.length < boulderCount; k--) {
      const [angle, r] = [roll() * Math.PI * 2, 14 * Math.sqrt(roll())];
      const [x, z] = [x0 + Math.cos(angle) * r, z0 + Math.sin(angle) * r];
      const [rotY, scale, tint] = [roll() * Math.PI * 2, biggest * (0.35 + 0.65 * roll()), 0.85 + 0.3 * roll()];
      const kind = FIRST_BOULDER + Math.floor(roll() * BOULDER_NAMES.length);
      if (terrain.heightAt(x, z) < MIN_TERRAIN_H || underApproach(x, z) || byGun(x, z)) continue;
      boulders.push(planted(x, z, rotY, scale, tint, kind));
    }
  }
  return { trees, bushes, boulders };
}

/** Test, czy kula o środku (dx, dy, dz) od kamery, odległa o `away`, wchodzi w stożek widzenia wokół `ahead`. */
export function viewCone(
  { x: ax, y: ay, z: az }: { x: number; y: number; z: number },
  halfAngle: number,
): (dx: number, dy: number, dz: number, away: number, radius: number) => boolean {
  const cone = Math.min(Math.PI / 2, halfAngle);
  const [cos, sin] = [Math.cos(cone), Math.sin(cone)];
  return (dx, dy, dz, away, radius) => {
    const along = dx * ax + dy * ay + dz * az;
    return away < radius || Math.sqrt(Math.max(0, away * away - along * along)) * cos - along * sin < radius;
  };
}

/** Układa rośliny kaflami (w miejscu) i zwraca kafle. `marginM` = zapas sfery na wysokość i koronę. */
export function tileForest(plants: Plant[], marginM: number): Tile[] {
  const tileOf = (t: Plant): number =>
    (Math.floor(t.z / TILE_SIZE_M) + 512) * 1024 + Math.floor(t.x / TILE_SIZE_M) + 512;
  const ids = new Map(plants.map((t) => [t, tileOf(t)]));
  plants.sort((a, b) => ids.get(a)! - ids.get(b)!);
  const tiles: Tile[] = [];
  for (let start = 0; start < plants.length; ) {
    const id = ids.get(plants[start]!)!;
    const [low, high] = [
      [Infinity, Infinity, Infinity],
      [-Infinity, -Infinity, -Infinity],
    ] as [number[], number[]];
    let end = start;
    for (; end < plants.length && ids.get(plants[end]!) === id; end++) {
      const { x, y, z } = plants[end]!;
      [x, y, z].forEach((v, axis) => {
        low[axis] = Math.min(low[axis]!, v);
        high[axis] = Math.max(high[axis]!, v);
      });
    }
    const [x, y, z] = low.map((v, axis) => (v + high[axis]!) / 2) as [number, number, number];
    tiles.push({ start, end, x, y, z, radius: Math.hypot(high[0]! - x, high[1]! - y, high[2]! - z) + marginM });
    start = end;
  }
  return tiles;
}
