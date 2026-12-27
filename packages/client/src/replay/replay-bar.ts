import './replay.css';
import { t, type MessageKey } from '../i18n';
import { arrow, button, el, icon, text } from '../menu/menu-parts';
import { clock } from '../menu/replay-list';

// Panel odtwarzacza: oś czasu ze znacznikami strat, przyciski, tempo, oglądany pilot i podpowiedzi klawiszy. Przygasa, gdy film
// idzie, a gracz niczego nie rusza. Sam niczego nie rozstrzyga: czyta `ReplayBarState` i woła `ReplayControls`.

export interface ReplayControls {
  togglePlay(): void;
  /** `settle` = koniec przewijania, a nie jego środek. */
  seek(timeS: number, settle: boolean): void;
  changeSpeed(step: -1 | 1): void;
  changePilot(step: -1 | 1): void;
  toggleCamera(): void;
  click(): void;
  exit(): void;
}

export interface ReplayMark {
  timeS: number;
  label: string;
  /** `good` = sukces strony gracza, `bad` = jej strata. */
  tone: 'good' | 'bad' | 'plain';
}

export interface ReplayBarState {
  timeS: number;
  playing: boolean;
  ended: boolean;
  speed: number;
  camera: MessageKey;
  pilot: string;
  /** Samolot i poziom bota. */
  plane: string;
  colorCss: string;
  /** Prędkość, wysokość, przeciążenie, zapasy; po stracie samolotu jedno słowo. */
  data: readonly string[];
}

const SKIP_S = 5;
const FINE_SKIP_S = 1;
/** Kliknięty znacznik pokazuje, jak do tego doszło. */
const MARK_LEAD_S = 4;
const IDLE_MS = 3000;
/** Odstęp skoków przy przytrzymanej strzałce. */
const REPEAT_MS = 120;

export class ReplayBar {
  private readonly root = el('div', 'replay');
  private readonly track = el('div', 'replay-track');
  private readonly fill = el('div', 'replay-fill');
  private readonly tip = el('div', 'replay-tip');
  private readonly clock = el('span', 'replay-clock');
  private readonly pilot = el('span', 'replay-pilot-name');
  private readonly plane = el('span', 'replay-pilot-plane');
  private readonly mark = el('i', 'replay-pilot-mark');
  private readonly data = el('div', 'replay-data');
  private readonly speed = el('span', 'menu-value');
  private readonly camera = el('span', 'menu-value');
  private readonly play: HTMLButtonElement;
  private readonly listeners = new AbortController();
  private timeS = 0;
  private playIcon = '';
  private dragging = false;
  private activeAtMs = performance.now();
  private repeatedAtMs = 0;
  private clean = false;

  constructor(
    private readonly controls: ReplayControls,
    private readonly durationS: number,
    marks: readonly ReplayMark[],
  ) {
    this.play = this.iconButton('pause', 'replay.pause', () => controls.togglePlay());
    this.play.classList.add('replay-play');
    this.buildTrack(marks);
    const buttons = el('div', 'replay-buttons');
    buttons.append(
      this.iconButton('back', 'replay.back5', () => this.skip(-SKIP_S)),
      this.play,
      this.iconButton('forward', 'replay.forward5', () => this.skip(SKIP_S)),
      this.clock,
    );
    const pilot = el('div', 'replay-pilot');
    const name = el('div', 'replay-pilot-card');
    name.append(this.mark, this.pilot, this.plane);
    pilot.append(
      this.stepButton(-1, 'replay.previousPilot', () => controls.changePilot(-1)),
      name,
      this.stepButton(1, 'replay.nextPilot', () => controls.changePilot(1)),
    );
    const options = el('div', 'replay-options');
    options.append(
      this.picker('replay.speed', this.speed, (step) => controls.changeSpeed(step)),
      this.picker('replay.camera', this.camera, () => controls.toggleCamera()),
    );
    const row = el('div', 'replay-row');
    row.append(buttons, pilot, options);
    this.root.append(this.data, this.track, row, this.hints());
    document.body.append(this.root);
    document.body.classList.add('replaying');

    const { signal } = this.listeners;
    // przed sterowaniem lotem, które zużywa strzałki, Q i E
    window.addEventListener('keydown', (e) => this.onKey(e), { signal, capture: true });
    window.addEventListener(
      'keyup',
      (e) => {
        // koniec przewijania przytrzymaną strzałką
        if (this.repeatedAtMs > 0 && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) this.controls.seek(this.timeS, true);
        this.repeatedAtMs = 0;
      },
      { signal },
    );
    for (const type of ['pointermove', 'pointerdown', 'wheel'] as const)
      window.addEventListener(type, () => (this.activeAtMs = performance.now()), { signal, passive: true });
  }

