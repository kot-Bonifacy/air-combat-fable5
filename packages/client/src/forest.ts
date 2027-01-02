import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  NoColorSpace,
  type PerspectiveCamera,
  PlaneGeometry,
  RepeatWrapping,
  type Scene,
  type ShaderMaterial,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector2,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  BOULDER_NAMES,
  BUSH_NAMES,
  type GroundCover,
  type LevelLimits,
  levelSpan,
  PLANT_DETAIL,
  PLANT_NAMES,
  type Plant,
  plantHeightM,
  plantIsland,
  type Tile,
  tileForest,
  TREE_NAMES,
  viewCone,
} from './forest-layout';
import { ForestShadow, type ShadowCaster } from './forest-shadow';
import type { QualityPreset } from './graphics-quality';
import { SUN_DIR } from './island-light';
import { RELIEF_NODES } from './island-relief';
import { MAP_FILES } from './map-files';
import { impostorMaterial, PACKED_RANGE_M, plantMaterial, type PlantLight, type PlantSite, type TreeFrames } from './plant-material';
import { windUniforms } from './wind';
import { type DrawnMap, drawnTerrainHeightM } from './wreck-pose';

// Las na wyspie (docs/grafika-v3-rtx.md, etap W10): drzewa, krzewy i głazy. Modele i atlasy budują tools/blender/flora.py i boulders.py.
// Bliskie rośliny to po jednym meshu na model i poziom szczegółów, a w ich buforach są tylko te z kafli w kadrze. Obrazki
// wszystkich drzew leżą w jednym stałym buforze: czy drzewo jest dość daleko, sprawdza sam shader.

const DIR = '/models/trees/';
const LEVELS = ['near', 'mid', 'far'] as const;
export type PlantLevel = (typeof LEVELS)[number];

/** Od najbliższych, ale wszystko przed gruntem (`DRAW_ORDER` w world.ts). */
const DRAW_ORDER = { near: 0.1, mid: 0.2, far: 0.3, impostor: 0.4 } as const;
/** Zapas sfery kafla na wysokość i koronę największego drzewa [m]. */
const TILE_MARGIN_M = 42;
/**
 * Co tyle metrów lotu i stopni obrotu kamery dobierają się na nowo rośliny do rysowania; o tyle szersze są zakresy poziomów i stożek
 * widzenia. Większy zapas to rzadsza praca procesora, ale więcej trójkątów poza kadrem.
 */
export const REFRESH = { m: 8, rad: (6 * Math.PI) / 180 } as const;
/** Promień kuli wokół podstawy, w której mieści się całe drzewo [m]. */
const PLANT_REACH_M = 40;
/** Na jakim odcinku [m] mierzymy pochylenie gruntu w stronę, w którą pada cień. */
const RISE_M = { tree: 28, small: 3 } as const;
const FLOATS_PER_INSTANCE = 8;

export interface Forest {
  /** Cienie na gruncie (forest-shadow.ts) — czyta je shader terenu. */
  readonly shadow: { value: Texture };
  /** Światło i cienie na gruncie, dla nakładek leżących poza shaderem wyspy. */
  readonly site: PlantSite;
  /** Las bieżącego poziomu już stoi albo wiadomo, że go nie będzie. */
  readonly ready: boolean;
  /** Wołane po narysowaniu nowych cieni na gruncie. */
  onShadow: () => void;
  /** Wołać co klatkę po ustawieniu kamery. */
  update(camera: PerspectiveCamera, elapsedS: number): void;
  /** Zmiana presetu; stary las stoi do czasu wczytania plików nowego. */
  setQuality(preset: ForestPreset): void;
  /** Stawia rośliny na gruncie, którego kształt się zmienił. */
  settle(): void;
  /** Światło wypieczone na gruncie: drzewa stoją w cieniu tej samej góry. */
  useGroundLight(light: Texture): void;
  /** Po utracie kontekstu WebGL: mapa cieni nie ma kopii w pamięci. */
  reload(): void;
}

export type ForestPreset = Pick<QualityPreset, 'treeCount' | 'plantDetail'>;

