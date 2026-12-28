import { createTerrain } from '@air-combat/shared';
import { Color, DataTexture, type Mesh, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, Vector3, WebGLRenderer } from 'three';
import { atmosphere, tinted } from './atmosphere';
import { fixReversedDepthSort } from './depth-sort';
import { commitBatch, loadPlants, makeBatch, type PlantLevel, writePlant } from './forest';
import { BOULDER_NAMES, BUSH_NAMES, PLANT_NAMES, TREE_NAMES } from './forest-layout';
import { loadGraphicsQuality, QUALITY_PRESETS } from './graphics-quality';
import { SUN_DIR } from './island-light';
import { impostorMaterial, plantMaterial, type PlantLight, type PlantSite } from './plant-material';
import { createRenderPipeline } from './render-pipeline';
import { createWorld, GROUND_AMBIENT, PAPER_WHITE } from './world';
import { type DrawnTerrain, drawnTerrainHeightM } from './wreck-pose';

// Próbna strona z drzewami, krzewami i głazami z etapu W9 w świetle z gry (docs/grafika-v3-rtx.md): `npm run dev`, potem
// http://localhost:5173/flora.html. Nie wchodzi do wersji produkcyjnej (buduje się tylko index.html). Zrzuty wszystkich ujęć:
//   node tools/gfx-shots.mjs --rosliny --out <katalog> --size 1920x1080
// Klawisze 1–9 i strzałki zmieniają ujęcie. Modele, materiały i wiatr są te same co w grze (forest.ts, plant-material.ts).

const LEVELS = ['near', 'mid', 'far'] as const;
type Level = PlantLevel | 'impostor';

const quality = QUALITY_PRESETS[loadGraphicsQuality()]; // `--quality` w gfx-shots
const renderer = new WebGLRenderer({ antialias: false, depth: false, reversedDepthBuffer: true });
fixReversedDepthSort(renderer);
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
const pipeline = createRenderPipeline(renderer, quality);
const scene = new Scene();
const camera = new PerspectiveCamera(60, innerWidth / innerHeight, 0.5, 66_000);
const terrain: DrawnTerrain = createTerrain();
const world = createWorld(scene, terrain, { ...quality, treeCount: 0, undergrowth: 0 }, renderer);

// --- materiały --------------------------------------------------------------------------------------------

const light: PlantLight = { ambient: GROUND_AMBIENT, sun: tinted(atmosphere().sun, PAPER_WHITE - 0.44), sunDir: SUN_DIR };
const pixel = (value: number): DataTexture => {
  const texture = new DataTexture(new Uint8Array(4).fill(value), 1, 1);
  texture.needsUpdate = true;
  return texture;
};
/** Polana w pełnym słońcu, bez cienia góry i sąsiednich drzew. */
const site: PlantSite = { uLight: { value: pixel(255) }, uForest: { value: pixel(0) } };
const everywhere = { value: { x: 0, y: 1e9 } };
const files = await loadPlants(3);
const material = (leaves: boolean, fine: boolean): ShaderMaterial =>
  plantMaterial(leaves ? files.leaves : files.stone!, light, site, everywhere, files.tall, { leaves, fine, plain: false });
const materials = { leaves: [material(true, false), material(true, true)], stone: [material(false, false), material(false, true)] };
const cards = impostorMaterial(files.cards, files.frames, light, site, everywhere, true);

// --- polana -----------------------------------------------------------------------------------------------

/** Najrówniejsze miejsce w lesie, w słońcu. */
function clearing(): [number, number] {
  let best = Infinity;
  let at: [number, number] = [0, 0];
  for (let x = -3000; x <= 3000; x += 60)
    for (let z = -3000; z <= 3000; z += 60) {
      const h = terrain.heightAt(x, z);
      if (h < 60 || h > 260) continue;
      let rough = 0;
      for (const [dx, dz] of [[90, 0], [-90, 0], [0, 90], [0, -90], [60, 60], [-60, -60]] as const)
        rough = Math.max(rough, Math.abs(terrain.heightAt(x + dx, z + dz) - h));
      if (rough < best) [best, at] = [rough, [x, z]];
    }
  return at;
}
const [CX, CZ] = clearing();
let placed: Mesh[] = [];

