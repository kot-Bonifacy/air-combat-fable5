import { escReachesGame } from '../fullscreen';
import { onLangChange, t, type MessageKey } from '../i18n';
import { menuKeyOf, moveSelection, stepVolume } from './menu-nav';
import { arrow, button, el, text, type ActionLook, type Item, type ScreenKit } from './menu-parts';

// Podstawa ekranów gry: menu, pauza, wyniki, komunikaty. Panel zna pozycje ekranu i obsługuje je klawiaturą i myszą,
// z podpowiedziami na dole i dźwiękiem. Widać i słucha klawiszy zawsze tylko jeden panel, ten z najwyższej warstwy.

/** Warstwy paneli; tabela wyników pod Tab jest pod nimi, a ekran wczytywania nad nimi. */
export const PANEL_LAYER = { menu: 45, pause: 46, results: 47, message: 48 };

const panels: Panel[] = [];
let top: Panel | null = null;
let suspended = false;
let clickSound = (): void => {};

function sync(): void {
  const open = panels.filter((p) => p.visible);
  const next = open.reduce<Panel | null>((a, b) => (a && a.layer > b.layer ? a : b), null);
  const changed = next !== top;
  top = next;
  for (const p of panels) p.root.classList.toggle('show', p === top);
  document.body.classList.toggle('panel-open', top !== null); // chowa HUD
  if (changed) top?.refocus();
}

// Rejestrowane przy imporcie, więc przed sterowaniem lotem: klawisz zużyty przez panel ma już `defaultPrevented`.
window.addEventListener('keydown', (e) => {
  if (!suspended) top?.onKey(e);
});

/** Wstrzymuje klawisze paneli, gdy zasłania je ekran wczytywania. */
export function suspendPanels(on: boolean): void {
  suspended = on;
}

export function setClickSound(play: () => void): void {
  clickSound = play;
}

export abstract class Panel implements Omit<ScreenKit, 'notice' | 'rebuild'> {
  readonly root = el('div', 'menu');
  protected readonly body = el('div', 'menu-body');
  protected readonly bar = el('div', 'menu-bar');
  private readonly hints = el('div', 'menu-hints');
  protected items: Item[] = [];
  protected selected = 0;
  /** Klucz zaznaczonej pozycji: po przebudowie ekranu może mieć inny numer. */
  protected selectedId = '';
  private shown = false;
  /** Do tej chwili [performance.now] Enter i Esc nie działają. */
  private armedAtMs = 0;
  /** Ostatnie położenie kursora na monitorze. */
  private pointerAt: string | null = null;

  protected constructor(name: string, readonly layer: number) {
    this.root.dataset['screen'] = name;
    this.root.style.zIndex = String(layer);
    this.bar.append(this.hints);
    this.root.append(this.body, this.bar);
    document.body.append(this.root);
    this.body.addEventListener('pointermove', (e) => {
      if (!this.pointerMoved(e)) return;
      const index = this.itemAt(e);
      const current = this.items[this.selected];
      const writing = current?.sticky && document.activeElement === current.input;
      if (index >= 0 && index !== this.selected && !writing && !this.items[index]!.sticky) this.select(index);
    });
    this.body.addEventListener('pointerdown', (e) => {
      const index = this.itemAt(e);
      if (index >= 0) this.select(index, false);
    });
    panels.push(this);
    onLangChange(() => {
      if (this.shown) this.render();
    });
  }

  /** Buduje treść ekranu, a pozycje zgłasza przez `add`. */
  protected abstract build(): void;
  /** Esc. */
  protected abstract back(): void;
  /** Podpowiedź przy Esc, zarazem przycisk dla myszy; null = Esc nic nie robi. */
  protected abstract backHint(): { label: MessageKey; run: () => void } | null;

  get visible(): boolean {
    return this.shown;
  }

  /** Czy panel widać i dostaje klawisze. */
  protected get listening(): boolean {
    return this === top && !suspended;
  }

