import { DataTexture, LinearFilter, RepeatWrapping, ShaderChunk, ShaderLib, type Vector3, Vector4 } from 'three';
import { atmosphere, tinted } from './atmosphere';
import type { CloudPuff } from './clouds';
import { CLOUD_FIELD_HALF_M, FIELD_M, SHAPE_HALF, shapeOf } from './cloud-volume';
import { SUN_DIR } from './island-light';

// Cień chmur na wszystkim, co oświetla słońce, i chmury odbite w wodzie, szybach i lakierze (docs/grafika-v3-rtx.md, etap W8).
// Kłęby dryfują razem i zawijają się na brzegu pola, więc wystarcza jedna mapa liczona raz na procesorze i przesuwana z dryfem.
// Powstaje z krycia obrazków z atlasu, które na każdym poziomie grafiki jest takie samo, więc i cienie są wszędzie te same.

/** Krycie ośmiu kłębów widzianych z boku: pola 64 × 40, górny wiersz pierwszy (tools/blender/cloud_volumes.py). */
export const COVER = { w: 64, h: 40, count: 8 } as const;
export const CLOUD_MAP_PX = 1024;
/** Środki obu warstw chmur [m]; mapa trzyma je osobno, bo samolot lata też między nimi i nad nimi. */
export const CLOUD_LAYERS_M = [720, 1_500] as const;
/** Pół grubości warstwy [m]: tyle pod jej środkiem cień jest pełny, a tyle nad nim nie ma go wcale. */
const HALF_LAYER_M = 260;
/** Obrazków chmur nie ma dalej od środka mapy niż tyle [m], więc cieni i odbić też nie. */
const EDGE_M = [CLOUD_FIELD_HALF_M + 1_200, CLOUD_FIELD_HALF_M] as const;
/** Ile słońca gasi gruba chmura; reszta przechodzi przez nią jako światło rozproszone. */
const SHADE = 0.8;

/** Przesunięcie w poziomie [m] na metr wysokości, gdy idzie się wzdłuż promienia słońca. */
const LEAN = [SUN_DIR.x / SUN_DIR.y, SUN_DIR.z / SUN_DIR.y] as const;

/**
 * Mapa RGBA: prześwit niskiej i wysokiej warstwy wzdłuż promieni słońca (dla promienia, który trafia w morze w danym punkcie),
 * a potem prześwit obu warstw patrząc pionowo w górę (dla odbić). Pierwszy wiersz to z = −11 km.
 */
export function paintCloudMap(puffs: readonly CloudPuff[], cover: Uint8Array): Uint8Array<ArrayBuffer> {
  const n = CLOUD_MAP_PX;
  const cellM = FIELD_M / n;
  const through = new Float32Array(n * n * 4).fill(1);
  const { x: sx, y: sy, z: sz } = SUN_DIR;
  const across = Math.hypot(sx, sz);
  const [ax, az] = [sx / across, sz / across]; // azymut słońca
  // kłąb widziany od słońca jest wyższy niż z boku, bo widać też kawałek jego wierzchu; 0,9, bo nie wypełnia całego pudełka
  const seen = 0.9 * 2 * Math.hypot(SHAPE_HALF[1] * across, SHAPE_HALF[2] * sy);
  puffs.forEach(({ position: p, sizeM }, index) => {
    const variant = shapeOf(index).variant;
    const layer = Math.abs(p.y - CLOUD_LAYERS_M[0]) < Math.abs(p.y - CLOUD_LAYERS_M[1]) ? 0 : 1;
    const stamp = (channel: number, x: number, z: number, long: number): void => {
      // `long` = rozciągłość plamy wzdłuż azymutu słońca, w poprzek ma szerokość kłębu
      const reach = Math.ceil((0.5 * Math.hypot(sizeM, long)) / cellM);
      const [ci, cj] = [x, z].map((v) => Math.floor((v + CLOUD_FIELD_HALF_M) / cellM)) as [number, number];
      for (let j = cj - reach; j <= cj + reach; j++)
        for (let i = ci - reach; i <= ci + reach; i++) {
          const dx = (i + 0.5) * cellM - CLOUD_FIELD_HALF_M - x;
          const dz = (j + 0.5) * cellM - CLOUD_FIELD_HALF_M - z;
          const u = 0.5 + (dx * az - dz * ax) / sizeM;
          const v = 0.5 + (dx * ax + dz * az) / long;
          if (u <= 0 || v <= 0 || u >= 1 || v >= 1) continue;
          const at = ((((j % n) + n) % n) * n + (((i % n) + n) % n)) * 4 + channel;
          through[at] = through[at]! * (1 - coverAt(cover, variant, u, v));
        }
    };
    stamp(layer, p.x - LEAN[0] * p.y, p.z - LEAN[1] * p.y, (seen * sizeM) / sy);
    stamp(2 + layer, p.x, p.z, 2 * SHAPE_HALF[2] * sizeM);
  });
  const map = new Uint8Array(through.length); // pętla, bo `from` z funkcją trwa tu ćwierć sekundy
  for (let i = 0; i < map.length; i++) map[i] = 255 * through[i]! + 0.5;
  return map;
}