function put(name: string, level: Level, spots: readonly { x: number; z: number; turn?: number; size?: number }[]): void {
  if (spots.length === 0) return;
  const kind = (PLANT_NAMES as readonly string[]).indexOf(name);
  const batch =
    level === 'impostor'
      ? makeBatch(name, new PlaneGeometry(1, 1), cards, spots.length)
      : makeBatch(name, files.geometry(name, level), materials[name.startsWith('boulder') ? 'stone' : 'leaves'][level === 'far' ? 0 : 1]!, spots.length);
  spots.forEach((s, i) => {
    const [x, z] = [CX + s.x, CZ + s.z];
    writePlant(batch.data, i, { x, y: drawnTerrainHeightM(terrain, x, z), z, rotY: s.turn ?? 0, scale: s.size ?? 1, tint: 1, kind });
  });
  batch.count = spots.length;
  commitBatch(batch);
  scene.add(batch.mesh);
  placed.push(batch.mesh);
}

/** Kamera względem polany: skąd i dokąd [m nad gruntem pod środkiem polany]. */
function look(from: readonly [number, number, number], to: readonly [number, number, number], fov = 60): void {
  const h = drawnTerrainHeightM(terrain, CX, CZ);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.position.set(CX + from[0], h + from[1], CZ + from[2]);
  camera.lookAt(CX + to[0], h + to[1], CZ + to[2]);
}

/** Poziomo w stronę słońca. */
const TO_SUN = new Vector3(SUN_DIR.x, 0, SUN_DIR.z).normalize();
/** Punkt `along` metrów ku słońcu i `across` w bok. */
const sunny = (along: number, across: number): { x: number; z: number } => ({
  x: TO_SUN.x * along - TO_SUN.z * across,
  z: TO_SUN.z * along + TO_SUN.x * across,
});

const row = (level: Level): void => {
  TREE_NAMES.forEach((name, i) => put(name, level, [{ ...sunny(0, (i - 3) * 17), turn: 0.6 }]));
  const eye = sunny(82, 30);
  look([eye.x, 16, eye.z], [0, 13, 0], 58);
};
const close = (name: string, distance: number, height: number, against = false): void => {
  put(name, 'near', [{ x: 0, z: 0 }]);
  const eye = sunny(against ? -distance : distance * 0.8, against ? 2 : distance * 0.6);
  look([eye.x, height, eye.z], [0, against ? height + 4 : height - 1, 0], 60);
};

/** Ten sam gatunek na dwóch sąsiednich poziomach z odległości, w której gra je zamieni. */
const swap = (from: Level, to: Level, distance: number): void => {
  ['fir_a', 'pine_a', 'broadleaf'].forEach((name, i) => {
    put(name, from, [sunny(0, (i - 1) * 44 - 11)]);
    put(name, to, [sunny(0, (i - 1) * 44 + 11)]);
  });
  const eye = sunny(distance, 0);
  look([eye.x, 14 + distance * 0.12, eye.z], [0, 13, 0], 60);
};

