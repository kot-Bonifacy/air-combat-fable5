import { createTerrain } from '@air-combat/shared';
import {
  Color,
  CustomBlending,
  type Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshStandardMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PerspectiveCamera,
  PlaneGeometry,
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
import { BLAST_GLSL, type BlastName, blastFrame, BLASTS } from './blast-frames';
import { fixReversedDepthSort } from './depth-sort';
import { hideBehind } from './frame-alpha';
import { loadGraphicsQuality, QUALITY_PRESETS } from './graphics-quality';
import { SUN_DIR } from './island-light';
import { planeFiles } from './plane-mesh';
import { createRenderPipeline } from './render-pipeline';
import { fogUniforms } from './sky-shader';
import { createSkyEnvironment, createWorld, GROUND_AMBIENT, PAPER_WHITE } from './world';
import { craterMaterial, debrisMaterial } from './wreckage-material';
import { type DrawnTerrain, drawnTerrainHeightM } from './wreck-pose';

// Próbna strona z wybuchami, odłamkami i kraterem z etapu W12 w świetle z gry (docs/grafika-v3-rtx.md): `npm run dev`, potem
// http://localhost:5173/blasts.html. Nie wchodzi do wersji produkcyjnej. Animacje lecą w kółko; strzałki zmieniają ujęcie,
// spacja zatrzymuje czas, a „M” wyłącza mapę ruchu (same przenikające klatki, do porównania). Zrzuty i film:
//   node tools/gfx-shots.mjs --wybuchy --out <katalog> --size 1920x1080

const level = loadGraphicsQuality(); // `--quality` w gfx-shots
const quality = QUALITY_PRESETS[level];
const renderer = new WebGLRenderer({ antialias: false, depth: false, reversedDepthBuffer: true });
fixReversedDepthSort(renderer);
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
const pipeline = createRenderPipeline(renderer, quality);
const scene = new Scene();
const camera = new PerspectiveCamera(50, innerWidth / innerHeight, 0.5, 66_000);
const terrain: DrawnTerrain = createTerrain();
const world = createWorld(scene, terrain, { ...quality, treeCount: 0, undergrowth: 0 }, renderer);

scene.environment = createSkyEnvironment(renderer); // jak w grze: bez niej strona w cieniu jest czarna

const load = (url: string, color = false): Promise<Texture> =>
  new TextureLoader().loadAsync(url).then((t) => {
    if (color) t.colorSpace = SRGBColorSpace;
    return t;
  });
const size = level === 'ultra' ? '4k' : '2k';
const [a, b, motion] = await Promise.all([
  load(`/textures/fx/blasts-v1-a-${size}.avif`),
  load(`/textures/fx/blasts-v1-b-${size}.avif`),
  load('/textures/fx/blasts-v1-motion.png'),
]);
const gltf = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('/draco/'));

// --- wybuchy ----------------------------------------------------------------------------------------------

/** Rozmiar pola [m], czas trwania [s], barwa dymu, jasność ognia. */
const LOOKS: Record<BlastName, { sizeM: number; seconds: number; smoke: [number, number, number]; fire: number }> = {
  fireball: { sizeM: 30, seconds: 3.6, smoke: [0.34, 0.31, 0.29], fire: 6 },
  ground: { sizeM: 36, seconds: 4.2, smoke: [0.62, 0.5, 0.4], fire: 6 },
  water: { sizeM: 32, seconds: 4, smoke: [0.95, 0.98, 1], fire: 0 },
  airburst: { sizeM: 32, seconds: 2.8, smoke: [0.36, 0.33, 0.31], fire: 6 },
  smoke: { sizeM: 14, seconds: 5, smoke: [0.8, 0.8, 0.8], fire: 0 },
};

