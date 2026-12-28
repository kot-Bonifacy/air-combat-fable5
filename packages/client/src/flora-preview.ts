import { createTerrain } from '@air-combat/shared';
import {
  BufferGeometry,
  Color,
  DoubleSide,
  InstancedMesh,
  Matrix4,
  Mesh,
  NoColorSpace,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector3,
  WebGLRenderer,
} from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { atmosphere, tinted } from './atmosphere';
import { CLOUD_SHADOW_GLSL, cloudShadow } from './cloud-shadow';
import { fixReversedDepthSort } from './depth-sort';
import { TREE_NAMES } from './forest-layout';
import { loadGraphicsQuality, QUALITY_PRESETS } from './graphics-quality';
import { SUN_DIR } from './island-light';
import { createRenderPipeline } from './render-pipeline';
import { fogUniforms } from './sky-shader';
import { createWorld, GROUND_AMBIENT, PAPER_WHITE } from './world';
import { type DrawnTerrain, drawnTerrainHeightM } from './wreck-pose';

// Próbna strona z drzewami, krzewami i głazami z etapu W9 w świetle z gry (docs/grafika-v3-rtx.md): `npm run dev`, potem
// http://localhost:5173/flora.html. Nie wchodzi do wersji produkcyjnej (buduje się tylko index.html). Zrzuty wszystkich ujęć:
//   node tools/gfx-shots.mjs --rosliny --out <katalog> --size 1920x1080
// Klawisze 1–9 i strzałki zmieniają ujęcie. Gra zacznie używać tych plików w W10; shader jest tu tylko po to, żeby je ocenić.

const DIR = '/models/trees/';
const BUSHES = ['bush_a', 'bush_b', 'bush_c'];
const BOULDERS = ['boulder_a', 'boulder_b', 'boulder_c', 'boulder_d'];
const LEVELS = ['near', 'mid', 'far'] as const;
type Level = (typeof LEVELS)[number] | 'impostor';

const quality = QUALITY_PRESETS[loadGraphicsQuality()]; // `--quality` w gfx-shots
const renderer = new WebGLRenderer({ antialias: false, depth: false, reversedDepthBuffer: true });
fixReversedDepthSort(renderer);
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
const pipeline = createRenderPipeline(renderer, quality);
const scene = new Scene();
const camera = new PerspectiveCamera(60, innerWidth / innerHeight, 0.5, 66_000);
const terrain: DrawnTerrain = createTerrain();
const world = createWorld(scene, terrain, { ...quality, treeCount: 0 }, renderer);

// --- materiały --------------------------------------------------------------------------------------------

const SUN = tinted(atmosphere().sun, PAPER_WHITE - 0.44);
const common = (): Record<string, { value: unknown }> => ({
  ...fogUniforms(),
  ...cloudShadow.uniforms,
  ambientColor: { value: GROUND_AMBIENT },
  sunColor: { value: SUN },
  sunDir: { value: SUN_DIR },
});

/** Normalna z mapy na dowolnej siatce: kierunki U i V z pochodnych ekranu, bez stycznych w pliku. */
const BUMP_GLSL = /* glsl */ `
  vec3 bumped(vec3 n, vec3 at, vec2 uv, vec2 slope) {
    vec3 dx = dFdx(at), dy = dFdy(at);
    vec2 du = dFdx(uv), dv = dFdy(uv);
    vec3 a = cross(dy, n), b = cross(n, dx);
    vec3 t = a * du.x + b * dv.x, s = a * du.y + b * dv.y;
    float size = inversesqrt(max(max(dot(t, t), dot(s, s)), 1e-12));
    return normalize(n + (t * slope.x + s * slope.y) * size);
  }
`;

/**
 * Próg wycięcia, który na każdej mipmapie zostawia tyle samo gałązki, zmierzony na gotowym atlasie („Wynik W9”): prawie stały.
 * Podnoszenie alfy z odległością, jak w `forest.ts`, zlewało rzadkie igły w pełne płaty, a sama alfa jako krycie prześwitywała
 * przez całą koronę.
 */
