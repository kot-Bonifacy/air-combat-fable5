import './menu.css';
import {
  MAX_NICK_LENGTH,
  PLANE_TYPES,
  ZONE_CAPTURE_SECONDS,
  planeCardInfoOf,
  planeLabelOf,
  type PlaneType,
} from '@air-combat/shared';
import { escReachesGame, isGestureKey } from '../fullscreen';
import { GRAPHICS_QUALITIES, type GraphicsQuality } from '../graphics-quality';
import { getLang, onLangChange, setLang, t, type Lang, type MessageKey } from '../i18n';
import { CREDITS, licenseUrl } from './credits';
import { cycleValue, menuKeyOf, moveSelection, parentOf, stepVolume, type MenuScreen } from './menu-nav';
import { barFrac, planeFactsOf, type PlaneFacts } from './plane-facts';

// Ekrany menu (docs/menu-v2.md, M6): DOM nad sceną z samolotem. Moduł nie zna sieci ani sceny; ustawienia czyta i zmienia
// przez `MenuHost`. Obsługa klawiatury jest wspólna dla ekranów: każdy podaje tylko listę pozycji.

export interface MenuHost {
  onSolo(): void;
  onMultiplayer(): void;
  /** Po każdej zmianie ekranu. */
  onScreen(screen: MenuScreen): void;
  /** Zmiana zaznaczenia albo zatwierdzenie. */
  onClick(): void;
  nick: string;
  plane: PlaneType;
  quality: GraphicsQuality;
  offscreenArrows: boolean;
  fullscreen: boolean;
  /** 0..1; wyciszenie czyta się jako 0. */
  volume: number;
}

/** Pozycja, którą można zaznaczyć. */
interface Item {
  el: HTMLElement;
  /** Element, który dostaje fokus, gdy nie jest to `el`. */
  input?: HTMLInputElement;
  confirm?: () => void;
  side?: (step: -1 | 1) => void;
  refresh?: () => void;
}

const LANG_NAMES: Record<Lang, string> = { pl: 'Polski', en: 'English' };
const QUALITY_KEY: Record<GraphicsQuality, MessageKey> = {
  low: 'quality.low',
  medium: 'quality.medium',
  high: 'quality.high',
};
const PLANE_TEXT_KEY: Record<PlaneType, MessageKey> = {
  spitfire: 'planes.spitfire',
  bf109: 'planes.bf109',
  zero: 'planes.zero',
};
const FACTS: readonly { fact: keyof PlaneFacts; label: MessageKey; value: MessageKey; digits: number }[] = [
  { fact: 'speedKmh', label: 'planes.speed', value: 'planes.speed.value', digits: 0 },
  { fact: 'turnS', label: 'planes.turn', value: 'planes.turn.value', digits: 1 },
  { fact: 'climbMs', label: 'planes.climb', value: 'planes.climb.value', digits: 1 },
  { fact: 'toughness', label: 'planes.toughness', value: 'planes.toughness.value', digits: 0 },
];
/** Sterowanie; źródłem prawdy są `input.ts` i `online-main.ts`. */
const CONTROLS: readonly (readonly [action: MessageKey, keys: MessageKey])[] = [
  ['help.act.aim', 'help.key.aim'],
  ['help.act.fire', 'help.key.fire'],
  ['help.act.zoom', 'help.key.zoom'],
  ['help.act.pitch', 'help.key.pitch'],
  ['help.act.roll', 'help.key.roll'],
  ['help.act.yaw', 'help.key.yaw'],
  ['help.act.throttle', 'help.key.throttle'],
  ['help.act.wep', 'help.key.wep'],
  ['help.act.flaps', 'help.key.flaps'],
  ['help.act.look', 'help.key.look'],
  ['help.act.scoreboard', 'help.key.scoreboard'],
  ['help.act.pause', 'help.key.pause'],
  ['help.act.mute', 'help.key.mute'],
  ['help.act.netpanel', 'help.key.netpanel'],
];

export class MenuUI {
  private readonly root = el('div', 'menu');
  private readonly body = el('div', 'menu-body');
  private readonly notice = el('p', 'menu-notice');
  private readonly hints = el('div', 'menu-hints');
  private readonly status = el('div', 'menu-status');
  private screen: MenuScreen = 'title';
  private items: Item[] = [];
  private selected = 0;
  /** Zaznaczenie na ekranie głównym, do którego się wraca. */
  private mainSelected = 0;
  private shown = false;
  /** Ostatnie położenie kursora na monitorze. */
  private pointerAt: string | null = null;

