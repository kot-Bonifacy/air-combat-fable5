import {
  Color,
  DataTexture,
  DataUtils,
  DynamicDrawUsage,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  type PerspectiveCamera,
  PlaneGeometry,
  RedFormat,
  type Scene,
  ShaderMaterial,
  type Texture,
  TextureLoader,
  Vector3,
  type WebGLRenderer,
} from 'three';
import type { Terrain } from '@air-combat/shared';
import { CloudVolumes } from './cloud-field';
import { CloudMarch } from './cloud-march';
import { veil } from './cloud-veil';
import { cloudShadow, COVER } from './cloud-shadow';
import { CLOUD_FIELD_HALF_M, type CloudFiles, GROUND_FADE_M, loadCloudFiles, SHAPE_HALF, unpack } from './cloud-volume';
import { hideBehind } from './frame-alpha';
import { fogUniforms, mist } from './sky-shader';
import { SCREEN_COLOR_GLSL } from './tone-mapping';

// Chmury (faza 20; wygląd z etapu G4 grafiki v2): kłęby z atlasu wyrenderowanego w Blenderze
// (tools/blender/clouds.py), a na „wysokiej” i „ultra” te same kłęby jako bryły (cloud-march.ts); 2 warstwy wysokości, powolny
// dryf wiatru. Taktyczne: schowanie się w chmurze przygasza
// znacznik HUD (`cloudCover`). Czysto lokalne: w sieci chmury NIE są synchronizowane i nie wpływają na serwer.

const CLOUD_CLUSTERS = 26;
const PUFFS_PER_CLUSTER = 5;
const CLOUD_LOW_ALT_M = 720; // tuż nad pułapem spawnu (800 m) — w gąszczu walki
const CLOUD_HIGH_ALT_M = 1_500;
export const CLOUD_WIND = new Vector3(11, 0, 6); // ~12 m/s

export interface CloudPuff {
  position: Vector3;
  /** Szerokość kłębu [m]; wysokość to 0,62 szerokości. */
  sizeM: number;
  /** Promień rdzenia do testu „w chmurze" [m] — mniejszy niż rysunek (miękkie brzegi). */
  coverRadiusM: number;
}

/** Mały deterministyczny RNG (mulberry32) — to samo pole chmur w obrębie sesji. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function placeClouds(): CloudPuff[] {
  const rng = mulberry32(0x5eed);
  const puffs: CloudPuff[] = [];
  for (let c = 0; c < CLOUD_CLUSTERS; c++) {
    const cx = (rng() * 2 - 1) * CLOUD_FIELD_HALF_M;
    const cz = (rng() * 2 - 1) * CLOUD_FIELD_HALF_M;
    const baseAlt = rng() < 0.5 ? CLOUD_LOW_ALT_M : CLOUD_HIGH_ALT_M;
    for (let p = 0; p < PUFFS_PER_CLUSTER; p++) {
      const sizeM = 900 + rng() * 700; // 900–1600 m
      const position = new Vector3(
        cx + (rng() * 2 - 1) * sizeM * 0.6,
        baseAlt + (rng() * 2 - 1) * 120,
        cz + (rng() * 2 - 1) * sizeM * 0.6,
      );
      puffs.push({ position, sizeM, coverRadiusM: sizeM * 0.32 });
    }
  }
  return puffs;
}

/** Dryf z wiatrem; zawija pojedyncze kłęby (nie całe pole) — przeskok jest daleko, ukryty we mgle. */
export function driftClouds(puffs: readonly CloudPuff[], dtS: number): void {
  for (const { position } of puffs) {
    position.x += CLOUD_WIND.x * dtS;
    position.z += CLOUD_WIND.z * dtS;
    if (position.x > CLOUD_FIELD_HALF_M) position.x -= 2 * CLOUD_FIELD_HALF_M;
    if (position.z > CLOUD_FIELD_HALF_M) position.z -= 2 * CLOUD_FIELD_HALF_M;
  }
}

/** [0..1] jak głęboko punkt świata tkwi w chmurze (0 = czysto, 1 = gęsty rdzeń). */
export function cloudCover(puffs: readonly CloudPuff[], point: Vector3): number {
  let cover = 0;
  for (const { position, coverRadiusM } of puffs) {
    const d2 = point.distanceToSquared(position);
    if (d2 >= coverRadiusM * coverRadiusM) continue;
    cover = Math.max(cover, 1 - Math.sqrt(d2) / coverRadiusM);
    if (cover >= 0.999) break;
  }
  return cover;
}

/**
 * Jak daleko od środka bryły (1 = jej brzeg) mgła wokół kamery jest pełna i gdzie się kończy. Dobrane tak, żeby z wnętrza chmury
 * wróg niknął na obrazkach równie często jak w bryłach (scripts/cloud-shapes.test.ts).
 */