  /** `item` = pozycja zaznaczona na początku, bez niej pierwsza. `armMs` chroni przed klawiszem wciskanym jeszcze w locie. */
  protected show(item = '', armMs = 0): void {
    this.selected = 0;
    this.selectedId = item;
    this.armedAtMs = performance.now() + armMs;
    this.shown = true;
    sync();
    this.render();
    // animacja wejścia od nowa także przy przejściu między ekranami
    this.body.classList.remove('menu-enter');
    void this.body.offsetWidth;
    this.body.classList.add('menu-enter');
  }

  hide(): void {
    if (!this.shown) return;
    this.leaveFocus();
    this.shown = false;
    this.body.replaceChildren();
    this.items = [];
    sync();
  }

  /** Odświeża wartości zmienione poza ekranem (klawisz M, wyjście z pełnego ekranu). */
  refresh(): void {
    for (const item of this.items) item.refresh?.();
  }

  /** Panel, który nad tym leżał, zniknął: fokus wraca. */
  refocus(): void {
    if (this.items.length) this.select(this.selected, false);
  }

  protected render(): void {
    this.items = [];
    this.build();
    this.refresh();
    const kept = this.items.findIndex((item) => item.id === this.selectedId);
    // pozycja znikła (np. usunięty bot): zaznaczenie zostaje w tym samym miejscu listy
    this.select(kept >= 0 ? kept : Math.max(0, Math.min(this.selected, this.items.length - 1)), false);
  }