  dispose(): void {
    this.listeners.abort();
    this.root.remove();
    document.body.classList.remove('replaying', 'replay-idle', 'replay-clean');
  }

  /** Co klatkę. */
  update(state: ReplayBarState): void {
    this.timeS = state.timeS;
    this.fill.style.width = `${((state.timeS / this.durationS) * 100).toFixed(3)}%`;
    setText(this.clock, `${clock(state.timeS)} / ${clock(this.durationS)}`);
    setText(this.speed, `${state.speed.toLocaleString()}×`);
    setText(this.camera, t(state.camera));
    setText(this.pilot, state.pilot);
    setText(this.plane, state.plane);
    this.mark.style.background = state.colorCss;
    while (this.data.childElementCount < state.data.length) this.data.append(el('span', ''));
    [...this.data.children].forEach((cell, i) => setText(cell, state.data[i] ?? ''));

    const name = state.ended ? 'again' : state.playing ? 'pause' : 'play';
    if (name !== this.playIcon) {
      this.playIcon = name;
      this.play.replaceChildren(icon(name));
      const label = t(state.ended ? 'replay.again' : state.playing ? 'replay.pause' : 'replay.play');
      this.play.title = label;
      this.play.setAttribute('aria-label', label);
    }
    const idle = state.playing && !this.dragging && performance.now() - this.activeAtMs > IDLE_MS && !this.root.matches(':hover');
    document.body.classList.toggle('replay-idle', idle);
  }

  // --- oś czasu ---

