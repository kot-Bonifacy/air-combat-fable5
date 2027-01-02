import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  type PerspectiveCamera,
  type Scene,
  type ShaderMaterial,
  type Texture,
  Vector3,
  Vector4,
  type WebGLRenderer,
} from 'three';
import { emplacementBasePositions } from '@air-combat/shared';
import { loadCover, loadGltf, loadPicture, REFRESH } from './forest';
import { coverAt, type GroundCover, viewCone } from './forest-layout';
import type { QualityPreset } from './graphics-quality';
import { type Clearing, GroundSurvey, MAX_BURNS, MAX_CLEARINGS, MAX_HOUSES } from './ground-survey';
import type { IslandMaterial } from './island-material';
import { RELIEF_HALF_M, SHORE_PLANTS_BELOW_M } from './island-relief';
import { MAP_FILES } from './map-files';
import type { PlantLight } from './plant-material';
import {
  bandEdges,
  BANDS,
  type Growth,
  PATCH_M,
  type Sprout,
  sproutPatch,
  UNDERGROWTH,
  type UndergrowthDetail,
  visibleFrom,
} from './undergrowth-layout';
import { undergrowthMaterial } from './undergrowth-material';
import { type DrawnMap, drawnTerrainHeightM } from './wreck-pose';

// Trawa, paprocie i kamyki wokół kamery (docs/grafika-v3-rtx.md, etap W11). Procesor wybiera tylko kwadraty 8 × 8 m w kadrze, a co
// w nich rośnie, rozstrzyga shader wierzchołków. Kwadraty stoją w stałej siatce świata, więc lot niczego nie przesuwa.

const DIR = '/models/undergrowth/';
/** Po drzewach, a przed gruntem (`DRAW_ORDER` w world.ts): zasłania kosztowny grunt, a samą zasłaniają pnie. */
const DRAW_ORDER = 0.5;
/** Niżej jest mokry piasek, wyżej śnieg [m n.p.m.]. */
const GROWS_M = [3, 950] as const;
/** Promień kuli wokół środka kwadratu, w której mieści się wszystko, co na nim rośnie, także na stoku [m]. */
const PATCH_REACH_M = 9;
/** Karty w kępie trawy; karta ma metr szerokości i pół wysokości. O ile każda jest odchylona od pionu [rad]: z góry widać rozetę, a nie krzyż cienkich kresek. */
const LEANS_RAD = [0.35, 0.6, 0.9] as const;
const [KNOWN, GREEN, STONY] = [1, 2, 4];

export interface Undergrowth {
  /** Wołać co klatkę po ustawieniu kamery. */
  update(camera: PerspectiveCamera): void;
  setQuality(preset: Pick<QualityPreset, 'undergrowth'>): void;
  /** Zmienił się wygląd, cienie albo (`moved`) kształt gruntu. */
  groundChanged(moved?: boolean): void;
  /** Miejsca wypalone przez rozbite samoloty. */
  setBurns(burns: readonly Clearing[]): void;
}

/** Siatka jednego kwadratu: kępy jedna za drugą, od najdalej widocznych, każda o tej samej liczbie trójkątów lub mniejszej. */
interface PatchGeometry {
  geometry: BufferGeometry;
  /** Ile indeksów rysować, gdy widać tyle pierwszych kęp. */
  indexCount(sprouts: number): number;
}

/** Karty trawy wokół środka kępy, rozchylone na zewnątrz. */
function clumpOfCards(): BufferGeometry {
  const geometry = new BufferGeometry();
  const [at, normal, uv, index]: [number[], number[], number[], number[]] = [[], [], [], []];
  LEANS_RAD.forEach((lean, k) => {
    const a = k * 2.2; // nie równo co 120°, bo z góry byłoby widać trójkąty
    const [c, s] = [Math.cos(a), Math.sin(a)];
    for (const [u, up] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ] as const) {
      const out = 0.16 + up * 0.5 * Math.sin(lean);
      at.push(c * (u - 0.5) - s * out, up * 0.5 * Math.cos(lean), s * (u - 0.5) + c * out);
      normal.push(-s * Math.cos(lean), -Math.sin(lean), c * Math.cos(lean)); // prostopadle do karty
      uv.push(k === 1 ? 1 - u : u, 1 - up);
    }
    index.push(...[0, 1, 2, 0, 2, 3].map((i) => i + 4 * k));
  });
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geometry.setIndex(index);
  return geometry;
}

