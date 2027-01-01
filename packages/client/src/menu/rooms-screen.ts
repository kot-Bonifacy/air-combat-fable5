import { ROOM_CODE_LENGTH, type RoomSummary } from '@air-combat/shared';
import { t } from '../i18n';
import { modeLabelOf, roleLabelOf } from '../labels';
import { button, el, text, type Item, type LiveScreen, type ScreenKit } from './menu-parts';
import { cleanRoomCode, openRooms } from './room-view';

// Gra wieloosobowa: lista pokoi, założenie pokoju i wejście po kodzie od znajomego, jako pilot albo obserwator.

export interface RoomsActions {
  createRoom(observe: boolean): void;
  joinRoom(code: string, observe: boolean): void;
}

/** Tyle wierszy mieści się na ekranie; do dalszych pokoi zostaje kod. */
const ROWS_MAX = 7;

export class RoomsScreen implements LiveScreen {
  rooms: readonly RoomSummary[] = [];
  private readonly head = el('header', '');
  private readonly list = el('div', 'menu-rooms menu-paper');
  private readonly create = el('div', 'menu-list');
  private readonly codeRow = el('div', 'menu-row');
  private readonly codeLabel = el('span', 'menu-label');
  private readonly codeInput = el('input', 'menu-input menu-code-input');
  private readonly joinButton: HTMLButtonElement;
  private readonly codeItem: Item;
  private kit: ScreenKit | null = null;
  /** Rola, w której gracz wejdzie do pokoju. */
  private observe = false;
  private readonly role = el('div', '');
  readonly elements = [this.head, this.list, this.role, this.create, this.codeRow];

  constructor(private readonly actions: RoomsActions) {
    this.codeInput.spellcheck = false;
    this.codeInput.autocomplete = 'off';
    this.codeInput.addEventListener('input', () => {
      const code = cleanRoomCode(this.codeInput.value);
      if (code !== this.codeInput.value) this.codeInput.value = code;
      this.kit?.notice(''); // błąd dotyczył poprzedniego kodu
    });
    this.joinButton = button('menu-join', '', () => this.kit?.press(this.codeItem));
    this.joinButton.tabIndex = -1;
    this.codeRow.dataset['item'] = 'code';
    this.codeRow.append(this.codeLabel, this.codeInput, this.joinButton);
    this.codeItem = {
      id: 'code',
      el: this.codeRow,
      input: this.codeInput,
      sticky: true,
      enter: 'rooms.join',
      confirm: () => this.join(),
    };
  }

  fill(kit: ScreenKit): void {
    this.kit = kit;
    this.head.replaceChildren(text('h2', 'menu-heading', t('menu.multiplayer')));
    this.list.replaceChildren(...this.rows(kit));
    this.role.replaceChildren(
      kit.choice('role', 'field.role', () => roleLabelOf(this.observe), () => {
        this.observe = !this.observe;
        kit.rebuild(); // od roli zależy lista
      }),
    );
    this.create.replaceChildren(kit.action('create', t('rooms.create'), () => this.actions.createRoom(this.observe)));
    this.codeLabel.textContent = t('rooms.code.label');
    this.joinButton.textContent = t('rooms.join');
    kit.add(this.codeItem);
  }

  private rows(kit: ScreenKit): HTMLElement[] {
    const rooms = openRooms(this.rooms, this.observe);
    if (rooms.length === 0) return [text('p', 'menu-rooms-empty', t('rooms.empty'))];
    const header = el('div', 'menu-room-row menu-rooms-head');
    for (const key of ['rooms.code', 'field.mode', 'rooms.players', 'rooms.state'] as const) header.append(text('span', '', t(key)));
    const rows = rooms.slice(0, ROWS_MAX).map((room) => {
      const row = kit.action(`room${room.code}`, '', () => this.actions.joinRoom(room.code, room.observe), {
        className: 'menu-room-row',
        enter: room.observe ? 'observe.watch' : 'rooms.join',
      });
      row.append(
        text('b', '', room.code),
        text('span', '', modeLabelOf(room.mode)),
        text('span', '', t('rooms.count', { count: room.playerCount, max: room.maxPlayers })),
        text('span', '', t(room.state === 'playing' ? 'rooms.state.playing' : 'rooms.state.waiting')),
      );
      return row;
    });
    const more = rooms.length - rows.length;
    return [header, ...rows, ...(more > 0 ? [text('p', 'menu-rooms-more', t('rooms.more', { n: more }))] : [])];
  }

  private join(): void {
    const code = cleanRoomCode(this.codeInput.value);
    if (code.length === ROOM_CODE_LENGTH) this.actions.joinRoom(code, this.observe);
    else this.kit?.notice(t('rooms.code.short', { n: ROOM_CODE_LENGTH }));
  }
}