const MAX = 32;
const quad = new PlaneGeometry(1, 1);
const geometry = new InstancedBufferGeometry();
geometry.index = quad.index;
geometry.setAttribute('position', quad.getAttribute('position'));
const attribute = (name: string): InstancedBufferAttribute => {
  const at = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  geometry.setAttribute(name, at);
  return at;
};
const [place, look, tint] = [attribute('iPlace'), attribute('iLook'), attribute('iTint')];
const useMotion = { value: 1 };
const sprites = new Mesh(
  geometry,
  hideBehind(
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      fog: true,
      uniforms: {
        uBlastA: { value: a },
        uBlastB: { value: b },
        uBlastMotion: { value: motion },
        uUseMotion: useMotion,
        uSun: { value: tinted(atmosphere().sun, PAPER_WHITE - 0.44) },
        uAmbient: { value: GROUND_AMBIENT },
        uSunDir: { value: SUN_DIR },
        ...fogUniforms(),
      },
      vertexShader: /* glsl */ `
        #include <common>
        #include <fog_pars_vertex>
        attribute vec4 iPlace, iLook, iTint; // środek i bok; klatka, ostatnia klatka, światło w atlasie, ogień; barwa, stoi pionowo
        varying vec2 vPatch;
        varying vec4 vLook;
        varying vec3 vTint, vSunSide;
        uniform vec3 uSunDir;
        void main() {
          vec3 toEye = normalize(cameraPosition - iPlace.xyz);
          vec3 up = iTint.w > 0.5 ? vec3(0.0, 1.0, 0.0) : vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 right = normalize(cross(up, toEye));
          up = iTint.w > 0.5 ? up : cross(toEye, right);
          vec3 front = cross(right, up);
          vSunSide = vec3(dot(uSunDir, right), dot(uSunDir, up), dot(uSunDir, front));
          vPatch = position.xy + 0.5;
          vLook = iLook;
          vTint = iTint.rgb;
          vec4 mvPosition = viewMatrix * vec4(iPlace.xyz + (right * position.x + up * position.y) * iPlace.w, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <fog_pars_fragment>
        uniform vec3 uSun, uAmbient;
        uniform float uUseMotion;
        varying vec2 vPatch;
        varying vec4 vLook;
        varying vec3 vTint, vSunSide;
        ${BLAST_GLSL.replace('m *= abs(m)', 'm *= uUseMotion * abs(m)').replace('uniform sampler2D uBlastA', 'uniform highp sampler2D uBlastA')}
        void main() {
          Blast s = blastSample(vLook.x, vLook.y, vPatch);
          // niebo świeci z góry i z boków, od ziemi trochę
          float sky = 0.67 * (s.plus.b + 0.6 * (s.plus.r + s.minus.r + s.plus.g + s.minus.g) + 0.3 * s.minus.b);
          vec3 smoke = vTint * vLook.z * (uSun * sixWay(s, normalize(vSunSide)) + uAmbient * sky);
          vec3 light = smoke * s.cover + blastFire(s.heat) * vLook.w;
          gl_FragColor = vec4(light, s.cover);
          if (s.cover > 0.002) gl_FragColor.rgb = inFog(gl_FragColor.rgb / s.cover) * s.cover;
        }`,
    }),
  ),
);
sprites.name = 'blasts';
sprites.frustumCulled = false;
sprites.renderOrder = 5;
scene.add(sprites);

interface Copy {
  name: BlastName;
  at: Vector3;
  /** Stała chwila życia 0..1; bez niej efekt leci w kółko. */
  life?: number;
}
let copies: Copy[] = [];

function drawCopies(timeS: number): void {
  const order = copies.map((c) => ({ c, d: c.at.distanceToSquared(camera.position) })).sort((p, q) => q.d - p.d);
  order.forEach(({ c }, i) => {
    const { sizeM, seconds, smoke, fire } = LOOKS[c.name];
    const { first, count, light, upright } = BLASTS[c.name];
    const life = c.life ?? (timeS % (seconds + 0.6)) / seconds;
    const fade = life > 1 ? 0 : 1;
    place.setXYZW(i, c.at.x, c.at.y + (upright ? sizeM * 0.45 : 0), c.at.z, sizeM * fade);
    look.setXYZW(i, blastFrame(c.name, life), first + count - 1, light, fire);
    tint.setXYZW(i, ...smoke, upright ? 1 : 0);
  });
  geometry.instanceCount = order.length;
  for (const at of [place, look, tint]) at.needsUpdate = true;
}

// --- miejsce i ujęcia -------------------------------------------------------------------------------------

/** Najrówniejsza łąka w słońcu. */
function clearing(): [number, number] {
  let best = Infinity;
  let at: [number, number] = [0, 0];
  for (let x = -3000; x <= 3000; x += 60)
    for (let z = -3000; z <= 3000; z += 60) {
      const h = terrain.heightAt(x, z);
      if (h < 40 || h > 260) continue;
      let rough = 0;
      for (const [dx, dz] of [[90, 0], [-90, 0], [0, 90], [0, -90], [60, 60], [-60, -60]] as const)
        rough = Math.max(rough, Math.abs(terrain.heightAt(x + dx, z + dz) - h));
      if (rough < best) [best, at] = [rough, [x, z]];
    }
  return at;
}
const [CX, CZ] = clearing();
const SEA: [number, number] = [-6500, 1500];
const groundAt = (x: number, z: number): number => drawnTerrainHeightM(terrain, x, z);
let placed: (Mesh | Group)[] = [];
const put = (o: Mesh | Group): void => {
  scene.add(o);
  placed.push(o);
};

