import { Vector3, type PerspectiveCamera, type Quaternion } from 'three';
import { ChaseCamera } from '../chase-camera';
import type { Match } from '../game/match';
import { MouseAim } from '../mouse-aim';
import { OrbitCamera } from '../orbit-camera';
import { MouseButtons } from './mouse-buttons';

// Kamera i mysz: pościgowa, w której mysz celuje, orbitalna do rozglądania się, luneta i kursor.

/** Stan gry, od którego zależy, do czego służą mysz i klawisze. */
export interface PlayState {
  /** Mecz albo powtórka na ekranie. */
  readonly match: Match | null;
  /** Na meczu leży ekran (pauza, wyniki), do którego należą mysz i klawisze. */
  readonly screenOpen: boolean;
}

export const BASE_FOV = 60;
/** Luneta pod prawym przyciskiem zwęża pole widzenia, a kółko przysuwa kamerę, więc się nie dublują. */
const ZOOM_FOV = 30;
const ZOOM_TAU_S = 0.1;
/** Taki skok oglądanego punktu to zawinięcie mapy albo inny samolot, a nie lot. */
const TELEPORT_JUMP_M = 1000;
/** Kamera nigdy nie schodzi niżej nad grunt i wodę. */
const MIN_ABOVE_SURFACE_M = 3;

export class ViewControl {
  readonly mouseAim: MouseAim;
  readonly buttons: MouseButtons;
  private readonly chase: ChaseCamera;
  private readonly orbit: OrbitCamera;

