import {
  Group,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  type Object3D,
  type PerspectiveCamera,
  type Scene,
  type Texture,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { DEFAULT_PLANE_TYPE, PLANE_TYPES, type PlaneType } from '@air-combat/shared';
import { GROUND_BOUNCE, loadGroundScene, prepareDecal } from './ground-objects';
import { loadHangarPlane } from './hangar-plane';
import { MenuCamera, type MenuView } from './menu-camera';
import { createPlaneMesh } from './plane-mesh';
import type { RenderPipeline } from './render-pipeline';
import { createSkyEnvironment } from './world';

// Scena menu (docs/menu-v2.md, M5): wybrany samolot stoi na lotnisku na wysuniętym podwoziu. Wszystko, co tu dochodzi,
// istnieje tylko w menu: `exit` zdejmuje to ze sceny, a modeli do lotu nic nie zmienia.

const APRON_URL = '/models/ground/apron-v1.glb';
/** Kolejność nakładek na gruncie; lotnisko z `ground-objects.ts` ma -1. */
const LAYER_ORDER = { apron: -0.9, apron_marks: -0.8, shadow: -0.7 };

export interface MenuScene {
  /** Pokazuje scenę i przejmuje kamerę oraz mysz. Bez skutku, gdy już działa. */
  enter(): void;
  /** Zdejmuje scenę; `fov` kamery ustawia z powrotem wołający. */
  exit(): void;
  readonly active: boolean;
  /** Wybiera samolot; poprzedni stoi, aż nowy się wczyta. Tanie, można wołać co klatkę. */
  show(type: PlaneType): void;
  /** Typ samolotu, który widać; null, zanim wczyta się pierwszy. */
  readonly shown: PlaneType | null;
  /** Pierwszy samolot już stoi albo nie udało się go wczytać. */
  readonly settled: boolean;
  setView(view: MenuView): void;
  /** Wołać co klatkę przed `world.update`. */
  update(dtS: number): void;
  /** Środek samolotu dla mapy cienia; null, gdy nie ma czego oglądać. */
  readonly planePosition: Vector3 | null;
  /** Po utracie kontekstu WebGL: mapa otoczenia powstaje na karcie, więc trzeba ją policzyć od nowa. `gameSky` = mapa gry. */
  restoreEnvironment(gameSky: Texture): void;
  /** Do ustawiania powtarzalnych kadrów w `tools/gfx-shots.mjs`. */
  readonly camera: MenuCamera;
}

/** Wyrównuje odcień: wypieczony piasek stanowiska jest żółtszy niż wydmy z rzeźby wyspy (docs/grafika-v3-rtx.md, W5). */
const SAND_TINT = [0.985, 1.01, 1.2] as const;

/** Samolot z podwoziem, ustawiony w świecie. */
interface ParkedPlane {
  object: Group;
  /** Węzły stanowiska widoczne tylko przy tym samolocie: cień i podstawki pod koła. */
  own: Object3D[];
}

function meshOf(root: Object3D, name: string): Mesh {
  const o = root.getObjectByName(name);
  if (!(o instanceof Mesh)) throw new Error(`brak siatki ${name}`);
  return o;
}

/**
 * Nakładka na grunt. Matowy piasek nie potrzebuje odbić nieba, a te na zintegrowanej grafice kosztują: trzy warstwy
 * zajmują pół ekranu.
 */
function prepareLayer(mesh: Mesh, renderOrder: number): void {
  const { map, vertexColors } = mesh.material as MeshStandardMaterial;
  mesh.material = new MeshLambertMaterial({ map, vertexColors });
  prepareDecal(mesh, renderOrder);
}

async function loadApron(): Promise<Group> {
  const apron = await loadGroundScene(APRON_URL);
  prepareLayer(meshOf(apron, 'apron'), LAYER_ORDER.apron);
  (meshOf(apron, 'apron').material as MeshLambertMaterial).color.setRGB(...SAND_TINT);
  prepareLayer(meshOf(apron, 'apron_marks'), LAYER_ORDER.apron_marks);
  // po węzłach z pliku, a nie po typach: nowy samolot bez miejsca na stanowisku nie zabiera menu pozostałym
  apron.traverse((o) => {
    if (!(o instanceof Mesh) || !/_(shadow|chocks)$/.test(o.name)) return;
    if (o.name.endsWith('_shadow')) prepareLayer(o, LAYER_ORDER.shadow);
    o.visible = false;
  });
  apron.name = 'menu_apron';
  apron.updateMatrixWorld(true);
  return apron;
}

async function parkPlane(type: PlaneType, apronReady: Promise<Group>): Promise<ParkedPlane> {
  const plane = createPlaneMesh(type); // śmigło stoi, dopóki nikt nie woła `update`
  const [apron] = await Promise.all([apronReady, plane.ready]);
  if (!plane.wingTips) throw new Error('model samolotu niewczytany'); // została bryła zastępcza
  const stand = apron.getObjectByName(`${type}_stand`);
  if (!stand || !plane.stance) throw new Error('brak węzła stand albo stance');
  new Matrix4()
    .multiplyMatrices(stand.matrix, plane.stance)
    .decompose(plane.object.position, plane.object.quaternion, plane.object.scale);
  plane.setGear(1);
  plane.object.name = `menu_${type}`;
  return { object: plane.object, own: [meshOf(apron, `${type}_shadow`), meshOf(apron, `${type}_chocks`)] };
}

export function createMenuScene(
  scene: Scene,
  camera: PerspectiveCamera,
  renderer: WebGLRenderer,
  pipeline: RenderPipeline,
  groundM: (x: number, z: number) => number,
): MenuScene {
  const root = new Group();
  root.name = 'menu_scene';
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const orbit = calm ? new MenuCamera(0) : new MenuCamera();
  /** Stanowisko w świecie; do czasu wczytania pliku kamera patrzy na to samo miejsce z §3.2. */
  const stand = new Vector3(25, groundM(25, -3412), -3412);

  let active = false;
  let gameEnvironment: Texture | null = null;
  /** Odbicia z piaskiem od dołu zamiast morza: bez nich opony, golenie i spód skrzydeł są granatowe. */
  let environment: Texture | null = null;
  let wanted: PlaneType | null = null;
  let shown: PlaneType | null = null;
  let settled = false;
  let onStand: ParkedPlane | null = null;
  let apron: Promise<Group> | null = null;
  /** Zero w hangarze; wczytuje się raz, razem z pierwszym samolotem. */
  let hangarPlane: Promise<void> | null = null;
  const parked = new Map<PlaneType, Promise<ParkedPlane | null>>();

  const parkedPlane = (type: PlaneType): Promise<ParkedPlane | null> => {
    let p = parked.get(type);
    if (!p) {
      apron ??= loadApron();
      p = parkPlane(type, apron).catch((err: unknown) => {
        console.warn(`[menu] ${type} nie wczytany, zostaje poprzedni widok.`, err);
        parked.delete(type); // następny wybór spróbuje ponownie
        return null;
      });
      apron.catch(() => {
        apron = null;
      });
      parked.set(type, p);
    }
    return p;
  };

  const fillHangar = async (): Promise<void> => {
    const plane = await loadHangarPlane(groundM);
    if (!plane) {
      hangarPlane = null; // następny wybór spróbuje ponownie
      return;
    }
    await pipeline.compileAsync(plane, camera, scene);
    root.add(plane);
  };

  const load = async (type: PlaneType): Promise<void> => {
    hangarPlane ??= fillHangar().catch((err: unknown) => {
      console.warn('[menu] hangar zostaje pusty.', err);
      hangarPlane = null;
    });
    const [next] = await Promise.all([parkedPlane(type), hangarPlane]);
    if (!next || !apron) {
      settled = true;
      return;
    }
    const ground = await apron;
    // shadery kompilują się poza klatką, więc podmiana nie zacina obrazu
    await pipeline.compileAsync(next.object, camera, scene);
    if (wanted !== type || shown === type) return;
    root.add(ground);
    if (onStand) {
      root.remove(onStand.object);
      for (const o of onStand.own) o.visible = false;
    }
    root.add(next.object);
    for (const o of next.own) o.visible = true;
    const first = shown === null;
    onStand = next;
    shown = type;
    settled = true;
    orbit.setPlane(type);
    if (first) {
      orbit.snap();
      // reszta w tle: podmiana w menu i start meczu nie czekają potem na pobieranie
      for (const other of PLANE_TYPES) await parkedPlane(other);
    }
  };

  const show = (type: PlaneType): void => {
    if (type === wanted) return;
    wanted = type;
    void load(type);
  };

  const dom = renderer.domElement;
  let heldPointer: number | null = null;
  dom.addEventListener('pointerdown', (e) => {
    if (!active || heldPointer !== null) return;
    heldPointer = e.pointerId;
    dom.setPointerCapture(e.pointerId);
  });
  dom.addEventListener('pointermove', (e) => {
    if (active && e.pointerId === heldPointer) orbit.drag(e.movementX, e.movementY);
  });
  const release = (e: PointerEvent): void => {
    if (e.pointerId === heldPointer) heldPointer = null;
  };
  dom.addEventListener('pointerup', release);
  dom.addEventListener('pointercancel', release);
  dom.addEventListener(
    'wheel',
    (e) => {
      if (!active) return;
      e.preventDefault();
      orbit.zoomBy(Math.sign(e.deltaY));
    },
    { passive: false },
  );

  return {
    enter() {
      if (active) return;
      active = true;
      gameEnvironment = scene.environment;
      scene.environment = environment ??= createSkyEnvironment(renderer, GROUND_BOUNCE);
      scene.add(root);
      orbit.setView('main');
      orbit.snap();
      if (wanted !== shown || wanted === null) {
        const type = wanted ?? DEFAULT_PLANE_TYPE;
        wanted = null; // poprzednio się nie wczytał: ponów
        show(type);
      }
    },
    exit() {
      if (!active) return;
      active = false;
      heldPointer = null;
      scene.remove(root);
      scene.environment = gameEnvironment;
    },
    restoreEnvironment(gameSky) {
      environment = null;
      if (!active) return;
      gameEnvironment = gameSky;
      scene.environment = environment = createSkyEnvironment(renderer, GROUND_BOUNCE);
    },
    get active() {
      return active;
    },
    show,
    get shown() {
      return shown;
    },
    get settled() {
      return settled;
    },
    setView: (view) => orbit.setView(view),
    update(dtS) {
      if (!active) return;
      orbit.update(dtS, heldPointer !== null);
      orbit.apply(camera, stand, groundM);
    },
    get planePosition() {
      return active && onStand ? onStand.object.position : null;
    },
    camera: orbit,
  };
}
