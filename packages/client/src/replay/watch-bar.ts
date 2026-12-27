import './replay.css';
import { t, type MessageKey } from '../i18n';
import { arrow, button, el, icon, text } from '../menu/menu-parts';

// Panel widza na dole ekranu: oglądany pilot, jego przyrządy, kamera i podpowiedzi klawiszy. Tak wygląda mecz na żywo, a powtórka
// dokłada do tego oś czasu (`replay-bar.ts`). Przygasa, gdy gracz niczego nie rusza. Sam niczego nie rozstrzyga: czyta
// `WatchState` i woła `WatchControls`.

export interface WatchControls {
  changePilot(step: -1 | 1): void;
  toggleCamera(): void;
  click(): void;
  exit(): void;
}

export interface WatchState {
  camera: MessageKey;
  pilot: string;
  /** Samolot i poziom bota. */
  plane: string;
  colorCss: string;
  /** Prędkość, wysokość, przeciążenie, zapasy; po stracie samolotu jedno słowo. */
  data: readonly string[];
}

const IDLE_MS = 3000;

export type Hint = readonly [keys: (string | HTMLElement)[], label: MessageKey, run?: () => void];

export abstract class WatchBar {
  protected readonly root = el('div', 'replay');
  private readonly pilot = el('span', 'replay-pilot-name');
  private readonly plane = el('span', 'replay-pilot-plane');
  private readonly mark = el('i', 'replay-pilot-mark');
  private readonly data = el('div', 'replay-data');
  private readonly camera = el('span', 'menu-value');
  private readonly listeners = new AbortController();
  protected readonly signal = this.listeners.signal;
  protected activeAtMs = performance.now();
  protected clean = false;
  /** Klawisze wspólne; powtórka dokłada swoje. */
  protected readonly keys: Record<string, () => void>;

  protected constructor(private readonly host: WatchControls) {
    this.keys = {
      KeyQ: () => host.changePilot(-1),
      KeyE: () => host.changePilot(1),
      KeyC: () => host.toggleCamera(),
      KeyH: () => this.setClean(!this.clean),
    };
    // przed sterowaniem lotem, które zużywa strzałki, Q i E
    window.addEventListener('keydown', (e) => this.onKey(e), { signal: this.signal, capture: true });
    for (const type of ['pointermove', 'pointerdown', 'wheel'] as const)
      window.addEventListener(type, () => (this.activeAtMs = performance.now()), { signal: this.signal, passive: true });
  }

  /** Składa panel: `above` stoi nad rzędem przycisków, `left` i `options` po bokach pilota. */
  protected assemble(above: readonly HTMLElement[], left: HTMLElement, options: readonly HTMLElement[], hints: readonly Hint[]): void {
    const { host } = this;
    const pilot = el('div', 'replay-pilot');
    const name = el('div', 'replay-pilot-card');
    name.append(this.mark, this.pilot, this.plane);
    pilot.append(
      this.stepButton(-1, 'replay.previousPilot', () => host.changePilot(-1)),
      name,
      this.stepButton(1, 'replay.nextPilot', () => host.changePilot(1)),
    );
    const right = el('div', 'replay-options');
    right.append(...options, this.picker('replay.camera', this.camera, () => host.toggleCamera()));
    const row = el('div', 'replay-row');
    row.append(left, pilot, right);
    this.root.append(this.data, ...above, row, this.hints(hints));
    document.body.append(this.root);
    document.body.classList.add('replaying');
  }

  dispose(): void {
    this.listeners.abort();
    this.root.remove();
    document.body.classList.remove('replaying', 'replay-idle', 'replay-clean');
  }

  protected show(state: WatchState, busy: boolean): void {
    setText(this.camera, t(state.camera));
    setText(this.pilot, state.pilot);
    setText(this.plane, state.plane);
    this.mark.style.background = state.colorCss;
    while (this.data.childElementCount < state.data.length) this.data.append(el('span', ''));
    [...this.data.children].forEach((cell, i) => setText(cell, state.data[i] ?? ''));
    const idle = !busy && performance.now() - this.activeAtMs > IDLE_MS && !this.root.matches(':hover');
    document.body.classList.toggle('replay-idle', idle);
  }

  // --- klawisze ---

  /** Zwraca true, gdy klawisz jest już załatwiony. */
  protected onKey(e: KeyboardEvent): boolean {
    // na meczu może leżeć pauza albo wyniki: wtedy klawisze należą do nich
    if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || document.body.classList.contains('panel-open')) return true;
    this.activeAtMs = performance.now();
    const leavesClean = this.clean && (e.code === 'Escape' || e.code === 'Backspace');
    const action = leavesClean ? () => this.setClean(false) : this.keys[e.code];
    if (!action) return false;
    this.consume(e);
    if (e.repeat) return true;
    this.host.click();
    action();
    return true;
  }

  /** Esc otwiera listę powtórek, a ta nie może dostać tego samego naciśnięcia. */
  protected consume(e: KeyboardEvent): void {
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  /** Sam obraz, bez żadnych napisów. */
  protected setClean(on: boolean): void {
    this.clean = on;
    document.body.classList.toggle('replay-clean', on);
  }

  private hints(own: readonly Hint[]): HTMLElement {
    const row = el('div', 'replay-hints');
    const all: Hint[] = [
      ...own,
      [['Q E'], 'replay.pilot'],
      [['C'], 'replay.camera'],
      [['Tab'], 'sb.title'],
      [['H'], 'replay.hide', () => this.setClean(true)],
      [['Esc'], this.exitLabel, () => this.host.exit()],
    ];
    for (const [keys, label, run] of all) {
      const node = run ? this.button('replay-hint', run) : el('span', 'replay-hint');
      const key = el('kbd', '');
      key.append(...keys);
      node.append(key, t(label));
      row.append(node);
    }
    return row;
  }

  protected abstract readonly exitLabel: MessageKey;

  // --- przyciski ---

  /** Przycisk nie bierze fokusu, bo Spacja by go wtedy „kliknęła”. */
  protected button(className: string, run: () => void): HTMLButtonElement {
    const b = button(className, '', () => {
      this.host.click();
      run();
    });
    b.tabIndex = -1;
    b.addEventListener('mousedown', (e) => e.preventDefault());
    return b;
  }

  protected iconButton(name: Parameters<typeof icon>[0], label: MessageKey, run: () => void): HTMLButtonElement {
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

  protected picker(label: MessageKey, value: HTMLElement, change: (step: -1 | 1) => void): HTMLElement {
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

export function setText(node: Element, content: string): void {
  if (node.textContent !== content) node.textContent = content;
}

/** Mecz oglądany na żywo: bez osi czasu, a Esc otwiera pauzę, jak w locie. */
export class LiveBar extends WatchBar {
  protected override get exitLabel(): MessageKey {
    return 'observe.exit';
  }

  constructor(controls: WatchControls) {
    super(controls);
    this.assemble([], text('span', 'replay-live', t('observe.live')), [], []);
  }

  /** Co klatkę. */
  update(state: WatchState): void {
    this.show(state, false);
  }
}