const CUTOUT_GLSL = /* glsl */ `
  float cutout(float alpha, vec2 texel) {
    vec2 dx = dFdx(texel), dy = dFdy(texel);
    float mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
    float limit = 0.47 - 0.03 * clamp(mip - 3.0, 0.0, 4.0);
    return clamp((alpha - limit) / max(fwidth(alpha), 0.0001) + 0.5, 0.0, 1.0);
  }
`;

const VERTEX = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  #include <logdepthbuf_pars_vertex>
  varying vec2 vUv;
  varying vec3 vN, vWorld;
  varying float vCloud;
  ${CLOUD_SHADOW_GLSL}
  #ifdef LEAVES
    attribute vec4 color;
    varying vec4 vFlex;
  #endif
  void main() {
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vUv = uv;
    vN = mat3(instanceMatrix) * normal;
    vWorld = world.xyz;
    vCloud = cloudSun(world.xyz);
    #ifdef LEAVES
      vFlex = color;
    #endif
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <logdepthbuf_vertex>
    #include <fog_vertex>
  }
`;

function plantMaterial(map: Texture, detail: Texture, leaves: boolean): ShaderMaterial {
  const { width, height } = map.image as { width: number; height: number };
  return new ShaderMaterial({
    fog: true,
    side: leaves ? DoubleSide : 0,
    alphaToCoverage: leaves,
    defines: leaves ? { LEAVES: '' } : {},
    uniforms: { ...common(), uMap: { value: map }, uDetail: { value: detail }, uTexels: { value: [width, height] }, uShow: { value: 0 } },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D uMap, uDetail;
      uniform vec2 uTexels;
      uniform vec3 ambientColor, sunColor, sunDir;
      uniform int uShow;
      varying vec2 vUv;
      varying vec3 vN, vWorld;
      varying float vCloud;
      ${BUMP_GLSL}
      ${CUTOUT_GLSL}
      #ifdef LEAVES
        varying vec4 vFlex;
      #endif
      void main() {
        vec4 t = texture2D(uMap, vUv);
        vec4 d = texture2D(uDetail, vUv);
        vec3 toCamera = normalize(cameraPosition - vWorld);
        vec3 n = bumped(normalize(vN), vWorld, vUv, (d.xy * 2.0 - 1.0));
        #ifdef LEAVES
          float a = cutout(t.a, vUv * uTexels);
          if (a <= 0.0) discard;
          float through = d.b, open = vFlex.a, own = mix(0.45, 1.0, d.a);
          float facing = dot(n, sunDir);
          // wnętrze korony stoi w cieniu własnych gałęzi
          float reach = smoothstep(0.1, 0.75, open);
          float sun = (max(facing * 0.85 + 0.15, 0.0) * own + through * (0.35 * max(-facing, 0.0) + 0.9 * pow(max(-dot(toCamera, sunDir), 0.0), 4.0))) * reach;
          vec3 sky = ambientColor * (0.75 + 0.35 * n.y) * open * own * 1.25;
        #else
          float a = 1.0;
          float sun = max(dot(n, sunDir), 0.0);
          vec3 sky = ambientColor * (0.8 + 0.3 * n.y) * d.a;
        #endif
        #include <logdepthbuf_fragment>
        gl_FragColor = vec4(t.rgb * (sky + sunColor * sun * vCloud), a);
        #ifdef LEAVES
          if (uShow == 1) gl_FragColor = vec4(vFlex.rgb, a);
          if (uShow == 2) gl_FragColor = vec4(vec3(vFlex.a), a);
          if (uShow == 3) gl_FragColor = vec4(vec3(d.b), a);
        #endif
        #include <fog_fragment>
      }
    `,
  });
}

