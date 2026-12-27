import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DirectionalLight,
  Fog,
  Mesh,
  PMREMGenerator,
  RepeatWrapping,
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
import type { Terrain } from '@air-combat/shared';
import { atmosphere, tinted } from './atmosphere';
import { createCloudField } from './clouds';
import { createForest, type ForestLight } from './forest';
import { FOREST_SHADOW_HALF_M } from './forest-layout';
import type { QualityPreset } from './graphics-quality';
import { ISLAND_LIGHT_HALF_M, ISLAND_LIGHT_URL, SUN_DIR } from './island-light';
import { createPlaneShadow } from './plane-shadow';
import { fogUniforms, installFog, SKY_GLSL, skyUniforms } from './sky-shader';
import { DITHER_GLSL } from './tone-mapping';
import { createOceanWater, OCEAN_COLOR } from './water';

// Świat fazy 4 → Faza 20 (teren v2): JEDEN mesh wyspy (vertex colors wg wysokości
// + szum, flat shading), płaszczyzna oceanu, kopuła nieba (gradient + glow słońca)
// i mgła dystansowa. Mgła celowo maskuje brak LOD (faza-04.md) — to feature.
// Faza 20 „złota godzina lekka": ciepłe światło kierunkowe + chłodne wypełnienie,
// cieplejszy horyzont/mgła. Tarczę słońca i odblaski rysuje sun-flare.ts.

/** Zasłania kraniec tafli (`MESH_FAR_M` w water.ts), a sama mieści się przed `CAMERA_FAR_M`. */
const SKY_RADIUS_M = 55_000;
export const CAMERA_FAR_M = 66_000;

/**
 * Światło słońca i nieba: barwy z `atmosphere.ts`, siła dobrana do tekstur i wypieków. Jasność białej matowej powierzchni
 * zwróconej do słońca: shader terenu mnoży przez nią albedo wprost, a materiały three dzielą światło przez π, więc
 * `DirectionalLight` dostaje je pomnożone przez π. Dzięki temu teren, drzewa i samoloty są oświetlone jednakowo.
 */
const SUN_BRIGHTNESS = 1.47;
/** Światło rozproszone nieba w shaderze terenu; samoloty i drzewa biorą je z mapy otoczenia. */
const AMBIENT_BRIGHTNESS = 0.44;
/** Światło białej matowej kartki w pełnym słońcu; dopiero to, co jaśniejsze, ma poświatę (bloom.ts). */
export const PAPER_WHITE = SUN_BRIGHTNESS + AMBIENT_BRIGHTNESS;
/** Reszta światła rozproszonego to słońce odbite od chmur, morza i zboczy; samo niebo dawałoby granatowe cienie. */
const AMBIENT_SKY_SHARE = 0.4;
const air = atmosphere();
const SUN_LIGHT = tinted(air.sun, SUN_BRIGHTNESS);
export const GROUND_AMBIENT = tinted(air.sky, AMBIENT_BRIGHTNESS * AMBIENT_SKY_SHARE).add(
  tinted(air.sun, AMBIENT_BRIGHTNESS * (1 - AMBIENT_SKY_SHARE)),
);
/** Ten sam udział światła odbitego od chmur w mapie otoczenia samolotów. */
const CLOUD_GLOW = tinted(air.sun, 0.14);
/** Jasność chmur w słońcu i w cieniu względem światła na ziemi: białe obłoki odbijają je wielokrotnie. */
const CLOUD_SUN_GAIN = 1.7;
/** Cień chmury jest niebieskawy: oświetla go samo niebo i sąsiednie obłoki. */
const CLOUD_SKY = tinted(air.sky, 0.4).add(tinted(air.sun, 0.4));

