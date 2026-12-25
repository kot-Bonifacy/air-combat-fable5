import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DirectionalLight,
  Fog,
  LinearFilter,
  Mesh,
  PlaneGeometry,
  PMREMGenerator,
  RepeatWrapping,
  RGFormat,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector3,
  type PerspectiveCamera,
  type WebGLRenderer,
} from 'three';
import { Lensflare, LensflareElement } from 'three/examples/jsm/objects/Lensflare.js';
import type { Terrain } from '@air-combat/shared';
import { createCloudField } from './clouds';
import { createForest, type ForestLight } from './forest';
import { FOREST_SHADOW_HALF_M } from './forest-layout';
import type { QualityPreset } from './graphics-quality';
import { ISLAND_LIGHT_HALF_M, ISLAND_LIGHT_URL, SUN_DIR } from './island-light';
import { createPlaneShadow } from './plane-shadow';
import { paintShoreMap, SHORE_DEPTH_M, SHORE_MAP_HALF_M, SHORE_MAP_PX, SHORE_REACH_M } from './shore-map';
import { applyNeutralToneMapping } from './tone-mapping';

// Świat fazy 4 → Faza 20 (teren v2): JEDEN mesh wyspy (vertex colors wg wysokości
// + szum, flat shading), płaszczyzna oceanu, kopuła nieba (gradient + glow słońca)
// i mgła dystansowa. Mgła celowo maskuje brak LOD (faza-04.md) — to feature.
// Faza 20 „złota godzina lekka": ciepłe światło kierunkowe + chłodne wypełnienie,
// słońce z lens flare (three.js examples), cieplejszy horyzont/mgła.

/** Kolor horyzontu nieba (subtelnie ciepły, złota godzina lekka). */
const HORIZON_COLOR = 0xddd8c6;
/** Mgła = horyzont po tone mappingu, bo three nakłada mgłę już po nim — wtedy zlewają się w jedną linię. */
const FOG_COLOR = applyNeutralToneMapping(new Color(HORIZON_COLOR));
const ZENITH_COLOR = 0x3472b4;
const FOG_NEAR_M = 2_500;
const FOG_FAR_M = 12_500;
const OCEAN_SIZE_M = 44_000;
const OCEAN_COLOR = 0x1b4256;
const SKY_RADIUS_M = 24_000;

// --- Słońce (jedno źródło prawdy: światło kierunkowe + glow nieba + lens flare) ---
/** Dystans tarczy słońca od kamery [m] — wewnątrz kopuły nieba, przed jej tylną ścianą. */
const SUN_DISTANCE_M = 20_000;
const SUN_GLOW_COLOR = new Color(0xffe7b8);
/** Ciepłe światło kluczowe (złota godzina). */
const SUN_LIGHT_COLOR = 0xffe6c4;
/**
 * Jasność białej matowej powierzchni zwróconej do słońca. Shader terenu mnoży przez nią albedo wprost;
 * materiały three dzielą światło przez π, więc `DirectionalLight` dostaje ją pomnożoną przez π — dzięki
 * temu teren, drzewa i samoloty są oświetlone jednakowo.
 */
const SUN_BRIGHTNESS = 1.8;
/** Światło rozproszone nieba w shaderze terenu; samoloty i drzewa biorą je z mapy otoczenia. */
const AMBIENT_COLOR = 0xc4d2e4;
const AMBIENT_BRIGHTNESS = 0.7;
export const GROUND_AMBIENT = new Color(AMBIENT_COLOR).multiplyScalar(AMBIENT_BRIGHTNESS);
/** Jasność chmur w słońcu i w cieniu względem światła na ziemi: białe obłoki odbijają je wielokrotnie. */
const CLOUD_SUN_GAIN = 1.5;
const CLOUD_SKY_GAIN = 1.6;

/** Gradient nieba z poblaskiem słońca — wspólny dla kopuły, odbicia w wodzie i mapy otoczenia. */
const SKY_GLSL = /* glsl */ `
  uniform vec3 zenithColor, horizonColor, sunColor, sunDir;
  vec3 skyAt(vec3 dir) {
    float up = clamp(dir.y, 0.0, 1.0);
    vec3 c = mix(horizonColor, zenithColor, pow(up, 0.6));
    // atmosferyczny poblask wokół słońca: ostry rdzeń + wąska ciepła aureola (stonowana);
    // gaśnie przy horyzoncie, bo mgła ma jedną barwę we wszystkich kierunkach
    float s = max(dot(dir, sunDir), 0.0);
    float glow = pow(s, 260.0) * 0.6 + pow(s, 16.0) * 0.16 + pow(s, 4.0) * 0.04;
    return c + sunColor * glow * smoothstep(0.0, 0.2, up);
  }
`;