function coverAt(cover: Uint8Array, variant: number, u: number, v: number): number {
  const x = Math.min(COVER.w - 1.001, Math.max(0, u * COVER.w - 0.5));
  const y = Math.min(COVER.h - 1.001, Math.max(0, v * COVER.h - 0.5));
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const row = (variant * COVER.h + j) * COVER.w + i;
  const top = cover[row]! * (1 - x + i) + cover[row + 1]! * (x - i);
  const bottom = cover[row + COVER.w]! * (1 - x + i) + cover[row + COVER.w + 1]! * (x - i);
  return (top * (1 - y + j) + bottom * (y - j)) / 255;
}

/** Wartość uniformu wspólna dla wszystkich materiałów: three klonuje uniformy swoich shaderów, a tu każdy ma widzieć zmianę. */
export function shared<T extends object>(value: T): T {
  return Object.assign(value, { clone: () => value });
}

/** Do wczytania krycia mapa jest pusta: same prześwity. */
const map = shared(new DataTexture(new Uint8Array(CLOUD_MAP_PX ** 2 * 4).fill(255), CLOUD_MAP_PX, CLOUD_MAP_PX));
map.minFilter = map.magFilter = LinearFilter;
map.wrapS = map.wrapT = RepeatWrapping;
map.needsUpdate = true;
/** Dryf pola od złożenia mapy (x, z) [m], siła cienia i odbić [0..1]. */
const state = shared(new Vector4(0, 0, SHADE, 0));

export const cloudShadow = {
  /** Wspólne uniformy; własny materiał z `CLOUD_SHADOW_GLSL` musi je mieć u siebie. */
  uniforms: { uCloudMap: { value: map }, uCloudState: { value: state } },
  paint(puffs: readonly CloudPuff[], cover: Uint8Array): void {
    map.image.data = paintCloudMap(puffs, cover);
    map.needsUpdate = true;
  },
  drift(driftM: Vector3): void {
    state.x = driftM.x;
    state.y = driftM.z;
  },
  /** Stanowisko z menu ma światło wypieczone na stałe, więc tam cienie są wyłączone. */
  setShade(on: boolean): void {
    state.z = on ? SHADE : 0;
  },
  setMirror(on: boolean): void {
    state.w = on ? 1 : 0;
  },
};

const f = (v: number): string => v.toFixed(4);
const vec2 = (v: readonly [number, number]): string => `vec2(${f(v[0])}, ${f(v[1])})`;
const air = atmosphere();
const colour = (sun: number, sky: number): string =>
  `vec3(${tinted(air.sun, sun).add(tinted(air.sky, sky)).toArray().map(f).join(', ')})`;

