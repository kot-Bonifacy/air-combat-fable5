import './menu.css';
import {
  DIFFICULTY_LEVELS,
  MAX_NICK_LENGTH,
  PLANE_TYPES,
  SERVICE_TIME_S,
  ZONE_CAPTURE_SECONDS,
  planeCardInfoOf,
  planeLabelOf,
  type ChatMessage,
  type PlaneType,
  type ReplayListMessage,
  type RoomSummary,
} from '@air-combat/shared';
import { isGestureKey } from '../fullscreen';
import { GRAPHICS_QUALITIES, type GraphicsQuality, QUALITY_PRESETS } from '../graphics-quality';
import { getLang, setLang, t, type Lang, type MessageKey } from '../i18n';
import { difficultyLabelOf, modeLabelOf, roleLabelOf } from '../labels';
import { CREDITS, licenseUrl } from './credits';
import { cycleValue, moveSelection, parentOf, type MenuScreen } from './menu-nav';
import { button, el, heading, link, text, type Item, type LiveScreen, type ScreenKit } from './menu-parts';
import { PANEL_LAYER, Panel } from './panel';
import { barFrac, planeFactsOf, type PlaneFacts } from './plane-facts';
import { ReplaysScreen, type ReplaysActions } from './replays-screen';
import { RoomScreen, type RoomActions } from './room-screen';
import type { RoomView } from './room-view';
import { RoomsScreen, type RoomsActions } from './rooms-screen';
import { stepAllies, stepEnemies, withMode, type SoloSetup } from './solo-setup';

// Ekrany menu (docs/menu-v2.md): DOM nad sceną z samolotem. Moduł nie zna sieci ani sceny; ustawienia czyta i zmienia
// przez `MenuHost`. Klawiaturę, mysz i podpowiedzi obsługuje `Panel`: każdy ekran podaje tylko listę pozycji.

export interface MenuHost {
  startSolo(): void;
  /** Wyjście z gry: zamyka kartę, a gdy przeglądarka na to nie pozwala, zostawia ją pustą. */
  quit(): void;
  solo: SoloSetup;
  readonly rooms: RoomsActions;
  readonly room: RoomActions;
  readonly replays: ReplaysActions;
  /** Po każdej zmianie ekranu. */
  onScreen(screen: MenuScreen): void;
  nick: string;
  plane: PlaneType;
  quality: GraphicsQuality;
  offscreenArrows: boolean;
  motionBlur: boolean;
  fullscreen: boolean;
  /** 0..1; wyciszenie czyta się jako 0. */
  volume: number;
}

const LANG_NAMES: Record<Lang, string> = { pl: 'Polski', en: 'English' };
const QUALITY_KEY: Record<GraphicsQuality, MessageKey> = {
  low: 'quality.low',
  medium: 'quality.medium',
  high: 'quality.high',
  ultra: 'quality.ultra',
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
  ['help.act.gear', 'help.key.gear'],
  ['help.act.look', 'help.key.look'],
  ['help.act.scoreboard', 'help.key.scoreboard'],
  ['help.act.pause', 'help.key.pause'],
  ['help.act.mute', 'help.key.mute'],
  ['help.act.netpanel', 'help.key.netpanel'],
];

const BOT_PLANES: readonly (PlaneType | null)[] = [null, ...PLANE_TYPES];
/** Pozycja zaznaczona po otwarciu ekranu; bez wpisu pierwsza. */
const FIRST_ITEM: Partial<Record<MenuScreen, string>> = { solo: 'start', room: 'primary' };

export class MenuUI extends Panel implements ScreenKit {
  private readonly noticeEl = el('p', 'menu-notice');
  private readonly status = el('div', 'menu-status');
  private screen: MenuScreen = 'title';
  /** Zaznaczenie na ekranie głównym, do którego się wraca. */
  private mainSelected = '';
  private readonly roomScreen: RoomScreen;
  private readonly roomsScreen: RoomsScreen;
  private readonly replaysScreen: ReplaysScreen;

  constructor(private readonly host: MenuHost) {
    super('title', PANEL_LAYER.menu);
    this.roomScreen = new RoomScreen(host.room, () => this.open('settings'));
    this.roomsScreen = new RoomsScreen(host.rooms);
    this.replaysScreen = new ReplaysScreen(host.replays);
    this.noticeEl.setAttribute('role', 'alert');
    this.root.append(this.noticeEl);
    this.bar.append(this.status);
    window.addEventListener('pointerdown', () => {
      if (this.listening && this.screen === 'title') this.wake();
    });
  }

  /** `item` = pozycja zaznaczona na początku. */
  open(screen: MenuScreen, item = screen === 'main' ? this.mainSelected : FIRST_ITEM[screen]): void {
    this.leaveScreen();
    this.screen = screen;
    this.showNotice('');
    this.show(item);
    this.host.onScreen(screen);
  }

