import {
  BackSide,
  Color,
  DirectionalLight,
  Fog,
  Mesh,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  type Texture,
  type Vector3,
  type PerspectiveCamera,
  type WebGLRenderer,
} from 'three';
import { atmosphere, tinted } from './atmosphere';
import { CIRRUS_GLSL, cirrusTexture } from './cirrus';
import { cloudShadow, installCloudShadow } from './cloud-shadow';
import { createCloudField } from './clouds';
import { createForest } from './forest';
import type { QualityPreset } from './graphics-quality';
import {
  disposeGround,
  groundFileCount,
  type GroundTextures,
  loadGroundLook,
  loadIslandMaps,
  plainGround,
} from './ground-textures';
import { SUN_DIR } from './island-light';
import { createIslandMaterial } from './island-material';
import { IslandMesh } from './island-mesh';
import { loadRelief } from './island-relief';
import { lensWetness } from './lens-drops';
import { MAP_FILES } from './map-files';
import type { PlantLight, PlantSite } from './plant-material';
import { createPlaneShadow } from './plane-shadow';
import { createShoreMap, loadSeaRocks } from './shore-map';
import { installFog, mist, MIST_GLSL, SKY_GLSL, skyUniforms } from './sky-shader';
import { loadFoam } from './surf';
import type { Clearing } from './ground-survey';
import { installFireLight } from './fire-light';
import { installSurroundings, showInReflections, Surroundings } from './surroundings';
import { DITHER_GLSL } from './tone-mapping';
import { createUndergrowth } from './undergrowth';
import { createOceanWater, OCEAN_COLOR } from './water';
import type { DrawnMap } from './wreck-pose';

// Składa świat: wyspa (island-mesh.ts, island-material.ts), las, morze, chmury, niebo i światło słońca. Tarczę słońca
// rysuje kopuła nieba, a odblaski sun-flare.ts.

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

/**
 * Kolejność rysowania nieprzezroczystych: samoloty i drzewa (0), grunt, morze, niebo. Każde następne zajmuje pół ekranu i kosztuje
 * w pikselach, więc idzie po tym, co je zasłania.
 */
const DRAW_ORDER = { ground: 1, sea: 2, sky: 3 } as const;

/** Tarcza słońca na niebie: promień [rad], dwa razy większy od prawdziwego, i jasność (biała kartka ma `PAPER_WHITE`). */
const SUN_DISC_RAD = 0.0095;
const SUN_DISC_LIGHT = 14;