  constructor(private readonly host: MenuHost) {
    const bar = el('div', 'menu-bar');
    bar.append(this.hints, this.status);
    this.notice.setAttribute('role', 'alert');
    this.root.append(this.body, this.notice, bar);
    document.body.append(this.root);
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('pointerdown', () => {
      if (this.shown && this.screen === 'title') this.wake();
    });
    onLangChange(() => {
      if (this.shown) this.render();
    });
  }

  get visible(): boolean {
    return this.shown;
  }

  open(screen: MenuScreen): void {
    this.leaveScreen();
    this.shown = true;
    this.screen = screen;
    this.selected = screen === 'main' ? this.mainSelected : 0;
    this.notice.textContent = '';
    this.root.classList.add('show');
    this.render();
    // animacja wejścia od nowa także przy przejściu między ekranami
    this.body.classList.remove('menu-enter');
    void this.body.offsetWidth;
    this.body.classList.add('menu-enter');
    this.host.onScreen(screen);
  }

  hide(): void {
    if (!this.shown) return;
    this.leaveScreen();
    this.shown = false;
    this.root.classList.remove('show');
    this.body.replaceChildren();
    this.items = [];
  }

  /** Odświeża wartości zmienione poza menu (klawisz M, wyjście z pełnego ekranu). */
  refresh(): void {
    for (const item of this.items) item.refresh?.();
  }

  setStatus(text: string): void {
    if (this.status.textContent !== text) this.status.textContent = text;
  }

  showNotice(text: string): void {
    this.notice.textContent = text;
  }

  // --- nawigacja ---