  /** Pole tekstowe zapisuje się przy utracie fokusu, a usunięcie z drzewa nie wysyła `change`. */
  protected leaveFocus(): void {
    if (this.body.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }

  // --- nawigacja ---

  onKey(e: KeyboardEvent): void {
    if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
    const key = menuKeyOf(e.code, document.activeElement instanceof HTMLInputElement);
    if (!key) return;
    e.preventDefault(); // Enter i Spacja nie mogą dodatkowo „kliknąć” przycisku z fokusem
    const item = this.items[this.selected];
    switch (key) {
      case 'up':
      case 'down':
        this.select(moveSelection(this.selected, this.items.length, key === 'up' ? -1 : 1));
        return;
      case 'left':
      case 'right':
        if (item?.side) this.change(item, key === 'left' ? -1 : 1);
        return;
    }
    if (e.repeat || performance.now() < this.armedAtMs) return;
    if (key === 'back' || (key === 'confirm' && !item)) this.back();
    else if (key === 'confirm') this.press(item!);
    else if (item?.remove) {
      this.click();
      item.remove();
    }
  }

  /**
   * Czy kursor naprawdę się ruszył. Gdy zmienia się układ strony, przeglądarka może wysłać `pointermove` także pod stojącym
   * kursorem, a wtedy zaznaczenie z klawiatury uciekałoby pod mysz.
   */
  private pointerMoved(e: PointerEvent): boolean {
    const at = `${String(e.screenX)},${String(e.screenY)}`;
    const moved = this.pointerAt !== null && this.pointerAt !== at;
    this.pointerAt = at;
    return moved;
  }

  private itemAt(e: PointerEvent): number {
    return this.items.findIndex((item) => item.el.contains(e.target as Node));
  }

  protected select(index: number, sound = true): void {
    if (sound && index !== this.selected) this.click();
    this.selected = index;
    this.items.forEach((item, i) => item.el.classList.toggle('is-selected', i === index));
    const item = this.items[index];
    this.selectedId = item?.id ?? '';
    const target = item?.input ?? item?.el;
    // pole z fokusem zostaje, jak było: przebudowa ekranu nie może zaznaczyć tekstu, który gracz właśnie pisze
    if (target && target !== document.activeElement) {
      target.focus({ preventScroll: true });
      item?.input?.select();
    }
    item?.onSelect?.();
    this.hints.replaceChildren(...this.hintButtons());
  }

  press(item: Item): void {
    if (item.confirm) {
      this.click();
      item.confirm();
    } else if (item.side) this.change(item, 1);
  }

  protected change(item: Item, step: -1 | 1): void {
    this.click();
    item.side?.(step);
    item.refresh?.();
  }

  protected click(): void {
    clickSound();
  }

  // --- części ekranów ---

  add(item: Item): void {
    item.el.dataset['item'] = item.id;
    this.items.push(item);
  }

  action(id: string, label: string, confirm: () => void, look: ActionLook = {}): HTMLButtonElement {
    const b = button(look.className ?? 'menu-action', label, () => this.press(item));
    const item: Item = { id, el: b, confirm, enter: look.enter ?? 'menu.hint.confirm' };
    this.add(item);
    return b;
  }

  choice(id: string, label: MessageKey, value: () => string, side: (step: -1 | 1) => void): HTMLElement {
    const row = el('div', 'menu-row');
    row.tabIndex = -1;
    const shown = el('span', 'menu-value');
    const item: Item = {
      id,
      el: row,
      side,
      refresh: () => {
        shown.textContent = value();
      },
    };
    row.append(text('span', 'menu-label', t(label)), this.picker(item, shown));
    this.add(item);
    return row;
  }

  /** Głośność z krokiem 10 %; 0 = wyciszona. */
  protected volumeRow(sound: { volume: number }): HTMLElement {
    return this.choice(
      'volume',
      'settings.volume',
      () => (sound.volume === 0 ? t('settings.muted') : `${String(Math.round(sound.volume * 100))}%`),
      (step) => {
        sound.volume = stepVolume(sound.volume, step);
      },
    );
  }

  picker(item: Item, shown: HTMLElement): HTMLElement {
    const picker = el('span', 'menu-picker');
    picker.append(
      this.stepButton(-1, () => this.change(item, -1)),
      shown,
      this.stepButton(1, () => this.change(item, 1)),
    );
    return picker;
  }

  iconButton(icon: SVGElement, title: MessageKey, onClick: () => void): HTMLButtonElement {
    const b = button('menu-icon-button', '', () => {
      this.click();
      onClick();
    });
    b.append(icon);
    b.tabIndex = -1;
    b.title = t(title);
    b.setAttribute('aria-label', t(title));
    return b;
  }

  protected stepButton(step: -1 | 1, onClick: () => void): HTMLButtonElement {
    const b = button('menu-step', '', onClick);
    b.append(arrow(step < 0 ? 'left' : 'right'));
    b.tabIndex = -1;
    b.setAttribute('aria-label', t(step < 0 ? 'menu.previous' : 'menu.next'));
    return b;
  }

  /** Podpowiedzi klawiszy; „Wróć” działa też jako przycisk dla myszy. */
  protected hintButtons(): HTMLElement[] {
    const out: HTMLElement[] = [];
    if (this.items.length > 1) out.push(keyHint([arrow('up'), arrow('down')], 'menu.hint.select'));
    if (this.items.some((i) => i.side)) out.push(keyHint([arrow('left'), arrow('right')], 'menu.hint.change'));
    const item = this.items[this.selected];
    if (item?.enter) out.push(keyHint(['Enter'], item.enter));
    if (item?.remove) out.push(keyHint(['Delete'], item.removeHint ?? 'room.remove'));
    const back = this.backHint();
    if (back) {
      const b = button('menu-hint', '', back.run);
      b.dataset['item'] = 'back';
      b.tabIndex = -1;
      b.append(text('kbd', '', escReachesGame() ? 'Esc' : 'Backspace'), t(back.label));
      out.push(b);
    }
    return out;
  }
}

export function keyHint(keys: (string | HTMLElement)[], label: MessageKey): HTMLElement {
  const hint = el('span', 'menu-hint');
  const key = el('kbd', '');
  key.append(...keys);
  hint.append(key, t(label));
  return hint;
}
