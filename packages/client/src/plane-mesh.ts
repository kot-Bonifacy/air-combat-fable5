import {
  BoxGeometry,
  type BufferGeometry,
  ConeGeometry,
  DataTexture,
  Group,
  ImageBitmapLoader,
  type Material,
  type Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Source,
  type Texture,
  TextureLoader,
  type Vector3,
  type Vector4,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { DEFAULT_PLANE_TYPE, planeConfigOf, type PlaneType } from '@air-combat/shared';
import {
  buildLodPlane,
  type LodPlane,
  NO_CHAR_KEY,
  type PlaneDamage,
  prepareLodScene,
  type PropAnimator,
  tagDamageZones,
  TEXTURE_ANISOTROPY,
  type WingTips,
  wingTipsOf,
} from './plane-lod';
import type { ControlThrows, Deflections } from './control-surfaces';
import { markPlane } from './frame-alpha';
import { type GearScenes, prepareGearScenes } from './gear-rig';
import { type DamageKit, WING_SIDES, type WingSide } from './plane-damage';
import { debrisMaterial } from './wreckage-material';

// Rejestr modeli 3D per typ samolotu. Wszystkie pochodzą z pipeline'u Blendera (docs/grafika-v2-blender.md, G2a–c):
// gotowe osie, skala, nazwy węzłów i LOD-y, więc loader niczego nie koryguje ani nie zgaduje.
// Błąd wczytania KAŻDEGO typu → bryła zastępcza (gra leci dalej).
interface ModelSpec {
  /** Ścieżka serwowana przez Vite z `assets/` (publicDir → ../../assets). */
  url: string;
  /** Maska (.webp) i siatki (.glb) uszkodzeń z tools/blender/damage.py, bez rozszerzenia. */
  damageUrl: string;
  /** Odłamki poszycia z tools/blender/debris.py. */
  debrisUrl: string;
  /** Podwozie: materiał, wnęki i postawa z tools/blender/gear.py (`-v1`), ruchome części z gear_parts.py (`-parts-v1`). */
  gearUrl: string;
  /** Atlas 4K dla „ultra” w tym samym układzie UV (`<adres>-color-4k.avif`…); bez niego zostaje 2K z modelu. */
  fineUrl?: string;
  /** Pełne wychylenia sterów; bez nich stery są nieruchome. */
  throws?: ControlThrows;
  /**
   * Wyloty luf MODELU w body frame [m] (kolejność jak w JSON samolotu) — stąd wychodzą błysk i smugacze.
   * Fizyka strzela z punktów w JSON; te są tylko dla oka. W pliku to węzły `muzzle_*` (pilnuje test).
   */
  visualMuzzlesM: readonly (readonly [number, number, number])[];
}

const MODEL_SPECS: Record<PlaneType, ModelSpec> = {
  // Spitfire Mk IIa (bryła i tekstury: barking_dogo) — buduje go tools/blender/spitfire.py z assets-src/spitfire.
  spitfire: {
    url: '/models/spitfire/spitfire-v3.glb',
    damageUrl: '/models/spitfire/spitfire-damage-v2',
    debrisUrl: '/models/spitfire/spitfire-debris-v2.glb',
    gearUrl: '/models/spitfire/spitfire-gear',
    fineUrl: '/models/spitfire/spitfire-v3',
    throws: { aileronUp: 26, aileronDown: 19, elevatorUp: 28, elevatorDown: 23, rudder: 28, flaps: 85 },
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
    url: '/models/bf109/bf109-v3.glb',
    damageUrl: '/models/bf109/bf109-damage-v2',
    debrisUrl: '/models/bf109/bf109-debris-v2.glb',
    gearUrl: '/models/bf109/bf109-gear',
    fineUrl: '/models/bf109/bf109-v3',
    throws: { aileronUp: 23, aileronDown: 11, elevatorUp: 30, elevatorDown: 28, rudder: 28, flaps: 42, slats: 16 },
    visualMuzzlesM: [
      [0.205, 0.638, 2.85],
      [-0.205, 0.638, 2.85],
      [2.0, -0.027, 2.622],
      [-2.0, -0.027, 2.622],
    ],
  },
  // A6M2 Zero (bryła: Savinien B.) — buduje go tools/blender/zero.py z assets-src/zero.
  zero: {
    url: '/models/zero/zero-v3.glb',
    damageUrl: '/models/zero/zero-damage-v2',
    debrisUrl: '/models/zero/zero-debris-v2.glb',
    gearUrl: '/models/zero/zero-gear',
    fineUrl: '/models/zero/zero-v3',
    throws: { aileronUp: 25, aileronDown: 18, elevatorUp: 30, elevatorDown: 22, rudder: 30, flaps: 60 },
    visualMuzzlesM: [
      [0.2, 0.33, 4.02],
      [-0.2, 0.33, 4.02],
      [2.401, -0.505, 2.879],
      [-2.401, -0.505, 2.879],
    ],
  },
};

/** Ścieżki plików modelu; testy i podglądy biorą je stąd, żeby numer pliku zmieniać w jednym miejscu. */
export function planeFiles(type: PlaneType): Pick<ModelSpec, 'url' | 'damageUrl' | 'debrisUrl' | 'fineUrl' | 'throws'> {
  return MODEL_SPECS[type];
}

// Obroty śmigła [obr./s] — czysto wizualne. Trzymane wysoko (wrażenie mocy);
// aliasing (wagon-wheel) maskujemy wygaszaniem łopat do półprzezroczystej tarczy.
const PROP_IDLE_REV_S = 6;
/** Małe obroty na postoju: pojedyncze łopaty widać wyraźnie. */
const PROP_GROUND_IDLE_REV_S = 3.5;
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
   * `engineRunning=false` (zestrzelony wrak) → śmigło wytraca obroty. `onGround`: bez opływu, który je dodatkowo kręci.
   */
  update(dtS: number, throttle01: number, engineRunning?: boolean, onGround?: boolean): void;
  /** Podwozie wysunięte w tylu częściach (0 = schowane, 1 = całe); tanie, wołać co klatkę. */
  setGear(gearFrac: number): void;
  /** Wychyla lotki, stery i klapy; tanie, wołać co klatkę. */
  setControls(deflections: Deflections): void;
  /** Punkty styku kół głównych z ziemią w układzie samolotu; null bez pliku podwozia. */
  readonly wheels: readonly [left: Vector3, right: Vector3] | null;
  /** Cień na gruncie `ground` (płaszczyzna n·p = w); siła 0 = bez cienia. */
  setGroundShadow(ground: Vector4, strength: number): void;
  /** Poza na postoju (trzy punkty na gruncie) względem gruntu; null bez pliku podwozia. */
  readonly stance: Matrix4 | null;
  /** Poziomy stref ze snapshotu; tanie, wołać co klatkę. Zwraca skrzydła, których końcówka odpadła właśnie teraz. */
  setDamage(levels: readonly number[] | null): readonly WingSide[];
  /** Urwana końcówka jako osobny obiekt (`offset` = jej miejsce w układzie samolotu); null bez modelu. */
  looseWing(side: WingSide): { object: Group; offset: Vector3 } | null;
  isWingTorn(side: WingSide): boolean;
  /** Wrak na ziemi zamiast samolotu; true = `object` ma teraz stać na gruncie, nie w punkcie uderzenia. */
  showWreck(): boolean;
  /** Cofa `showWreck` (nowe życie). */
  hideWreck(): void;
  /** Skrajne punkty skrzydeł w układzie samolotu; null do czasu wczytania modelu. */
  readonly wingTips: WingTips | null;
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
  damage: PlaneDamage | null;
  wingTips: WingTips | null;
  setGear: LodPlane['setGear'] | null;
  setControls: LodPlane['setControls'] | null;
  setGroundShadow: LodPlane['setGroundShadow'] | null;
  stance: Matrix4 | null;
  wheels: readonly [Vector3, Vector3] | null;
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

interface LoadedPlane {
  scene: Object3D;
  kit: DamageKit;
  gear: GearScenes | null;
  wingTips: WingTips | null;
  atlas: PlaneAtlas;
}

/** Wczytane modele wg typu: 8 samolotów jednego typu dzieli geometrię i tekstury. */
const loaded = new Map<PlaneType, Promise<LoadedPlane | null>>();

/** Czy samoloty mają mieć atlasy 4K („ultra”). */
let fineAtlases = false;

/** Zmiana dokładności tekstur samolotów, także już wczytanych. */
export function setPlaneTextures(size: 2 | 4): void {
  fineAtlases = size === 4;
  for (const plane of loaded.values()) void plane.then((p) => p?.atlas.refresh());
}

/**
 * Tekstury poszycia jednego typu. 4K wchodzi do tych samych obiektów `Texture`, więc dostają je naraz wszystkie kopie materiału:
 * samoloty na scenie, menu i odłamki.
 */
export class PlaneAtlas {
  private readonly slots: { textures: Texture[]; coarse: Source<unknown>; file: string }[] = [];
  private fine: Promise<ImageBitmap[]> | null = null;
  private shown = false;

  constructor(
    scene: Object3D,
    private readonly url: string | undefined,
    private readonly load = (file: string): Promise<ImageBitmap> =>
      new ImageBitmapLoader().setOptions({ premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).loadAsync(file),
  ) {
    const skin = scene.children.find((o) => o.name.startsWith('airframe'));
    if (!(skin instanceof Mesh) || !(skin.material instanceof MeshStandardMaterial)) return;
    const { map, normalMap, aoMap, roughnessMap, metalnessMap } = skin.material;
    for (const [file, used] of Object.entries({ color: [map], orm: [aoMap, roughnessMap, metalnessMap], normal: [normalMap] })) {
      const textures = [...new Set(used)].filter((t) => t !== null);
      if (textures[0]) this.slots.push({ textures, coarse: textures[0].source as Source<unknown>, file });
    }
  }

  /** Dopasowuje tekstury do `fineAtlases`. Nieudane pobranie zostawia 2K. */
  async refresh(): Promise<void> {
    const { url } = this;
    if (!url) return;
    if (!fineAtlases) {
      this.fine = null; // pobieranie w toku już nic nie podmieni
      if (this.shown) this.show(this.slots.map((s) => s.coarse));
      this.shown = false;
      return;
    }
    if (this.shown) return;
    const fine = (this.fine ??= Promise.all(this.slots.map(({ file }) => this.load(`${url}-${file}-4k.avif`))));
    const images = await orNull(`${url}-*-4k.avif (zostają tekstury 2K)`, fine);
    if (this.fine !== fine || this.shown) return; // w międzyczasie zmienił się poziom
    if (!images) {
      this.fine = null;
      return;
    }
    this.shown = true;
    this.show(images.map((image) => new Source(image)));
  }

  private show(sources: Source<unknown>[]): void {
    this.slots.forEach(({ textures }, i) => {
      for (const t of textures) {
        t.dispose(); // rozmiar tekstury na karcie jest stały, więc nowy obraz wymaga nowej
        t.source = sources[i]!;
        t.needsUpdate = true;
      }
    });
  }
}

const orNull = <T>(what: string, p: Promise<T>): Promise<T | null> =>
  p.catch((err: unknown) => {
    console.warn(`[plane-mesh] Nie udało się wczytać: ${what}.`, err);
    return null;
  });

/** Maska, gdy pliku nie ma: samolot zostaje czysty. */
function emptyMask(): Texture {
  const t = new DataTexture(new Uint8Array(4), 1, 1);
  t.needsUpdate = true;
  return t;
}

function loadPlane(type: PlaneType): Promise<LoadedPlane | null> {
  let p = loaded.get(type);
  if (!p) {
    const { url, damageUrl, gearUrl, fineUrl } = MODEL_SPECS[type];
    const loader = makeGltfLoader();
    p = Promise.all([
      orNull(`${url} (zostaje bryła zastępcza)`, loader.loadAsync(url)),
      orNull(`${damageUrl}.glb`, loader.loadAsync(`${damageUrl}.glb`)),
      orNull(`${damageUrl}.webp`, new TextureLoader().loadAsync(`${damageUrl}.webp`)),
      orNull(`${gearUrl}-v1.glb`, loader.loadAsync(`${gearUrl}-v1.glb`)),
      orNull(`${gearUrl}-parts-v1.glb`, loader.loadAsync(`${gearUrl}-parts-v1.glb`)),
    ]).then(async ([model, parts, mask, gearBase, gearParts]) => {
      if (!model) {
        loaded.delete(type); // następny samolot spróbuje ponownie
        return null;
      }
      if (mask) {
        mask.flipY = false; // UV z glTF
        mask.anisotropy = 4;
      }
      prepareLodScene(model.scene);
      const gear = gearBase && gearParts && { base: gearBase.scene, parts: gearParts.scene };
      if (gear) prepareGearScenes(gear, TEXTURE_ANISOTROPY);
      tagDamageZones([model.scene, parts?.scene ?? null], planeConfigOf(type).zones);
      const atlas = new PlaneAtlas(model.scene, fineUrl);
      await atlas.refresh();
      return {
        scene: model.scene,
        kit: { mask: mask ?? emptyMask(), parts: parts?.scene ?? null },
        gear,
        wingTips: wingTipsOf(model.scene),
        atlas,
      };
    });
    loaded.set(type, p);
  }
  return p;
}

/**
 * Wczytuje model danego typu i podmienia placeholder w `group`. Błąd wczytania NIE wywraca gry — zostaje
 * bryła zastępcza, a `refs` pozostaje pusty.
 */
async function loadPlaneModel(group: Group, placeholder: Group, refs: ModelRefs, type: PlaneType): Promise<void> {
  const model = await loadPlane(type);
  if (!model) return;
  const plane = buildLodPlane(model.scene, model.kit, model.gear, MODEL_SPECS[type].throws);
  group.add(plane.root);
  group.remove(placeholder);
  disposePlaceholder(placeholder);
  refs.prop = plane.prop;
  refs.damage = plane.damage;
  refs.wingTips = model.wingTips;
  refs.setGear = plane.setGear;
  refs.setControls = plane.setControls;
  refs.setGroundShadow = plane.setGroundShadow;
  const [left, right] = ['wheel_L', 'wheel_R'].map((name) => model.gear?.parts.getObjectByName(name)?.position);
  refs.wheels = left && right ? [left, right] : null;
  const stance = model.gear?.base.getObjectByName('stance');
  stance?.updateMatrix();
  refs.stance = stance?.matrix ?? null;
}

/** Kawałki rozbitego samolotu: siatki wyśrodkowane na sobie i wspólny materiał w jego malowaniu. */
export interface DebrisKit {
  pieces: BufferGeometry[];
  material: MeshStandardMaterial;
}
/** Null, gdy czegoś nie da się wczytać: wybuch jest wtedy bez odłamków. */
export async function loadDebrisKit(type: PlaneType): Promise<DebrisKit | null> {
  const { debrisUrl } = MODEL_SPECS[type];
  const [plane, file] = await Promise.all([loadPlane(type), orNull(debrisUrl, makeGltfLoader().loadAsync(debrisUrl))]);
  const skin = plane?.scene.children.find((o) => o.name.startsWith('airframe'));
  if (!file || !(skin instanceof Mesh) || !(skin.material instanceof MeshStandardMaterial)) return null;
  const pieces = file.scene.children.filter((o) => o instanceof Mesh).map((o) => o.geometry as BufferGeometry);
  return { pieces, material: debrisMaterial(skin.material) };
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
  const group = new Group();
  const placeholder = buildPlaceholder();
  group.add(placeholder);

  const refs: ModelRefs = {
    prop: null,
    damage: null,
    wingTips: null,
    setGear: null,
    setControls: null,
    setGroundShadow: null,
    stance: null,
    wheels: null,
  };
  // loadPlaneModel nigdy nie rzuca (błąd → bryła zastępcza), więc `ready` domyka się
  // też przy nieudanym pobraniu — ekran ładowania nie zawiśnie.
  const ready = loadPlaneModel(group, placeholder, refs, type in MODEL_SPECS ? type : DEFAULT_PLANE_TYPE);

  // Bieżące obroty śmigła [obr./s] — dochodzą do celu z bezwładnością (PROP_SPIN_TAU_S),
  // żeby zestrzelony silnik wytracał obroty płynnie, a nie zatrzymywał się skokowo.
  let currentRevPerS = PROP_IDLE_REV_S;

  return {
    object: group,
    ready,
    update(dtS, throttle01, engineRunning = true, onGround = false) {
      if (!refs.prop) return;
      const idle = onGround ? PROP_GROUND_IDLE_REV_S : PROP_IDLE_REV_S;
      const targetRevPerS = engineRunning ? idle + throttle01 * (PROP_FULL_REV_S - idle) : 0;
      // wygładzanie wykładnicze (niezależne od dt) — rdzeń wirnika dobiega do celu
      const k = 1 - Math.exp(-dtS / PROP_SPIN_TAU_S);
      currentRevPerS += (targetRevPerS - currentRevPerS) * k;
      const blur = clamp01(
        (currentRevPerS - PROP_BLUR_START_REV_S) / (PROP_BLUR_FULL_REV_S - PROP_BLUR_START_REV_S),
      );
      refs.prop.update(currentRevPerS * TAU * dtS, blur, dtS);
    },
    setGear: (gearFrac) => refs.setGear?.(gearFrac),
    setControls: (deflections) => refs.setControls?.(deflections),
    setGroundShadow: (ground, strength) => refs.setGroundShadow?.(ground, strength),
    get wheels() {
      return refs.wheels;
    },
    get stance() {
      return refs.stance;
    },
    setDamage(levels) {
      const { damage } = refs;
      if (!damage) return [];
      const before = WING_SIDES.filter((s) => damage.isTorn(s));
      damage.setLevels(levels);
      return WING_SIDES.filter((s) => damage.isTorn(s) && !before.includes(s));
    },
    looseWing: (side) => refs.damage?.looseWing(side) ?? null,
    isWingTorn: (side) => refs.damage?.isTorn(side) ?? false,
    showWreck() {
      if (refs.damage?.showWreck()) return true;
      charPlaneMesh(group); // bez modelu wraku zostaje zwęglony cały samolot
      return false;
    },
    hideWreck() {
      refs.damage?.restore();
      restorePlaneMesh(group);
    },
    get wingTips() {
      return refs.wingTips;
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
  markPlane(charredMaterial);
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