  private leaveScreen(): void {
    if (this.screen === 'main') this.mainSelected = this.selected;
    // pole tekstowe zapisuje się przy utracie fokusu, a usunięcie z drzewa nie wysyła `change`
    if (this.body.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }

  private wake(): void {
    this.host.onClick();
    this.open('main');
  }

  private back(): void {
    const parent = parentOf(this.screen);
    if (!parent) return;
    this.host.onClick();
    this.open(parent);
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.shown) return;
    if (this.screen === 'title') {
      if (!isGestureKey(e)) return;
      e.preventDefault();
      if (!e.repeat) this.wake();
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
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
      case 'confirm':
        if (e.repeat) return;
        if (!item) this.back();
        else this.confirm(item);
        return;
      case 'back':
        if (!e.repeat) this.back();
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

  private select(index: number, sound = true): void {
    if (sound && index !== this.selected) this.host.onClick();
    this.selected = index;
    this.items.forEach((item, i) => item.el.classList.toggle('is-selected', i === index));
    const item = this.items[index];
    (item?.input ?? item?.el)?.focus({ preventScroll: true });
    item?.input?.select();
  }

  private confirm(item: Item): void {
    if (item.confirm) {
      this.host.onClick();
      item.confirm();
    } else if (item.side) this.change(item, 1);
  }

  private change(item: Item, step: -1 | 1): void {
    this.host.onClick();
    item.side?.(step);
    item.refresh?.();
  }

  // --- ekrany ---

  private render(): void {
    this.items = [];
    this.root.dataset['screen'] = this.screen;
    this.body.replaceChildren(...this[this.screen]());
    this.hints.replaceChildren(...this.hintButtons());
    this.items.forEach((item, i) => {
      item.el.addEventListener('pointermove', (e) => {
        if (this.pointerMoved(e) && i !== this.selected) this.select(i);
      });
    });
    this.refresh();
    if (this.items.length) this.select(this.selected, false);
  }

  private title(): HTMLElement[] {
    return [text('h1', 'menu-wordmark', 'DOGFIGHT'), text('p', 'menu-press', t('menu.pressKey'))];
  }

  private main(): HTMLElement[] {
    const list = el('nav', 'menu-list');
    const add = (id: string, label: MessageKey, go: () => void): void => {
      list.append(this.action(id, t(label), go));
    };
    add('solo', 'menu.solo', () => this.host.onSolo());
    add('multiplayer', 'menu.multiplayer', () => this.host.onMultiplayer());
    add('planes', 'menu.planes', () => this.open('planes'));
    add('settings', 'menu.settings', () => this.open('settings'));
    add('controls', 'menu.controls', () => this.open('controls'));
    add('credits', 'menu.credits', () => this.open('credits'));
    return [text('h1', 'menu-wordmark', 'DOGFIGHT'), list];
  }

  private planes(): HTMLElement[] {
    const tabs = el('div', 'menu-tabs');
    const tabOf = PLANE_TYPES.map((type) => {
      const tab = button('menu-tab', planeLabelOf(type), () => pick(type));
      tab.dataset['plane'] = type;
      tab.tabIndex = -1;
      return tab;
    });
    const sheet = el('div', 'menu-sheet');
    const pick = (type: PlaneType): void => {
      if (type === this.host.plane) return;
      this.host.onClick();
      this.host.plane = type;
      this.refresh();
    };
    const arrows = ([-1, 1] as const).map((step) => this.stepButton(step, () => this.change(item, step)));
    tabs.append(arrows[0]!, ...tabOf, arrows[1]!);
    tabs.tabIndex = -1;
    const item: Item = {
      el: tabs,
      side: (step) => {
        this.host.plane = cycleValue(PLANE_TYPES, this.host.plane, step);
      },
      refresh: () => {
        const type = this.host.plane;
        PLANE_TYPES.forEach((other, i) => tabOf[i]!.classList.toggle('is-current', other === type));
        sheet.replaceChildren(...planeSheet(type));
      },
    };
    this.items.push(item);
    return [heading('menu.planes'), tabs, sheet];
  }

  private settings(): HTMLElement[] {
    const { host } = this;
    const onOff = (on: boolean): string => t(on ? 'settings.on' : 'settings.off');
    const list = el('div', 'menu-rows');
    list.append(
      this.nickRow(),
      this.choice('language', 'lang.label', () => LANG_NAMES[getLang()], () => {
        setLang(getLang() === 'pl' ? 'en' : 'pl');
      }),
      this.choice('fullscreen', 'settings.fullscreen', () => onOff(host.fullscreen), () => {
        host.fullscreen = !host.fullscreen;
      }),
      this.choice('quality', 'settings.quality', () => t(QUALITY_KEY[host.quality]), (step) => {
        host.quality = cycleValue(GRAPHICS_QUALITIES, host.quality, step);
      }),
      this.choice(
        'volume',
        'settings.volume',
        () => (host.volume === 0 ? t('settings.muted') : `${String(Math.round(host.volume * 100))}%`),
        (step) => {
          host.volume = stepVolume(host.volume, step);
        },
      ),
      this.choice('arrows', 'settings.arrows', () => onOff(host.offscreenArrows), () => {
        host.offscreenArrows = !host.offscreenArrows;
      }),
    );
    return [heading('menu.settings'), list];
  }

  private controls(): HTMLElement[] {
    const table = el('dl', 'menu-controls');
    for (const [action, keys] of CONTROLS) table.append(text('dt', '', t(action)), text('dd', '', t(keys)));
    const goal = t('help.goal', { min: Math.round(ZONE_CAPTURE_SECONDS / 60) });
    return [heading('menu.controls'), table, text('p', 'menu-note', goal)];
  }

  private credits(): HTMLElement[] {
    const list = el('div', 'menu-credits');
    for (const credit of CREDITS) {
      const row = el('div', 'menu-credit');
      const work = link(`${credit.title}, ${credit.author}`, credit.url);
      row.append(text('span', 'menu-credit-what', t(credit.what)), work, link(credit.license, licenseUrl(credit.license)));
      this.items.push({ el: row, confirm: () => work.click() });
      row.tabIndex = -1;
      list.append(row);
    }
    return [
      heading('menu.credits'),
      list,
      text('p', 'menu-note', t('credits.changed')),
      text('p', 'menu-note', t('credits.others')),
    ];
  }

  // --- części ekranów ---

  private action(id: string, label: string, confirm: () => void): HTMLButtonElement {
    const b = button('menu-action', label, () => this.confirm(item));
    b.dataset['item'] = id;
    const item: Item = { el: b, confirm };
    this.items.push(item);
    return b;
  }

  /** Wiersz `nazwa ◂ wartość ▸`. */
  private choice(id: string, label: MessageKey, value: () => string, side: (step: -1 | 1) => void): HTMLElement {
    const row = el('div', 'menu-row');
    row.dataset['item'] = id;
    row.tabIndex = -1;
    const shown = el('span', 'menu-value');
    const item: Item = {
      el: row,
      side,
      refresh: () => {
        shown.textContent = value();
      },
    };
    const picker = el('span', 'menu-picker');
    picker.append(
      this.stepButton(-1, () => this.change(item, -1)),
      shown,
      this.stepButton(1, () => this.change(item, 1)),
    );
    row.append(text('span', 'menu-label', t(label)), picker);
    this.items.push(item);
    return row;
  }

  private stepButton(step: -1 | 1, onClick: () => void): HTMLButtonElement {
    const b = button('menu-step', '', onClick);
    b.append(arrow(step < 0 ? 'left' : 'right'));
    b.tabIndex = -1;
    b.setAttribute('aria-label', t(step < 0 ? 'menu.previous' : 'menu.next'));
    return b;
  }

  private nickRow(): HTMLElement {
    const row = el('label', 'menu-row');
    row.dataset['item'] = 'nick';
    const input = el('input', 'menu-input');
    input.maxLength = MAX_NICK_LENGTH;
    input.value = this.host.nick;
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.addEventListener('blur', () => {
      this.host.nick = input.value;
      input.value = this.host.nick; // po oczyszczeniu
    });
    row.append(text('span', 'menu-label', t('settings.nick')), input);
    this.items.push({
      el: row,
      input,
      confirm: () => this.select(moveSelection(this.selected, this.items.length, 1), false),
    });
    return row;
  }

  /** Podpowiedzi klawiszy; „Wróć” działa też jako przycisk dla myszy. */
  private hintButtons(): HTMLElement[] {
    if (this.screen === 'title') return [];
    const out: HTMLElement[] = [];
    const hint = (keys: (string | HTMLElement)[], label: MessageKey): void => {
      const h = el('span', 'menu-hint');
      const key = el('kbd', '');
      key.append(...keys);
      h.append(key, t(label));
      out.push(h);
    };
    if (this.items.length > 1) hint([arrow('up'), arrow('down')], 'menu.hint.select');
    if (this.items.some((i) => i.side)) hint([arrow('left'), arrow('right')], 'menu.hint.change');
    if (this.screen === 'main') hint(['Enter'], 'menu.hint.confirm');
    if (this.screen === 'credits') hint(['Enter'], 'menu.hint.open');
    if (parentOf(this.screen)) {
      const b = button('menu-hint', '', () => this.back());
      b.dataset['item'] = 'back';
      b.tabIndex = -1;
      b.append(text('kbd', '', escReachesGame() ? 'Esc' : 'Backspace'), t('menu.hint.back'));
      out.push(b);
    }
    return out;
  }
}

function planeSheet(type: PlaneType): HTMLElement[] {
  const info = planeCardInfoOf(type);
  const facts = planeFactsOf(type);
  const bars = el('dl', 'menu-facts');
  for (const { fact, label, value, digits } of FACTS) {
    const bar = el('span', 'menu-bar-track');
    const fill = el('span', 'menu-bar-fill');
    fill.style.width = `${(barFrac(fact, facts[fact]) * 100).toFixed(1)}%`;
    bar.append(fill);
    const n = facts[fact].toLocaleString(getLang(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
    const cell = el('dd', '');
    cell.append(bar, text('span', 'menu-fact-value', t(value, { n })));
    bars.append(text('dt', '', t(label)), cell);
  }
  bars.append(text('dt', '', t('planes.weapons')), text('dd', 'menu-weapons', info.weapons));
  return [text('h3', 'menu-plane-name', info.fullName), bars, text('p', 'menu-text', t(PLANE_TEXT_KEY[type]))];
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function text<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, content: string): HTMLElementTagNameMap[K] {
  const node = el(tag, className);
  node.textContent = content;
  return node;
}

function heading(key: MessageKey): HTMLElement {
  return text('h2', 'menu-heading', t(key));
}

function button(className: string, label: string, onClick: () => void): HTMLButtonElement {
  const b = text('button', className, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function link(label: string, href: string): HTMLAnchorElement {
  const a = text('a', '', label);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.tabIndex = -1;
  return a;
}

function arrow(dir: 'up' | 'down' | 'left' | 'right'): HTMLElement {
  return el('i', `menu-arrow menu-arrow-${dir}`);
}
