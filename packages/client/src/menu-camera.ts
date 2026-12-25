import { MathUtils, type PerspectiveCamera, Vector3 } from 'three';
import type { PlaneType } from '@air-combat/shared';

// Kamera menu (docs/menu-v2.md, M5): krąży wokół stojącego samolotu, a samolot zostaje w prawej części kadru,
// bo z lewej leży menu. Zakres obrotu pilnuje, żeby nie wjechać w hangar ani w rekwizyty (test: scripts/menu-camera.test.ts).

/** `main` = tło ekranów menu, `planes` = ekran „Samoloty”: bliżej i nieco z góry. */
export type MenuView = 'main' | 'planes';

interface Framing {
  /** Kierunek od samolotu do kamery [°]: 0 = +Z, 90 = +X. */
  yawDeg: number;
  pitchDeg: number;
  distanceM: number;
  /** Samolot tak daleko w prawo od środka kadru (ułamek odległości kamery). */
  aside: number;
}

const VIEWS: Record<MenuView, Framing> = {
  main: { yawDeg: 125.5, pitchDeg: 1.5, distanceM: 17.2, aside: 0.157 },
  planes: { yawDeg: 142, pitchDeg: 9, distanceM: 15.5, aside: 0.15 },
};
/** Zero ma większą rozpiętość i wychodziłoby końcówką skrzydła za kadr. */
const PLANE_SCALE: Record<PlaneType, number> = { spitfire: 1, bf109: 1, zero: 1.12 };

export const MENU_FOV_DEG = 35;
/** Kadr ułożony dla 16:9; na węższym ekranie kamera odjeżdża, żeby szerokość kadru została ta sama. */
const DESIGN_ASPECT = 16 / 9;
/** Punkt, wokół którego krąży kamera, nad gruntem pod samolotem [m]. */
export const PIVOT_HEIGHT_M = 1.5;
/** Najniżej tyle nad gruntem [m]: przy `near` 1 m dół kadru jeszcze nie przecina ziemi. */
export const MIN_CLEARANCE_M = 0.6;

/** Od dołu ogranicza ciężarówka (zasłania samolot), od góry hangar. */
export const YAW_LIMITS_DEG = [105, 250] as const;
export const PITCH_LIMITS_DEG = [0, 35] as const;
export const ZOOM_LIMITS = [0.62, 1.25] as const;

/** Wolny ruch kamery: kąt i okres jednego wahnięcia. */
export const SWAY_DEG = 5;
const SWAY_PERIOD_S = 70;
const DRAG_DEG_PER_PX = 0.2;
const ZOOM_PER_NOTCH = 1.1;
/** Stała czasowa dochodzenia do nowego kadru [s]. */
const SMOOTH_TAU_S = 0.35;

const UP = new Vector3(0, 1, 0);

export class MenuCamera {
  private view: MenuView = 'main';
  private planeScale = 1;
  private readonly target = { yawDeg: 0, pitchDeg: 0, zoom: 1 };
  private readonly now = { yawDeg: 0, pitchDeg: 0, distanceM: 0, aside: 0 };
  private swayS = 0;
  private readonly look = new Vector3();
  private readonly right = new Vector3();

  /** `swayDeg` = 0 wyłącza wolny ruch (ustawienie systemowe „ogranicz ruch”). */
  constructor(private readonly swayDeg = SWAY_DEG) {
    this.setView('main');
    this.snap();
  }

  /** Nowe ujęcie; obrót i zbliżenie ustawione przez gracza wracają do wartości ujęcia. */
  setView(view: MenuView): void {
    this.view = view;
    this.target.yawDeg = VIEWS[view].yawDeg;
    this.target.pitchDeg = VIEWS[view].pitchDeg;
    this.target.zoom = 1;
  }

  setPlane(type: PlaneType): void {
    this.planeScale = PLANE_SCALE[type];
  }

  drag(dxPx: number, dyPx: number): void {
    this.turnTo(this.target.yawDeg - dxPx * DRAG_DEG_PER_PX, this.target.pitchDeg + dyPx * DRAG_DEG_PER_PX);
  }

  turnTo(yawDeg: number, pitchDeg: number): void {
    // zapas na wahnięcie, żeby razem nie przekroczyły granicy
    this.target.yawDeg = MathUtils.clamp(yawDeg, YAW_LIMITS_DEG[0] + this.swayDeg, YAW_LIMITS_DEG[1] - this.swayDeg);
    this.target.pitchDeg = MathUtils.clamp(pitchDeg, ...PITCH_LIMITS_DEG);
  }

  /** `notches` > 0 oddala, < 0 przybliża. */
  zoomBy(notches: number): void {
    this.target.zoom = MathUtils.clamp(this.target.zoom * ZOOM_PER_NOTCH ** notches, ...ZOOM_LIMITS);
  }

  /** Od razu na miejsce, bez dojazdu; wahnięcie zaczyna się od zera. */
  snap(): void {
    this.swayS = 0;
    this.approach(1);
  }

  /** `held` = gracz trzyma kadr myszą: wolny ruch czeka. */
  update(dtS: number, held = false): void {
    if (!held) this.swayS += dtS;
    this.approach(-Math.expm1(-dtS / SMOOTH_TAU_S));
  }

  /** Ustawia kamerę wokół samolotu stojącego w `stand`; `groundM` = wysokość gruntu. */
  apply(camera: PerspectiveCamera, stand: Vector3, groundM: (x: number, z: number) => number): void {
    const { now } = this;
    const yaw = MathUtils.degToRad(
      now.yawDeg + this.swayDeg * Math.sin((this.swayS / SWAY_PERIOD_S) * Math.PI * 2),
    );
    const pitch = MathUtils.degToRad(now.pitchDeg);
    const distanceM = now.distanceM * Math.max(1, DESIGN_ASPECT / camera.aspect);
    const flatM = distanceM * Math.cos(pitch);
    camera.position.set(
      stand.x + flatM * Math.sin(yaw),
      stand.y + PIVOT_HEIGHT_M + distanceM * Math.sin(pitch),
      stand.z + flatM * Math.cos(yaw),
    );
    camera.position.y = Math.max(
      camera.position.y,
      groundM(camera.position.x, camera.position.z) + MIN_CLEARANCE_M,
    );
    this.right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    this.look.copy(stand).addScaledVector(this.right, -now.aside * distanceM);
    this.look.y += PIVOT_HEIGHT_M;
    camera.up.copy(UP); // kamera orbitalna z meczu zostawia tu swoją „górę”
    camera.lookAt(this.look);
    if (camera.fov !== MENU_FOV_DEG) {
      camera.fov = MENU_FOV_DEG;
      camera.updateProjectionMatrix();
    }
  }

  private approach(k: number): void {
    const { now, target } = this;
    const { distanceM, aside } = VIEWS[this.view];
    now.yawDeg += (target.yawDeg - now.yawDeg) * k;
    now.pitchDeg += (target.pitchDeg - now.pitchDeg) * k;
    now.distanceM += (distanceM * this.planeScale * target.zoom - now.distanceM) * k;
    now.aside += (aside - now.aside) * k;
  }
}