// --- pliki -------------------------------------------------------------------------------------------------

export interface PlantFiles {
  geometry(name: string, level: PlantLevel): BufferGeometry;
  leaves: { map: Texture; detail: Texture };
  stone: { map: Texture; detail: Texture } | null;
  cards: { map: Texture; shape: Texture };
  frames: TreeFrames;
  /** Wysokość każdego modelu [m], w kolejności `PLANT_NAMES`. */
  tall: readonly number[];
}

const models = new Map<string, Promise<GLTF>>();
/** Model z dysku; każdy plik wczytuje się raz. */
export function loadGltf(url: string): Promise<GLTF> {
  let loaded = models.get(url);
  if (!loaded) {
    const draco = new DRACOLoader().setDecoderPath('/draco/');
    loaded = new GLTFLoader().setDRACOLoader(draco).loadAsync(url);
    loaded.catch(() => models.delete(url)).finally(() => draco.dispose());
    models.set(url, loaded);
  }
  return loaded;
}

/** Atlas do modelu glTF: V liczone od góry obrazu. */
export async function loadPicture(url: string, color: boolean, anisotropy: number): Promise<Texture> {
  const t = await new TextureLoader().loadAsync(url);
  t.colorSpace = color ? SRGBColorSpace : NoColorSpace;
  t.anisotropy = anisotropy;
  t.flipY = false;
  return t;
}

const pictures = new Map<string, Promise<Texture>>();
function picture(file: string, color: boolean, atlas: boolean, anisotropy: number): Promise<Texture> {
  let loaded = pictures.get(file);
  if (!loaded) {
    loaded = new TextureLoader().loadAsync(`${DIR}${file}.avif`).then((t) => {
      t.colorSpace = color ? SRGBColorSpace : NoColorSpace;
      t.anisotropy = anisotropy;
      if (atlas) {
        t.flipY = false; // glTF liczy V od góry obrazu
        t.wrapS = t.wrapT = RepeatWrapping; // kora powtarza się wzdłuż pnia
      }
      return t;
    });
    loaded.catch(() => pictures.delete(file));
    pictures.set(file, loaded);
  }
  return loaded;
}

/** Pliki potrzebne na danym poziomie; bliskie modele, krzewy i głazy pobierają się tylko tam, gdzie je widać. */
export async function loadPlants(plantDetail: QualityPreset['plantDetail']): Promise<PlantFiles> {
  const detail = PLANT_DETAIL[plantDetail];
  const size = `${String(detail.atlas)}k`;
  const sharp = detail.atlas > 1 ? 8 : 1; // odczyty pod małym kątem na zintegrowanej karcie dużo kosztują
  const files = ['trees-v2'];
  if (detail.trees[0] > 0) files.push('trees-near-v2');
  if (detail.bushesPerTree > 0) files.push('bushes-v2');
  if (detail.boulders > 0) files.push('boulders-v2');
  const [gltf, map, leafDetail, stone, stoneDetail, card, shape] = await Promise.all([
    Promise.all(files.map((file) => loadGltf(`${DIR}${file}.glb`))),
    picture(`flora-v2-color-${size}`, true, true, sharp),
    picture(`flora-v2-detail-${size}`, false, true, sharp),
    detail.boulders > 0 ? picture(`boulders-v2-color-${size}`, true, true, sharp) : null,
    detail.boulders > 0 ? picture(`boulders-v2-detail-${size}`, false, true, sharp) : null,
    picture('trees-v2-impostor', true, false, 1),
    picture('trees-v2-impostor-shape', false, false, 1),
  ]);
  const nodes = new Map<string, Mesh>();
  for (const { scene } of gltf)
    scene.traverse((o) => {
      if (o instanceof Mesh) nodes.set(o.name, o);
    });
  const node = (name: string): Mesh => {
    const mesh = nodes.get(name);
    if (!mesh) throw new Error(`brak modelu ${name} w ${files.join(', ')}`);
    return mesh;
  };
  return {
    geometry: (name, level) => packed(node(`${name}_${level}`).geometry),
    leaves: { map, detail: leafDetail },
    stone: stone && stoneDetail && { map: stone, detail: stoneDetail },
    cards: { map: card, shape },
    // obrazki zrobiono z bliskich drzew, ale „niska” ich nie pobiera; klatka średniego różni się o najwyżej 2 %
    frames: TREE_NAMES.map((name) => {
      const { geometry, userData } = node(`${name}_${nodes.has(`${name}_near`) ? 'near' : 'mid'}`);
      const at = geometry.getAttribute('position');
      let radiusM = 0;
      for (let i = 0; i < at.count; i++) radiusM = Math.max(radiusM, Math.hypot(at.getX(i), at.getZ(i)));
      return { ...(userData as { frameM: number; heightM: number }), radiusM };
    }),
    tall: PLANT_NAMES.map((name) => (nodes.get(`${name}_mid`)?.userData as { heightM?: number } | undefined)?.heightM ?? 1),
  };
}