const MIST_FROM = [0.1, 0.7] as const;
/** Gęstość tej mgły [1/m], taka jak w głębi bryły. */
export const MIST_DENSITY = 0.0115;

/** [0..1] jak głęboko kamera tkwi w chmurze: 1 = gęsta mgła dookoła, 0 = poza nią. */
export function cloudMist(puffs: readonly CloudPuff[], point: Vector3): number {
  let nearest = Infinity;
  for (const { position: p, sizeM } of puffs) {
    const [x, y, z] = [(point.x - p.x) / SHAPE_HALF[0], (point.y - p.y) / SHAPE_HALF[1], (point.z - p.z) / SHAPE_HALF[2]];
    nearest = Math.min(nearest, (x * x + y * y + z * z) / (sizeM * sizeM));
  }
  const t = Math.min(1, Math.max(0, (MIST_FROM[1] - Math.sqrt(nearest)) / (MIST_FROM[1] - MIST_FROM[0])));
  return t * t * (3 - 2 * t);
}

/** Układ atlasu i najjaśniejsza zapisana wartość — te same liczby co w tools/blender/clouds.py. */
export const CLOUD_ATLAS = { cols: 4, rows: 2, lightMax: 0.7 } as const;
const CLOUD_VARIANTS = CLOUD_ATLAS.cols * CLOUD_ATLAS.rows;
const CLOUD_ASPECT = 0.62;
/**
 * Obrazek zasłania już to, co jest dalej niż tyle szerokości kłębu przed jego środkiem: przy tej wartości wróg niknie za obrazkami
 * mniej więcej tak często jak w bryłach (scripts/cloud-shapes.test.ts). To, co bliżej niż `SEE_M` [m], czyli własny samolot, widać zawsze.
 */
const HIDE_AHEAD = 0.32;
const SEE_M = 110;
export const hidesAtM = (distM: number, sizeM: number): number => Math.max(distM - HIDE_AHEAD * sizeM, Math.min(distM, SEE_M));

export interface CloudLight {
  /** Barwa i siła słońca oraz rozproszonego światła nieba (liniowo). */
  sun: Color;
  sky: Color;
  sunDir: Vector3;
}

export interface CloudField {
  /**
   * Wołać co klatkę po ustawieniu kamery. `effectsAt` = środek dymów i wybuchów: chmury dalsze od niego rysują się
   * przed nimi, a bliższe po nich, bo jedno i drugie jest przezroczyste.
   */
  update(dtS: number, camera: PerspectiveCamera, effectsAt: Vector3 | null): void;
  coverAt(point: Vector3): number;
  /** Bryły są wczytane albo nie są potrzebne. */
  readonly ready: boolean;
  /** [0..1] jak głęboko kamera tkwiła w chmurze przy ostatnim `update`. */
  readonly inside: number;
  setDetail(detail: CloudDetail): void;
  /** Po utracie kontekstu WebGL pole brył trzeba złożyć od nowa. */
  reload(): void;
}

/** 0 = obrazki, 1 = bryły liczone oszczędnie, 2 = bryły w pełnej jakości. */
export type CloudDetail = 0 | 1 | 2;

/** Chmury za efektami albo przed nimi: jeden draw call. */
interface Batch {
  mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  place: InstancedBufferAttribute;
  look: InstancedBufferAttribute;
}

