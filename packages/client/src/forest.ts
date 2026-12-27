import {
  type BufferGeometry,
  Color,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  Frustum,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type PerspectiveCamera,
  LinearFilter,
  PlaneGeometry,
  RedFormat,
  type Scene,
  ShaderMaterial,
  Sphere,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector3,
  WebGLCoordinateSystem,
} from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CLOUD_SHADOW_GLSL, cloudShadow } from './cloud-shadow';
import {
  FOREST_SHADOW_PX,
  paintForestShadow,
  plantForest,
  type Tile,
  tileForest,
  type Tree,
  TREE_NAMES,
  treeLod,
} from './forest-layout';
import { sunVisibility } from './island-light';
import { fogUniforms } from './sky-shader';
import { type DrawnTerrain, drawnTerrainHeightM } from './wreck-pose';

// Las (docs/grafika-v2-blender.md, etap G1). Modele i atlas impostorów buduje tools/blender/trees.py.
// Rysowanie: po jednym meshu na (drzewo × LOD0/LOD1) i jeden wspólny na wszystkie impostory, czyli najwyżej 15
// draw calli bez względu na liczbę drzew. Bufory instancji zawierają tylko drzewa z kafli w kadrze.

const MODEL_URL = '/models/trees/trees-v1.glb';
const IMPOSTOR_URL = '/models/trees/trees-v1-impostor.webp';
const IMPOSTOR_NORMAL_URL = '/models/trees/trees-v1-impostor-normal.webp';

/** Układ atlasu impostorów — te same liczby co w tools/blender/trees.py. */
const FRAME_COLS = 16;
const FRAME_AZIMUTHS = 8;
const FRAME_ELEVATIONS_DEG = [5, 35, 70] as const;
const FRAMES_PER_TREE = FRAME_AZIMUTHS * FRAME_ELEVATIONS_DEG.length;
const FRAME_ROWS = Math.ceil((TREE_NAMES.length * FRAMES_PER_TREE) / FRAME_COLS);

/** Co ile sekund przelicza się poziomy szczegółów. */
const LOD_INTERVAL_S = 0.5;
/** Skok kamery [m], po którym przeliczamy od razu (respawn, zmiana obserwowanego pilota). */
const CAMERA_JUMP_M = 60;
/** Zapas sfery kafla na wysokość i koronę największego drzewa [m]. */
const TILE_MARGIN_M = 42;
/** Pień wchodzi w grunt [m], żeby na stoku nie wisiał od strony doliny. */
const SINK_M = 0.6;
/** Punkt drzewa nad gruntem [m], dla którego sprawdzamy, czy widzi słońce. */
const SUN_PROBE_M = 8;
const FLOATS_PER_INSTANCE = 9;

export interface ForestLight {
  ambient: Color;
  sun: Color;
  sunDir: Vector3;
}

export interface Forest {
  /** Cienie drzew na gruncie (kanał R) — czyta je shader terenu. */
  readonly shadow: DataTexture;
  /** Wołać co klatkę po ustawieniu kamery. */
  update(camera: PerspectiveCamera, elapsedS: number): void;
  /** Zmiana presetu: sadzi podaną liczbę drzew. */
  setTreeCount(count: number): void;
  /** Stawia drzewa na gruncie, którego kształt się zmienił. */
  settle(): void;
}

/** Bufor instancji jednego mesha: (x, y, z, skala), (cos, sin obrotu, jasność, numer drzewa) i słońce ponad górą. */
interface Batch {
  mesh: Mesh;
  geometry: InstancedBufferGeometry;
  data: Float32Array;
  buffer: InstancedInterleavedBuffer;
  count: number;
}

const FRAGMENT_LIGHT = /* glsl */ `
  uniform vec3 ambientColor, sunColor, sunDir;
  varying vec2 vSun; // 0 = drzewo w cieniu: góry, chmury
  vec3 lit(vec3 albedo, vec3 n, vec3 toCamera) {
    float d = dot(n, sunDir);
    // liście przepuszczają światło: łagodne przejście w cień i poświata pod słońce
    float sun = max(d * 0.8 + 0.2, 0.0) + 0.25 * pow(max(-dot(toCamera, sunDir), 0.0), 3.0);
    vec3 sky = ambientColor * (0.75 + 0.35 * n.y) * (1.35 - 0.35 * vSun.x); // odbite światło w cieniu, jak na gruncie
    return albedo * (sky + sunColor * sun * vSun.x * vSun.y);
  }
`;

/** Wycinanie po alfie: próg rośnie w dół mipmap (średnia alfa maleje i korony by znikały), brzeg wygładza MSAA. */
const FRAGMENT_CUTOUT = /* glsl */ `
  float cutout(float alpha, vec2 texel) {
    vec2 dx = dFdx(texel), dy = dFdy(texel);
    float mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
    alpha *= 1.0 + mip * 0.22;
    return clamp((alpha - 0.4) / max(fwidth(alpha), 0.0001) + 0.5, 0.0, 1.0);
  }
`;