/** Wczytane kiedyś atlasy innej wielkości nie są już potrzebne na karcie; obrazy zostają w pamięci na powrót do tamtego poziomu. */
function dropOtherAtlases(files: PlantFiles): void {
  const used = new Set([files.leaves.map, files.leaves.detail, files.stone?.map, files.stone?.detail, files.cards.map, files.cards.shape]);
  for (const loaded of pictures.values())
    loaded.then(
      (t) => {
        if (!used.has(t)) t.dispose();
      },
      () => {},
    );
}

export async function loadCover(url: string): Promise<GroundCover> {
  try {
    const response = await fetch(url);
    if (!response.ok || !response.body) throw new Error(`HTTP ${String(response.status)}`);
    const unpacked = response.body.pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(unpacked).arrayBuffer());
  } catch (err) {
    console.warn('[forest] mapa skał niewczytana, drzewa mogą rosnąć na skale.', err);
    return new Uint8Array(RELIEF_NODES ** 2);
  }
}

// --- rysowanie ----------------------------------------------------------------------------------------------

const packedGeometry = new WeakMap<BufferGeometry, BufferGeometry>();

/** Wierzchołki o połowę mniejsze (24 zamiast 48 bajtów): zintegrowana karta czyta je z tej samej pamięci co procesor. */
function packed(source: BufferGeometry): BufferGeometry {
  let geometry = packedGeometry.get(source);
  if (geometry) return geometry;
  geometry = new BufferGeometry();
  geometry.index = source.index;
  geometry.setAttribute('uv', source.getAttribute('uv'));
  const pack = (name: string, out: Int16Array | Int8Array | Uint8Array, scale: number): void => {
    const from = source.getAttribute(name);
    for (let i = 0; i < from.count; i++)
      for (let k = 0; k < from.itemSize; k++) out[i * 4 + k] = Math.round(from.getComponent(i, k) * scale);
    geometry!.setAttribute(name, new BufferAttribute(out, 4, true));
  };
  const n = source.getAttribute('position').count * 4;
  pack('position', new Int16Array(n), 32767 / PACKED_RANGE_M);
  pack('normal', new Int8Array(n), 127);
  if (source.hasAttribute('color')) pack('color', new Uint8Array(n), 255);
  packedGeometry.set(source, geometry);
  return geometry;
}

/** Bufor instancji jednego mesha: (x, y, z, skala), (cos, sin obrotu, jasność, numer modelu). */
export interface PlantBatch {
  mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  data: Float32Array;
  buffer: InstancedInterleavedBuffer;
  count: number;
}