/** Tarcza słońca na niebie: promień [rad], dwa razy większy od prawdziwego, i jasność (biała kartka ma `PAPER_WHITE`). */
const SUN_DISC_RAD = 0.0095;
const SUN_DISC_LIGHT = 14;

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
// powtórzeń. Oświetlenie ambient+słońce jak dawny Lambert. ---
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
        #include <fog_fragment>
      }
    `,
  });
}

function createSkyDome(): Mesh<SphereGeometry, ShaderMaterial> {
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
      ${DITHER_GLSL}
      varying vec3 vDir;
      void main() {
        #include <logdepthbuf_fragment>
        vec3 dir = normalize(vDir);
        vec3 c = skyAt(dir);
        // tarcza słońca: jasna na tyle, żeby dawała poświatę (bloom.ts); odblaski w obiektywie rysuje sun-flare.ts
        c += step(0.0, dir.y) * vec3(1.0, 0.86, 0.66) * ${SUN_DISC_LIGHT.toFixed(1)} * smoothstep(${SUN_DISC_RAD.toFixed(5)}, ${(SUN_DISC_RAD * 0.7).toFixed(5)}, length(cross(dir, SKY_SUN)));
        #ifdef COMPACT_BUFFER
          // bufor 11/11/10 bitów ucina końcówkę liczby: losowa część kroku przed ucięciem daje średnio dobrą barwę
          c += dither() * exp2(floor(log2(c))) * vec3(0.015625, 0.015625, 0.03125);
        #endif
        gl_FragColor = vec4(c, 1.0);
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
    uniforms: { ...skyUniforms(), waterColor: { value: below }, cloudGlow: { value: CLOUD_GLOW } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${SKY_GLSL}
      uniform vec3 waterColor, cloudGlow;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        // zamglone morze: bez domieszki horyzontu spody samolotów byłyby prawie czarne
        vec3 light = mix(skyAt(dir) + cloudGlow, waterColor, 0.75 * smoothstep(0.0, 0.4, -dir.y));
        gl_FragColor = vec4(light, 1.0);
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
  /** Przelicza wszystkie fale bez czekania na zegar (pomiar kosztu w `tools/gfx-shots.mjs`). */
  recomputeWaves(): void;
}

export function createWorld(scene: Scene, terrain: Terrain, preset: QualityPreset, renderer: WebGLRenderer): World {
  installFog();
  scene.fog = new Fog(0); // sam włącznik: barwę i zasięg ma `installFog`

  // Światła scentralizowane tu (faza 20): kierunek słońca = SUN_DIR, wspólny z
  // glow nieba i lens flare — by świecenie i cień zgadzały się po obu stronach. Światło
  // rozproszone daje mapa otoczenia (`createSkyEnvironment`), więc bez AmbientLight.
  const sunLight = new DirectionalLight(SUN_LIGHT, Math.PI);
  sunLight.position.copy(SUN_DIR).multiplyScalar(10_000);
  scene.add(sunLight, sunLight.target); // cel w scenie, bo przesuwa się razem z mapą cienia
  const planeShadow = createPlaneShadow(sunLight, SUN_DIR, preset.shadowMapPx);

  // teren i las liczą światło we własnych shaderach z tych samych wartości
  const light: ForestLight = {
    ambient: GROUND_AMBIENT,
    sun: SUN_LIGHT,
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

  const water = createOceanWater(terrain, SUN_LIGHT, renderer);
  water.setDetail(preset.waterDetail);
  scene.add(water.mesh);

  const sky = createSkyDome();
  const setCompactBuffer = (on: boolean): void => {
    sky.material.defines = on ? { COMPACT_BUFFER: '' } : {};
    sky.material.needsUpdate = true;
  };
  setCompactBuffer(!preset.hdr);
  scene.add(sky);

  const clouds = createCloudField(scene, terrain, {
    sun: light.sun.clone().multiplyScalar(CLOUD_SUN_GAIN),
    sky: CLOUD_SKY,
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
      // niebo „w nieskończoności" — podąża za kamerą, gracz nie dolatuje do krawędzi
      sky.position.copy(cameraPosition);
      clouds.update(dtS, camera, effectsAt);
      water.update(elapsedS, cameraPosition);
      forest.update(camera, elapsedS);
      planeShadow.follow(viewedPlanePos);
    },
    setQuality: (next) => {
      setTerrainDetail(next.terrainDetail);
      setCompactBuffer(!next.hdr);
      water.setDetail(next.waterDetail);
      forest.setTreeCount(next.treeCount);
      planeShadow.setMapSize(next.shadowMapPx);
    },
    cloudCoverAt: (point) => clouds.coverAt(point),
    recomputeWaves: water.recompute,
  };
}