/** Obrazek dalekiego drzewa: promień kamery trafia w powierzchnię zapisaną jako głębia, więc przy obrocie obraz się przesuwa. */
function impostorMaterial(map: Texture, shape: Texture, kind: number, frameM: number, heightM: number): ShaderMaterial {
  const { width, height } = map.image as { width: number; height: number };
  return new ShaderMaterial({
    fog: true,
    alphaToCoverage: true,
    uniforms: { ...common(), uMap: { value: map }, uShape: { value: shape }, uTexels: { value: [width, height] } },
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vFrom, vRay;
      varying float vCloud;
      varying mat3 vTurn;
      ${CLOUD_SHADOW_GLSL}
      void main() {
        mat4 place = modelMatrix * instanceMatrix;
        vec3 center = (place * vec4(0.0, ${(heightM / 2).toFixed(3)}, 0.0, 1.0)).xyz;
        float size = length(place[1].xyz) * ${frameM.toFixed(3)};
        vec3 d = normalize(cameraPosition - center);
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), d) + vec3(1e-5, 0.0, 0.0));
        vec3 world = center + (right * position.x + cross(d, right) * position.y) * size;
        vTurn = mat3(normalize(place[0].xyz), normalize(place[1].xyz), normalize(place[2].xyz));
        vFrom = (cameraPosition - center) * vTurn / size;
        vRay = (world - cameraPosition) * vTurn / size;
        vCloud = cloudSun(center);
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <logdepthbuf_vertex>
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D uMap, uShape;
      uniform vec2 uTexels;
      uniform vec3 ambientColor, sunColor, sunDir;
      varying vec3 vFrom, vRay;
      varying float vCloud;
      varying mat3 vTurn;
      ${CUTOUT_GLSL}
      const vec2 GRID = vec2(16.0, ${Math.ceil((TREE_NAMES.length * 24) / 16).toFixed(1)});
      void main() {
        vec3 d = normalize(vFrom);
        float az = floor(atan(d.x, d.z) / PI2 * 8.0 + 0.5);
        float up = degrees(asin(clamp(d.y, -1.0, 1.0)));
        float row = step(20.0, up) + step(52.5, up);
        float e = radians(row < 0.5 ? 5.0 : row < 1.5 ? 35.0 : 70.0), a = az * PI2 / 8.0;
        vec3 D = vec3(sin(a) * cos(e), sin(e), cos(a) * cos(e)), R = vec3(cos(a), 0.0, -sin(a)), U = cross(D, R);
        float index = ${(kind * 24).toFixed(1)} + row * 8.0 + mod(az + 8.0, 8.0);
        vec2 cell = vec2(mod(index, 16.0), floor(index / 16.0));
        float depth = 0.0;
        vec2 uv = vec2(0.0), at = vec2(0.0);
        for (int i = 0; i < 3; i++) {
          vec3 p = vFrom + vRay * ((depth - dot(vFrom, D)) / dot(vRay, D));
          at = vec2(dot(p, R), dot(p, U)) + 0.5;
          uv = (cell + vec2(clamp(at.x, 0.01, 0.99), 1.0 - clamp(at.y, 0.01, 0.99))) / GRID;
          uv.y = 1.0 - uv.y;
          depth = textureLod(uShape, uv, 2.0).a - 0.5; // wygładzona: na krawędziach gałęzi skok głębi rozrywałby obraz
        }
        vec4 t = texture2D(uMap, uv);
        float alpha = cutout(t.a, at * uTexels / GRID);
        if (alpha <= 0.0 || any(greaterThan(abs(at - 0.5), vec2(0.49)))) discard;
        #include <logdepthbuf_fragment>
        vec3 n = normalize(vTurn * (texture2D(uShape, uv).rgb * 2.0 - 1.0));
        float sun = max(dot(n, sunDir) * 0.85 + 0.15, 0.0);
        gl_FragColor = vec4(t.rgb * 0.78 * (ambientColor * (0.75 + 0.35 * n.y) * 1.25 + sunColor * sun * vCloud), alpha); // 0,78: średni własny cień gałązek
        #include <fog_fragment>
      }
    `,
  });
}

// --- wczytanie --------------------------------------------------------------------------------------------

const draco = new DRACOLoader().setDecoderPath('/draco/');
const models = new GLTFLoader().setDRACOLoader(draco);
const pictures = new TextureLoader();
async function texture(file: string, color: boolean): Promise<Texture> {
  const t = await pictures.loadAsync(DIR + file);
  t.colorSpace = color ? SRGBColorSpace : NoColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
const nodes = new Map<string, Mesh>();
const [files, color, detail, rock, rockDetail, card, cardShape] = await Promise.all([
  Promise.all(['trees-near-v2', 'trees-v2', 'bushes-v2', 'boulders-v2'].map((f) => models.loadAsync(`${DIR}${f}.glb`))),
  texture('flora-v2-color-2k.avif', true),
  texture('flora-v2-detail-2k.avif', false),
  texture('boulders-v2-color-2k.avif', true),
  texture('boulders-v2-detail-2k.avif', false),
  texture('trees-v2-impostor.avif', true),
  texture('trees-v2-impostor-shape.avif', false),
]);
for (const f of files)
  f.scene.traverse((o) => {
    if (o instanceof Mesh) nodes.set(o.name, o);
  });
// glTF liczy V od góry obrazu
for (const t of [color, detail, rock, rockDetail]) t.flipY = false;
const leafy = plantMaterial(color, detail, true);
const stony = plantMaterial(rock, rockDetail, false);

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
  let geometry: BufferGeometry;
  let material: ShaderMaterial;
  if (level === 'impostor') {
    const { frameM, heightM } = nodes.get(`${name}_near`)!.userData as { frameM: number; heightM: number };
    geometry = new PlaneGeometry(1, 1);
    material = impostorMaterial(card, cardShape, TREE_NAMES.indexOf(name as (typeof TREE_NAMES)[number]), frameM, heightM);
  } else {
    const mesh = nodes.get(`${name}_${level}`);
    if (!mesh) throw new Error(`brak ${name}_${level}`);
    geometry = mesh.geometry;
    material = name.startsWith('boulder') ? stony : leafy;
  }
  const mesh = new InstancedMesh(geometry, material, spots.length);
  mesh.frustumCulled = false;
  const up = new Vector3(0, 1, 0);
  spots.forEach((s, i) => {
    const at = new Vector3(CX + s.x, drawnTerrainHeightM(terrain, CX + s.x, CZ + s.z), CZ + s.z);
    mesh.setMatrixAt(i, new Matrix4().compose(at, new Quaternion().setFromAxisAngle(up, s.turn ?? 0), new Vector3().setScalar(s.size ?? 1)));
  });
  scene.add(mesh);
  placed.push(mesh);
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
    add(BUSHES[Math.floor(random() * 3)]!, [40, 110], Math.cos(a) * r, Math.sin(a) * r, 0.7 + random() * 0.6);
    if (i % 5 === 0) add(BOULDERS[Math.floor(random() * 4)]!, [40, 110], Math.cos(a + 1) * r * 0.5, Math.sin(a + 1) * r * 0.5, 0.6 + random() * 0.7);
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
    LEVELS.forEach((level, k) => BUSHES.forEach((name, i) => put(name, level, [sunny(-k * 5, (i - 1) * 6 + (k - 1) * 1.5)])));
    const eye = sunny(12, 3);
    look([eye.x, 4.5, eye.z], [0, 0.6, 0], 60);
  },
  glazy: () => {
    LEVELS.forEach((level, k) => BOULDERS.forEach((name, i) => put(name, level, [sunny(-k * 5.5, (i - 1.5) * 5.5)])));
    const eye = sunny(11, 5);
    look([eye.x, 4.5, eye.z], [0, 0, 0], 60);
  },
  zagajnik: () => grove([70, 30, 70], [-20, 8, -20]),
  'zagajnik-z-gory': () => grove([90, 75, 60], [0, 5, 0]),
  'zagajnik-z-dolu': () => grove([14, 3, 6], [-40, 14, -20]),
  wiatr: () => {
    leafy.uniforms.uShow!.value = 1;
    row('near');
  },
  niebo: () => {
    leafy.uniforms.uShow!.value = 2;
    row('near');
  },
};

function show(name: string): void {
  for (const m of placed) scene.remove(m);
  placed = [];
  leafy.uniforms.uShow!.value = 0;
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