export function makeBatch(name: string, source: BufferGeometry, material: ShaderMaterial, capacity: number): PlantBatch {
  const geometry = new InstancedBufferGeometry();
  geometry.index = source.index;
  for (const key of ['position', 'normal', 'uv', 'color']) {
    const attribute = source.getAttribute(key) as (typeof source.attributes)[string] | undefined;
    if (attribute) geometry.setAttribute(key, attribute);
  }
  const data = new Float32Array(Math.max(capacity, 1) * FLOATS_PER_INSTANCE);
  const buffer = new InstancedInterleavedBuffer(data, FLOATS_PER_INSTANCE);
  buffer.setUsage(DynamicDrawUsage);
  geometry.setAttribute('iPlace', new InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute('iLook', new InterleavedBufferAttribute(buffer, 4, 4));
  geometry.instanceCount = 0;
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.frustumCulled = false; // robią to kafle w `update`
  mesh.matrixAutoUpdate = false;
  return { mesh, data, buffer, count: 0 };
}

export function writePlant(data: Float32Array, index: number, t: Plant): void {
  data.set([t.x, t.y, t.z, t.scale, Math.cos(t.rotY), Math.sin(t.rotY), t.tint, t.kind], index * FLOATS_PER_INSTANCE);
}

export function commitBatch(batch: PlantBatch): void {
  batch.mesh.geometry.instanceCount = batch.count;
  batch.buffer.clearUpdateRanges();
  batch.buffer.addUpdateRange(0, batch.count * FLOATS_PER_INSTANCE);
  batch.buffer.needsUpdate = true;
}

/** Rośliny o wspólnych progach: drzewa albo krzewy z głazami. */
interface Crop {
  plants: Plant[];
  tiles: Tile[];
  /** Gotowe wiersze buforów instancji w kolejności `plants`. */
  rows: Float32Array;
  limits: LevelLimits;
  /** Uniformy zakresu trzech poziomów. */
  ranges: Vector2[];
  /** [poziom][numer modelu]; brak = tego poziomu nie ma. */
  batches: (PlantBatch | undefined)[][];
}

/** Posadzony las jednego poziomu grafiki. */
interface Grown {
  files: PlantFiles;
  shadowPx: number;
  crops: [trees: Crop, small: Crop];
  impostors: PlantBatch;
  impostorRange: Vector2;
  materials: ShaderMaterial[];
}

export function createForest(
  scene: Scene,
  map: DrawnMap,
  light: PlantLight,
  preset: ForestPreset,
  renderer: WebGLRenderer,
): Forest {
  const shadow = new ForestShadow(renderer);
  const site: PlantSite = { uForest: shadow.uniform, uLight: { value: shadow.uniform.value } };
  const cover = loadCover(MAP_FILES[map.name].cover);
  let grown: Grown | null = null; // null do wczytania plików
  let shadowStale = false;
  let dirty = true;
  /** Świeżo posadzony las raz rysuje wszystkie materiały, także puste: shadery kompilują się pod ekranem wczytywania, a nie w locie. */
  let warmUp = false;
  let request = 0;

  const view = { eye: new Vector3(Infinity, 0, 0), ahead: new Vector3(), halfAngle: 0 };
  const ahead = new Vector3();

  /** Odległości, od których do których rysuje się każdy poziom i obrazki. */
  const spread = (crop: Crop, limits: LevelLimits): void => {
    crop.limits = limits;
    crop.ranges.forEach((range, level) => range.set(level === 0 ? 0 : limits[(level - 1) as 0 | 1], limits[level as 0 | 1 | 2]));
  };

  const crop = (plants: Plant[], limits: LevelLimits, build: (level: number, kind: number, range: Vector2, count: number) => PlantBatch | undefined): Crop => {
    const tiles = tileForest(plants, TILE_MARGIN_M);
    const rows = new Float32Array(plants.length * FLOATS_PER_INSTANCE);
    const perKind = PLANT_NAMES.map(() => 0);
    plants.forEach((t, i) => {
      writePlant(rows, i, t);
      perKind[t.kind]!++;
    });
    const ranges = LEVELS.map(() => new Vector2());
    const batches = LEVELS.map((_, level) =>
      PLANT_NAMES.map((_name, kind) => (limits[level]! > 0 && perKind[kind]! > 0 ? build(level, kind, ranges[level]!, perKind[kind]!) : undefined)),
    );
    const made: Crop = { plants, tiles, rows, limits, ranges, batches };
    spread(made, limits);
    return made;
  };

  const plant = (files: PlantFiles, rocks: GroundCover, { treeCount, plantDetail }: ForestPreset): Grown => {
    const detail = PLANT_DETAIL[plantDetail];
    const { trees, bushes, boulders } = plantIsland(map, rocks, treeCount, detail);
    const grove = trees[0];
    const materials: ShaderMaterial[] = [];
    const materialOf = new Map<string, ShaderMaterial>();
    const build = (level: number, kind: number, range: Vector2, count: number): PlantBatch => {
      const name = PLANT_NAMES[kind]!;
      const stony = (BOULDER_NAMES as readonly string[]).includes(name);
      const family = stony ? 'boulder' : (BUSH_NAMES as readonly string[]).includes(name) ? 'bush' : 'tree';
      const key = `${family} ${String(level)}`;
      let material = materialOf.get(key);
      if (!material) {
        material = plantMaterial(stony ? files.stone! : files.leaves, light, site, { value: range }, files.tall, {
          leaves: !stony,
          fine: level < 2 && plantDetail > 0,
          plain: level === 2 && plantDetail === 0,
        });
        materialOf.set(key, material);
        materials.push(material);
      }
      const levelName = LEVELS[level]!;
      const batch = makeBatch(`forest_${name}_${levelName}`, files.geometry(name, levelName), material, count);
      batch.mesh.renderOrder = DRAW_ORDER[levelName];
      return batch;
    };
    const crops: Grown['crops'] = [crop(trees, detail.trees, build), crop([...bushes, ...boulders], detail.small, build)];

    const impostorRange = new Vector2(detail.trees[2], 1e9);
    const cards = impostorMaterial(files.cards, files.frames, light, site, { value: impostorRange }, plantDetail > 0);
    materials.push(cards);
    const impostors = makeBatch('forest_impostor', new PlaneGeometry(1, 1), cards, trees.length);
    impostors.mesh.renderOrder = DRAW_ORDER.impostor;
    impostors.data.set(crops[0].rows);
    impostors.count = trees.length;
    commitBatch(impostors);
    // dla tools/gfx-shots.mjs: środek zagajnika i największy głaz do ujęć oraz własne progi do porównania poziomów
    impostors.mesh.userData = {
      grove,
      limits: detail.trees,
      boulder: boulders.reduce<Plant | undefined>((big, b) => (big && big.scale >= b.scale ? big : b), undefined),
      setLimits: (limits: LevelLimits | null) => {
        spread(crops[0], limits ?? detail.trees);
        impostorRange.x = crops[0].limits[2];
        dirty = true;
      },
    };
    return { files, shadowPx: detail.shadowPx, crops, impostors, impostorRange, materials };
  };

  const meshesOf = ({ crops, impostors }: Grown): Mesh[] => [
    impostors.mesh,
    ...crops.flatMap((c) => c.batches.flat().flatMap((b) => (b ? [b.mesh] : []))),
  ];

  let ready = false;
  const setQuality = (next: ForestPreset): void => {
    const own = ++request;
    ready = false;
    Promise.all([loadPlants(next.plantDetail), cover]).then(
      ([files, rocks]) => {
        if (own !== request) return; // w międzyczasie wybrano inny poziom
        if (grown) {
          for (const mesh of meshesOf(grown)) {
            scene.remove(mesh);
            mesh.geometry.dispose();
          }
          for (const material of grown.materials) material.dispose();
        }
        grown = plant(files, rocks, next);
        dropOtherAtlases(files);
        for (const mesh of meshesOf(grown)) scene.add(mesh);
        dirty = shadowStale = warmUp = true;
        ready = true;
      },
      (err: unknown) => {
        console.warn('[forest] las nie wczytany.', err);
        if (own === request) ready = true;
      },
    );
  };
  setQuality(preset);

  const paintShadow = ({ crops, files, shadowPx }: Grown): void => {
    const [ax, az] = [-SUN_DIR.x, -SUN_DIR.z].map((v) => v / Math.hypot(SUN_DIR.x, SUN_DIR.z)) as [number, number];
    const [trees, small] = crops.map(({ plants, rows }, i): ShadowCaster => {
      const step = i === 0 ? RISE_M.tree : RISE_M.small;
      const buffer = new InstancedInterleavedBuffer(rows, FLOATS_PER_INSTANCE);
      return {
        place: new InterleavedBufferAttribute(buffer, 4, 0),
        look: new InterleavedBufferAttribute(buffer, 4, 4),
        rise: Float32Array.from(plants, (t) => (drawnTerrainHeightM(map, t.x + ax * step, t.z + az * step) - t.y) / step),
      };
    }) as [ShadowCaster, ShadowCaster];
    shadow.paint(shadowPx, trees, small, files.cards.map, files.frames);
  };

  const fill = ({ plants, tiles, rows, limits, batches }: Crop): void => {
    const { eye } = view;
    const seen = viewCone(view.ahead, view.halfAngle + REFRESH.rad);
    const spans = LEVELS.map((_, level) => levelSpan(limits, level as 0 | 1 | 2, REFRESH.m));
    const reach = limits[2] > 0 ? spans[2]![1] : 0;
    for (const row of batches) for (const b of row) if (b) b.count = 0;
    // od najbliższego kafla: gęste korony z przodu zasłaniają dalsze, zanim karta zacznie je cieniować
    const near: { tile: Tile; away: number }[] = [];
    for (const tile of tiles) {
      const [tx, ty, tz] = [tile.x - eye.x, tile.y - eye.y, tile.z - eye.z];
      const away = Math.sqrt(tx * tx + ty * ty + tz * tz);
      if (away - tile.radius <= reach && seen(tx, ty, tz, away, tile.radius)) near.push({ tile, away });
    }
    near.sort((a, b) => a.away - b.away);
    for (const { tile } of near) {
      for (let k = tile.start; k < tile.end; k++) {
        const t = plants[k]!;
        const [dx, dy, dz] = [t.x - eye.x, t.y - eye.y, t.z - eye.z];
        const away = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (away > reach || !seen(dx, dy, dz, away, PLANT_REACH_M)) continue;
        for (let level = 0; level < 3; level++) {
          const span = spans[level];
          if (!span || away <= span[0] || away >= span[1]) continue;
          const b = batches[level]![t.kind]!;
          let o = b.count++ * FLOATS_PER_INSTANCE;
          for (let f = k * FLOATS_PER_INSTANCE, end = f + FLOATS_PER_INSTANCE; f < end; f++) b.data[o++] = rows[f]!;
        }
      }
    }
    for (const row of batches)
      for (const b of row) {
        if (!b) continue;
        b.mesh.visible = b.count > 0 || warmUp;
        if (b.count > 0 || b.mesh.geometry.instanceCount > 0) commitBatch(b);
      }
  };

  const forest: Forest = {
    shadow: shadow.uniform,
    site,
    get ready() {
      return ready;
    },
    onShadow: () => {},
    setQuality,
    useGroundLight(baked) {
      site.uLight.value = baked;
    },
    settle() {
      if (!grown) return;
      for (const { plants, rows } of grown.crops)
        plants.forEach((t, i) => {
          rows[i * FLOATS_PER_INSTANCE + 1] = t.y = plantHeightM(map, t); // kilka metrów mieści się w zapasie sfer kafli
        });
      grown.impostors.data.set(grown.crops[0].rows);
      commitBatch(grown.impostors);
      dirty = shadowStale = true;
    },
    reload() {
      shadowStale = true;
    },
    update(camera, elapsedS) {
      windUniforms.uWindTime.value = elapsedS;
      if (!grown) return;
      if (shadowStale) {
        shadowStale = false;
        paintShadow(grown);
        forest.onShadow();
      }
      camera.getWorldDirection(ahead);
      // od osi do rogu kadru
      const halfAngle = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * Math.hypot(1, camera.aspect));
      if (camera.position.distanceToSquared(view.eye) > REFRESH.m ** 2 || ahead.dot(view.ahead) < Math.cos(REFRESH.rad) || halfAngle > view.halfAngle)
        dirty = true;
      if (!dirty) return;
      dirty = warmUp; // po rozgrzewce puste meshe chowają się w następnej klatce
      view.eye.copy(camera.position);
      view.ahead.copy(ahead);
      view.halfAngle = halfAngle;
      for (const c of grown.crops) fill(c);
      warmUp = false;
    },
  };
  return forest;
}