function patchGeometry(sprouts: readonly Sprout[], models: readonly BufferGeometry[]): PatchGeometry {
  const chosen = sprouts.map((_, i) => models[i % models.length]!);
  const vertices = chosen.reduce((sum, m) => sum + m.getAttribute('position').count, 0);
  const [at, normal, uv, root] = [3, 3, 2, 4].map((size) => new Float32Array(vertices * size)) as [
    Float32Array,
    Float32Array,
    Float32Array,
    Float32Array,
  ];
  const index: number[] = [];
  const ends: number[] = [];
  let v = 0;
  sprouts.forEach((sprout, i) => {
    const model = chosen[i]!;
    const [p, n, t] = ['position', 'normal', 'uv'].map((k) => model.getAttribute(k)) as [BufferAttribute, BufferAttribute, BufferAttribute];
    const [c, s] = [Math.cos(sprout.turn), Math.sin(sprout.turn)];
    for (const k of model.index!.array) index.push(k + v);
    ends.push(index.length);
    for (let k = 0; k < p.count; k++, v++) {
      const size = 0.85 + 0.3 * sprout.size;
      at.set([(p.getX(k) * c - p.getZ(k) * s) * size, p.getY(k) * size, (p.getX(k) * s + p.getZ(k) * c) * size], v * 3);
      normal.set([n.getX(k) * c - n.getZ(k) * s, n.getY(k), n.getX(k) * s + n.getZ(k) * c], v * 3);
      uv.set([t.getX(k), t.getY(k)], v * 2);
      root.set([sprout.x, sprout.z, sprout.reachM, sprout.seed], v * 4);
    }
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(at, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  geometry.setAttribute('aRoot', new BufferAttribute(root, 4));
  geometry.setIndex(index);
  return { geometry, indexCount: (count) => (count > 0 ? ends[count - 1]! : 0) };
}

/** Budynki poza lotniskiem i stanowiska AA; na lotnisku grunt i tak jest goły. */
async function loadClearings(map: DrawnMap): Promise<Clearing[]> {
  const guns = emplacementBasePositions(map).map(({ x, z }) => ({ x, z, r: 7 }));
  const response = await fetch(MAP_FILES[map.name].groundList);
  if (!response.ok) return guns;
  const { placed, skirtM } = (await response.json()) as {
    skirtM: number;
    placed: { on: string; x: number; z: number; half: [number, number] }[];
  };
  const houses = placed.filter((p) => p.on === 'skirt').map(({ x, z, half }) => ({ x, z, r: Math.hypot(...half) + skirtM }));
  return [...guns, ...houses].slice(0, MAX_HOUSES);
}

interface PatchList {
  data: Float32Array;
  buffer: InstancedBufferAttribute;
  count: number;
}

/** Wczytany podszyt jednego poziomu grafiki. */
interface Grown {
  detail: UndergrowthDetail;
  survey: GroundSurvey;
  pictures: Texture[];
  /** Środki kwadratów każdego pasma: osobno zielone (trawa i paprocie) i kamieniste. */
  patches: Record<'green' | 'stony', PatchList[]>;
  meshes: { mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>; list: PatchList }[];
  edges: number[];
}

export function createUndergrowth(
  scene: Scene,
  map: DrawnMap,
  light: PlantLight,
  ground: IslandMaterial,
  preset: Pick<QualityPreset, 'undergrowth'>,
  renderer: WebGLRenderer,
): Undergrowth {
  let grown: Grown | null = null;
  let request = 0;
  let dirty = true;
  const view = { eye: new Vector3(Infinity, 0, 0), ahead: new Vector3(), halfAngle: 0 };
  const ahead = new Vector3();
  const clearings = { value: Array.from({ length: MAX_CLEARINGS }, () => new Vector4(0, 0, -10, 0)) };
  loadClearings(map).then(
    (list) => {
      list.forEach(({ x, z, r }, i) => clearings.value[i]!.set(x, z, r, 0));
      grown?.survey.invalidate();
    },
    (err: unknown) => {
      console.warn('[undergrowth] lista budynków niewczytana, trawa może rosnąć w domach.', err);
    },
  );

  /** Wysokość środka każdego kwadratu wyspy [m]; liczona przy pierwszym użyciu. */
  const side = (2 * RELIEF_HALF_M) / PATCH_M;
  let rocks: GroundCover | null = null;
  const cover = loadCover(MAP_FILES[map.name].cover);
  const heights = new Float32Array(side * side).fill(NaN);
  const heightOf = (i: number, j: number): number => {
    const k = j * side + i;
    const known = heights[k]!;
    if (known === known) return known; // NaN = jeszcze nie liczona
    return (heights[k] = drawnTerrainHeightM(map, (i + 0.5) * PATCH_M - RELIEF_HALF_M, (j + 0.5) * PATCH_M - RELIEF_HALF_M));
  };

  /** Czy na kwadracie może leżeć trawa (`GREEN`) i kamienie (`STONY`); resztę sprawdza karta. */
  const covers = new Uint8Array(side * side);
  const coverOf = (i: number, j: number, h: number): number => {
    const k = j * side + i;
    if (covers[k]) return covers[k]!;
    let [bareEverywhere, bareSomewhere] = [true, false];
    for (const [dx, dz] of [
      [0.5, 0.5],
      [-0.5, -0.5],
      [-0.5, 1.5],
      [1.5, -0.5],
      [1.5, 1.5],
    ] as const) {
      const { bare, scree } = coverAt(rocks!, (i + dx) * PATCH_M - RELIEF_HALF_M, (j + dz) * PATCH_M - RELIEF_HALF_M);
      const covered = bare + (h > SHORE_PLANTS_BELOW_M ? scree : 0);
      bareEverywhere &&= covered >= 14;
      bareSomewhere ||= covered > 0;
    }
    return (covers[k] = KNOWN | (bareEverywhere ? 0 : GREEN) | (bareSomewhere ? STONY : 0));
  };

  const plant = async (detail: UndergrowthDetail): Promise<Grown> => {
    const [gltf, leaf, leafDetail, stone, stoneDetail] = await Promise.all([
      loadGltf(`${DIR}undergrowth-v1.glb`),
      loadPicture(`${DIR}undergrowth-v1-color.avif`, true, 1),
      loadPicture(`${DIR}undergrowth-v1-detail.avif`, false, 1),
      loadPicture('/models/trees/boulders-v2-color-1k.avif', true, 1),
      loadPicture('/models/trees/boulders-v2-detail-1k.avif', false, 1),
    ]);
    rocks = await cover;
    const named = (prefix: string): BufferGeometry[] => {
      const found: BufferGeometry[] = [];
      gltf.scene.traverse((o) => {
        if (o instanceof Mesh && o.name.startsWith(prefix)) found.push(o.geometry as BufferGeometry);
      });
      if (found.length === 0) throw new Error(`brak modeli ${prefix}* w undergrowth-v1.glb`);
      return found;
    };
    const survey = new GroundSurvey(renderer, map, ground, clearings, detail.grass.reachM);
    const edges = bandEdges(detail);
    const lists = (): PatchList[] =>
      edges.map((_, band) => {
        // pierścień kwadratów między progami pasma, z zapasem; więcej się w nim nie zmieści
        const out = (edges[band + 1] ?? detail.grass.reachM) + 2 * PATCH_REACH_M + REFRESH.m;
        const data = new Float32Array(2 * Math.ceil((Math.PI * out * out) / PATCH_M ** 2));
        const buffer = new InstancedBufferAttribute(data, 2);
        buffer.setUsage(DynamicDrawUsage);
        return { data, buffer, count: 0 };
      });
    const patches = { green: lists(), stony: lists() };
    const leaves = { map: leaf, detail: leafDetail };
    const kinds: [Growth, readonly BufferGeometry[], { map: typeof leaf; detail: typeof leaf }][] = [
      ['grass', [clumpOfCards()], leaves],
      ['fern', named('fern_'), leaves],
      ['stone', named('stone_'), { map: stone, detail: stoneDetail }],
    ];
    const meshes = kinds.flatMap(([growth, models, pictures], k) => {
      const sprouts = sproutPatch(detail[growth], 0x11 + k);
      const patch = patchGeometry(sprouts, models);
      const material = undergrowthMaterial(growth, pictures, light, survey, detail[growth]);
      return patches[growth === 'stone' ? 'stony' : 'green'].flatMap((list, band) => {
        const count = visibleFrom(sprouts, edges[band]!);
        if (count === 0) return [];
        const geometry = new InstancedBufferGeometry();
        geometry.index = patch.geometry.index;
        for (const [name, attribute] of Object.entries(patch.geometry.attributes)) geometry.setAttribute(name, attribute);
        geometry.setAttribute('iPatch', list.buffer);
        geometry.setDrawRange(0, patch.indexCount(count));
        const mesh = new Mesh(geometry, material);
        mesh.name = `undergrowth_${growth}_${String(band)}`;
        mesh.frustumCulled = false; // robi to `fill`
        mesh.matrixAutoUpdate = false;
        mesh.renderOrder = DRAW_ORDER;
        return [{ mesh, list }];
      });
    });
    return { detail, survey, pictures: [leaf, leafDetail, stone, stoneDetail], patches, meshes, edges };
  };

  const clear = (): void => {
    if (!grown) return;
    for (const { mesh } of grown.meshes) {
      scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    for (const picture of grown.pictures) picture.dispose();
    grown.survey.dispose();
    grown = null;
  };

  const setQuality = ({ undergrowth }: Pick<QualityPreset, 'undergrowth'>): void => {
    const own = ++request;
    const detail = UNDERGROWTH[undergrowth];
    if (!detail) {
      clear();
      return;
    }
    plant(detail).then(
      (next) => {
        if (own !== request) {
          next.survey.dispose();
          return;
        }
        clear();
        grown = next;
        for (const { mesh } of next.meshes) scene.add(mesh);
        // dla tools/gfx-shots.mjs: krok lotu i ten sam kadr policzony od zera
        next.meshes[0]!.mesh.userData = { update, groundChanged };
        dirty = true;
      },
      (err: unknown) => {
        console.warn('[undergrowth] trawa niewczytana.', err);
      },
    );
  };
  setQuality(preset);

  /** Rozdziela kwadraty w kadrze między pasma odległości. */
  const fill = ({ detail, patches, meshes, edges }: Grown): void => {
    const { x, y, z } = view.eye;
    const seen = viewCone(view.ahead, view.halfAngle + REFRESH.rad);
    const all = [...patches.green, ...patches.stony];
    const reach = detail.grass.reachM + PATCH_REACH_M + REFRESH.m;
    const cell = (v: number): number => Math.min(side - 1, Math.max(0, Math.floor((v + RELIEF_HALF_M) / PATCH_M)));
    for (const p of all) p.count = 0;
    for (let j = cell(z - reach); j <= cell(z + reach); j++)
      for (let i = cell(x - reach); i <= cell(x + reach); i++) {
        const [px, pz] = [(i + 0.5) * PATCH_M - RELIEF_HALF_M, (j + 0.5) * PATCH_M - RELIEF_HALF_M];
        const [dx, dz] = [px - x, pz - z];
        if (dx * dx + dz * dz > reach * reach) continue;
        const h = heightOf(i, j);
        if (h < GROWS_M[0] || h > GROWS_M[1]) continue;
        const dy = h - y;
        const away = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (away > reach || !seen(dx, dy, dz, away, PATCH_REACH_M)) continue;
        const nearest = away - PATCH_REACH_M - REFRESH.m;
        let band = BANDS - 1;
        while (band > 0 && nearest < edges[band]!) band--;
        const lies = coverOf(i, j, h);
        for (const [kind, bit] of [
          ['green', GREEN],
          ['stony', STONY],
        ] as const) {
          if (!(lies & bit)) continue;
          const p = patches[kind][band]!;
          p.data[p.count * 2] = px;
          p.data[p.count++ * 2 + 1] = pz;
        }
      }
    for (const { count, buffer } of all) {
      if (count === 0) continue;
      buffer.clearUpdateRanges();
      buffer.addUpdateRange(0, count * 2);
      buffer.needsUpdate = true;
    }
    for (const { mesh, list } of meshes) {
      mesh.geometry.instanceCount = list.count;
      mesh.visible = list.count > 0;
    }
  };

  function groundChanged(moved = false): void {
    if (moved) heights.fill(NaN);
    grown?.survey.invalidate();
    dirty = true;
  }

  function update(camera: PerspectiveCamera): void {
    if (!grown) return;
    camera.getWorldDirection(ahead);
    const halfAngle = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * Math.hypot(1, camera.aspect)); // od osi do rogu kadru
    if (
      dirty ||
      camera.position.distanceToSquared(view.eye) > REFRESH.m ** 2 ||
      ahead.dot(view.ahead) < Math.cos(REFRESH.rad) ||
      halfAngle > view.halfAngle
    ) {
      dirty = false;
      view.eye.copy(camera.position);
      view.ahead.copy(ahead);
      view.halfAngle = halfAngle;
      fill(grown);
    }
    if (grown.meshes.some(({ mesh }) => mesh.visible)) grown.survey.update(camera.position);
  }

  function setBurns(burns: readonly Clearing[]): void {
    for (let i = 0; i < MAX_BURNS; i++) {
      const burn = burns[i];
      clearings.value[MAX_HOUSES + i]!.set(burn?.x ?? 0, burn?.z ?? 0, burn?.r ?? -10, 0);
    }
    grown?.survey.invalidate();
  }

  return { setQuality, groundChanged, setBurns, update };
}
