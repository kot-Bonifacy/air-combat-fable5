import { Vector3, type PerspectiveCamera } from 'three';
import { INPUT_HZ, getForward, type EntitySnapshot, type InputFrame, type PlaneState } from '@air-combat/shared';
import type { OwnPlane } from '../game/own-plane';
import { KeyboardInput } from '../input';
import type { PlayState, ViewControl } from './view-control';

// Klawiatura i mysz gracza zamienione na `InputFrame`, 60 razy na sekundę niezależnie od liczby klatek.

const INPUT_DT_S = 1 / INPUT_HZ;
/** Po dłuższej przerwie gra nie nadrabia całej. */
const MAX_BACKLOG_S = 0.25;
/** Gaz na początku meczu. */
const START_THROTTLE = 0.8;

/** Dokąd idzie gotowy input. */
export interface InputSink {
  sendInput(input: InputFrame): void;
  readonly latestSnapshot?: { readonly serverTick: number };
}

/** Podmiana sterów w testach w przeglądarce (`debug/ac-debug.ts`); w grze jej nie ma. */
export interface InputProbe {
  /** Przed odczytem myszy; true = tym krokiem steruje skrypt, a nie gracz. */
  steer(input: InputFrame, own: OwnPlane, dtS: number): boolean;
  /** Gotowy input tuż przed wysłaniem. */
  adjust(input: InputFrame, state: PlaneState): void;
  /** Po kroku predykcji. */
  record(own: OwnPlane, dtS: number): void;
}

const nose = new Vector3();
const aim = new Vector3();

export class PilotInput {
  /** Ostatni input; ten sam obiekt przez całą grę. */
  readonly frame: InputFrame = {
    sequence: 0,
    ackServerTick: 0,
    throttle: START_THROTTLE,
    pitchUp: 0,
    rollRight: 0,
    yawRight: 0,
    fire: false,
    wep: false,
    flaps: 0,
    gear: false,
    aimX: 0,
    aimY: 0,
    aimZ: 1,
  };
  probe: InputProbe | null = null;
  readonly keyboard = new KeyboardInput(window);
  private spaceHeld = false;
  private backlogS = 0;

  constructor(
    private readonly view: ViewControl,
    private readonly camera: PerspectiveCamera,
    private readonly play: PlayState,
  ) {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !e.defaultPrevented) this.spaceHeld = true;
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') this.spaceHeld = false;
    });
    window.addEventListener('blur', () => {
      this.spaceHeld = false; // okno bez fokusu nie dowie się o puszczeniu
    });
  }

  /** Inaczej rewanż zaczynałby się na gazie z końca poprzedniego lotu. */
  startMatch(): void {
    this.keyboard.throttle = START_THROTTLE;
  }

  /** Pierwszy stan z serwera: gaz zaczyna od niego, a klawisze wciśnięte wcześniej (w menu) przepadają. */
  takeOver({ throttle }: EntitySnapshot): void {
    this.keyboard.throttle = throttle;
    this.keyboard.consumeGearToggle();
    this.keyboard.consumeFlapCycle();
  }

  /** Kroki, które zmieściły się w klatce; `own` = null, gdy gracz tylko ogląda. Oddaje ułamek kroku, który jeszcze nie minął. */
  advance(own: OwnPlane | null, sink: InputSink | null, dtS: number): number {
    this.backlogS = Math.min(this.backlogS + dtS, MAX_BACKLOG_S);
    while (this.backlogS >= INPUT_DT_S) {
      // przed pierwszym snapshotem nie znamy gazu ani podwozia: po powrocie do meczu domyślne wartości ruszyłyby samolot stojący na
      // lotnisku albo schowały podwozie w podejściu
      if (own?.predictor.ready && sink) this.step(own, sink);
      this.backlogS -= INPUT_DT_S;
    }
    return this.backlogS / INPUT_DT_S;
  }

  private step(own: OwnPlane, sink: InputSink): void {
    const { frame, keyboard, probe } = this;
    const { predictor } = own;
    keyboard.update(INPUT_DT_S);
    frame.throttle = keyboard.throttle;
    frame.pitchUp = keyboard.pitchDeflection;
    frame.rollRight = keyboard.rollDeflection;
    frame.yawRight = keyboard.yawDeflection;
    frame.fire = this.firing;
    frame.wep = keyboard.wepHeld;
    const scripted = probe?.steer(frame, own, INPUT_DT_S) ?? false;

    this.aimFrom(predictor.sim.state, scripted);
    frame.aimX = aim.x;
    frame.aimY = aim.y;
    frame.aimZ = aim.z;

    if (!scripted && keyboard.consumeFlapCycle()) own.nextFlaps();
    frame.flaps = own.flapIndex;
    if (keyboard.consumeGearToggle()) own.gearDown = !own.gearDown;
    frame.gear = own.gearDown;

    frame.sequence++;
    frame.ackServerTick = sink.latestSnapshot?.serverTick ?? 0; // z tego serwer liczy cofnięcie celów dla strzelca
    probe?.adjust(frame, predictor.sim.state);
    sink.sendInput(frame);
    predictor.predict(frame, frame.sequence);
    probe?.record(own, INPUT_DT_S);
  }

  private get firing(): boolean {
    if (this.play.screenOpen) return false;
    return (this.view.mouseAim.locked && this.view.buttons.trigger) || this.spaceHeld;
  }

  /**
   * Cel to punkt świata pod celownikiem: nos dolatuje do niego i staje. Klawisze sterują wprost, więc wtedy celem jest nos, a celownik
   * przy następnym przejęciu sterów zaczyna od nosa, bez nagłej zmiany kierunku lotu.
   */
  private aimFrom(state: PlaneState, scripted: boolean): void {
    const { mouseAim } = this.view;
    const { pitchUp, rollRight, yawRight } = this.frame;
    getForward(state.orientation, nose);
    if (!scripted && mouseAim.steering && pitchUp === 0 && rollRight === 0 && yawRight === 0) {
      mouseAim.advance(this.camera, nose);
      mouseAim.aimDirection(aim);
    } else {
      mouseAim.recenter();
      aim.copy(nose);
    }
  }
}
