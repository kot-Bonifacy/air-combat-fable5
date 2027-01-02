import { Vector3, type PerspectiveCamera, type Quaternion, type Scene, type WebGLRenderer } from 'three';
import {
  DEFAULT_PLANE_TYPE,
  INPUT_HZ,
  MS_TO_KMH,
  feedPowerFrac,
  getForward,
  getUp,
  planeConfigOf,
  vneWarnLevel,
  type InputFrame,
  type LifePhase,
  type PlaneConfig,
  type PlaneState,
  type PlaneType,
} from '@air-combat/shared';
import type { Deflections } from '../control-surfaces';
import type { InputProbe, PilotInput } from '../controls/pilot-input';
import type { PlayState, ViewControl } from '../controls/view-control';
import type { Battlefield } from '../game/battlefield';
import type { OwnPlane } from '../game/own-plane';
import type { GraphicsQuality } from '../graphics-quality';
import { LandingFx } from '../landing-fx';
import type { MenuScene } from '../menu-scene';
import type { MenuScreen } from '../menu/menu-nav';
import type { MenuUI } from '../menu/menu-ui';
import type { PlaneModel } from '../plane-mesh';
import { savePlane } from '../player-settings';
import type { RenderPipeline } from '../render-pipeline';
import type { Session } from '../session/session';
import type { World } from '../world';
import { wreckPose, type DrawnTerrain } from '../wreck-pose';

// Hak `window.__acDebug` dla narzędzi (`tools/gfx-shots.mjs`, `tools/smoke.mjs`) i pomiarów w przeglądarce: odczyt lotu, skryptowe
// stery, stałe kadry. Tylko DEV: `online-main.ts` woła `installAcDebug` pod `import.meta.env.DEV`, więc w produkcji nie ma ani linii stąd.
// Dlatego moduł nie tworzy niczego przy imporcie.

/** Części gry, do których hak ma dostęp. */
export interface DebugGame {
  play: PlayState;
  session: Session;
  input: PilotInput;
  view: ViewControl;
  menu: MenuUI;
  menuScene: MenuScene;
  scene: Scene;
  camera: PerspectiveCamera;
  renderer: WebGLRenderer;
  pipeline: RenderPipeline;
  terrain: DrawnTerrain;
  world: World;
  field: Battlefield;
  surfaceM(x: number, z: number): number;
  setQuality(quality: GraphicsQuality): void;
}

interface AcTelemetrySample {
  /** Zegar telemetrii [s] — suma dt ticków inputu (deterministyczny, nie ścienny). */
  tS: number;
  life: LifePhase;
  iasKmh: number;
  tasKmh: number;
  altM: number;
  /** Prędkość pionowa [m/s] (świat Y). */
  vsMs: number;
  /** Przechył ze znakiem [°] — ta sama konwencja znaku co __acDebug.sample(). */
  bankDeg: number;
  /** Kurs WEKTORA PRĘDKOŚCI [°] (atan2(vx, vz)) — konwencja harnessu zakrętów, nie nosa. */
  headingDeg: number;
  /** Pochylenie nosa [°] (asin forward.y). */
  pitchDeg: number;
  nG: number;
  heat01: number;
  fuel01: number;
  /** Moc z gaźnika 0..1 (ujemne G) i czerwienienie obrazu 0..1 (fizyka v3 L6). */
  feedPower01: number;
  redout01: number;
  throttle: number;
  /** WEP aktywny w tym ticku (dopalacz — fizyka v2 R2). */
  wep: boolean;
  /** Poziom ostrzeżenia Vne: 0 poniżej progu, 1 zbliżanie, 2 przekroczenie (flutter). */
  vneLevel: 0 | 1 | 2;
}
/** Krok skryptu wejścia: pola zdefiniowane nadpisują, niezdefiniowane niosą się z poprzednich. */
interface AcInputStep {
  tS: number;
  throttle?: number;
  pitchUp?: number;
  rollRight?: number;
  yawRight?: number;
  fire?: boolean;
  wep?: boolean;
  /** Żądany indeks pozycji klap (R3) — skrypt E2E ustawia go wprost (bez cyklu klawiszem F). */
  flaps?: number;
}
interface AcInputScript {
  steps: AcInputStep[];
  /** Po tym czasie [s] skrypt wygasa i sterowanie wraca do gracza (gaz zostaje po skrypcie). */
  durationS: number;
}
/** ~60 s historii przy 60 Hz pętli inputu. */
const TELEMETRY_CAP = 60 * INPUT_HZ;
/** Pilot testów w przeglądarce: dostaje gotowy input i może go nadpisać. */
type PilotHook = (input: InputFrame, state: PlaneState) => void;

