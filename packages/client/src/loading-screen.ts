import { t } from './i18n';
import { suspendPanels } from './menu/panel';
import { megabytes } from './menu/replay-list';

// Ekran wczytywania z index.html. Przy pierwszym wczytaniu strony grafika tytułowa zostaje, aż na lotnisku stanie samolot;
// później, na początku każdego meczu, sam postęp na ciemnym tle.

function requireEl(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) throw new Error(`brak elementu #${id}`);
  return node;
}

export class LoadingScreen {
  private readonly root = requireEl('loading');
  private readonly title = requireEl('loading-title');
  private readonly status = requireEl('loading-status');
  private readonly bar = requireEl('loading-bar');
  private shown = true;

  constructor() {
    suspendPanels(true);
    this.status.textContent = t('loading.world');
  }

  get visible(): boolean {
    return this.shown;
  }

  setStatus(text: string): void {
    this.status.textContent = text;
  }

  /** Początek meczu. Wczytywana dopiero strona (F5 w trakcie meczu) zostaje przy grafice tytułowej. */
  startMatch(title: string): void {
    if (this.shown) return;
    this.shown = true;
    this.title.textContent = title;
    this.root.className = 'match';
    suspendPanels(true);
  }

  /** Postęp wczytywania modeli samolotów. */
  setModels(ready: number, total: number): void {
    this.setStatus(total === 0 ? t('loading.world') : t('loading.models', { ready, total }));
    this.bar.classList.toggle('is-known', total > 0);
    this.bar.style.setProperty('--done', String(total === 0 ? 0 : ready / total));
  }

  /** Postęp pobierania powtórki. */
  setDownload(got: number, total: number): void {
    this.setStatus(t('replay.downloading', { done: megabytes(got), total: megabytes(total) }));
    this.bar.classList.add('is-known');
    this.bar.style.setProperty('--done', String(got / total));
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.root.classList.add('hidden');
    suspendPanels(false);
  }
}