/** `cloudSun(punkt)` = ile słońca dociera do punktu świata; `cloudMirror(punkt, kierunek)` = barwa i krycie odbitych chmur. */
export const CLOUD_SHADOW_GLSL = /* glsl */ `
  uniform sampler2D uCloudMap;
  uniform vec4 uCloudState;
  const vec2 CLOUD_LAYERS = ${vec2(CLOUD_LAYERS_M)};
  const vec2 CLOUD_LEAN = ${vec2(LEAN)};
  float cloudEdge(vec2 at) { return smoothstep(${f(EDGE_M[0])}, ${f(EDGE_M[1])}, max(abs(at.x), abs(at.y))); }
  vec4 cloudMapAt(vec2 at) { return textureLod(uCloudMap, (at - uCloudState.xy) / ${f(FIELD_M)} + 0.5, 0.0); }
  float cloudSun(vec3 p) {
    if (uCloudState.z <= 0.0) return 1.0;
    vec2 at = p.xz - CLOUD_LEAN * p.y;
    vec2 cover = 1.0 - cloudMapAt(at).rg;
    cover *= clamp((CLOUD_LAYERS - p.y) / ${f(2 * HALF_LAYER_M)} + 0.5, 0.0, 1.0);
    cover *= vec2(cloudEdge(at + CLOUD_LEAN * CLOUD_LAYERS.x), cloudEdge(at + CLOUD_LEAN * CLOUD_LAYERS.y));
    return 1.0 - uCloudState.z * (1.0 - (1.0 - cover.x) * (1.0 - cover.y));
  }
  vec4 cloudMirror(vec3 from, vec3 dir) {
    float none = 1.0, light = 0.0, sum = 1e-4;
    for (int i = 0; i < 6; i++) {
      // spód, środek i wierzch każdej warstwy: płaska mapa zniknęłaby pod małym kątem
      float part = float(i % 3) - 1.0;
      float away = ((i < 3 ? CLOUD_LAYERS.x : CLOUD_LAYERS.y) + ${f(0.7 * HALF_LAYER_M)} * part - from.y) / max(dir.y, 0.03);
      if (away <= 0.0) continue;
      vec2 at = from.xz + dir.xz * away;
      vec4 open = cloudMapAt(at);
      float cover = (1.0 - (i < 3 ? open.b : open.a)) * cloudEdge(at) * exp(-away / 9000.0);
      none *= 1.0 - 0.75 * cover;
      light += cover * part;
      sum += cover;
    }
    // widać oświetlone boki tych chmur, które stoją naprzeciw słońca, a spody są w cieniu
    float lit = clamp(0.5 + 0.35 * light / sum - 0.5 * dot(dir, vec3(${SUN_DIR.toArray().map(f).join(', ')})), 0.0, 1.0);
    return vec4(mix(${colour(0.16, 0.34)}, ${colour(0.75, 0.5)}, lit), (1.0 - none) * uCloudState.w);
  }
`;

/** Cień chmur i ich odbicia we wszystkich materiałach three ze światłem. Wołać przed skompilowaniem pierwszego materiału. */
export function installCloudShadow(): void {
  ShaderChunk.lights_pars_begin += CLOUD_SHADOW_GLSL;
  const sunLight = 'getDirectionalLightInfo( directionalLight, directLight );';
  const reflected = 'radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );';
  for (const [chunk, text] of [['lights_fragment_begin', sunLight], ['lights_fragment_maps', reflected]] as const)
    if (!ShaderChunk[chunk].includes(text)) throw new Error(`three zmienił ${chunk}: cień chmur nie ma się gdzie podpiąć`);
  const world = '(cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz)';
  ShaderChunk.lights_fragment_begin = ShaderChunk.lights_fragment_begin.replace(
    sunLight,
    `${sunLight}
    directLight.color *= cloudSun(${world});`,
  );
  ShaderChunk.lights_fragment_maps = ShaderChunk.lights_fragment_maps.replace(
    reflected,
    `${reflected}
    float cloudGloss = uCloudState.w * smoothstep(0.65, 0.3, material.roughness); // matowa farba odbija całe niebo naraz
    if (cloudGloss > 0.0) {
      vec4 cloudSeen = cloudMirror(${world}, inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix));
      radiance = mix(radiance, cloudSeen.rgb, cloudSeen.a * cloudGloss);
    }`,
  );
  for (const { uniforms } of Object.values(ShaderLib)) if ('directionalLights' in uniforms) Object.assign(uniforms, cloudShadow.uniforms);
}