interface AcDebugSample {
  phase: Session['phase'];
  life: LifePhase;
  iasKmh: number;
  rollRateDegS: number;
  bankDeg: number;
  throttle: number;
  /** Offset celownika względem środka kadru [px] + promień okręgu [px] (model ekranowy). */
  reticleX: number;
  reticleY: number;
  reticleRadiusPx: number;
  /** Kąt kierunku celu od osi kamery [°] — weryfikacja mapy „mocnej krawędzi". */
  aimAngleDeg: number;
  /** Rzut kierunku celu na prawo/górę kamery — weryfikacja znaków (dziób w stronę kursora). */
  aimRightDot: number;
  aimUpDot: number;
}
interface AcStat {
  min: number;
  max: number;
  mean: number;
  first: number;
  last: number;
}
interface AcTelemetryReport {
  nSamples: number;
  t0S: number;
  t1S: number;
  iasKmh: AcStat;
  tasKmh: AcStat;
  altM: AcStat;
  vsMeanMs: number;
  nMeanG: number;
  nMaxG: number;
  bankMeanAbsDeg: number;
  /** Odwinięta zmiana kursu prędkości [°] w oknie — ±360 ≈ pełny okrąg (znak = kierunek). */
  headingDeltaDeg: number;
  heatLast01: number;
  /** Maksymalne grzanie w oknie — WEP dobija do redline (fizyka v2 R2). */
  heatMax01: number;
  /** Czy WEP był aktywny w którejkolwiek próbce okna. */
  wepAny: boolean;
  /** Najwyższy poziom Vne w oknie (2 = flutter urwał/urywał skrzydła). */
  vneMaxLevel: 0 | 1 | 2;
  fuelLast01: number;
  throttleLast: number;
  lifeLast: LifePhase;
}
interface AcDebug {
  sample: () => AcDebugSample | null;
  /** Testowy ruch myszy [px] — pozwala E2E sterować celownikiem bez pointer locka. */
  nudgeReticle: (dxPx: number, dyPx: number) => void;
  /** Wyśrodkuj celownik. */
  recenterReticle: () => void;
  /** Pełny ring-buffer telemetrii (~60 s @ 60 Hz), od najstarszej próbki. */
  telemetry: () => AcTelemetrySample[];
  telemetryClear: () => void;
  /** Agregat okna pomiarowego: ostatnie `sinceS` sekund telemetrii (domyślnie 10). */
  sampleReport: (sinceS?: number) => AcTelemetryReport | null;
  /** Skryptowe sterowanie zamiast pilota (deterministyczne manewry); null odwołuje. */
  overrideInput: (script: AcInputScript | null) => void;
  /** Pilot w pętli zwrotnej (np. lądowanie z `landing-probe.ts`); null oddaje stery. */
  pilot: (fn: PilotHook | null) => void;
  /** Teren i samolot gracza, potrzebne takiemu pilotowi. */
  world: () => { terrain: DrawnTerrain; plane: PlaneConfig };
  /** Dostęp do sceny dla narzędzia zrzutów (`tools/gfx-shots.mjs`): stałe ujęcia i liczniki. */
  gfx: {
    scene: Scene;
    camera: PerspectiveCamera;
    renderer: WebGLRenderer;
    pipeline: RenderPipeline;
    localMesh: () => PlaneModel['object'] | null;
    groundHeightM: (x: number, z: number) => number;
    wreckPose: (at: Vector3, turn: Quaternion) => ReturnType<typeof wreckPose>;
    /** Drzewo z pierwszego zagajnika, tego samego na każdym presecie. */
    grove: () => { x: number; z: number };
    /** Funkcja ustawiająca kadr co klatkę (nadpisuje kamerę i pozy); null oddaje kamerę grze. */
    direct: (fn: (() => void) | null) => void;
    menu: MenuScene;
    /** Otwiera ekran menu z wybranym samolotem. */
    menuUi: (screen: MenuScreen, plane: PlaneType) => void;
    /** Z meczu wprost do menu głównego. */
    leave: () => void;
    localModel: () => PlaneModel | null;
    models: () => PlaneModel[];
    /** Wychylenia sterów w tej klatce; `own` = własny samolot. */
    controls: () => { own: boolean; now: Readonly<Deflections> }[];
    emplacements: Battlefield['gunSites']['views'];
    aaVolley: (index: number, dir: Vector3) => void;
    effects: () => {
      explosions: Battlefield['explosions'];
      sprites: Battlefield['effects'];
      debris: Battlefield['debris'];
      marks: Battlefield['groundMarks'];
      vapor: Battlefield['wingVapor'];
      gunfire: Battlefield['gunfire'];
    };
    landing: () => LandingFx;
    /** Czyści efekty i odgrywa kroki po 1/60 s, po czym zatrzymuje ich czas; null = znów gra. */
    stageEffects: (steps: (() => void)[] | null) => void;
    /** Fale morza od nowa, do pomiaru ich kosztu. */
    recomputeWaves: () => void;
    /** Następna ściana odbić, do pomiaru jej kosztu. */
    redrawReflections: () => void;
    /** Zmiana poziomu w trakcie meczu, bez zapisywania. */
    setQuality: (quality: GraphicsQuality) => void;
  };
}

