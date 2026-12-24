import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DataTexture,
  DirectionalLight,
  Fog,
  Mesh,
  PlaneGeometry,
  PMREMGenerator,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector3,
  type PerspectiveCamera,
  type WebGLRenderer,
} from 'three';
import { Lensflare, LensflareElement } from 'three/examples/jsm/objects/Lensflare.js';
import type { Terrain } from '@air-combat/shared';
import { createForest, type ForestLight } from './forest';
import { FOREST_SHADOW_HALF_M } from './forest-layout';
import type { QualityPreset } from './graphics-quality';
import { createPlaneShadow } from './plane-shadow';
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
/** Kierunek DO słońca (znormalizowany). Niskie popołudniowe słońce ~23° nad horyzontem. */
const SUN_DIR = new Vector3(0.45, 0.42, 0.79).normalize();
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
  return new ShaderMaterial({
    fog: true,
    uniforms: {
      ...fogUniforms(),
      uGrass: holders[0]!,
      uRock: holders[1]!,
      uSnow: holders[2]!,
      uSand: holders[3]!,
      uForest: { value: forestShadow },
      ambientColor: { value: light.ambient },
      sunColor: { value: light.sun },
      sunDir: { value: light.sunDir },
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
      uniform sampler2D uGrass, uRock, uSnow, uSand, uForest;
      uniform vec3 ambientColor, sunColor, sunDir;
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

        float diff = max(dot(n, sunDir), 0.0);
        // cień lasu gasi słońce, a pod koronami jest też mniej nieba
        float shade = texture2D(uForest, vWorldPos.xz / ${(2 * FOREST_SHADOW_HALF_M).toFixed(1)} + 0.5).r;
        col *= ambientColor * (1.0 - 0.45 * shade) + sunColor * diff * (1.0 - 0.9 * shade);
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
 * widać w grze: u góry gradient ze słońcem, u dołu morze jaśniejące ku horyzontowi. Liczona raz, bez plików.
 */
export function createSkyEnvironment(renderer: WebGLRenderer): Texture {
  const envScene = new Scene();
  const material = new ShaderMaterial({
    side: BackSide,
    uniforms: { ...skyUniforms(), waterColor: { value: new Color(OCEAN_COLOR) } },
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

function createOceanWater(): Water {
  const normalMap = new TextureLoader().load('/textures/waternormals.jpg');
  normalMap.wrapS = RepeatWrapping;
  normalMap.wrapT = RepeatWrapping;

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
      uniform sampler2D uNormalMap;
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
        vec3 col = mix(waterColor, reflColor, fres);
        // cieniowanie grzbietów fal: modulacja SAMEGO koloru wody składnikiem
        // dyfuzyjnym wg normalnej i słońca. Widoczne TAKŻE przy patrzeniu pionowo
        // z góry, gdzie Fresnel gaśnie (~0.02) i odbicie nie niesie już ruchu fal —
        // bez tego tafla z lotu wygląda statycznie (animacja jest, ale nie ma jak się ujawnić).
        float ridge = dot(N, sunDir) * 0.5 + 0.5;
        col = mix(col, col * (0.85 + 0.3 * ridge), 0.6);
        col += sunColor * pow(max(dot(R, sunDir), 0.0), 120.0) * 1.2; // błysk słońca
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

// --- Chmury billboardowe (faza 20): 2 warstwy wysokości, powolny dryf wiatru.
// Taktyczne: schowanie się w chmurze utrudnia namiar (znacznik HUD przygasa) —
// `cloudCoverAt` mówi, jak głęboko punkt tkwi w chmurze. Czysto kosmetyczne i
// lokalne (klient): w MP chmury NIE są synchronizowane (nie wpływają na serwer). ---
const CLOUD_CLUSTERS = 26;
const PUFFS_PER_CLUSTER = 5; // 130 sprite'ów (zakres fazy 50–150)
/** Pole chmur ±N m wokół środka mapy (kwadrat — proste zawijanie przy dryfie). */
const CLOUD_FIELD_HALF_M = 11_000;
const CLOUD_LOW_ALT_M = 720; // tuż nad pułapem spawnu (800 m) — w gąszczu walki
const CLOUD_HIGH_ALT_M = 1_500;
const CLOUD_TINT = new Color(0xfff6e8).multiplyScalar(1.3); // ciepła biel, jaśniejsza od nieba u horyzontu
const CLOUD_WIND = new Vector3(11, 0, 6); // ~12 m/s
const CLOUD_PUFF_OPACITY = 0.82;

interface Puff {
  sprite: Sprite;
  /** Promień rdzenia do testu „w chmurze" [m] — mniejszy niż sprite (miękkie brzegi). */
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

/** Miękki puff chmury rysowany w canvasie — kilka nałożonych radialnych kłębów. */
function makeCloudTexture(): CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('brak kontekstu 2d do tekstury chmury');
  const rng = mulberry32(0xc10d);
  const blobs = 7;
  for (let i = 0; i < blobs; i++) {
    const r = size * (0.16 + rng() * 0.16);
    const cx = size * (0.3 + rng() * 0.4);
    const cy = size * (0.38 + rng() * 0.3);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

interface CloudField {
  update(dtS: number): void;
  /** [0..1] jak głęboko punkt świata tkwi w chmurze (0 = czysto, 1 = gęsty rdzeń). */
  coverAt(point: Vector3): number;
}

function createCloudField(scene: Scene): CloudField {
  const tex = makeCloudTexture();
  const rng = mulberry32(0x5eed);
  const puffs: Puff[] = [];
  for (let c = 0; c < CLOUD_CLUSTERS; c++) {
    const cx = (rng() * 2 - 1) * CLOUD_FIELD_HALF_M;
    const cz = (rng() * 2 - 1) * CLOUD_FIELD_HALF_M;
    const baseAlt = rng() < 0.5 ? CLOUD_LOW_ALT_M : CLOUD_HIGH_ALT_M;
    for (let p = 0; p < PUFFS_PER_CLUSTER; p++) {
      const sizeM = 900 + rng() * 700; // 900–1600 m
      const mat = new SpriteMaterial({
        map: tex,
        transparent: true,
        depthWrite: false, // przezroczystość: nie zapisuj głębi (pułapka sortowania z faza-20.md)
        opacity: CLOUD_PUFF_OPACITY,
        color: CLOUD_TINT,
        fog: true,
      });
      const sprite = new Sprite(mat);
      sprite.scale.set(sizeM, sizeM * 0.62, 1); // spłaszczone — chmury szersze niż wyższe
      sprite.position.set(
        cx + (rng() * 2 - 1) * sizeM * 0.6,
        baseAlt + (rng() * 2 - 1) * 120,
        cz + (rng() * 2 - 1) * sizeM * 0.6,
      );
      scene.add(sprite);
      puffs.push({ sprite, coverRadiusM: sizeM * 0.32 });
    }
  }

  return {
    update: (dtS) => {
      const dx = CLOUD_WIND.x * dtS;
      const dz = CLOUD_WIND.z * dtS;
      for (const { sprite } of puffs) {
        // zawijanie pojedynczych puffów (nie całego pola) — przeskok daleko, ukryty we mgle
        let x = sprite.position.x + dx;
        let z = sprite.position.z + dz;
        if (x > CLOUD_FIELD_HALF_M) x -= 2 * CLOUD_FIELD_HALF_M;
        if (z > CLOUD_FIELD_HALF_M) z -= 2 * CLOUD_FIELD_HALF_M;
        sprite.position.x = x;
        sprite.position.z = z;
      }
    },
    coverAt: (point) => {
      let cover = 0;
      for (const { sprite, coverRadiusM } of puffs) {
        const dx = point.x - sprite.position.x;
        const dy = point.y - sprite.position.y;
        const dz = point.z - sprite.position.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= coverRadiusM * coverRadiusM) continue;
        const t = 1 - Math.sqrt(d2) / coverRadiusM;
        if (t > cover) cover = t;
        if (cover >= 0.999) break;
      }
      return cover;
    },
  };
}

export interface World {
  /**
   * Wołać co klatkę po ustawieniu kamery i samolotów: niebo podąża za kamerą, las dobiera szczegóły i kafle
   * w kadrze, a mapa cienia idzie za oglądanym samolotem (`viewedPlanePos`; null = brak).
   */
  update(camera: PerspectiveCamera, viewedPlanePos: Vector3 | null): void;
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
    ambient: new Color(AMBIENT_COLOR).multiplyScalar(AMBIENT_BRIGHTNESS),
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

  const water = createOceanWater();
  scene.add(water.mesh);

  const sky = createSkyDome();
  scene.add(sky);

  const sunFlare = createSunFlare();
  scene.add(sunFlare);

  const clouds = createCloudField(scene);

  let lastT = performance.now();
  let elapsedS = 0;
  return {
    update: (camera, viewedPlanePos) => {
      const cameraPosition = camera.position;
      const now = performance.now();
      // cap dt: po uśpieniu karty / przełączeniu zakładki delta byłaby ogromna
      const dtS = Math.min(0.1, (now - lastT) / 1000);
      lastT = now;
      elapsedS += dtS;
      // niebo i słońce „w nieskończoności" — podążają za kamerą, gracz nie dolatuje do krawędzi
      sky.position.copy(cameraPosition);
      sunFlare.position.copy(cameraPosition).addScaledVector(SUN_DIR, SUN_DISTANCE_M);
      clouds.update(dtS);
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