function createSkyDome(cirrus: Texture): Mesh<SphereGeometry, ShaderMaterial> {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { ...skyUniforms(), uCirrus: { value: cirrus }, uMist: { value: mist } },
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
      ${CIRRUS_GLSL}
      ${MIST_GLSL}
      varying vec3 vDir;
      void main() {
        #include <logdepthbuf_fragment>
        vec3 dir = normalize(vDir);
        vec3 c = withCirrus(skyAt(dir), dir);
        // tarcza słońca: jasna na tyle, żeby dawała poświatę (bloom.ts); odblaski w obiektywie rysuje sun-flare.ts
        c += step(0.0, dir.y) * vec3(1.0, 0.86, 0.66) * ${SUN_DISC_LIGHT.toFixed(1)} * smoothstep(${SUN_DISC_RAD.toFixed(5)}, ${(SUN_DISC_RAD * 0.7).toFixed(5)}, length(cross(dir, SKY_SUN)));
        c = mix(uMist.rgb, c, mistPass(1e5));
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

/** Części świata, które wczytują się osobno. */
export type WorldPart = 'ground' | 'forest' | 'clouds';

export interface World {
  /**
   * Wołać co klatkę po ustawieniu kamery i samolotów: niebo podąża za kamerą, las dobiera szczegóły i kafle
   * w kadrze, a mapa cienia idzie za oglądanym samolotem (`viewedPlanePos`; null = brak).
   * `effectsAt` = środek dymów i wybuchów (kolejność rysowania względem chmur).
   */
  update(camera: PerspectiveCamera, viewedPlanePos: Vector3 | null, effectsAt: Vector3 | null): void;
  /** Zmiana presetu grafiki (poczekalnia) — bez przeładowania strony. */
  setQuality(preset: QualityPreset): void;
  /** Wołane, gdy zmieni się kształt rysowanego gruntu (wczytana rzeźba, inny poziom): to, co na nim leży, trzeba ułożyć od nowa. */
  onGroundMoved: () => void;
  /** Ułamek [0..1] tego, co wczytane dla bieżącego poziomu; 1 także wtedy, gdy się nie da. Wcześniej wyspa ma barwy zastępcze. */
  readonly loaded: Readonly<Record<WorldPart, number>>;
  /** Po utracie kontekstu WebGL: tekstury gruntu i pole chmur trzeba wczytać jeszcze raz, bo nie mają kopii w pamięci. */
  reload(): void;
  /** [0..1] jak bardzo punkt świata jest spowity chmurą — do przygaszania znacznika HUD. */
  cloudCoverAt(point: Vector3): number;
  /** [0..1] ile kropel jest na obiektywie: przybywa ich w chmurze, a poza nią schną. */
  readonly wetness: number;
  /** Cień góry i drzew na gruncie, dla nakładek na grunt. */
  readonly site: PlantSite;
  /** Miejsca wypalone przez rozbite samoloty: nie rośnie tam trawa. */
  setBurns(burns: readonly Clearing[]): void;
  /** Cienie chmur; w menu wyłączone, bo stanowisko ma światło wypieczone na stałe. */
  setCloudShadows(on: boolean): void;
  /** Przelicza wszystkie fale bez czekania na zegar (pomiar kosztu w `tools/gfx-shots.mjs`). */
  recomputeWaves(): void;
  /** Rysuje następną ścianę odbić, jak w każdej klatce (pomiar kosztu). */
  redrawReflections(): void;
}

export function createWorld(scene: Scene, map: DrawnMap, preset: QualityPreset, renderer: WebGLRenderer): World {
  const files = MAP_FILES[map.name];
  installFog();
  installCloudShadow();
  installSurroundings();
  installFireLight();
  cloudShadow.setMirror(preset.waterDetail);
  scene.fog = new Fog(0); // sam włącznik: barwę i zasięg ma `installFog`

  // Światła scentralizowane tu (faza 20): kierunek słońca = SUN_DIR, wspólny z
  // glow nieba i lens flare — by świecenie i cień zgadzały się po obu stronach. Światło
  // rozproszone daje mapa otoczenia (`createSkyEnvironment`), więc bez AmbientLight.
  const sunLight = new DirectionalLight(SUN_LIGHT, Math.PI);
  sunLight.position.copy(SUN_DIR).multiplyScalar(10_000);
  scene.add(sunLight, sunLight.target); // cel w scenie, bo przesuwa się razem z mapą cienia
  const planeShadow = createPlaneShadow(sunLight, SUN_DIR, preset.shadowMapPx);

  // teren i las liczą światło we własnych shaderach z tych samych wartości
  const light: PlantLight = {
    ambient: GROUND_AMBIENT,
    sun: SUN_LIGHT,
    sunDir: SUN_DIR,
  };
  const foam = loadFoam();
  const shore = createShoreMap(map);
  let textures = plainGround(map);
  const forest = createForest(scene, map, light, preset, renderer);
  forest.useGroundLight(textures.light);
  const ground = createIslandMaterial(light, forest.shadow, textures, { foam, shore: shore.texture });
  const island = new IslandMesh(ground.material, DRAW_ORDER.ground);
  const buildIsland = (): void => {
    island.build(map);
    showInReflections(island.object);
  };
  buildIsland();
  scene.add(island.object);
  const undergrowth = createUndergrowth(scene, map, light, ground, preset, renderer);
  forest.onShadow = undergrowth.groundChanged;
  /** Każda zmiana poziomu unieważnia wczytywanie poprzedniego. */
  let request = 0;
  /** Ułamek wczytanych plików gruntu; 1 także wtedy, gdy się nie udało. */
  let texturesLoaded = 0;
  let reliefReady = false;
  const loadTextures = async (): Promise<void> => {
    const own = ++request;
    texturesLoaded = 0;
    const wanted = preset;
    const onFile = (): void => {
      if (own === request) texturesLoaded += 1 / groundFileCount(wanted);
    };
    const put = (loaded: Partial<GroundTextures>): void => {
      if (own !== request) {
        disposeGround(loaded);
        return;
      }
      const old = textures;
      textures = { ...textures, ...loaded };
      ground.use(textures);
      forest.useGroundLight(textures.light);
      undergrowth.groundChanged();
      disposeGround(Object.fromEntries(Object.keys(loaded).map((k) => [k, old[k as keyof GroundTextures]])));
    };
    try {
      put(await loadIslandMaps(renderer, files, wanted, onFile));
      if (own === request) put(await loadGroundLook(renderer, wanted, onFile));
    } catch (err) {
      console.warn('[island] tekstury gruntu niewczytane, zostają poprzednie.', err);
    }
    if (own === request) texturesLoaded = 1;
  };
  const reshape = (): void => {
    if (!map.relief || map.relief.stepM === preset.terrainStepM) return;
    map.relief = { ...map.relief, stepM: preset.terrainStepM };
    buildIsland();
    forest.settle();
    undergrowth.groundChanged(true);
    world.onGroundMoved();
  };
  ground.setRich(preset.groundTextures > 1);
  void loadTextures();
  loadRelief(files.relief).then(
    (bytes) => {
      map.relief = { bytes, stepM: 0 };
      reshape();
      reliefReady = true;
    },
    (err: unknown) => {
      console.warn('[island] rzeźba niewczytana, zostaje gładka góra.', err);
      reliefReady = true;
    },
  );

  const water = createOceanWater(shore.texture, SUN_LIGHT, renderer, foam);
  water.setDetail(preset.waterDetail);
  water.mesh.renderOrder = DRAW_ORDER.sea;
  scene.add(water.mesh);
  loadSeaRocks(files.groundList).then(shore.addRocks, (err: unknown) => {
    console.warn('[water] lista skał niewczytana, nie ma przy nich piany.', err);
  });

  const cirrus = cirrusTexture();
  const sky = createSkyDome(cirrus);
  const setCompactBuffer = (on: boolean): void => {
    sky.material.defines = on ? { COMPACT_BUFFER: '' } : {};
    sky.material.needsUpdate = true;
  };
  setCompactBuffer(!preset.hdr);
  sky.renderOrder = DRAW_ORDER.sky;
  scene.add(sky);

  const clouds = createCloudField(scene, map, {
    sun: light.sun.clone().multiplyScalar(CLOUD_SUN_GAIN),
    sky: CLOUD_SKY,
    sunDir: SUN_DIR,
  }, renderer);
  clouds.setDetail(preset.clouds);

  showInReflections(water.mesh);
  const surroundings = new Surroundings(renderer, scene, sunLight, cirrus, SKY_RADIUS_M, CAMERA_FAR_M);
  surroundings.setSize(preset.surroundingsPx);

  let lastT = performance.now();
  let elapsedS = 0;
  let wetness = 0;
  const world: World = {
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
      wetness = lensWetness(wetness, clouds.inside, dtS);
      water.update(elapsedS, cameraPosition);
      ground.setTime(elapsedS); // ten sam zegar co morze: fala przechodzi z wody na piasek
      forest.update(camera, elapsedS);
      undergrowth.update(camera);
      planeShadow.follow(viewedPlanePos);
      water.mesh.updateMatrixWorld();
      surroundings.update(viewedPlanePos, clouds.inside);
    },
    onGroundMoved: () => {},
    loaded: {
      get ground() {
        // suma ułamków może nie dać równej jedynki, więc koniec wpisuje dopiero `loadTextures`
        return texturesLoaded === 1 && reliefReady ? 1 : Math.min(0.99, texturesLoaded);
      },
      get forest() {
        return Number(forest.ready);
      },
      get clouds() {
        return Number(clouds.ready);
      },
    },
    reload: () => {
      textures = plainGround(map); // poprzednie przepadły razem z kontekstem
      ground.use(textures);
      forest.useGroundLight(textures.light);
      forest.reload();
      undergrowth.groundChanged();
      void loadTextures();
      clouds.reload();
      surroundings.reset();
    },
    setQuality: (next) => {
      const sameTextures = next.groundTextures === preset.groundTextures && next.groundBumps === preset.groundBumps;
      preset = next;
      reshape();
      ground.setRich(next.groundTextures > 1);
      if (!sameTextures) void loadTextures();
      setCompactBuffer(!next.hdr);
      water.setDetail(next.waterDetail);
      cloudShadow.setMirror(next.waterDetail);
      clouds.setDetail(next.clouds);
      forest.setQuality(next);
      undergrowth.setQuality(next);
      planeShadow.setMapSize(next.shadowMapPx);
      surroundings.setSize(next.surroundingsPx);
    },
    cloudCoverAt: (point) => clouds.coverAt(point),
    get wetness() {
      return wetness;
    },
    site: forest.site,
    setBurns: undergrowth.setBurns,
    setCloudShadows: cloudShadow.setShade,
    recomputeWaves: water.recompute,
    redrawReflections: () => {
      surroundings.redraw();
    },
  };
  return world;
}