  /** `surfaceM` = rysowana powierzchnia pod punktem. */
  constructor(
    private readonly camera: PerspectiveCamera,
    private readonly canvas: HTMLElement,
    private readonly play: PlayState,
    private readonly surfaceM: (x: number, z: number) => number,
  ) {
    this.chase = new ChaseCamera(camera, canvas);
    this.orbit = new OrbitCamera(camera, canvas);
    this.mouseAim = new MouseAim(canvas);
    this.buttons = new MouseButtons(window, canvas, () => this.mouseAim.locked);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 0 && play.match?.spectating) play.match.spectator.next();
    });
    this.listenToLookKey();
  }

  /** Gracz leci swoim samolotem i nie leży na meczu żaden ekran. */
  get inControl(): boolean {
    const { match, screenOpen } = this.play;
    return match?.own != null && match.death.state === 'none' && !screenOpen;
  }

  get zoomed(): boolean {
    return this.camera.fov !== BASE_FOV;
  }

  /** Wołać po każdej zmianie losu gracza, kamery i ekranów nad meczem: ustala, do czego służy mysz. */
  refresh(): void {
    const { inControl } = this;
    this.mouseAim.enabled = inControl && this.play.match?.cameraMode === 'pościgowa';
    // Przez cały lot, w obu kamerach, kursor jest ukryty i uwięziony, żeby nie wyjeżdżał na karty przeglądarki (życzenie usera
    // 2026-07-12). Po stracie samolotu i pod pauzą wraca, bo potrzebują go przyciski. Styl ma sam obraz gry, a nie cała strona.
    this.canvas.style.cursor = inControl ? 'none' : '';
    if (!inControl && document.pointerLockElement) document.exitPointerLock();
  }

  /** Gracz wraca do lotu: bez tego celownik pojawiłby się dopiero po dodatkowym kliknięciu. */
  takeMouse(): void {
    this.refresh();
    this.mouseAim.requestLock();
  }

  /** Scena menu prowadzi kamerę sama. */
  enterMenu(): void {
    this.chase.enabled = false;
    this.refresh();
  }

  leaveMenu(): void {
    this.camera.fov = BASE_FOV; // od razu, bez dojazdu widocznego na początku meczu
    this.camera.updateProjectionMatrix();
    this.chase.enabled = true;
  }

  /** Nowy mecz albo koniec starego: kamera i celownik zaczynają od zera. */
  reset(): void {
    this.cut();
    this.mouseAim.recenter();
  }

  /** Następna klatka zaczyna od nowego ujęcia, bez dojazdu kamery. */
  cut(): void {
    this.chase.reset();
  }

  /** Wołać co klatkę, także w menu. Przy lunecie ten sam ruch ręki przesuwa celownik mniej. */
  updateZoom(dtS: number): void {
    const { camera } = this;
    // w kamerze orbitalnej prawy przycisk obraca widok
    const target = this.buttons.zoom && this.inControl && this.play.match?.cameraMode === 'pościgowa' ? ZOOM_FOV : BASE_FOV;
    if (this.chase.enabled && camera.fov !== target) {
      camera.fov += (target - camera.fov) * -Math.expm1(-dtS / ZOOM_TAU_S);
      if (Math.abs(camera.fov - target) < 0.05) camera.fov = target;
      camera.updateProjectionMatrix();
    }
    this.mouseAim.aimSensitivityScale = camera.fov / BASE_FOV;
  }

  /** Kamera za wskazanym samolotem albo swobodna wokół niego. */
  follow(game: Match, dtS: number, pos: Vector3, quat: Quaternion, vel: Vector3, buffet: number, onGround: boolean): void {
    const { camera } = this;
    if (game.followed && game.followed.distanceTo(pos) > TELEPORT_JUMP_M) this.cut();
    (game.followed ??= new Vector3()).copy(pos);
    if (game.cameraMode === 'orbitalna') this.orbit.update(pos);
    else this.chase.update(dtS, pos, quat, vel, buffet, onGround);
    camera.position.y = Math.max(camera.position.y, this.surfaceM(camera.position.x, camera.position.z) + MIN_ABOVE_SURFACE_M);
  }

  // --- widz ---

  /** Widz ma wolny kursor, bo klika w panel, a pierwsze przeciągnięcie myszą samo włącza swobodną kamerę. */
  setWatching(on: boolean): void {
    this.orbit.lockPointer = !on;
    this.orbit.enabled = on;
  }

  setWatchCamera(game: Match, mode: Match['cameraMode'], planePos: Vector3): void {
    game.cameraMode = mode;
    if (mode === 'orbitalna') this.orbit.startFrom(planePos);
    else this.cut();
  }

  // --- rozglądanie się ---

  /**
   * Trzymany lewy Alt to chwilowa kamera orbitalna (życzenie usera 2026-06-30): mysz obraca widok, a samolot prowadzi klawiatura.
   * Puszczenie wraca do celowania myszą.
   */
  private listenToLookKey(): void {
    const { play } = this;
    window.addEventListener('keydown', (e) => {
      // przytrzymany klawisz powtarza zdarzenie
      if (e.code !== 'AltLeft' || e.repeat || !play.match?.own || play.screenOpen) return;
      e.preventDefault(); // Alt otwiera menu przeglądarki (Firefox) i gubi fokus
      this.look(play.match, true);
    });
    window.addEventListener('keyup', (e) => {
      // zawsze, także gdy w międzyczasie otwarto pauzę: inaczej kamera zostałaby orbitalna
      if (e.code !== 'AltLeft' || !play.match?.own || play.match.cameraMode !== 'orbitalna') return;
      e.preventDefault();
      this.look(play.match, false);
    });
    // Alt+Tab: okno bez fokusu nie dowie się o puszczeniu
    window.addEventListener('blur', () => {
      if (play.match?.own && play.match.cameraMode === 'orbitalna') this.look(play.match, false);
    });
  }

  private look(game: Match, around: boolean): void {
    game.cameraMode = around ? 'orbitalna' : 'pościgowa';
    this.orbit.enabled = around;
    this.refresh();
    if (!around) {
      // od razu, bo puszczenie klawisza to gest; bez tego kursor byłby widoczny aż do kliknięcia. Pod pauzą `refresh` wyłączył celownik
      this.mouseAim.requestLock();
    } else if (!document.pointerLockElement) {
      // kursor nie może wyjechać na karty przeglądarki, zanim gracz zacznie przeciągać
      try {
        void this.canvas.requestPointerLock();
      } catch {
        // odmowa tuż po Esc: mysz przejmie przeciągnięcie w OrbitCamera
      }
    }
  }
}
