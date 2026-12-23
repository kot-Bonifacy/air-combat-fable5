import {
  BoxGeometry,
  ConeGeometry,
  Group,
  type Material,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { DEFAULT_PLANE_TYPE, type PlaneType } from '@air-combat/shared';
import { buildLodPlane, NO_CHAR_KEY, prepareLodScene, type PropAnimator } from './plane-lod';

// Rejestr modeli 3D per typ samolotu. Wszystkie pochodzą z pipeline'u Blendera (docs/grafika-v2-blender.md, G2a–c):
// gotowe osie, skala, nazwy węzłów i LOD-y, więc loader niczego nie koryguje ani nie zgaduje.
// Błąd wczytania KAŻDEGO typu → bryła zastępcza (gra leci dalej).
interface ModelSpec {
  /** Ścieżka serwowana przez Vite z `assets/` (publicDir → ../../assets). */
  url: string;
  /**
   * Wyloty luf MODELU w body frame [m] (kolejność jak w JSON samolotu) — stąd wychodzą błysk i smugacze.
   * Fizyka strzela z punktów w JSON; te są tylko dla oka. W pliku to węzły `muzzle_*` (pilnuje test).
   */
  visualMuzzlesM: readonly (readonly [number, number, number])[];
}

const MODEL_SPECS: Record<PlaneType, ModelSpec> = {
  // Spitfire Mk IIa (bryła i tekstury: barking_dogo) — buduje go tools/blender/spitfire.py z assets-src/spitfire.
  spitfire: {
    url: '/models/spitfire/spitfire-v2.glb',
    visualMuzzlesM: [
      [2.15, -0.34, 2.636],
      [2.77, -0.27, 2.614],
      [3.06, -0.23, 2.598],
      [3.97, -0.14, 2.504],
      [-2.15, -0.34, 2.636],
      [-2.77, -0.27, 2.614],
      [-3.06, -0.23, 2.598],
      [-3.97, -0.14, 2.504],
    ],
  },
  // Bf 109 E-3 (bryła: Jankenstein) — buduje go tools/blender/bf109.py z assets-src/bf109.
  bf109: {
    url: '/models/bf109/bf109-v2.glb',
    visualMuzzlesM: [
      [0.205, 0.638, 2.85],
      [-0.205, 0.638, 2.85],
      [2.0, -0.027, 2.622],
      [-2.0, -0.027, 2.622],
    ],
  },
  // A6M2 Zero (bryła: Savinien B.) — buduje go tools/blender/zero.py z assets-src/zero.
  zero: {
    url: '/models/zero/zero-v2.glb',
    visualMuzzlesM: [
      [0.2, 0.33, 4.02],
      [-0.2, 0.33, 4.02],
      [2.401, -0.505, 2.879],
      [-2.401, -0.505, 2.879],
    ],
  },
};

// Obroty śmigła [obr./s] — czysto wizualne. Trzymane wysoko (wrażenie mocy);
// aliasing (wagon-wheel) maskujemy wygaszaniem łopat do półprzezroczystej tarczy.
const PROP_IDLE_REV_S = 6;
const PROP_FULL_REV_S = 30;
// Zakres RPM, na którym łopaty przechodzą z pełnych w rozmytą tarczę.
const PROP_BLUR_START_REV_S = 12;
const PROP_BLUR_FULL_REV_S = 24;
/**
 * Stała czasowa dochodzenia obrotów śmigła do wartości docelowej [s] — bezwładność
 * wirnika. Po zestrzeleniu (silnik martwy → cel 0) śmigło wytraca obroty i wreszcie
 * staje, zamiast zniknąć skokowo; łopaty „wyostrzają się" z tarczy w miarę zwalniania.
 */
const PROP_SPIN_TAU_S = 1.1;

const TAU = Math.PI * 2;

/** Model 3D samolotu: kontener do scenografii + hak do animacji co klatkę. */
export interface PlaneModel {
  /** Obiekt do dodania na scenę; fizyka ustawia jego position/quaternion. */
  object: Group;
  /**
   * Spełnia się, gdy asynchroniczne wczytanie modelu glTF dobiegło końca —
   * zarówno po sukcesie, jak i po błędzie (zostaje wtedy bryła zastępcza).
   * Ekran ładowania czeka na to, by menu pokazało się z gotowym modelem.
   */
  ready: Promise<void>;
  /**
   * Wołać co klatkę: kręci śmigłem proporcjonalnie do gazu (0..1).
   * `engineRunning=false` (zestrzelony wrak) → śmigło wytraca obroty.
   */
  update(dtS: number, throttle01: number, engineRunning?: boolean): void;
}

/**
 * Bryła zastępcza samolotu z prymitywów (faza 2) — stożek kadłuba + skrzydła
 * + usterzenie. Zbudowana w body frame: +Z nos, +Y góra, +X lewe skrzydło.
 * Wymiary tylko wizualne (≈ sylwetka myśliwca), bez znaczenia dla fizyki.
 * Używana też jako fallback, gdy modelu 3D nie udało się wczytać.
 */
function buildPlaceholder(): Group {
  const group = new Group();
  const fuselageMat = new MeshStandardMaterial({ color: 0x5a7d4a });
  const wingMat = new MeshStandardMaterial({ color: 0x6e8e5e });

  const fuselage = new Mesh(new ConeGeometry(0.55, 7, 12), fuselageMat);
  fuselage.geometry.rotateX(Math.PI / 2); // stożek domyślnie celuje w +Y → nos w +Z
  group.add(fuselage);

  const wings = new Mesh(new BoxGeometry(11, 0.16, 1.9), wingMat);
  wings.position.set(0, -0.1, 0.4);
  group.add(wings);

  const tailplane = new Mesh(new BoxGeometry(4, 0.12, 1.1), wingMat);
  tailplane.position.set(0, 0, -3);
  group.add(tailplane);

  const fin = new Mesh(new BoxGeometry(0.12, 1.3, 1.1), wingMat);
  fin.position.set(0, 0.65, -3);
  group.add(fin);

  return group;
}

function disposePlaceholder(group: Group): void {
  group.traverse((obj) => {
    if (obj instanceof Mesh) {
      obj.geometry.dispose();
      const mat = obj.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat.dispose();
    }
  });
}

interface ModelRefs {
  prop: PropAnimator | null;
}

/**
 * Wspólny dekoder Draco dla wszystkich typów (tworzony leniwie, raz) — bez niego `GLTFLoader` rzuca „No
 * DRACOLoader instance provided" i model spada do bryły zastępczej.
 * Pliki dekodera serwujemy z `/draco/` (publicDir → `assets/draco/`, skopiowane z three) — bez zależności od
 * zewnętrznego CDN. Po bumpie `three` odśwież te pliki (patrz `assets/draco/README.md`).
 */
let sharedDracoLoader: DRACOLoader | null = null;
function makeGltfLoader(): GLTFLoader {
  if (!sharedDracoLoader) {
    sharedDracoLoader = new DRACOLoader();
    sharedDracoLoader.setDecoderPath('/draco/');
  }
  const loader = new GLTFLoader();
  loader.setDRACOLoader(sharedDracoLoader);
  return loader;
}

/** Wczytane sceny modeli, po adresie: 8 samolotów jednego typu dzieli geometrię i tekstury. */
const lodScenes = new Map<string, Promise<Object3D | null>>();

function loadLodScene(url: string): Promise<Object3D | null> {
  let p = lodScenes.get(url);
  if (!p) {
    p = makeGltfLoader()
      .loadAsync(url)
      .then((gltf) => {
        prepareLodScene(gltf.scene);
        return gltf.scene;
      })
      .catch((err: unknown) => {
        console.warn(
          `[plane-mesh] Nie udało się wczytać modelu (${url}) — używam bryły zastępczej.`,
          err,
        );
        lodScenes.delete(url); // następny samolot spróbuje ponownie
        return null;
      });
    lodScenes.set(url, p);
  }
  return p;
}

/**
 * Wczytuje model danego typu i podmienia placeholder w `group`. Błąd wczytania NIE wywraca gry — zostaje
 * bryła zastępcza, a `refs` pozostaje pusty.
 */
async function loadPlaneModel(
  group: Group,
  placeholder: Group,
  refs: ModelRefs,
  spec: ModelSpec,
): Promise<void> {
  const scene = await loadLodScene(spec.url);
  if (!scene) return;
  const plane = buildLodPlane(scene);
  group.add(plane.root);
  group.remove(placeholder);
  disposePlaceholder(placeholder);
  refs.prop = plane.prop;
}

/** Wyloty luf modelu dla oka (błysk, smugacze), w kolejności luf z JSON samolotu. */
export function visualMuzzles(type: PlaneType): readonly (readonly [number, number, number])[] {
  return MODEL_SPECS[type].visualMuzzlesM;
}

/**
 * Zwraca natychmiast model z bryłą zastępczą i startuje asynchroniczne wczytanie modelu 3D
 * danego typu (podmieni placeholder po udanym pobraniu).
 */
export function createPlaneMesh(type: PlaneType): PlaneModel {
  const spec = MODEL_SPECS[type] ?? MODEL_SPECS[DEFAULT_PLANE_TYPE];
  const group = new Group();
  const placeholder = buildPlaceholder();
  group.add(placeholder);

  const refs: ModelRefs = { prop: null };
  // loadPlaneModel nigdy nie rzuca (błąd → bryła zastępcza), więc `ready` domyka się
  // też przy nieudanym pobraniu — ekran ładowania nie zawiśnie.
  const ready = loadPlaneModel(group, placeholder, refs, spec);

  // Bieżące obroty śmigła [obr./s] — dochodzą do celu z bezwładnością (PROP_SPIN_TAU_S),
  // żeby zestrzelony silnik wytracał obroty płynnie, a nie zatrzymywał się skokowo.
  let currentRevPerS = PROP_IDLE_REV_S;

  return {
    object: group,
    ready,
    update(dtS, throttle01, engineRunning = true) {
      if (!refs.prop) return;
      const targetRevPerS = engineRunning
        ? PROP_IDLE_REV_S + throttle01 * (PROP_FULL_REV_S - PROP_IDLE_REV_S)
        : 0;
      // wygładzanie wykładnicze (niezależne od dt) — rdzeń wirnika dobiega do celu
      const k = 1 - Math.exp(-dtS / PROP_SPIN_TAU_S);
      currentRevPerS += (targetRevPerS - currentRevPerS) * k;
      const blur = clamp01(
        (currentRevPerS - PROP_BLUR_START_REV_S) / (PROP_BLUR_FULL_REV_S - PROP_BLUR_START_REV_S),
      );
      refs.prop.update(currentRevPerS * TAU * dtS, blur, dtS);
    },
  };
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

// --- zwęglenie wraku (uderzenie w ląd) ---
// Po rozbiciu o wyspę samolot ZOSTAJE na ziemi jako spalony, lekko dymiący wrak (parytet SP↔MP).
// Zwęglenie = podmiana KAŻDEGO materiału mesha na jeden wspólny, ciemny matowy materiał; oryginał
// chowamy w userData, by dało się go przywrócić przy respawnie / nowym meczu (mesh jest reużywany —
// „alokuj raz"). Materiał jest współdzielony i NIGDY nie dispose'owany (żadne wraki go nie posiadają).

let charredMaterial: MeshStandardMaterial | null = null;
function sharedCharredMaterial(): MeshStandardMaterial {
  charredMaterial ??= new MeshStandardMaterial({
    color: 0x161310, // zwęglony, niemal czarny metal
    metalness: 0.2,
    roughness: 0.95, // matowa sadza, bez połysku
  });
  return charredMaterial;
}

/** Klucz w userData mesha przechowujący oryginalny materiał (do przywrócenia po zwęgleniu). */
const ORIG_MAT_KEY = '__origMat';

/**
 * Zwęgla cały model (każdy mesh dostaje wspólny ciemny materiał) — wygląd spalonego wraku
 * po uderzeniu w ląd. Oryginalne materiały chowa w userData (odwracalne przez restorePlaneMesh).
 * Idempotentne: ponowne wywołanie nie nadpisze już zapamiętanego oryginału.
 */
export function charPlaneMesh(object: Object3D): void {
  const charred = sharedCharredMaterial();
  object.traverse((o) => {
    if (!(o instanceof Mesh) || o.userData[NO_CHAR_KEY]) return;
    if (o.userData[ORIG_MAT_KEY] === undefined) o.userData[ORIG_MAT_KEY] = o.material;
    o.material = charred;
  });
}

/** Przywraca oryginalne materiały zwęglonego modelu (respawn / nowy mecz). No-op, gdy nie był zwęglony. */
export function restorePlaneMesh(object: Object3D): void {
  object.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const orig = o.userData[ORIG_MAT_KEY] as Material | Material[] | undefined;
    if (orig === undefined) return;
    o.material = orig;
    delete o.userData[ORIG_MAT_KEY];
  });
}