export function createCloudField(scene: Scene, terrain: Terrain, light: CloudLight, renderer: WebGLRenderer): CloudField {
  const puffs = placeClouds();
  const heights = heightTexture(terrain);
  /** Ruch kłębów od startu: o tyle przesuwa się mapa cieni, złożona z ich pierwszego położenia. */
  const moved = new Vector3();
  const start = placeClouds();
  unpack('cloud-cover-v1', COVER.w * COVER.h * COVER.count).then(
    (cover) => {
      cloudShadow.paint(start, cover);
    },
    (err: unknown) => {
      console.warn('[clouds] krycie chmur niewczytane, nie rzucają cienia.', err);
    },
  );
  const atlas = new TextureLoader().load('/textures/fx/clouds-v1.webp');
  atlas.minFilter = LinearMipmapLinearFilter;
  const material = cloudMaterial(atlas, heights, terrain, light);
  const quad = new PlaneGeometry(1, 1);

  const makeBatch = (name: string): Batch => {
    const geometry = new InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.getAttribute('position'));
    const attr = (key: string, size: number): InstancedBufferAttribute => {
      const a = new InstancedBufferAttribute(new Float32Array(puffs.length * size), size);
      a.setUsage(DynamicDrawUsage);
      geometry.setAttribute(key, a);
      return a;
    };
    const batch = { mesh: new Mesh(geometry, material), place: attr('iPlace', 4), look: attr('iLook', 2) };
    batch.mesh.name = name;
    batch.mesh.frustumCulled = false; // chmury są dookoła, a położenie mesha służy tylko do sortowania
    scene.add(batch.mesh);
    return batch;
  };
  const far = makeBatch('clouds_far');
  const near = makeBatch('clouds_near');
  far.mesh.userData.puffs = puffs; // dla ujęć w tools/gfx-shots.mjs
  far.mesh.userData.blow = (seconds: number): void => {
    blow(seconds);
  };

  const order = puffs.map((puff, i) => ({ puff, i, depth: 0 }));
  const forward = new Vector3();
  const offset = new Vector3();

  const fill = (batch: Batch, items: typeof order): void => {
    batch.mesh.geometry.instanceCount = items.length;
    items.forEach(({ puff, i }, k) => {
      batch.place.setXYZW(k, puff.position.x, puff.position.y, puff.position.z, puff.sizeM);
      // co drugi obieg wariantów w odbiciu lustrzanym: 16 różnych kłębów z 8
      batch.look.setXY(k, i % CLOUD_VARIANTS, Math.floor(i / CLOUD_VARIANTS) % 2 === 0 ? 1 : -1);
    });
    batch.place.needsUpdate = true;
    batch.look.needsUpdate = true;
    // three układa przezroczyste obiekty po położeniu: liczy się najbliższy kłąb przed kamerą
    const nearest = items.filter((o) => o.depth > 1).at(-1);
    if (nearest) batch.mesh.position.copy(nearest.puff.position);
  };

  let detail: CloudDetail = 0;
  let files: Promise<CloudFiles> | null = null;
  let volumes: CloudVolumes | null = null;
  let march: CloudMarch | null = null;
  let ready = true;
  /** Ruch kłębów od złożenia pola brył. */
  const drift = new Vector3();
  const uInside = { value: 0 };
  const drop = (): void => {
    march?.mesh.removeFromParent();
    march?.dispose();
    march = null;
  };
  const build = async (): Promise<void> => {
    const loaded = await (files ??= loadCloudFiles());
    drop();
    if (detail === 0) return;
    if (!volumes) {
      volumes = new CloudVolumes(loaded);
      volumes.bake(renderer, puffs);
      drift.set(0, 0, 0);
    }
    march = new CloudMarch(renderer, volumes, loaded.noise, heights, (terrain.gridN - 1) * terrain.gridSpacingM, light, detail > 1, drift, uInside);
    scene.add(march.mesh);
  };
  /** Do czasu złożenia brył (i gdy plików nie ma) rysują się obrazki. */
  const show = (): void => {
    ready = false;
    const done = (): void => {
      ready = true;
    };
    build().then(done, (err: unknown) => {
      files = null;
      done();
      console.warn('[clouds] bryły chmur niewczytane, zostają obrazki.', err);
    });
  };
  /** Wiatr przesuwa kłęby, bryły i mapę cieni razem. */
  const blow = (dtS: number): void => {
    driftClouds(puffs, dtS);
    for (const sum of [drift, moved]) {
      sum.addScaledVector(CLOUD_WIND, dtS);
      sum.x %= 2 * CLOUD_FIELD_HALF_M;
      sum.z %= 2 * CLOUD_FIELD_HALF_M;
    }
    cloudShadow.drift(moved);
  };
  // przygaszanie za chmurą włącza dopiero siatka brył, jeśli narysuje się w tej klatce
  scene.onBeforeRender = () => {
    veil.uVeilOn.value = false;
  };

  return {
    setDetail: (next) => {
      if (next === detail) return;
      detail = next;
      if (next > 0) {
        show();
        return;
      }
      drop();
      volumes?.dispose();
      volumes = null;
    },
    reload: () => {
      volumes = null; // przepadło razem z kontekstem
      if (detail > 0) show();
    },
    update: (dtS, camera, effectsAt) => {
      blow(dtS);
      uInside.value = cloudMist(puffs, camera.position);
      mist.w = march ? 0 : MIST_DENSITY * uInside.value;
      far.mesh.visible = near.mesh.visible = !march;
      if (march) return;
      camera.getWorldDirection(forward);
      for (const o of order) o.depth = offset.subVectors(o.puff.position, camera.position).dot(forward);
      order.sort((a, b) => b.depth - a.depth);
      const split = effectsAt ? offset.subVectors(effectsAt, camera.position).dot(forward) : 0;
      const firstNear = order.findIndex((o) => o.depth <= split);
      const cut = firstNear < 0 ? order.length : firstNear;
      fill(far, order.slice(0, cut));
      fill(near, order.slice(cut));
    },
    coverAt: (point) => cloudCover(puffs, point),
    get ready() {
      return ready;
    },
    get inside() {
      return uInside.value;
    },
  };
}