function skyUniforms(): Record<string, { value: Color | Vector3 }> {
  return {
    zenithColor: { value: new Color(ZENITH_COLOR) },
    horizonColor: { value: new Color(HORIZON_COLOR) },
    sunColor: { value: SUN_GLOW_COLOR },
    sunDir: { value: SUN_DIR },
  };
}

/** Uniformy mgły three — wartości wpisuje renderer z `scene.fog` (materiał z `fog: true`). */
function fogUniforms(): Record<string, { value: Color | number }> {
  return { fogColor: { value: new Color() }, fogNear: { value: 0 }, fogFar: { value: 0 } };
}

/**
 * Siatka terenu bez dna morza: komórka powstaje tylko wtedy, gdy choć jeden jej róg wystaje nad ten poziom [m].
 * Woda jest nieprzezroczysta, więc reszty nigdy nie widać, a karta liczyłaby jej piksele na darmo.
 */
const TERRAIN_MIN_VISIBLE_M = -1;

/** Mesh wyspy z siatki heightmapy. Bez UV — barwa z tekstur rzutowanych po osiach świata. */
function createTerrainMesh(terrain: Terrain, material: ShaderMaterial): Mesh {
  const n = terrain.gridN;
  const positions = new Float32Array(n * n * 3);
  for (let iz = 0; iz < n; iz++)
    for (let ix = 0; ix < n; ix++)
      positions.set(
        [terrain.nodeCoordM(ix), terrain.nodeHeightM(ix, iz), terrain.nodeCoordM(iz)],
        (iz * n + ix) * 3,
      );
  const visible = (i: number): boolean => positions[i * 3 + 1]! > TERRAIN_MIN_VISIBLE_M;

  const all: number[] = [];
  const shown: number[] = [];
  for (let iz = 0; iz < n - 1; iz++) {
    for (let ix = 0; ix < n - 1; ix++) {
      const a = iz * n + ix;
      const [b, c, d] = [a + 1, a + n, a + n + 1];
      all.push(a, c, b, b, c, d);
      if (visible(a) || visible(b) || visible(c) || visible(d)) shown.push(a, c, b, b, c, d);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(all);
  geometry.computeVertexNormals(); // z pełnej siatki, żeby brzeg miał poprawne normalne
  geometry.setIndex(shown);
  return new Mesh(geometry, material);
}

// --- Materiał terenu (faza 20, tekstury; doszlif 2026-06-21): triplanarne
// mieszanie 4 tekstur 2K (trawa/skała/śnieg/piasek, Polyhaven CC0) wg wysokości
// i nachylenia. Bez UV (siatka ich nie ma) — projekcja po 3 osiach świata, więc
// strome stoki się nie rozmazują. Anti-tiling 3-warstwowy (większy okres kafla +
// druga oddalona skala + proceduralny makro-szum jasności) usuwa widoczną „kratę"
// powtórzeń. Oświetlenie ambient+słońce jak dawny Lambert; tone mapping, sRGB i mgła z three. ---
const TERRAIN_TEX = [
  { url: '/textures/terrain/grass.webp', fallback: 0x5e7a3e },
  { url: '/textures/terrain/rock.webp', fallback: 0x8f8d88 }, // szary piarg (gray_rocks) — neutralny placeholder
  { url: '/textures/terrain/snow.webp', fallback: 0xeef2f4 },
  { url: '/textures/terrain/sand.webp', fallback: 0xcdbb86 },
] as const;

/** Placeholder 1×1 (kolor średni warstwy) — teren ma sensowny kolor zanim doczyta się JPG. */
function colorDataTexture(hex: number): DataTexture {
  const data = new Uint8Array([(hex >> 16) & 255, (hex >> 8) & 255, hex & 255, 255]);
  const t = new DataTexture(data, 1, 1);
  t.colorSpace = SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function createTerrainMaterial(light: ForestLight, forestShadow: Texture): ShaderMaterial {
  const loader = new TextureLoader();
  const holders = TERRAIN_TEX.map((t) => {
    const holder: { value: Texture } = { value: colorDataTexture(t.fallback) };
    loader.load(t.url, (tex) => {
      tex.wrapS = RepeatWrapping;
      tex.wrapT = RepeatWrapping;
      tex.colorSpace = SRGBColorSpace;
      tex.anisotropy = 8; // ostrość tekstury na stokach widzianych skośnie (three clampuje do maks.)
      holder.value = tex;
    });
    return holder;
  });
  // wypiek z Blendera; do wczytania wyspa stoi w równym, rozproszonym słońcu
  const baked: { value: Texture } = { value: colorDataTexture(0x808080) };
  loader.load(ISLAND_LIGHT_URL, (tex) => {
    tex.anisotropy = 4;
    baked.value = tex; // bez przestrzeni barw: to wartości światła, nie kolor
  });
  return new ShaderMaterial({
    fog: true,
    uniforms: {
      ...fogUniforms(),
      uGrass: holders[0]!,
      uRock: holders[1]!,
      uSnow: holders[2]!,
      uSand: holders[3]!,
      uForest: { value: forestShadow },
      uLight: baked,
      ambientColor: { value: light.ambient },
      sunColor: { value: light.sun },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <logdepthbuf_vertex>
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      #include <fog_pars_fragment>
      uniform sampler2D uGrass, uRock, uSnow, uSand, uForest, uLight;
      uniform vec3 ambientColor, sunColor;
      varying vec3 vWorldPos;
      varying vec3 vNormal;

      // odczyty z jawnymi pochodnymi, bo w gałęziach if automatyczne są nieokreślone; oś o zerowej wadze nie czyta
      vec3 tri(sampler2D t, vec3 p, vec3 dx, vec3 dy, vec3 bw) {
        vec3 c = vec3(0.0);
        if (bw.x > 0.0) c += textureGrad(t, p.zy, dx.zy, dy.zy).rgb * bw.x;
        if (bw.y > 0.0) c += textureGrad(t, p.xz, dx.xz, dy.xz).rgb * bw.y;
        if (bw.z > 0.0) c += textureGrad(t, p.xy, dx.xy, dy.xy).rgb * bw.z;
        return c;
      }
      // anti-tiling 1: ta sama tekstura w drugiej, mocno ODDALONEJ i przesuniętej
      // skali (okres ~2.7× większy i niewspółmierny) — regularna „krata" się rozmywa
      vec3 layer(sampler2D t, vec3 p, vec3 dx, vec3 dy, vec3 bw, float s) {
        vec3 a = tri(t, p * s, dx * s, dy * s, bw);
        #ifdef TERRAIN_DETAIL
          float s2 = s * 0.37;
          a = mix(a, tri(t, (p + vec3(41.7, 0.0, 23.3)) * s2, dx * s2, dy * s2, bw), 0.45);
        #endif
        return a;
      }
      // anti-tiling 2: tani proceduralny value-noise (bez tekstur) do wielkoskalowej,
      // NIEokresowej wariacji jasności — rozbija resztę powtarzalnego wzoru widzianego z lotu
      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        #include <logdepthbuf_fragment>
        vec3 n = normalize(vNormal);
        // odjęty próg: na łagodnym stoku zostaje sam rzut z góry (1 odczyt zamiast 3)
        vec3 bw = max(abs(n) - 0.2, 0.0);
        bw /= (bw.x + bw.y + bw.z);
        float h = vWorldPos.y;
        float flatness = clamp(n.y, 0.0, 1.0);
        vec3 dx = dFdx(vWorldPos), dy = dFdy(vWorldPos);

        // alpejsko: zielona łąka w dolnych partiach, szary piarg w środkowych/górnych
        // (próg wysokości podniesiony z 300 → 440 m, by zieleń sięgała wyżej), a do tego
        // skała na stromiznach (klify) niezależnie od wysokości
        float rockByHeight = smoothstep(440.0, 760.0, h);
        float rockBySlope = 1.0 - smoothstep(0.50, 0.74, flatness);
        float rockW = max(rockByHeight, rockBySlope);
        // śnieg: czapa szczytowa na łagodniejszych powierzchniach (na klifie zostaje skała)
        float snowW = smoothstep(720.0, 980.0, h) * smoothstep(0.45, 0.72, flatness);
        // plaża / niski ląd przy wodzie: pas piasku (lokalna plaża na −Z na ~+10 m;
        // piasek dominuje do ~15 m, gaśnie ku trawie do ~28 m)
        float sandW = smoothstep(28.0, 2.0, h);
        // każda warstwa przykrywa poprzednie → udział w sumie; zerowych nie czytamy
        snowW *= 1.0 - sandW;
        rockW *= (1.0 - sandW) * (1.0 - snowW / max(1.0 - sandW, 1e-3));
        float grassW = max(1.0 - rockW - snowW - sandW, 0.0);

        vec3 col = vec3(0.0);
        // większe okresy kafli (45–50 m zamiast 18–40) → mniej powtórzeń na zbocze
        if (grassW > 0.004) {
          vec3 grass = layer(uGrass, vWorldPos, dx, dy, bw, 1.0 / 45.0);
          // tekstura (rocky_terrain_02) jest oliwkowo-przygaszona → narzucamy ŻYWĄ zieleń, zachowując
          // detal jasności; mocny mix, bo user chce wyraźną zieleń łąki
          float gluma = dot(grass, vec3(0.299, 0.587, 0.114));
          col += mix(grass, gluma * vec3(0.56, 0.78, 0.36), 0.6) * grassW;
        }
        if (rockW > 0.004) {
          // szary alpejski piarg (gray_rocks): odsycony (kilka rdzawych okruchów) i lekko rozjaśniony
          vec3 rock = layer(uRock, vWorldPos, dx, dy, bw, 1.0 / 40.0);
          col += mix(rock, vec3(dot(rock, vec3(0.299, 0.587, 0.114))), 0.15) * 1.12 * rockW;
        }
        if (snowW > 0.004) col += layer(uSnow, vWorldPos, dx, dy, bw, 1.0 / 40.0) * snowW;
        if (sandW > 0.004) {
          // plaża z góry jest szarawa → ocieplamy ku piaskowi
          col += layer(uSand, vWorldPos, dx, dy, bw, 1.0 / 22.0) * vec3(1.12, 1.02, 0.82) * sandW;
        }

        // wielkoskalowa, NIEokresowa wariacja jasności (period ~600 m + ~220 m) —
        // łamie resztę widocznej „kraty" powtórzeń tekstury oglądanej z lotu
        float macro = vnoise(vWorldPos.xz / 600.0) * 0.6 + vnoise(vWorldPos.xz / 220.0) * 0.4;
        col *= mix(0.90, 1.10, macro); // ±10% (było ±16%) — bez ciemnych „kałuż" cienia

        // światło z Blendera: r = słońce z cieniem góry, a = widoczna część nieba
        vec4 light = texture2D(uLight, vec2(0.5) + vec2(vWorldPos.x, -vWorldPos.z) / ${(2 * ISLAND_LIGHT_HALF_M).toFixed(1)});
        // cień lasu gasi słońce, a pod koronami jest też mniej nieba
        float shade = texture2D(uForest, vWorldPos.xz / ${(2 * FOREST_SHADOW_HALF_M).toFixed(1)} + 0.5).r;
        // w cieniu góry dochodzi światło odbite od jasnych zboczy i morza
        float bounce = 1.0 + 0.35 * (1.0 - light.r);
        col *= ambientColor * light.a * bounce * (1.0 - 0.45 * shade) + sunColor * light.r * (1.0 - 0.9 * shade);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
}

function createSkyDome(): Mesh {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: skyUniforms(),
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      ${SKY_GLSL}
      varying vec3 vDir;
      void main() {
        #include <logdepthbuf_fragment>
        gl_FragColor = vec4(skyAt(normalize(vDir)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  return new Mesh(new SphereGeometry(SKY_RADIUS_M, 24, 12), material);
}

/**
 * Mapa otoczenia (odbicia i światło rozproszone samolotów, drzew, stanowisk) z tego samego nieba, które
 * widać w grze: u góry gradient ze słońcem, u dołu morze jaśniejące ku horyzontowi (albo `below`, gdy samolot stoi na
 * ziemi). Liczona raz, bez plików.
 */
export function createSkyEnvironment(renderer: WebGLRenderer, below = new Color(OCEAN_COLOR)): Texture {
  const envScene = new Scene();
  const material = new ShaderMaterial({
    side: BackSide,
    uniforms: { ...skyUniforms(), waterColor: { value: below } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${SKY_GLSL}
      uniform vec3 waterColor;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        // zamglone morze: bez domieszki horyzontu spody samolotów byłyby prawie czarne
        vec3 sea = mix(horizonColor, waterColor, 0.75 * smoothstep(0.0, 0.4, -dir.y));
        gl_FragColor = vec4(dir.y > 0.0 ? skyAt(dir) : sea, 1.0);
      }
    `,
  });
  const dome = new Mesh(new SphereGeometry(10, 32, 16), material);
  envScene.add(dome);
  const pmrem = new PMREMGenerator(renderer);
  const texture = pmrem.fromScene(envScene).texture;
  pmrem.dispose();
  dome.geometry.dispose();
  material.dispose();
  return texture;
}

/** Lens flare słońca (three.js examples, MIT) — tarcza + duchy wzdłuż osi ekran↔słońce. */
function createSunFlare(): Lensflare {
  const loader = new TextureLoader();
  const tex0 = loader.load('/textures/lensflare0.png');
  tex0.colorSpace = SRGBColorSpace;
  const tex3 = loader.load('/textures/lensflare3.png');
  tex3.colorSpace = SRGBColorSpace;
  const flare = new Lensflare();
  flare.addElement(new LensflareElement(tex0, 480, 0, new Color(0xffe9c6)));
  flare.addElement(new LensflareElement(tex3, 60, 0.6));
  flare.addElement(new LensflareElement(tex3, 70, 0.7));
  flare.addElement(new LensflareElement(tex3, 120, 0.9));
  flare.addElement(new LensflareElement(tex3, 70, 1.0));
  return flare;
}

// --- Woda v2 (faza 20): mapa normalnych (three.js examples) scrollowana w 2 warstwach,
// odbicie ANALITYCZNEGO nieba (ten sam gradient + glow co kopuła) — BEZ planar
// reflection (zakaz fazy). Fresnel + błysk słońca + mgła liniowa spójna ze sceną. ---
/** Rozmiar kafla mapy normalnych [m] — mniejszy = drobniejsze fale. */
const WATER_TILE_M = 220;
/** Siła zaburzenia normalnej (spokojne fale „złotej godziny"). */
const WATER_NORMAL_STRENGTH = 0.22;

interface Water {
  mesh: Mesh;
  /** Animacja: czas [s] do przewijania normalnej + pozycja kamery do odbicia. */
  update(elapsedS: number, cameraPos: Vector3): void;
}

/** Woda nad jasnym dnem i głębokość [m], na której dno przestaje prześwitywać. */
const SHALLOW_COLOR = 0x3f9c97;
const SHALLOW_FADE_M = 7;
const FOAM_COLOR = 0xe9efec;

function createOceanWater(terrain: Terrain): Water {
  const normalMap = new TextureLoader().load('/textures/waternormals.jpg');
  normalMap.wrapS = RepeatWrapping;
  normalMap.wrapT = RepeatWrapping;

  const shore = new DataTexture(paintShoreMap(terrain), SHORE_MAP_PX, SHORE_MAP_PX, RGFormat);
  shore.minFilter = shore.magFilter = LinearFilter;
  shore.needsUpdate = true;

  // uniformy animowane trzymane w lokalnych stałych (uniknięcie indeksowania
  // material.uniforms — strict noUncheckedIndexedAccess daje tam `| undefined`)
  const uTime = { value: 0 };
  const uCameraPos = { value: new Vector3() };

  const material = new ShaderMaterial({
    fog: true,
    // bez polygonOffset: przy odwróconej głębi odsuwałby taflę i odsłaniał dno, przesuwając linię brzegu
    uniforms: {
      ...skyUniforms(),
      ...fogUniforms(),
      uNormalMap: { value: normalMap },
      uShore: { value: shore },
      shallowColor: { value: new Color(SHALLOW_COLOR) },
      foamColor: { value: new Color(FOAM_COLOR) },
      uCameraPos,
      uTime,
      uTile: { value: WATER_TILE_M },
      uStrength: { value: WATER_NORMAL_STRENGTH },
      waterColor: { value: new Color(OCEAN_COLOR) },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      #include <fog_pars_vertex>
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <logdepthbuf_vertex>
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      #include <fog_pars_fragment>
      uniform sampler2D uNormalMap, uShore;
      uniform vec3 shallowColor, foamColor;
      uniform vec3 uCameraPos;
      uniform float uTime, uTile, uStrength;
      uniform vec3 waterColor;
      varying vec3 vWorldPos;
      ${SKY_GLSL}

      void main() {
        #include <logdepthbuf_fragment>
        vec2 baseUv = vWorldPos.xz / uTile;
        vec3 n1 = texture2D(uNormalMap, baseUv + uTime * vec2(0.018, 0.011)).rgb * 2.0 - 1.0;
        vec3 n2 = texture2D(uNormalMap, baseUv * 1.7 + uTime * vec2(-0.013, 0.020)).rgb * 2.0 - 1.0;
        vec2 tilt = (n1.xy + n2.xy) * uStrength;
        vec3 N = normalize(vec3(tilt.x, 1.0, tilt.y));
        vec3 V = normalize(uCameraPos - vWorldPos);
        vec3 R = reflect(-V, N);
        R.y = abs(R.y); // woda odbija TYLKO niebo (nigdy „pod siebie")
        vec3 reflColor = skyAt(R);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 body = waterColor;
        float foam = 0.0;
        vec2 shoreUv = vWorldPos.xz / ${(2 * SHORE_MAP_HALF_M).toFixed(1)} + 0.5;
        vec2 dx = dFdx(vWorldPos.xz), dy = dFdy(vWorldPos.xz);
        if (all(lessThan(abs(shoreUv - 0.5), vec2(0.5)))) {
          vec2 shore = textureLod(uShore, shoreUv, 0.0).rg * vec2(${SHORE_REACH_M.toFixed(1)}, ${SHORE_DEPTH_M.toFixed(1)});
          float clear = exp(-shore.y / ${SHALLOW_FADE_M.toFixed(1)});
          body = mix(waterColor, shallowColor, clear * 0.8);
          if (shore.x < 60.0) {
            // piana: stały postrzępiony pas przy piasku i fale, które nadchodzą, rosną i gasną
            float a = textureGrad(uNormalMap, vWorldPos.xz / 61.0 + uTime * 0.006, dx / 61.0, dy / 61.0).r;
            float b = textureGrad(uNormalMap, vWorldPos.zx / 23.0 - uTime * 0.011, dx.yx / 23.0, dy.yx / 23.0).g;
            float rag = a + b - 1.0;
            float d = shore.x + rag * 7.0;
            // z daleka pas się rozmywa i blednie, zamiast migotać albo robić się grubym konturem
            float soft = 1.5 + sqrt(length(dx) * length(dy));
            foam = 1.0 - smoothstep(3.5 - soft, 3.5 + soft, d);
            float phase = fract(uTime * 0.075 + a * 0.6);
            float crest = abs(d - 30.0 * (1.0 - phase));
            float wave = (1.0 - smoothstep(1.2, 1.2 + 1.5 * soft, crest)) * smoothstep(0.0, 0.5, phase);
            foam = max(foam, wave * (0.55 + 1.6 * rag)) * smoothstep(60.0, 40.0, shore.x);
            foam = clamp(foam, 0.0, 1.0) * 0.85 * min(1.0, 4.5 / soft);
          }
        }
        vec3 col = mix(body, reflColor, fres);
        // cieniowanie grzbietów fal: modulacja SAMEGO koloru wody składnikiem
        // dyfuzyjnym wg normalnej i słońca. Widoczne TAKŻE przy patrzeniu pionowo
        // z góry, gdzie Fresnel gaśnie (~0.02) i odbicie nie niesie już ruchu fal —
        // bez tego tafla z lotu wygląda statycznie (animacja jest, ale nie ma jak się ujawnić).
        float ridge = dot(N, sunDir) * 0.5 + 0.5;
        col = mix(col, col * (0.85 + 0.3 * ridge), 0.6);
        col += sunColor * pow(max(dot(R, sunDir), 0.0), 120.0) * 1.2; // błysk słońca
        col = mix(col, foamColor, foam);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });

  const mesh = new Mesh(new PlaneGeometry(OCEAN_SIZE_M, OCEAN_SIZE_M), material);
  mesh.rotation.x = -Math.PI / 2;
  return {
    mesh,
    update: (elapsedS, cameraPos) => {
      uTime.value = elapsedS;
      uCameraPos.value.copy(cameraPos);
    },
  };
}

export interface World {
  /**
   * Wołać co klatkę po ustawieniu kamery i samolotów: niebo podąża za kamerą, las dobiera szczegóły i kafle
   * w kadrze, a mapa cienia idzie za oglądanym samolotem (`viewedPlanePos`; null = brak).
   * `effectsAt` = środek dymów i wybuchów (kolejność rysowania względem chmur).
   */
  update(camera: PerspectiveCamera, viewedPlanePos: Vector3 | null, effectsAt: Vector3 | null): void;
  /** Zmiana presetu grafiki (poczekalnia) — bez przeładowania strony. */
  setQuality(preset: QualityPreset): void;
  /** [0..1] jak bardzo punkt świata jest spowity chmurą — do przygaszania znacznika HUD. */
  cloudCoverAt(point: Vector3): number;
}

export function createWorld(scene: Scene, terrain: Terrain, preset: QualityPreset): World {
  scene.fog = new Fog(FOG_COLOR, FOG_NEAR_M, FOG_FAR_M);
  scene.background = FOG_COLOR;

  // Światła scentralizowane tu (faza 20): kierunek słońca = SUN_DIR, wspólny z
  // glow nieba i lens flare — by świecenie i cień zgadzały się po obu stronach. Światło
  // rozproszone daje mapa otoczenia (`createSkyEnvironment`), więc bez AmbientLight.
  const sunLight = new DirectionalLight(SUN_LIGHT_COLOR, SUN_BRIGHTNESS * Math.PI);
  sunLight.position.copy(SUN_DIR).multiplyScalar(10_000);
  scene.add(sunLight, sunLight.target); // cel w scenie, bo przesuwa się razem z mapą cienia
  const planeShadow = createPlaneShadow(sunLight, SUN_DIR, preset.shadowMapPx);

  // teren i las liczą światło we własnych shaderach z tych samych wartości
  const light: ForestLight = {
    ambient: GROUND_AMBIENT,
    sun: new Color(SUN_LIGHT_COLOR).multiplyScalar(SUN_BRIGHTNESS),
    sunDir: SUN_DIR,
  };
  const forest = createForest(scene, terrain, light, preset.treeCount);
  const terrainMaterial = createTerrainMaterial(light, forest.shadow);
  const setTerrainDetail = (on: boolean): void => {
    terrainMaterial.defines = on ? { TERRAIN_DETAIL: '' } : {};
    terrainMaterial.needsUpdate = true;
  };
  setTerrainDetail(preset.terrainDetail);
  scene.add(createTerrainMesh(terrain, terrainMaterial));

  const water = createOceanWater(terrain);
  scene.add(water.mesh);

  const sky = createSkyDome();
  scene.add(sky);

  const sunFlare = createSunFlare();
  scene.add(sunFlare);

  const clouds = createCloudField(scene, terrain, {
    sun: light.sun.clone().multiplyScalar(CLOUD_SUN_GAIN),
    sky: light.ambient.clone().multiplyScalar(CLOUD_SKY_GAIN),
    sunDir: SUN_DIR,
  });

  let lastT = performance.now();
  let elapsedS = 0;
  return {
    update: (camera, viewedPlanePos, effectsAt) => {
      const cameraPosition = camera.position;
      const now = performance.now();
      // cap dt: po uśpieniu karty / przełączeniu zakładki delta byłaby ogromna
      const dtS = Math.min(0.1, (now - lastT) / 1000);
      lastT = now;
      elapsedS += dtS;
      // niebo i słońce „w nieskończoności" — podążają za kamerą, gracz nie dolatuje do krawędzi
      sky.position.copy(cameraPosition);
      sunFlare.position.copy(cameraPosition).addScaledVector(SUN_DIR, SUN_DISTANCE_M);
      clouds.update(dtS, camera, effectsAt);
      water.update(elapsedS, cameraPosition);
      forest.update(camera, elapsedS);
      planeShadow.follow(viewedPlanePos);
    },
    setQuality: (next) => {
      setTerrainDetail(next.terrainDetail);
      forest.setTreeCount(next.treeCount);
      planeShadow.setMapSize(next.shadowMapPx);
    },
    cloudCoverAt: (point) => clouds.coverAt(point),
  };
}