  private buildTrack(marks: readonly ReplayMark[]): void {
    const { track, tip } = this;
    track.setAttribute('role', 'slider');
    track.setAttribute('aria-label', t('replay.timeline'));
    const line = el('div', 'replay-line');
    line.append(this.fill);
    track.append(line);
    for (const mark of marks) {
      const pin = button(`replay-pin is-${mark.tone}`, '', () => {
        this.controls.click();
        this.controls.seek(mark.timeS - MARK_LEAD_S, true);
      });
      pin.tabIndex = -1;
      pin.style.left = `${((mark.timeS / this.durationS) * 100).toFixed(3)}%`;
      pin.setAttribute('aria-label', mark.label);
      pin.addEventListener('pointerdown', (e) => e.stopPropagation());
      pin.addEventListener('pointermove', (e) => {
        e.stopPropagation();
        this.showTip(mark.timeS, mark.label);
      });
      track.append(pin);
    }
    track.append(tip);
    const timeAt = (e: PointerEvent): number => {
      const box = track.getBoundingClientRect();
      return Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * this.durationS;
    };
    track.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      track.setPointerCapture(e.pointerId);
      this.dragging = true;
      this.controls.seek(timeAt(e), false);
    });
    track.addEventListener('pointermove', (e) => {
      this.showTip(timeAt(e));
      if (this.dragging) this.controls.seek(timeAt(e), false);
    });
    const release = (e: PointerEvent): void => {
      if (!this.dragging) return;
      this.dragging = false;
      this.controls.seek(timeAt(e), true);
    };
    track.addEventListener('pointerup', release);
    track.addEventListener('pointercancel', release);
    track.addEventListener('pointerleave', () => tip.classList.remove('show'));
  }

  private showTip(timeS: number, label = ''): void {
    const { tip } = this;
    tip.style.left = `${((timeS / this.durationS) * 100).toFixed(3)}%`;
    setText(tip, label ? `${clock(timeS)}  ${label}` : clock(timeS));
    tip.classList.add('show');
  }

  private skip(seconds: number, settle = true): void {
    this.timeS = Math.min(this.durationS, Math.max(0, this.timeS + seconds));
    this.controls.seek(this.timeS, settle);
  }

  // --- klawisze ---

  private onKey(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
    this.activeAtMs = performance.now();
    const { controls } = this;
    // Esc otwiera listę powtórek, a ta nie może dostać tego samego naciśnięcia
    const use = (): void => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      use();
      if (e.repeat && performance.now() - this.repeatedAtMs < REPEAT_MS) return;
      if (e.repeat) this.repeatedAtMs = performance.now();
      this.skip((e.code === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? FINE_SKIP_S : SKIP_S), !e.repeat);
      return;
    }
    const run: Record<string, () => void> = {
      Space: () => controls.togglePlay(),
      ArrowUp: () => controls.changeSpeed(1),
      ArrowDown: () => controls.changeSpeed(-1),
      KeyQ: () => controls.changePilot(-1),
      KeyE: () => controls.changePilot(1),
      KeyC: () => controls.toggleCamera(),
      KeyH: () => this.setClean(!this.clean),
      Home: () => controls.seek(0, true),
      Escape: () => (this.clean ? this.setClean(false) : controls.exit()),
      Backspace: () => (this.clean ? this.setClean(false) : controls.exit()),
    };
    const action = run[e.code];
    if (!action) return;
    use();
    if (e.repeat) return;
    controls.click();
    action();
  }

  /** Sam obraz, bez żadnych napisów. */
  private setClean(on: boolean): void {
    this.clean = on;
    document.body.classList.toggle('replay-clean', on);
  }

  private hints(): HTMLElement {
    const row = el('div', 'replay-hints');
    const hint = (keys: (string | HTMLElement)[], label: MessageKey, run?: () => void): void => {
      const node = run ? this.button('replay-hint', run) : el('span', 'replay-hint');
      const key = el('kbd', '');
      key.append(...keys);
      node.append(key, t(label));
      row.append(node);
    };
    hint([t('replay.key.space')], 'replay.pause');
    hint([arrow('left'), arrow('right')], 'replay.skip');
    hint([arrow('up'), arrow('down')], 'replay.speed');
    hint(['Q E'], 'replay.pilot');
    hint(['C'], 'replay.camera');
    hint(['Tab'], 'sb.title');
    hint(['H'], 'replay.hide', () => this.setClean(true));
    hint(['Esc'], 'replay.exit', () => this.controls.exit());
    return row;
  }

  // --- przyciski ---

  /** Przycisk nie bierze fokusu, bo Spacja by go wtedy „kliknęła”. */
  private button(className: string, run: () => void): HTMLButtonElement {
    const b = button(className, '', () => {
      this.controls.click();
      run();
    });
    b.tabIndex = -1;
    b.addEventListener('mousedown', (e) => e.preventDefault());
    return b;
  }

  private iconButton(name: Parameters<typeof icon>[0], label: MessageKey, run: () => void): HTMLButtonElement {
    const b = this.button('replay-icon', run);
    b.append(icon(name));
    b.title = t(label);
    b.setAttribute('aria-label', t(label));
    return b;
  }

  private stepButton(step: -1 | 1, label: MessageKey, run: () => void): HTMLButtonElement {
    const b = this.button('menu-step', run);
    b.append(arrow(step < 0 ? 'left' : 'right'));
    b.title = t(label);
    b.setAttribute('aria-label', t(label));
    return b;
  }

  private picker(label: MessageKey, value: HTMLElement, change: (step: -1 | 1) => void): HTMLElement {
    const node = el('div', 'replay-option');
    node.append(
      text('span', 'replay-label', t(label)),
      this.stepButton(-1, 'menu.previous', () => change(-1)),
      value,
      this.stepButton(1, 'menu.next', () => change(1)),
    );
    return node;
  }
}

function setText(node: Element, content: string): void {
  if (node.textContent !== content) node.textContent = content;
}