/** Wysokość terenu [m] do rozpływania chmur przy zboczu. */
function heightTexture(terrain: Terrain): DataTexture {
  const n = terrain.gridN;
  const data = Uint16Array.from({ length: n * n }, (_, i) =>
    DataUtils.toHalfFloat(Math.max(0, terrain.nodeHeightM(i % n, Math.floor(i / n)))),
  );
  const t = new DataTexture(data, n, n, RedFormat, HalfFloatType);
  t.minFilter = t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

function cloudMaterial(atlas: Texture, heights: Texture, terrain: Terrain, light: CloudLight): ShaderMaterial {
  const regionM = (terrain.gridN - 1) * terrain.gridSpacingM;
  return hideBehind(new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: {
      ...fogUniforms(),
      uAtlas: { value: atlas },
      uHeights: { value: heights },
      sunColor: { value: light.sun },
      skyColor: { value: light.sky },
      sunDir: { value: light.sunDir },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 iPlace;
      attribute vec2 iLook;
      uniform vec3 sunDir;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vFront, vBack; // udział sześciu kierunków światła
      varying float vOpacity, vOverIsland;
      void main() {
        vec3 toCamera = cameraPosition - iPlace.xyz;
        float dist = length(toCamera);
        toCamera /= max(dist, 1.0);
        // pion chmury = pion świata; patrząc prosto w dół lub w górę, pion ekranu
        vec3 screenUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 up = mix(vec3(0.0, 1.0, 0.0), screenUp, smoothstep(0.85, 0.98, abs(toCamera.y)));
        vec3 right = normalize(cross(up, toCamera) + vec3(1e-5, 0.0, 0.0));
        up = cross(toCamera, right);
        vWorldPos = iPlace.xyz + (right * position.x + up * position.y * ${CLOUD_ASPECT.toFixed(2)}) * iPlace.w;

        vec3 l = vec3(dot(sunDir, right) * iLook.y, dot(sunDir, toCamera), dot(sunDir, up));
        vFront = max(l, 0.0) * l;
        vBack = max(-l, 0.0) * -l;

        vec2 cell = vec2(mod(iLook.x, ${CLOUD_ATLAS.cols.toFixed(1)}), floor(iLook.x / ${CLOUD_ATLAS.cols.toFixed(1)}));
        vUv = vec2((cell.x + position.x * iLook.y + 0.5) / ${CLOUD_ATLAS.cols.toFixed(1)},
                   1.0 - (cell.y + 0.5 - position.y) / ${(CLOUD_ATLAS.rows * 2).toFixed(1)});
        // przelot przez środek kłębu: gaśnie, zamiast zniknąć w jednej klatce
        vOpacity = smoothstep(0.02, 0.16, dist / iPlace.w);
        vOverIsland = step(length(iPlace.xz) - iPlace.w * 0.5, 4400.0);
        vec4 mvPosition = viewMatrix * vec4(vWorldPos, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float hides = max(dist - ${HIDE_AHEAD.toFixed(2)} * iPlace.w, min(dist, ${SEE_M.toFixed(1)}));
        vec4 nearer = projectionMatrix * vec4(mvPosition.xyz * (hides / max(dist, 1.0)), 1.0); // jednakowo we wszystkich rogach
        gl_Position.z = nearer.z / nearer.w * gl_Position.w;
        #include <logdepthbuf_vertex>
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D uAtlas, uHeights;
      uniform vec3 sunColor, skyColor;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vFront, vBack;
      varying float vOpacity, vOverIsland;
      ${SCREEN_COLOR_GLSL}
      void main() {
        vec4 front = texture2D(uAtlas, vUv);
        float alpha = max(0.0, (front.a * 255.0 - 2.0) / 253.0) * vOpacity; // zapas z clouds.py
        if (alpha < 0.004) discard;
        #include <logdepthbuf_fragment>
        vec3 back = texture2D(uAtlas, vUv - vec2(0.0, 0.5)).rgb;
        float ground = 0.0;
        if (vOverIsland > 0.5) ground = texture2D(uHeights, vWorldPos.xz / ${regionM.toFixed(1)} + 0.5).r;
        alpha *= smoothstep(0.0, ${GROUND_FADE_M.toFixed(1)}, vWorldPos.y - ground);
        front.rgb *= front.rgb; // światło jest zapisane jako pierwiastek
        back *= back;
        float sun = dot(front.rgb, vFront) + dot(back, vBack);
        // niebo świeci ze wszystkich stron, najmocniej z góry
        float sky = dot(front.rgb, vec3(0.16, 0.16, 0.34)) + dot(back, vec3(0.16, 0.16, 0.02));
        gl_FragColor = vec4((sunColor * sun + skyColor * sky) * ${CLOUD_ATLAS.lightMax.toFixed(2)}, alpha);
        #include <fog_fragment>
        gl_FragColor.a = linearCover(alpha, screenShade(gl_FragColor.rgb));
      }
    `,
  }));
}