function grove(eye: readonly [number, number, number], to: readonly [number, number, number]): void {
  look(eye, to, 60);
  let seed = 7;
  const random = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const spots = new Map<string, { x: number; z: number; turn: number; size: number }[]>();
  const add = (name: string, levelAt: readonly [number, number], x: number, z: number, size: number): void => {
    const far = Math.hypot(x - eye[0], z - eye[2], eye[1] - 12);
    const level = far < levelAt[0] ? 'near' : far < levelAt[1] ? 'mid' : 'far';
    const key = `${name} ${level}`;
    spots.set(key, [...(spots.get(key) ?? []), { x, z, turn: random() * 6.28, size }]);
  };
  const taken: [number, number][] = [];
  for (let i = 0; i < 5000 && taken.length < 420; i++) {
    const x = (random() - 0.5) * 300;
    const z = (random() - 0.5) * 300;
    const r = Math.hypot(x, z);
    if (r < 18 || r > 150 || taken.some(([a, b]) => Math.hypot(a - x, b - z) < 6.5)) continue;
    taken.push([x, z]);
    add(TREE_NAMES[Math.floor(random() * TREE_NAMES.length)]!, [60, 220], x, z, 0.75 + random() * 0.5);
  }
  for (let i = 0; i < 160; i++) {
    const r = 8 + random() * 130;
    const a = random() * 6.28;
    add(BUSH_NAMES[Math.floor(random() * 3)]!, [40, 110], Math.cos(a) * r, Math.sin(a) * r, 0.7 + random() * 0.6);
    if (i % 5 === 0) add(BOULDER_NAMES[Math.floor(random() * 4)]!, [40, 110], Math.cos(a + 1) * r * 0.5, Math.sin(a + 1) * r * 0.5, 0.6 + random() * 0.7);
  }
  for (const [key, list] of spots) {
    const [name, level] = key.split(' ') as [string, Level];
    put(name, level, list);
  }
}

const shots: Record<string, () => void> = {
  'drzewa-bliskie': () => row('near'),
  'drzewa-srednie': () => row('mid'),
  'drzewa-dalekie': () => row('far'),
  'drzewa-obrazki': () => row('impostor'),
  'jodla-20m': () => close('fir_a', 20, 15),
  'sosna-20m': () => close('pine_a', 20, 22),
  'lisciaste-20m': () => close('broadleaf', 20, 14),
  'sosna-6m': () => close('pine_a', 7, 23),
  'pod-slonce': () => close('broadleaf', 16, 8, true),
  'jodla-pod-slonce': () => close('fir_a', 16, 12, true),
  'zamiana-60m': () => swap('near', 'mid', 60),
  'zamiana-220m': () => swap('mid', 'far', 220),
  'zamiana-900m': () => swap('far', 'impostor', 900),
  krzewy: () => {
    LEVELS.forEach((level, k) => BUSH_NAMES.forEach((name, i) => put(name, level, [sunny(-k * 5, (i - 1) * 6 + (k - 1) * 1.5)])));
    const eye = sunny(12, 3);
    look([eye.x, 4.5, eye.z], [0, 0.6, 0], 60);
  },
  glazy: () => {
    LEVELS.forEach((level, k) => BOULDER_NAMES.forEach((name, i) => put(name, level, [sunny(-k * 5.5, (i - 1.5) * 5.5)])));
    const eye = sunny(11, 5);
    look([eye.x, 4.5, eye.z], [0, 0, 0], 60);
  },
  zagajnik: () => grove([70, 30, 70], [-20, 8, -20]),
  'zagajnik-z-gory': () => grove([90, 75, 60], [0, 5, 0]),
  'zagajnik-z-dolu': () => grove([14, 3, 6], [-40, 14, -20]),
};

function show(name: string): void {
  for (const m of placed) scene.remove(m);
  placed = [];
  shots[name]!();
}

const names = Object.keys(shots);
let current = 0;
addEventListener('keydown', (e) => {
  const digit = Number(e.key);
  if (digit > 0) current = digit - 1;
  else if (e.key === 'ArrowRight') current = (current + 1) % names.length;
  else if (e.key === 'ArrowLeft') current = (current + names.length - 1) % names.length;
  else return;
  show(names[current]!);
});
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});
scene.background = new Color(0);
show(names[0]!);
renderer.setAnimationLoop(() => {
  world.update(camera, null, null);
  pipeline.render(scene, camera);
});
(window as Window & { __flora?: unknown }).__flora = { names, show, ready: () => world.groundReady && terrain.relief !== undefined };
