import { t, type MessageKey } from '../i18n';
import { arrow, button, el, icon } from '../menu/menu-parts';
import { clock } from '../menu/replay-list';
import { WatchBar, setText, type WatchControls, type WatchState } from './watch-bar';

// Panel odtwarzacza: do panelu widza (`watch-bar.ts`) dokłada oś czasu ze znacznikami strat, przewijanie i tempo.

export interface ReplayControls extends WatchControls {
  togglePlay(): void;
  /** `settle` = koniec przewijania, a nie jego środek. */
  seek(timeS: number, settle: boolean): void;
  changeSpeed(step: -1 | 1): void;
}

export interface ReplayMark {
  timeS: number;
  label: string;
  /** `good` = sukces strony gracza, `bad` = jej strata. */
  tone: 'good' | 'bad' | 'plain';
}

export interface ReplayBarState extends WatchState {
  timeS: number;
  playing: boolean;
  ended: boolean;
  speed: number;
}

const SKIP_S = 5;
const FINE_SKIP_S = 1;
/** Kliknięty znacznik pokazuje, jak do tego doszło. */
const MARK_LEAD_S = 4;
/** Odstęp skoków przy przytrzymanej strzałce. */
const REPEAT_MS = 120;

export class ReplayBar extends WatchBar {
  private readonly track = el('div', 'replay-track');
  private readonly fill = el('div', 'replay-fill');
  private readonly tip = el('div', 'replay-tip');
  private readonly clock = el('span', 'replay-clock');
  private readonly speed = el('span', 'menu-value');
  private readonly play: HTMLButtonElement;
  private timeS = 0;
  private playIcon = '';
  private dragging = false;
  private repeatedAtMs = 0;

  protected override get exitLabel(): MessageKey {
    return 'replay.exit';
  }

  constructor(
    private readonly controls: ReplayControls,
    private readonly durationS: number,
    marks: readonly ReplayMark[],
  ) {
    super(controls);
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
    this.assemble(
      [this.track],
      buttons,
      [this.picker('replay.speed', this.speed, (step) => controls.changeSpeed(step))],
      [
        [[t('replay.key.space')], 'replay.pause'],
        [[arrow('left'), arrow('right')], 'replay.skip'],
        [[arrow('up'), arrow('down')], 'replay.speed'],
      ],
    );
    Object.assign(this.keys, {
      Space: () => controls.togglePlay(),
      ArrowUp: () => controls.changeSpeed(1),
      ArrowDown: () => controls.changeSpeed(-1),
      Home: () => controls.seek(0, true),
      Escape: () => controls.exit(),
      Backspace: () => controls.exit(),
    });
    window.addEventListener(
      'keyup',
      (e) => {
        // koniec przewijania przytrzymaną strzałką
        if (this.repeatedAtMs > 0 && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) this.controls.seek(this.timeS, true);
        this.repeatedAtMs = 0;
      },
      { signal: this.signal },
    );
  }

  /** Co klatkę. */
  update(state: ReplayBarState): void {
    this.timeS = state.timeS;
    this.fill.style.width = `${((state.timeS / this.durationS) * 100).toFixed(3)}%`;
    setText(this.clock, `${clock(state.timeS)} / ${clock(this.durationS)}`);
    setText(this.speed, `${state.speed.toLocaleString()}×`);

    const name = state.ended ? 'again' : state.playing ? 'pause' : 'play';
    if (name !== this.playIcon) {
      this.playIcon = name;
      this.play.replaceChildren(icon(name));
      const label = t(state.ended ? 'replay.again' : state.playing ? 'replay.pause' : 'replay.play');
      this.play.title = label;
      this.play.setAttribute('aria-label', label);
    }
    this.show(state, !state.playing || this.dragging);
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

  protected override onKey(e: KeyboardEvent): boolean {
    if (super.onKey(e)) return true;
    if (e.code !== 'ArrowLeft' && e.code !== 'ArrowRight') return false;
    this.consume(e);
    if (e.repeat && performance.now() - this.repeatedAtMs < REPEAT_MS) return true;
    if (e.repeat) this.repeatedAtMs = performance.now();
    this.skip((e.code === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? FINE_SKIP_S : SKIP_S), !e.repeat);
    return true;
  }
}
