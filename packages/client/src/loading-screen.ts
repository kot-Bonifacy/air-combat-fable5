import { suspendPanels } from './menu/panel';

// Ekran wczytywania z index.html: sam pasek postępu, przy pierwszym wczytaniu strony na grafice tytułowej, a później
// (początek meczu, powtórka, zmiana jakości grafiki) na blasze. Dopóki postęp nie jest znany, pasek przesuwa się w kółko.

function requireEl(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) throw new Error(`brak elementu #${id}`);
  return node;
}

/** Dokąd [0..1] pasek dochodzi sam, zanim karta graficzna skończy. */
const LAST_STRETCH = 0.97;

export class LoadingScreen {
  private readonly root = requireEl('loading');
  private readonly bar = requireEl('loading-bar');
  private shown = true;

  constructor() {
    suspendPanels(true);
  }

  get visible(): boolean {
    return this.shown;
  }

  /** Nowe wczytywanie. Strona wczytywana dopiero teraz (F5 w trakcie meczu) zostaje przy grafice tytułowej. */
  start(): void {
    if (this.shown) return;
    this.shown = true;
    this.setProgress(0);
    this.root.className = 'sheet';
    suspendPanels(true);
  }

  /** `last` = zostało samo przygotowanie karty graficznej, którego postępu nie znamy. */
  setProgress(done: number, last = false): void {
    const shown = (last ? LAST_STRETCH : done).toFixed(3);
    this.bar.classList.add('is-known');
    this.bar.classList.toggle('is-last', last);
    this.bar.style.setProperty('--done', shown);
    this.bar.ariaValueNow = String(Math.round(done * 100));
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.root.classList.add('hidden');
    suspendPanels(false);
  }
}