/** Przechył ze znakiem [°]; dodatni w prawo względem poziomego kursu. */
function bankDegOf({ orientation, velocity }: PlaneState): number {
  const up = getUp(orientation, new Vector3());
  const bankDeg = (Math.acos(Math.min(1, Math.max(-1, up.y))) * 180) / Math.PI;
  return up.x * -velocity.z + up.z * velocity.x > 0 ? bankDeg : -bankDeg;
}

/** Bufor pierścieniowy z ostatnich ok. 60 s lotu. */
class Telemetry {
  private readonly samples: AcTelemetrySample[] = [];
  private writeIdx = 0;
  private clockS = 0;

  record({ predictor, config }: OwnPlane, dtS: number): void {
    this.clockS += dtS;
    const s = predictor.sim.state;
    const fwd = getForward(s.orientation, new Vector3());
    this.samples[this.writeIdx] = {
      tS: this.clockS,
      life: s.life,
      iasKmh: s.iasMs * MS_TO_KMH,
      tasKmh: s.velocity.length() * MS_TO_KMH,
      altM: s.position.y,
      vsMs: s.velocity.y,
      bankDeg: bankDegOf(s),
      headingDeg: (Math.atan2(s.velocity.x, s.velocity.z) * 180) / Math.PI,
      pitchDeg: (Math.asin(Math.min(1, Math.max(-1, fwd.y))) * 180) / Math.PI,
      nG: s.loadFactor,
      heat01: s.engineHeatFrac,
      fuel01: s.fuelFrac,
      feedPower01: feedPowerFrac(s),
      redout01: predictor.sim.gLoadEffects.redoutFactor,
      throttle: s.throttle,
      wep: s.wepActive,
      vneLevel: vneWarnLevel(s.iasMs, config),
    };
    this.writeIdx = (this.writeIdx + 1) % TELEMETRY_CAP;
  }

  clear(): void {
    this.samples.length = 0;
    this.writeIdx = 0;
  }

  /** Od najstarszej próbki. */
  ordered(): AcTelemetrySample[] {
    const { samples, writeIdx } = this;
    return samples.length < TELEMETRY_CAP ? samples.slice() : [...samples.slice(writeIdx), ...samples.slice(0, writeIdx)];
  }