  override hide(): void {
    if (this.visible) this.leaveScreen();
    super.hide();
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

  setReplays(list: ReplayListMessage): void {
    this.replaysScreen.list = list;
    this.updateScreen('replays');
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

  rebuild(): void {
    this.render();
  }

  // --- nawigacja ---

  private leaveScreen(): void {
    if (this.screen === 'main') this.mainSelected = this.selectedId;
    this.leaveFocus();
  }

  private wake(): void {
    this.click();
    this.open('main');
  }

  protected back(): void {
    if (this.screen === 'room') {
      this.backInRoom();
      return;
    }
    const inRoom = this.roomScreen.view !== null;
    const parent = parentOf(this.screen, inRoom);
    if (!parent) return;
    this.click();
    this.open(parent, inRoom ? this.screen : undefined);
  }

  /** Esc najpierw zaznacza „Opuść pokój”, a dopiero drugi raz wychodzi: przypadkiem wyrzuciłby gracza z pokoju. */
  private backInRoom(): void {
    const leave = this.items.findIndex((item) => item.id === 'leave');
    if (this.selected === leave) this.press(this.items[leave]!);
    else this.select(leave);
  }

  protected backHint(): { label: MessageKey; run: () => void } | null {
    const leave = this.screen === 'room' ? this.items.find((i) => i.id === 'leave') : undefined;
    if (leave) return { label: 'room.leave', run: () => this.press(leave) };
    return parentOf(this.screen) ? { label: 'menu.hint.back', run: () => this.back() } : null;
  }

  override onKey(e: KeyboardEvent): void {
    if (this.screen !== 'title') {
      super.onKey(e);
      return;
    }
    if (!isGestureKey(e)) return;
    e.preventDefault();
    if (!e.repeat) this.wake();
  }

  // --- ekrany ---

  protected build(): void {
    this.root.dataset['screen'] = this.screen;
    if (this.screen === 'room') this.live(this.roomScreen);
    else if (this.screen === 'multiplayer') this.live(this.roomsScreen);
    else if (this.screen === 'replays') this.live(this.replaysScreen);
    else this.body.replaceChildren(...this[this.screen]());
  }

  private live(screen: LiveScreen): void {
    if (!screen.elements[0]?.isConnected) this.body.replaceChildren(...screen.elements);
    screen.fill(this);
  }

  private updateScreen(screen: MenuScreen): void {
    if (this.visible && this.screen === screen) this.render();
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
    add('replays', 'menu.replays', () => this.open('replays'));
    add('planes', 'menu.planes', () => this.open('planes'));
    add('settings', 'menu.settings', () => this.open('settings'));
    add('controls', 'menu.controls', () => this.open('controls'));
    add('credits', 'menu.credits', () => this.open('credits'));
    add('quit', 'menu.quit', () => this.host.quit());
    return [text('h1', 'menu-wordmark', 'DOGFIGHT'), list];
  }

  private solo(): HTMLElement[] {
    const { host } = this;
    const list = el('div', 'menu-rows');
    const change = (setup: SoloSetup): void => {
      host.solo = setup;
    };
    const { mode, observe } = host.solo;
    list.append(
      this.choice('role', 'field.role', () => roleLabelOf(host.solo.observe), () => {
        change({ ...host.solo, observe: !observe });
        this.render(); // obserwator nie wybiera samolotu, a boty liczą się inaczej
      }),
    );
    if (!observe) {
      list.append(
        this.choice('plane', 'field.plane', () => planeCardInfoOf(host.plane).fullName, (step) => {
          host.plane = cycleValue(PLANE_TYPES, host.plane, step);
        }),
      );
    }
    list.append(
      this.choice('mode', 'field.mode', () => modeLabelOf(host.solo.mode), () => {
        change(withMode(host.solo, mode === 'team' ? 'ffa' : 'team'));
        this.render(); // dochodzi albo znika wiersz sojuszników
      }),
    );
    // obserwator widzi całe składy, razem z botem, który leci zamiast niego
    const enemies = (): HTMLElement =>
      this.choice(
        'enemies',
        !observe ? 'solo.enemies' : mode === 'team' ? 'team.b' : 'solo.pilots',
        () => String(host.solo.enemies + (observe && mode !== 'team' ? 1 : 0)),
        (step) => {
          change(stepEnemies(host.solo, step));
          this.refresh(); // mogło ubyć sojuszników
        },
      );
    const allies = (): HTMLElement =>
      this.choice(
        'allies',
        observe ? 'team.a' : 'solo.allies',
        () => String(host.solo.allies + (observe ? 1 : 0)),
        (step) => {
          change(stepAllies(host.solo, step));
          this.refresh();
        },
      );
    if (mode === 'team' && observe) list.append(allies(), enemies()); // A przed B
    else list.append(enemies(), ...(mode === 'team' ? [allies()] : []));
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
    return [heading(t('menu.solo')), list, start];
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
      this.click();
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
    return [heading(t('menu.planes')), tabs, sheet];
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
        this.render(); // dochodzi albo znika wiersz rozmycia ruchu
      }),
      ...(QUALITY_PRESETS[host.quality].motionBlur
        ? [
            this.choice('motionBlur', 'settings.motionBlur', () => onOff(host.motionBlur), () => {
              host.motionBlur = !host.motionBlur;
            }),
          ]
        : []),
      this.volumeRow(host),
      this.choice('arrows', 'settings.arrows', () => onOff(host.offscreenArrows), () => {
        host.offscreenArrows = !host.offscreenArrows;
      }),
    );
    return [heading(t('menu.settings')), list];
  }

  private controls(): HTMLElement[] {
    const table = el('dl', 'menu-controls');
    for (const [action, keys] of CONTROLS) table.append(text('dt', '', t(action)), text('dd', '', t(keys)));
    const goal = t('help.goal', { min: Math.round(ZONE_CAPTURE_SECONDS / 60), s: SERVICE_TIME_S });
    return [heading(t('menu.controls')), table, text('p', 'menu-note', goal)];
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
      heading(t('menu.credits')),
      list,
      text('p', 'menu-note', t('credits.changed')),
      text('p', 'menu-note', t('credits.others')),
    ];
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
