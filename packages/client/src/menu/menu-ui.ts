import './menu.css';
import {
  DIFFICULTY_LEVELS,
  MAX_NICK_LENGTH,
  PLANE_TYPES,
  ZONE_CAPTURE_SECONDS,
  planeCardInfoOf,
  planeLabelOf,
  type ChatMessage,
  type PlaneType,
  type RoomSummary,
} from '@air-combat/shared';
import { escReachesGame, isGestureKey } from '../fullscreen';
import { GRAPHICS_QUALITIES, type GraphicsQuality } from '../graphics-quality';
import { getLang, onLangChange, setLang, t, type Lang, type MessageKey } from '../i18n';
import { difficultyLabelOf, modeLabelOf } from '../labels';
import { CREDITS, licenseUrl } from './credits';
import { cycleValue, menuKeyOf, moveSelection, parentOf, stepVolume, type MenuScreen } from './menu-nav';
import { arrow, button, el, link, text, type ActionLook, type Item, type LiveScreen, type ScreenKit } from './menu-parts';
import { barFrac, planeFactsOf, type PlaneFacts } from './plane-facts';
import { RoomScreen, type RoomActions } from './room-screen';
import type { RoomView } from './room-view';
import { RoomsScreen, type RoomsActions } from './rooms-screen';
import { stepAllies, stepEnemies, withMode, type SoloSetup } from './solo-setup';

// Ekrany menu (docs/menu-v2.md): DOM nad sceną z samolotem. Moduł nie zna sieci ani sceny; ustawienia czyta i zmienia
// przez `MenuHost`. Obsługa klawiatury jest wspólna dla ekranów: każdy podaje tylko listę pozycji.

export interface MenuHost {
  startSolo(): void;
  solo: SoloSetup;
  readonly rooms: RoomsActions;
  readonly room: RoomActions;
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

const BOT_PLANES: readonly (PlaneType | null)[] = [null, ...PLANE_TYPES];
/** Pozycja zaznaczona po otwarciu ekranu; bez wpisu pierwsza. */
const FIRST_ITEM: Partial<Record<MenuScreen, string>> = { solo: 'start', room: 'primary' };

export class MenuUI implements ScreenKit {
  private readonly root = el('div', 'menu');
  private readonly body = el('div', 'menu-body');
  private readonly noticeEl = el('p', 'menu-notice');
  private readonly hints = el('div', 'menu-hints');
  private readonly status = el('div', 'menu-status');
  private screen: MenuScreen = 'title';
  private items: Item[] = [];
  private selected = 0;
  /** Klucz zaznaczonej pozycji: po przebudowie ekranu może mieć inny numer. */
  private selectedId = '';
  /** Zaznaczenie na ekranie głównym, do którego się wraca. */
  private mainSelected = '';
  private shown = false;
  private readonly roomScreen: RoomScreen;
  private readonly roomsScreen: RoomsScreen;
  /** Ostatnie położenie kursora na monitorze. */
  private pointerAt: string | null = null;

  constructor(private readonly host: MenuHost) {
    this.roomScreen = new RoomScreen(host.room, () => this.open('settings'));
    this.roomsScreen = new RoomsScreen(host.rooms);
    const bar = el('div', 'menu-bar');
    bar.append(this.hints, this.status);
    this.noticeEl.setAttribute('role', 'alert');
    this.root.append(this.body, this.noticeEl, bar);
    document.body.append(this.root);
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('pointerdown', () => {
      if (this.shown && this.screen === 'title') this.wake();
    });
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
    onLangChange(() => {
      if (this.shown) this.render();
    });
  }

  get visible(): boolean {
    return this.shown;
  }