  report(sinceS: number): AcTelemetryReport | null {
    const all = this.ordered();
    const last = all[all.length - 1];
    if (!last) return null;
    const win = all.filter((p) => p.tS >= last.tS - sinceS);
    const first = win[0];
    if (!first) return null;
    let headingDeltaDeg = 0;
    let prevHeadingDeg = first.headingDeg;
    let vsSum = 0;
    let nSum = 0;
    let nMax = -Infinity;
    let bankAbsSum = 0;
    let heatMax = 0;
    let wepAny = false;
    let vneMax: 0 | 1 | 2 = 0;
    for (const p of win) {
      // odwijanie kursu: krok między próbkami (60 Hz) jest zawsze ≪ 180°
      let d = p.headingDeg - prevHeadingDeg;
      if (d > 180) d -= 360;
      if (d < -180) d += 360;
      headingDeltaDeg += d;
      prevHeadingDeg = p.headingDeg;
      vsSum += p.vsMs;
      nSum += p.nG;
      nMax = Math.max(nMax, p.nG);
      bankAbsSum += Math.abs(p.bankDeg);
      heatMax = Math.max(heatMax, p.heat01);
      if (p.wep) wepAny = true;
      if (p.vneLevel > vneMax) vneMax = p.vneLevel;
    }
    return {
      nSamples: win.length,
      t0S: first.tS,
      t1S: last.tS,
      iasKmh: statOf(win.map((p) => p.iasKmh)),
      tasKmh: statOf(win.map((p) => p.tasKmh)),
      altM: statOf(win.map((p) => p.altM)),
      vsMeanMs: vsSum / win.length,
      nMeanG: nSum / win.length,
      nMaxG: nMax,
      bankMeanAbsDeg: bankAbsSum / win.length,
      headingDeltaDeg,
      heatLast01: last.heat01,
      heatMax01: heatMax,
      wepAny,
      vneMaxLevel: vneMax,
      fuelLast01: last.fuel01,
      throttleLast: last.throttle,
      lifeLast: last.life,
    };
  }
}

function statOf(xs: readonly number[]): AcStat {
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (const x of xs) {
    min = Math.min(min, x);
    max = Math.max(max, x);
    sum += x;
  }
  return { min, max, mean: sum / xs.length, first: xs[0] ?? 0, last: xs[xs.length - 1] ?? 0 };
}

/** Skryptowe stery zamiast pilota i telemetria po każdym kroku. */
class ScriptedPilot implements InputProbe {
  hook: PilotHook | null = null;
  private script: AcInputScript | null = null;
  private elapsedS = 0;
  private baseThrottle = 0.8;

  constructor(
    private readonly keyboard: PilotInput['keyboard'],
    private readonly telemetry: Telemetry,
  ) {}

  run(script: AcInputScript | null): void {
    this.script = script?.steps.length ? { durationS: script.durationS, steps: [...script.steps].sort((a, b) => a.tS - b.tS) } : null;
    if (!this.script) return;
    this.elapsedS = 0;
    this.baseThrottle = this.keyboard.throttle;
  }

  /**
   * Pola kroków niosą się do przodu. Po `durationS` stery wracają do gracza, a gaz zostaje taki jak w skrypcie: skok do gazu sprzed
   * skryptu psułby pomiar tuż po manewrze.
   */
  steer(input: InputFrame, own: OwnPlane, dtS: number): boolean {
    const { script } = this;
    if (!script) return false;
    this.elapsedS += dtS;
    Object.assign(input, { throttle: this.baseThrottle, pitchUp: 0, rollRight: 0, yawRight: 0, fire: false, wep: false });
    own.flapIndex = 0;
    for (const { tS, flaps, ...sticks } of script.steps) {
      if (tS > Math.min(this.elapsedS, script.durationS)) break;
      for (const [key, value] of Object.entries(sticks)) if (value !== undefined) Object.assign(input, { [key]: value });
      if (flaps !== undefined) own.flapIndex = flaps;
    }
    if (this.elapsedS >= script.durationS) {
      this.script = null;
      this.keyboard.throttle = input.throttle;
    }
    return true;
  }

  adjust(input: InputFrame, state: PlaneState): void {
    this.hook?.(input, state);
  }

  record(own: OwnPlane, dtS: number): void {
    this.telemetry.record(own, dtS);
  }
}

