import { BarLevel } from './loading-progress';
import { suspendPanels } from './menu/panel';

// Ekran wczytywania z index.html: sam pasek postępu, przy pierwszym wczytaniu strony na grafice tytułowej, a później
// (początek meczu, powtórka, zmiana jakości grafiki) na blasze. Dopóki postęp nie jest znany, pasek
// wypełnia się powoli sam (animacja w index.html). Nigdy się nie cofa.

function requireEl(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) throw new Error(`brak elementu #${id}`);
  return node;
}

export class LoadingScreen {
  private readonly root = requireEl('loading');
  private readonly bar = requireEl('loading-bar');
  private readonly fill = this.bar.querySelector('i') ?? this.bar;
  private readonly level = new BarLevel();
  private shown = true;
  /** Czy pasek pokazuje już postęp, a nie animację z początku wczytywania strony. */
  private known = false;

  constructor() {
    suspendPanels(true);
  }

  get visible(): boolean {
    return this.shown;
  }

  /** Nowe wczytywanie. Strona wczytywana dopiero teraz (F5 w trakcie meczu) zostaje przy grafice tytułowej. */
  start(): void {
    if (this.shown) {
      if (this.known) this.level.continueFrom(this.visibleLevel());
      return;
    }
    this.shown = true;
    this.known = true;
    this.level.clear();
    this.setProgress(0);
    this.root.className = 'sheet';
    suspendPanels(true);
  }

  /** `last` = zostało samo przygotowanie karty graficznej, którego postępu nie znamy. */
  setProgress(done: number, last = false): void {
    if (!this.known) this.takeOverAnimation();
    const level = this.level.update(done, last, () => this.visibleLevel());
    this.bar.classList.add('is-known');
    this.bar.classList.toggle('is-last', last);
    this.bar.style.setProperty('--done', level.toFixed(3));
    this.bar.ariaValueNow = String(Math.round(level * 100));
  }

  /** Przejmuje pasek w miejscu, do którego doszła animacja; bez tego przejście CSS ruszyłoby od zera. */
  private takeOverAnimation(): void {
    this.known = true;
    const visible = this.visibleLevel();
    this.level.continueFrom(visible);
    this.fill.style.transition = 'none';
    this.bar.style.setProperty('--done', String(visible));
    this.bar.classList.add('is-known');
    this.visibleLevel(); // wymusza przeliczenie stylu, zanim przejście wróci
    this.fill.style.transition = '';
  }

  /** Ile paska [0..1] widać w tej chwili, także w trakcie ruchu. */
  private visibleLevel(): number {
    const { transform } = getComputedStyle(this.fill);
    return transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).a;
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.root.classList.add('hidden');
    suspendPanels(false);
  }
}