  /** `item` = pozycja zaznaczona na początku. */
  open(screen: MenuScreen, item = screen === 'main' ? this.mainSelected : FIRST_ITEM[screen]): void {
    this.leaveScreen();
    this.shown = true;
    this.screen = screen;
    this.selected = 0;
    this.selectedId = item ?? '';
    this.showNotice('');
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

  /** Otwiera poczekalnię; później wystarczy `updateRoom`. */
  openRoom(view: RoomView): void {
    this.roomScreen.view = view;
    this.open('room');
  }

  updateRoom(view: RoomView): void {
    this.roomScreen.view = view;
    this.updateScreen('room');
  }

  /** Gracz wyszedł z pokoju. */
  forgetRoom(): void {
    this.roomScreen.view = null;
  }

  setRooms(rooms: readonly RoomSummary[]): void {
    this.roomsScreen.rooms = rooms;
    this.updateScreen('multiplayer');
  }

  appendChat(msg: ChatMessage): void {
    this.roomScreen.appendChat(msg);
  }

  clearChat(): void {
    this.roomScreen.clearChat();
  }

  setStatus(text: string): void {
    if (this.status.textContent !== text) this.status.textContent = text;
  }

  showNotice(text: string): void {
    this.noticeEl.textContent = text;
  }

  notice(text: string): void {
    this.showNotice(text);
  }

  // --- nawigacja ---

  private leaveScreen(): void {
    if (this.screen === 'main') this.mainSelected = this.selectedId;
    // pole tekstowe zapisuje się przy utracie fokusu, a usunięcie z drzewa nie wysyła `change`
    if (this.body.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }

  private wake(): void {
    this.host.onClick();
    this.open('main');
  }

  private back(): void {
    if (this.screen === 'room') {
      this.backInRoom();
      return;
    }
    const inRoom = this.roomScreen.view !== null;
    const parent = parentOf(this.screen, inRoom);
    if (!parent) return;
    this.host.onClick();
    this.open(parent, inRoom ? this.screen : undefined);
  }

  /** Esc najpierw zaznacza „Opuść pokój”, a dopiero drugi raz wychodzi: przypadkiem wyrzuciłby gracza z pokoju. */
  private backInRoom(): void {
    const leave = this.items.findIndex((item) => item.id === 'leave');
    if (this.selected === leave) this.press(this.items[leave]!);
    else this.select(leave);
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.shown) return;
    if (this.screen === 'title') {
      if (!isGestureKey(e)) return;
      e.preventDefault();
      if (!e.repeat) this.wake();
      return;
    }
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
      case 'confirm':
        if (e.repeat) return;
        if (!item) this.back();
        else this.press(item);
        return;
      case 'remove':
        if (e.repeat || !item?.remove) return;
        this.host.onClick();
        item.remove();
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

  private itemAt(e: PointerEvent): number {
    return this.items.findIndex((item) => item.el.contains(e.target as Node));
  }

  private select(index: number, sound = true): void {
    if (sound && index !== this.selected) this.host.onClick();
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
    this.hints.replaceChildren(...this.hintButtons());
  }

  press(item: Item): void {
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
    if (this.screen === 'room') this.live(this.roomScreen);
    else if (this.screen === 'multiplayer') this.live(this.roomsScreen);
    else this.body.replaceChildren(...this[this.screen]());
    this.refresh();
    const kept = this.items.findIndex((item) => item.id === this.selectedId);
    // pozycja znikła (np. usunięty bot): zaznaczenie zostaje w tym samym miejscu listy
    this.select(kept >= 0 ? kept : Math.max(0, Math.min(this.selected, this.items.length - 1)), false);
  }

  private live(screen: LiveScreen): void {
    if (!screen.elements[0]?.isConnected) this.body.replaceChildren(...screen.elements);
    screen.fill(this);
  }

  private updateScreen(screen: MenuScreen): void {
    if (this.shown && this.screen === screen) this.render();
  }

  private title(): HTMLElement[] {
    return [text('h1', 'menu-wordmark', 'DOGFIGHT'), text('p', 'menu-press', t('menu.pressKey'))];
  }

  private main(): HTMLElement[] {
    const list = el('nav', 'menu-list');
    const add = (id: string, label: MessageKey, go: () => void): void => {
      list.append(this.action(id, t(label), go));
    };
    add('solo', 'menu.solo', () => this.open('solo'));
    add('multiplayer', 'menu.multiplayer', () => this.open('multiplayer'));
    add('planes', 'menu.planes', () => this.open('planes'));
    add('settings', 'menu.settings', () => this.open('settings'));
    add('controls', 'menu.controls', () => this.open('controls'));
    add('credits', 'menu.credits', () => this.open('credits'));
    return [text('h1', 'menu-wordmark', 'DOGFIGHT'), list];
  }

  private solo(): HTMLElement[] {
    const { host } = this;
    const list = el('div', 'menu-rows');
    const change = (setup: SoloSetup): void => {
      host.solo = setup;
    };
    const { mode } = host.solo;
    list.append(
      this.choice('plane', 'field.plane', () => planeCardInfoOf(host.plane).fullName, (step) => {
        host.plane = cycleValue(PLANE_TYPES, host.plane, step);
      }),
      this.choice('mode', 'field.mode', () => modeLabelOf(host.solo.mode), () => {
        change(withMode(host.solo, mode === 'team' ? 'ffa' : 'team'));
        this.render(); // dochodzi albo znika wiersz sojuszników
      }),
      this.choice('enemies', 'solo.enemies', () => String(host.solo.enemies), (step) => {
        change(stepEnemies(host.solo, step));
        this.refresh(); // mogło ubyć sojuszników
      }),
    );
    if (mode === 'team') {
      list.append(
        this.choice('allies', 'solo.allies', () => String(host.solo.allies), (step) => {
          change(stepAllies(host.solo, step));
          this.refresh();
        }),
      );
    }
    list.append(
      this.choice('level', 'solo.level', () => difficultyLabelOf(host.solo.difficulty), (step) => {
        change({ ...host.solo, difficulty: cycleValue(DIFFICULTY_LEVELS, host.solo.difficulty, step) });
      }),
      this.choice(
        'botPlane',
        'solo.botPlanes',
        () => (host.solo.botPlane ? planeLabelOf(host.solo.botPlane) : t('solo.randomPlanes')),
        (step) => {
          change({ ...host.solo, botPlane: cycleValue(BOT_PLANES, host.solo.botPlane, step) });
        },
      ),
    );
    const start = this.action('start', t('field.start'), () => host.startSolo(), { className: 'menu-start' });
    return [heading('menu.solo'), list, start];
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
      id: 'planes',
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
    this.add(item);
    return [heading('menu.planes'), tabs, sheet];
  }

  private settings(): HTMLElement[] {
    const { host } = this;
    const onOff = (on: boolean): string => t(on ? 'settings.on' : 'settings.off');
    const list = el('div', 'menu-rows');
    // w pokoju serwer zna już pseudonim i nie da się go zmienić
    if (!this.roomScreen.view) list.append(this.nickRow());
    list.append(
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
    for (const [i, credit] of CREDITS.entries()) {
      const row = el('div', 'menu-credit');
      const work = link(`${credit.title}, ${credit.author}`, credit.url);
      row.append(text('span', 'menu-credit-what', t(credit.what)), work, link(credit.license, licenseUrl(credit.license)));
      this.add({ id: `credit${String(i)}`, el: row, enter: 'menu.hint.open', confirm: () => work.click() });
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
      this.host.onClick();
      onClick();
    });
    b.append(icon);
    b.tabIndex = -1;
    b.title = t(title);
    b.setAttribute('aria-label', t(title));
    return b;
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
    this.add({
      id: 'nick',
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
    const item = this.items[this.selected];
    if (item?.enter) hint(['Enter'], item.enter);
    if (item?.remove) hint(['Delete'], 'room.remove');
    const leave = this.screen === 'room' ? this.items.find((i) => i.id === 'leave') : undefined;
    if (leave || parentOf(this.screen)) {
      const b = button('menu-hint', '', () => (leave ? this.press(leave) : this.back()));
      b.dataset['item'] = 'back';
      b.tabIndex = -1;
      b.append(text('kbd', '', escReachesGame() ? 'Esc' : 'Backspace'), t(leave ? 'room.leave' : 'menu.hint.back'));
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

function heading(key: MessageKey): HTMLElement {
  return text('h2', 'menu-heading', t(key));
}