/** Zakłada hak i oddaje funkcję do wołania tuż przed rysowaniem klatki, po grze i kamerze. */
export function installAcDebug(game: DebugGame): () => void {
  const { play, session, input, view, menu, menuScene, scene, camera, renderer, pipeline, terrain, world, field } = game;
  const { mouseAim } = view;
  const { gunSites } = field;
  const telemetry = new Telemetry();
  const pilot = new ScriptedPilot(input.keyboard, telemetry);
  input.probe = pilot;
  /** Reżyser kadru: nadpisuje kamerę i pozy co klatkę. */
  let director: (() => void) | null = null;

  const debug: AcDebug = {
    sample: () => {
      const predictor = play.match?.own?.predictor;
      if (!predictor?.ready) return null;
      const s = predictor.sim.state;
      const off = mouseAim.debugOffsetPx();
      const aim = mouseAim.aimDirection(new Vector3());
      const camFwd = camera.getWorldDirection(new Vector3());
      const camRight = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
      const camUp = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();
      const aimAngleDeg =
        (Math.acos(Math.min(1, Math.max(-1, aim.dot(camFwd)))) * 180) / Math.PI;
      return {
        phase: session.phase,
        life: s.life,
        iasKmh: s.iasMs * MS_TO_KMH,
        rollRateDegS: (s.angularRates.roll * 180) / Math.PI,
        bankDeg: bankDegOf(s),
        throttle: s.throttle,
        reticleX: off.x,
        reticleY: off.y,
        reticleRadiusPx: off.radiusPx,
        aimAngleDeg,
        aimRightDot: aim.dot(camRight),
        aimUpDot: aim.dot(camUp),
      };
    },
    nudgeReticle: (dxPx, dyPx) => mouseAim.nudge(dxPx, dyPx),
    recenterReticle: () => mouseAim.recenter(),
    telemetry: () => telemetry.ordered(),
    telemetryClear: () => telemetry.clear(),
    sampleReport: (sinceS = 10) => telemetry.report(sinceS),
    overrideInput: (script) => pilot.run(script),
    pilot: (fn) => {
      pilot.hook = fn;
    },
    world: () => ({ terrain, plane: play.match?.own?.config ?? planeConfigOf(DEFAULT_PLANE_TYPE) }),
    gfx: {
      scene,
      camera,
      renderer,
      pipeline,
      localMesh: () => play.match?.ownView?.model.object ?? null,
      groundHeightM: game.surfaceM,
      wreckPose: (at, turn) => wreckPose(terrain, at, turn),
      grove: () => scene.getObjectByName('forest_impostor')?.userData.grove as { x: number; z: number },
      direct: (fn) => {
        director = fn;
      },
      menu: menuScene,
      menuUi: (screen, plane) => {
        savePlane(plane);
        menu.open(screen);
      },
      leave: () => {
        session.leave('main');
      },
      localModel: () => play.match?.ownView?.model ?? null,
      models: () => [...(play.match?.fleet ?? [])].map((plane) => plane.model),
      controls: () => [...(play.match?.fleet ?? [])].map((plane) => ({ own: plane === play.match?.ownView, now: { ...plane.controls.now } })),
      emplacements: gunSites.views,
      aaVolley: (index, dir) => gunSites.volley(index, 1, 6, dir, camera.position),
      effects: () => {
        const { explosions, effects, debris, groundMarks, wingVapor, gunfire } = field;
        return { explosions, sprites: effects, debris, marks: groundMarks, vapor: wingVapor, gunfire };
      },
      landing: () => play.match?.ownView?.landing ?? new LandingFx(),
      recomputeWaves: world.recomputeWaves,
      redrawReflections: world.redrawReflections,
      setQuality: game.setQuality,
      stageEffects: (steps) => {
        field.staged = steps !== null;
        field.clearEffects();
        for (const step of steps ?? []) {
          step();
          field.stepEffects(1 / 60);
        }
      },
    },
  };
  (window as Window & { __acDebug?: AcDebug }).__acDebug = debug;

  return () => {
    director?.();
    if (field.staged) field.stepEffects(0); // sortowanie i wstęgi zależą od kamery ujęcia
  };
}