/** Kierunek patrzenia: słońce z boku, trochę za kamerą. */
const VIEW = new Vector3(-SUN_DIR.x, 0, -SUN_DIR.z).normalize().applyAxisAngle(new Vector3(0, 1, 0), 1.0);
const SIDE = new Vector3(-VIEW.z, 0, VIEW.x);

/** Rząd punktów w poprzek widoku, `heightM` nad gruntem lub wodą, i kamera, która obejmuje go w całości. */
function row([x, z]: readonly [number, number], n: number, gapM: number, heightM: number, lookUpM: number, view = VIEW): Vector3[] {
  const side = new Vector3(-view.z, 0, view.x);
  const floor = (px: number, pz: number): number => Math.max(0, groundAt(px, pz));
  const points = Array.from({ length: n }, (_, i) => {
    const p = new Vector3(x, 0, z).addScaledVector(side, (i - (n - 1) / 2) * gapM);
    p.y = floor(p.x, p.z) + heightM;
    return p;
  });
  const back = (n * gapM * 0.56) / Math.tan((camera.fov * Math.PI) / 360) / camera.aspect;
  const middle = new Vector3(x, floor(x, z) + heightM + lookUpM, z);
  camera.position.copy(middle).addScaledVector(view, -back);
  camera.position.y = Math.max(middle.y + back * 0.08, floor(camera.position.x, camera.position.z) + 4);
  camera.lookAt(middle);
  return points;
}

const AGES = [0.02, 0.07, 0.15, 0.27, 0.42, 0.62];
/** Sześć chwil życia obok siebie. */
const ages = (name: BlastName, view = VIEW) => (): void => {
  const { sizeM } = LOOKS[name];
  const upright = BLASTS[name].upright;
  const spots = row(name === 'water' ? SEA : [CX, CZ], AGES.length, sizeM * 0.86, upright ? 0 : 45, upright ? sizeM * 0.4 : 0, view);
  copies = spots.map((at, i) => ({ name, at, life: AGES[i]! }));
};

const draco = async (url: string): Promise<Mesh[]> => {
  const { scene: root } = await gltf.loadAsync(url);
  const out: Mesh[] = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (o instanceof Mesh) out.push(o);
  });
  return out;
};
const PLANES = ['spitfire', 'bf109', 'zero'] as const;
const debris = Object.fromEntries(
  await Promise.all(
    PLANES.map(async (plane) => {
      const [pieces, model] = await Promise.all([draco(planeFiles(plane).debrisUrl), draco(planeFiles(plane).url)]);
      const paint = model.find((m) => m.name.startsWith('airframe'))!.material;
      const material = debrisMaterial(paint as MeshStandardMaterial);
      for (const piece of pieces) piece.material = material;
      return [plane, pieces] as const;
    }),
  ),
) as Record<(typeof PLANES)[number], Mesh[]>;

const ember = { value: 1 };
const [marks, markColor, markDetail] = await Promise.all([
  draco('/models/ground/crater-v1.glb'),
  load('/models/ground/crater-v1-color.avif', true),
  load('/models/ground/crater-v1-detail.avif'),
]);
for (const t of [markColor, markDetail]) t.flipY = false; // UV z GLB
const markMaterial = craterMaterial(markColor, markDetail, ember);

/** Kładzie ślad na rysowanym gruncie: wysokość z pliku dodaje się do wysokości terenu. */
function mark(name: string, x: number, z: number): void {
  const source = marks.find((m) => m.name === name)!;
  const shape = source.geometry.clone();
  const at = shape.getAttribute('position');
  const h = groundAt(x, z);
  for (let i = 0; i < at.count; i++) at.setY(i, at.getY(i) + groundAt(x + at.getX(i), z + at.getZ(i)) - h);
  shape.computeVertexNormals();
  const mesh = new Mesh(shape, markMaterial);
  mesh.position.set(x, h, z);
  put(mesh);
}

