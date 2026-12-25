import { onLangChange, t, type MessageKey } from '../i18n';
import { button, el, text } from './menu-parts';

// Pasek po stracie samolotu: co się stało i co dalej. Spadającym wrakiem gracz nadal steruje z klawiatury, więc to nie
// `Panel`: klawisze lotu zostają wolne, a pasek ma tylko mysz i dwa skróty, Enter i Tab.

/** `flyable` = wrakiem da się sterować, `spinning` = bez skrzydła, działa tylko broń, `none` = samolot już leży. */
export type WreckState = 'flyable' | 'spinning' | 'none';

export class DownedOverlay {
  private readonly root = el('div', 'menu-downed');
  private readonly title = el('h2', 'menu-downed-title');
  private readonly hint = el('p', 'menu-downed-hint');
  private readonly spectateBtn: HTMLButtonElement;
  private shown = false;

  constructor(
    private readonly onSpectate: () => void,
    onStandings: () => void,
    onEnd: () => void,
  ) {
    const labels: (() => void)[] = [];
    const add = (key: string | null, label: MessageKey, run: () => void): HTMLButtonElement => {
      const b = button('menu-downed-button', '', run);
      b.tabIndex = -1;
      // przycisk z fokusem Spacja by „kliknęła”, a wrak nią strzela
      b.addEventListener('pointerdown', (e) => e.preventDefault());
      b.addEventListener('mousedown', (e) => e.preventDefault());
      labels.push(() => b.replaceChildren(...(key ? [text('kbd', '', key)] : []), t(label)));
      return b;
    };
    this.spectateBtn = add('Enter', 'downed.spectate', onSpectate);
    const buttons = el('div', 'menu-downed-buttons');
    buttons.append(this.spectateBtn, add('Tab', 'downed.scoreboard', onStandings), add(null, 'downed.end', onEnd));
    this.root.append(this.title, this.hint, buttons);
    document.body.append(this.root);
    const relabel = (): void => labels.forEach((set) => set());
    relabel();
    onLangChange(relabel);
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'Enter' || e.repeat || e.defaultPrevented) return;
      if (this.shown && !this.spectateBtn.hidden) this.onSpectate();
    });
  }

  get visible(): boolean {
    return this.shown;
  }

  /** Wołać co klatkę, gdy pasek ma być widoczny. */
  show(canSpectate: boolean, title: string, wreck: WreckState): void {
    if (this.title.textContent !== title) this.title.textContent = title;
    const hint = wreck === 'none' ? '' : t(wreck === 'spinning' ? 'downed.hintSpinning' : 'downed.hint');
    if (this.hint.textContent !== hint) this.hint.textContent = hint;
    this.spectateBtn.hidden = !canSpectate;
    this.root.classList.add('show');
    this.shown = true;
  }

  hide(): void {
    this.root.classList.remove('show');
    this.shown = false;
  }
}