function lightUniforms(light: ForestLight): Record<string, { value: unknown }> {
  return {
    ...fogUniforms(),
    ...cloudShadow.uniforms,
    ambientColor: { value: light.ambient },
    sunColor: { value: light.sun },
    sunDir: { value: light.sunDir },
  };
}

function treeMaterial(map: Texture, light: ForestLight): ShaderMaterial {
  const { width, height } = map.image as { width: number; height: number };
  return new ShaderMaterial({
    fog: true,
    side: DoubleSide,
    forceSinglePass: true,
    alphaToCoverage: true,
    vertexColors: true,
    uniforms: {
      ...lightUniforms(light),
      uMap: { value: map },
      uTexels: { value: [width, height] },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 iPlace, iLook;
      attribute float iSun;
      varying vec2 vSun;
      ${CLOUD_SHADOW_GLSL}
      varying vec2 vUv;
      varying vec3 vN, vTint, vToCamera;
      vec3 turn(vec3 v) { return vec3(v.x * iLook.x + v.z * iLook.y, v.y, v.z * iLook.x - v.x * iLook.y); }
      void main() {
        vec3 world = turn(position) * iPlace.w + iPlace.xyz;
        vUv = uv;
        vSun = vec2(iSun, cloudSun(iPlace.xyz));
        vN = turn(normal);
        vTint = color.rgb * iLook.z;
        vToCamera = cameraPosition - world;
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
      uniform sampler2D uMap;
      uniform vec2 uTexels;
      varying vec2 vUv;
      varying vec3 vN, vTint, vToCamera;
      ${FRAGMENT_LIGHT}
      ${FRAGMENT_CUTOUT}
      void main() {
        vec4 t = texture2D(uMap, vUv);
        float a = cutout(t.a, vUv * uTexels);
        if (a <= 0.0) discard;
        #include <logdepthbuf_fragment>
        gl_FragColor = vec4(lit(t.rgb * vTint, normalize(vN), normalize(vToCamera)), a);
        #include <fog_fragment>
      }
    `,
  });
}

function impostorMaterial(
  map: Texture,
  normals: Texture,
  frames: { frameM: number; heightM: number }[],
  light: ForestLight,
): ShaderMaterial {
  const { width, height } = map.image as { width: number; height: number };
  const n = String(frames.length);
  return new ShaderMaterial({
    fog: true,
    alphaToCoverage: true,
    uniforms: {
      ...lightUniforms(light),
      uMap: { value: map },
      uNormals: { value: normals },
      uTexels: { value: [width, height] },
      /** Bok klatki i wysokość drzewa [m]. */
      uFrames: { value: frames.flatMap((f) => [f.frameM, f.heightM]) },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 iPlace, iLook;
      attribute float iSun;
      varying vec2 vSun;
      ${CLOUD_SHADOW_GLSL}
      uniform vec2 uFrames[${n}];
      varying vec2 vUv;
      varying vec3 vToCamera;
      varying vec3 vTint;
      varying vec2 vTurn;
      void main() {
        vec2 frame = uFrames[int(iLook.w + 0.5)];
        vec3 center = iPlace.xyz + vec3(0.0, frame.y * 0.5 * iPlace.w, 0.0);
        vec3 d = normalize(cameraPosition - center);
        // kierunek kamery w układzie drzewa wybiera klatkę atlasu
        vec3 local = vec3(d.x * iLook.x - d.z * iLook.y, d.y, d.z * iLook.x + d.x * iLook.y);
        float az = mod(floor(atan(local.x, local.z) / PI2 * ${FRAME_AZIMUTHS.toFixed(1)} + 0.5), ${FRAME_AZIMUTHS.toFixed(1)});
        float elev = degrees(asin(clamp(d.y, -1.0, 1.0)));
        float row = step(${((FRAME_ELEVATIONS_DEG[0] + FRAME_ELEVATIONS_DEG[1]) / 2).toFixed(1)}, elev)
                  + step(${((FRAME_ELEVATIONS_DEG[1] + FRAME_ELEVATIONS_DEG[2]) / 2).toFixed(1)}, elev);
        float index = iLook.w * ${FRAMES_PER_TREE.toFixed(1)} + row * ${FRAME_AZIMUTHS.toFixed(1)} + az;
        vec2 cell = vec2(mod(index, ${FRAME_COLS.toFixed(1)}), floor(index / ${FRAME_COLS.toFixed(1)}));
        vUv = (cell + vec2(uv.x, 1.0 - uv.y)) / vec2(${FRAME_COLS.toFixed(1)}, ${FRAME_ROWS.toFixed(1)});
        vUv.y = 1.0 - vUv.y;
        // płaszczyzna zawsze przodem do kamery
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), d) + vec3(1e-5, 0.0, 0.0));
        vec3 up = cross(d, right);
        vec3 world = center + (right * position.x + up * position.y) * frame.x * iPlace.w;
        vToCamera = d;
        vTint = vec3(iLook.z);
        vTurn = iLook.xy;
        vSun = vec2(iSun, cloudSun(iPlace.xyz));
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
      uniform sampler2D uMap, uNormals;
      uniform vec2 uTexels;
      varying vec2 vUv;
      varying vec3 vToCamera;
      varying vec3 vTint;
      varying vec2 vTurn;
      ${FRAGMENT_LIGHT}
      ${FRAGMENT_CUTOUT}
      void main() {
        vec4 t = texture2D(uMap, vUv);
        float a = cutout(t.a, vUv * uTexels);
        if (a <= 0.0) discard;
        #include <logdepthbuf_fragment>
        vec3 v = texture2D(uNormals, vUv).rgb * 2.0 - 1.0;
        vec3 n = normalize(vec3(v.x * vTurn.x + v.z * vTurn.y, v.y, v.z * vTurn.x - v.x * vTurn.y));
        gl_FragColor = vec4(lit(t.rgb * vTint, n, vToCamera), a);
        #include <fog_fragment>
      }
    `,
  });
}

function makeBatch(name: string, source: BufferGeometry, material: ShaderMaterial): Batch {
  const geometry = new InstancedBufferGeometry();
  geometry.index = source.index;
  for (const key of ['position', 'normal', 'uv', 'color']) {
    const attribute = source.getAttribute(key) as (typeof source.attributes)[string] | undefined;
    if (attribute) geometry.setAttribute(key, attribute);
  }
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.frustumCulled = false; // robią to kafle w `update`
  mesh.matrixAutoUpdate = false;
  mesh.visible = false;
  return { mesh, geometry, count: 0, ...instanceBuffer(1) };
}

function instanceBuffer(capacity: number): Pick<Batch, 'data' | 'buffer'> {
  const data = new Float32Array(Math.max(capacity, 1) * FLOATS_PER_INSTANCE);
  const buffer = new InstancedInterleavedBuffer(data, FLOATS_PER_INSTANCE);
  buffer.setUsage(DynamicDrawUsage);
  return { data, buffer };
}

function resizeBatch(batch: Batch, capacity: number): void {
  batch.geometry.dispose(); // zwalnia stare bufory na karcie
  Object.assign(batch, instanceBuffer(capacity));
  batch.geometry.setAttribute('iPlace', new InterleavedBufferAttribute(batch.buffer, 4, 0));
  batch.geometry.setAttribute('iLook', new InterleavedBufferAttribute(batch.buffer, 4, 4));
  batch.geometry.setAttribute('iSun', new InterleavedBufferAttribute(batch.buffer, 1, 8));
}

/** Zwraca [LOD0…, LOD1…, impostory]: indeks = lod · liczba gatunków + gatunek, ostatni = impostory. */
async function loadBatches(light: ForestLight): Promise<Batch[]> {
  const draco = new DRACOLoader();
  draco.setDecoderPath('/draco/');
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  const textures = new TextureLoader();
  const [gltf, map, normals] = await Promise.all([
    loader.loadAsync(MODEL_URL),
    textures.loadAsync(IMPOSTOR_URL),
    textures.loadAsync(IMPOSTOR_NORMAL_URL),
  ]);
  draco.dispose();
  map.colorSpace = SRGBColorSpace;

  const node = (name: string): Mesh => {
    const o = gltf.scene.getObjectByName(name);
    if (!(o instanceof Mesh)) throw new Error(`brak drzewa ${name} w ${MODEL_URL}`);
    return o;
  };
  const source = node('fir_a_lod0').material;
  if (!(source instanceof MeshStandardMaterial) || !source.map)
    throw new Error(`brak atlasu w ${MODEL_URL}`);
  const material = treeMaterial(source.map, light);
  const batches: Batch[] = [];
  for (const lod of [0, 1])
    for (const name of TREE_NAMES) {
      const id = `${name}_lod${String(lod)}`;
      batches.push(makeBatch(`forest_${id}`, node(id).geometry, material));
    }
  const frames = TREE_NAMES.map(
    (name) => node(`${name}_lod0`).userData as { frameM: number; heightM: number },
  );
  batches.push(
    makeBatch(
      'forest_impostor',
      new PlaneGeometry(1, 1),
      impostorMaterial(map, normals, frames, light),
    ),
  );
  return batches;
}

/**
 * Las na scenie: drzewa pojawiają się po wczytaniu modeli, a przy błędzie wczytania świat zostaje bez drzew.
 * `treeCount` pochodzi z presetu jakości.
 */
export function createForest(
  scene: Scene,
  terrain: DrawnTerrain,
  light: ForestLight,
  treeCount: number,
): Forest {
  let trees: Tree[] = [];
  let tiles: Tile[] = [];
  let lods = new Uint8Array(0);
  let sun = new Float32Array(0);
  let inView: boolean[] = [];
  let batches: Batch[] = []; // puste do wczytania modeli
  let dirty = true;
  let nextLodS = 0;

  const shadowPx = new Uint8Array(FOREST_SHADOW_PX * FOREST_SHADOW_PX);
  const shadow = new DataTexture(shadowPx, FOREST_SHADOW_PX, FOREST_SHADOW_PX, RedFormat);
  shadow.minFilter = shadow.magFilter = LinearFilter;

  const lodCamera = new Vector3(Infinity, 0, 0);
  const frustum = new Frustum();
  const viewProjection = new Matrix4();
  const sphere = new Sphere();

  const resize = (): void => {
    if (batches.length === 0) return;
    const perKind = TREE_NAMES.map((_, kind) => trees.filter((t) => t.kind === kind).length);
    batches.forEach((batch, i) => {
      resizeBatch(batch, perKind[i % TREE_NAMES.length]!);
    });
    resizeBatch(batches.at(-1)!, trees.length);
  };

  const setTreeCount = (count: number): void => {
    trees = plantForest(terrain, count);
    tiles = tileForest(trees, TILE_MARGIN_M);
    lods = new Uint8Array(trees.length).fill(2);
    sun = Float32Array.from(trees, (t) => sunVisibility(terrain, t.x, t.y + SUN_PROBE_M, t.z));
    inView = tiles.map(() => false);
    paintForestShadow(trees, light.sunDir.x, light.sunDir.z, shadowPx);
    shadow.needsUpdate = true;
    lodCamera.set(Infinity, 0, 0);
    dirty = true;
    resize();
  };
  setTreeCount(treeCount);

  loadBatches(light).then(
    (loaded) => {
      batches = loaded;
      resize();
      dirty = true;
      for (const b of loaded) scene.add(b.mesh);
    },
    (err: unknown) => {
      console.warn('[forest] las nie wczytany.', err);
    },
  );

  const fill = (): void => {
    const impostors = batches.length - 1;
    for (const b of batches) b.count = 0;
    tiles.forEach((tile, i) => {
      if (!inView[i]) return;
      for (let k = tile.start; k < tile.end; k++) {
        const t = trees[k]!;
        const lod = lods[k]!;
        const b = batches[lod === 2 ? impostors : lod * TREE_NAMES.length + t.kind]!;
        const o = b.count++ * FLOATS_PER_INSTANCE;
        b.data[o] = t.x;
        b.data[o + 1] = t.y - SINK_M;
        b.data[o + 2] = t.z;
        b.data[o + 3] = t.scale;
        b.data[o + 4] = Math.cos(t.rotY);
        b.data[o + 5] = Math.sin(t.rotY);
        b.data[o + 6] = t.tint;
        b.data[o + 7] = t.kind;
        b.data[o + 8] = sun[k]!;
      }
    });
    for (const b of batches) {
      b.mesh.visible = b.count > 0;
      b.geometry.instanceCount = b.count;
      b.buffer.clearUpdateRanges();
      b.buffer.addUpdateRange(0, b.count * FLOATS_PER_INSTANCE);
      b.buffer.needsUpdate = true;
    }
  };

  return {
    shadow,
    setTreeCount,
    settle() {
      for (const t of trees) t.y = drawnTerrainHeightM(terrain, t.x, t.z); // kilka metrów mieści się w zapasie sfer kafli
      dirty = true;
    },
    update(camera, elapsedS) {
      if (batches.length === 0) return;
      const eye = camera.position;
      if (elapsedS >= nextLodS || eye.distanceToSquared(lodCamera) > CAMERA_JUMP_M ** 2) {
        nextLodS = elapsedS + LOD_INTERVAL_S;
        lodCamera.copy(eye);
        trees.forEach((t, k) => {
          const lod = treeLod(Math.hypot(t.x - eye.x, t.y - eye.y, t.z - eye.z), lods[k]!);
          if (lod !== lods[k]) {
            lods[k] = lod;
            dirty = true;
          }
        });
      }
      camera.updateMatrixWorld();
      viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(viewProjection, WebGLCoordinateSystem, camera.reversedDepth);
      tiles.forEach((tile, i) => {
        sphere.center.set(tile.x, tile.y, tile.z);
        sphere.radius = tile.radius;
        const visible = frustum.intersectsSphere(sphere);
        if (visible !== inView[i]) {
          inView[i] = visible;
          dirty = true;
        }
      });
      if (!dirty) return;
      dirty = false;
      fill();
    },
  };
}