/** Strona z farbą każdego kawałka w jego własnym układzie (jak w debris.py). */
const PAINTED: readonly (readonly [string, readonly [number, number, number]])[] = [
  ['wing_a', [0, 1, 0]], ['wing_b', [0, -1, 0]], ['side', [1, 0, 0]], ['spine', [0, 1, 0]], ['cowl', [0.62, 0.78, 0]],
  ['tip', [0, 1, 0]], ['tail', [0, 1, 0]], ['fin', [1, 0, 0]], ['blade', [0, 0, 1]], ['ribs', [1, 0, 0]],
];
const pieces = (plane: (typeof PLANES)[number], back = false) => (): void => {
  const spots = row([CX, CZ], 5, 2.1, 30, 0);
  const toEye = VIEW.clone().multiplyScalar(back ? 1 : -1).add(new Vector3(0, 0.45, 0)).addScaledVector(SIDE, 0.35).normalize();
  PAINTED.forEach(([name, face], i) => {
    const mesh = debris[plane].find((m) => m.name === name)!.clone();
    mesh.position.copy(spots[i % 5]!).add(new Vector3(0, i < 5 ? 1 : -1, 0));
    mesh.quaternion.setFromUnitVectors(new Vector3(...face).normalize(), toEye);
    put(mesh);
  });
};
const marksFrom = (heightM: number, backM: number) => (): void => {
  mark('crater', CX - SIDE.x * 13, CZ - SIDE.z * 13);
  mark('scorch', CX + SIDE.x * 13, CZ + SIDE.z * 13);
  const h = groundAt(CX, CZ);
  camera.position.set(CX, h + heightM, CZ).addScaledVector(VIEW, -backM);
  camera.lookAt(CX, h, CZ);
};

const against = VIEW.clone().set(SUN_DIR.x, 0, SUN_DIR.z).normalize();
const shots: Record<string, () => void> = {
  'kula-ognia': ages('fireball'),
  ziemia: ages('ground'),
  woda: ages('water'),
  rozpad: ages('airburst'),
  dym: ages('smoke'),
  'kula-pod-slonce': ages('fireball', against),
  'woda-pod-slonce': ages('water', against),
  'dym-pod-slonce': ages('smoke', against),
  'z-bliska': () => {
    const [p] = row([CX, CZ], 1, 40, 45, 0);
    copies = [{ name: 'fireball', at: p!, life: 0.13 }];
  },
  'z-bliska-ziemia': () => {
    const [p] = row([CX, CZ], 1, 60, 0, 13);
    copies = [{ name: 'ground', at: p!, life: 0.24 }];
  },
  'odlamki-spitfire': pieces('spitfire'),
  'odlamki-bf109': pieces('bf109'),
  'odlamki-zero': pieces('zero'),
  'odlamki-spitfire-tyl': pieces('spitfire', true),
  slady: marksFrom(16, 26),
  'slady-z-gory': marksFrom(60, 20),
  // w ruchu, do filmu i do oglądania na żywo
  'film-lad': () => {
    const spots = row([CX, CZ], 3, 40, 0, 17);
    copies = (['ground', 'fireball', 'airburst'] as const).map((name, i) => ({ name, at: spots[i]!.clone().setY(spots[i]!.y + (BLASTS[name].upright ? 0 : 20)) }));
  },
  'film-woda': () => {
    const spots = row(SEA, 2, 34, 0, 14);
    copies = [{ name: 'water', at: spots[0]! }, { name: 'smoke', at: spots[1]!.setY(16) }];
  },
};

function show(name: string): void {
  for (const m of placed) scene.remove(m);
  placed = [];
  copies = [];
  shots[name]!();
}

const names = Object.keys(shots);
let current = 0;
let frozenAt: number | null = null;
addEventListener('keydown', (e) => {
  if (e.key === ' ') frozenAt = frozenAt === null ? performance.now() / 1000 : null;
  else if (e.key === 'm') useMotion.value = 1 - useMotion.value;
  else if (e.key === 'ArrowRight') show(names[(current = (current + 1) % names.length)]!);
  else if (e.key === 'ArrowLeft') show(names[(current = (current + names.length - 1) % names.length)]!);
});
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  show(names[current]!);
});
scene.background = new Color(0);
show(names[0]!);
renderer.setAnimationLoop(() => {
  drawCopies(frozenAt ?? performance.now() / 1000);
  world.update(camera, null, null);
  pipeline.render(scene, camera);
});
(window as Window & { __blasts?: unknown }).__blasts = {
  names,
  show,
  freeze: (timeS: number | null) => (frozenAt = timeS),
  motion: (on: boolean) => (useMotion.value = on ? 1 : 0),
  ready: () => world.groundReady && terrain.relief !== undefined,
};
