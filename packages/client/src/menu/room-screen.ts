import {
  DIFFICULTY_LEVELS,
  MAX_CHAT_LENGTH,
  MAX_PLAYERS_PER_ROOM,
  PLANE_TYPES,
  TEAM_COUNT,
  planeCardInfoOf,
  planeLabelOf,
  type ChatMessage,
  type DifficultyLevel,
  type MatchMode,
  type PlaneType,
  type RoomPlayer,
} from '@air-combat/shared';
import { t } from '../i18n';
import { difficultyLabelOf, modeLabelOf, roleLabelOf, teamLabelOf } from '../labels';
import { cycleValue } from './menu-nav';
import { el, icon, text, type Item, type LiveScreen, type ScreenKit } from './menu-parts';
import { addBotId, roomStatus, teamsOf, type RoomStatus, type RoomView } from './room-view';

// Poczekalnia pokoju. Wartości przychodzą z serwera (`view`), a zmiany idą przez `RoomActions`.

export interface RoomActions {
  startMatch(): void;
  leaveRoom(): void;
  setObserver(observe: boolean): void;
  /** Obserwator wraca z poczekalni do trwającej walki. */
  watchMatch(): void;
  selectPlane(plane: PlaneType): void;
  selectTeam(team: number): void;
  setReady(ready: boolean): void;
  setMode(mode: MatchMode): void;
  /** `team` null = tryb bez drużyn; `plane` null = losuje serwer. */
  addBot(team: number | null, difficulty: DifficultyLevel, plane: PlaneType | null): void;
  removeBot(botId: number): void;
  editBot(botId: number, change: { team?: number; difficulty?: DifficultyLevel }): void;
  sendChat(text: string): void;
}

const MODES: readonly MatchMode[] = ['ffa', 'team'];
const BOT_PLANES: readonly (PlaneType | null)[] = [null, ...PLANE_TYPES];
const CHAT_LINES_MAX = 100;
/** Przy liczniejszej drużynie wiersze są niższe, bo dół ekranu zajmują przyciski i czat. */
const CROWDED = 7;

export class RoomScreen implements LiveScreen {
  view: RoomView | null = null;
  private readonly head = el('header', 'menu-room-head');
  private readonly settings = el('div', 'menu-room-settings');
  private readonly roster = el('div', 'menu-room-roster');
  private readonly controls = el('div', 'menu-room-controls');
  private readonly chat = el('div', 'menu-chat');
  private readonly observers = el('p', 'menu-room-observers');
  private readonly log = el('div', 'menu-chat-log menu-paper');
  private readonly chatInput = el('input', 'menu-chat-input');
  private readonly chatItem: Item;
  /** Gracz widzi koniec czatu, więc nowe wiadomości go przewijają; przewinięty w górę zostaje w miejscu. */
  private atChatEnd = true;
  readonly elements = [this.head, this.settings, this.roster, this.controls, this.chat];
  /** Następny dodawany bot; zostaje między dodaniami. */
  private botPlane: PlaneType | null = null;
  private botLevel: DifficultyLevel = 'normalny';

  constructor(
    private readonly actions: RoomActions,
    private readonly openSettings: () => void,
  ) {
    this.chatInput.maxLength = MAX_CHAT_LENGTH;
    this.chatInput.autocomplete = 'off';
    this.chat.append(this.observers, this.log, this.chatInput);
    this.log.addEventListener('scroll', () => {
      this.atChatEnd = this.log.scrollHeight - this.log.scrollTop - this.log.clientHeight < 30;
    });
    this.chatItem = {
      id: 'chat',
      el: this.chatInput,
      input: this.chatInput,
      sticky: true,
      enter: 'menu.hint.send',
      confirm: () => this.send(),
    };
  }

  fill(kit: ScreenKit): void {
    const { view } = this;
    if (!view) return;
    const status = roomStatus(view);
    this.head.replaceChildren(
      text('h2', 'menu-heading', t('room.title', { code: view.code })),
      text('p', 'menu-room-share', t('room.share')),
    );
    this.settings.replaceChildren(...this.settingRows(kit, view, status));
    this.roster.classList.toggle('is-ffa', !status.isTeam);
    this.roster.replaceChildren(...this.columns(kit, view, status));
    this.controls.replaceChildren(...this.controlButtons(kit, status));
    const names = view.observers.map((o) => (o.id === view.youId ? t('room.you', { nick: o.nick }) : o.nick)).join(', ');
    this.observers.textContent = names && t('room.observers', { names });
    this.chatInput.placeholder = t('room.chatPlaceholder');
    this.chatInput.setAttribute('aria-label', t('room.chat'));
    kit.add(this.chatItem);
    this.followChat(); // ekran otwarty na nowo zaczyna od góry
  }

  appendChat(msg: ChatMessage): void {
    const line = el('p', msg.id === null ? 'menu-chat-system' : '');
    if (msg.id !== null) {
      line.append(text('b', msg.id === this.view?.youId ? 'is-own' : '', msg.nick), ' ');
    }
    line.append(msg.text);
    this.log.append(line);
    while (this.log.childElementCount > CHAT_LINES_MAX) this.log.firstElementChild?.remove();
    this.followChat();
  }

  clearChat(): void {
    this.log.replaceChildren();
    this.chatInput.value = '';
    this.atChatEnd = true;
  }

  private followChat(): void {
    if (this.atChatEnd) this.log.scrollTop = this.log.scrollHeight;
  }

  private send(): void {
    const message = this.chatInput.value.trim();
    if (!message) return;
    this.actions.sendChat(message);
    this.chatInput.value = '';
  }

  private settingRows(kit: ScreenKit, view: RoomView, status: RoomStatus): HTMLElement[] {
    const { isHost, isTeam, inProgress, observing, full, me } = status;
    if (inProgress) return [];
    const { actions } = this;
    const own = el('div', '');
    own.append(
      kit.choice('role', 'field.role', () => roleLabelOf(observing), () => {
        if (observing && full) kit.notice(t('room.full'));
        else actions.setObserver(!observing);
      }),
    );
    if (me) {
      own.append(
        kit.choice('plane', 'field.plane', () => planeCardInfoOf(me.planeType).fullName, (step) => {
          actions.selectPlane(cycleValue(PLANE_TYPES, me.planeType, step));
        }),
      );
    }
    if (isTeam && me) {
      own.append(
        kit.choice('team', 'room.team', () => teamLabelOf(me.faction), () => {
          actions.selectTeam((me.faction + 1) % TEAM_COUNT);
        }),
      );
    }
    const room = el('div', '');
    if (!isHost) {
      const row = el('div', 'menu-row');
      row.append(text('span', 'menu-label', t('field.mode')), text('span', 'menu-fixed', modeLabelOf(view.mode)));
      room.append(row);
      return [own, room];
    }
    room.append(
      kit.choice('mode', 'field.mode', () => modeLabelOf(view.mode), (step) => {
        actions.setMode(cycleValue(MODES, view.mode, step));
      }),
      kit.choice(
        'botPlane',
        'room.botPlane',
        () => (this.botPlane ? planeLabelOf(this.botPlane) : t('room.randomPlane')),
        (step) => {
          this.botPlane = cycleValue(BOT_PLANES, this.botPlane, step);
        },
      ),
      kit.choice('botLevel', 'room.botLevel', () => difficultyLabelOf(this.botLevel), (step) => {
        this.botLevel = cycleValue(DIFFICULTY_LEVELS, this.botLevel, step);
      }),
    );
    return [own, room];
  }

  private columns(kit: ScreenKit, view: RoomView, status: RoomStatus): HTMLElement[] {
    if (!status.isTeam) {
      const title = t('room.pilots', { count: view.players.length, max: MAX_PLAYERS_PER_ROOM });
      return [this.column(kit, view, status, title, view.players, null)];
    }
    return teamsOf(view.players).map((players, faction) => {
      const title = t('room.teamHead', { team: teamLabelOf(faction), count: players.length });
      const column = this.column(kit, view, status, title, players, faction);
      column.dataset['team'] = String(faction);
      return column;
    });
  }

  /** „Dodaj bota” stoi w nagłówku listy, żeby po dodaniu został pod kursorem. */
  private column(
    kit: ScreenKit,
    view: RoomView,
    status: RoomStatus,
    title: string,
    players: readonly RoomPlayer[],
    faction: number | null,
  ): HTMLElement {
    const column = el('section', 'menu-pilots menu-paper');
    column.classList.toggle('is-crowded', faction !== null && players.length > CROWDED);
    const head = el('header', 'menu-pilots-head');
    head.append(text('h3', '', title));
    column.append(head);
    if (status.isHost && !status.inProgress) {
      // w pełnym pokoju pozycja zostaje: gdyby znikła, kolejny Enter trafiłby w następną, czyli w start
      const add = kit.action(
        addBotId(faction),
        t(status.full ? 'room.full' : 'room.addBot'),
        () => {
          if (!status.full) this.actions.addBot(faction, this.botLevel, this.botPlane);
        },
        { className: 'menu-add-bot', enter: status.full ? 'menu.hint.confirm' : 'room.addBot' },
      );
      add.classList.toggle('is-off', status.full);
      if (!status.full) add.prepend(icon('add'));
      head.append(add);
    }
    const list = el('div', 'menu-pilot-list');
    list.append(...players.map((p) => this.pilotRow(kit, view, status, p)));
    column.append(list);
    return column;
  }

  private pilotRow(kit: ScreenKit, view: RoomView, status: RoomStatus, p: RoomPlayer): HTMLElement {
    const row = el('div', 'menu-pilot');
    const nick = p.id === view.youId ? t('room.you', { nick: p.nick }) : p.nick;
    row.append(text('span', 'menu-pilot-nick', nick), text('span', 'menu-pilot-plane', planeLabelOf(p.planeType)));
    if (p.isBot && status.isHost && !status.inProgress) this.botControls(kit, status, p, row);
    else {
      row.classList.toggle('is-away', p.disconnected === true);
      row.append(text('span', 'menu-pilot-state', pilotState(view, p)));
    }
    return row;
  }

  private botControls(kit: ScreenKit, { isTeam }: RoomStatus, bot: RoomPlayer, row: HTMLElement): void {
    const level = bot.botDifficulty ?? 'normalny';
    const move = (): void => this.actions.editBot(bot.id, { team: (bot.faction + 1) % TEAM_COUNT });
    const remove = (): void => this.actions.removeBot(bot.id);
    const item: Item = {
      id: `pilot${String(bot.id)}`,
      el: row,
      side: (step) => this.actions.editBot(bot.id, { difficulty: cycleValue(DIFFICULTY_LEVELS, level, step) }),
      remove,
      ...(isTeam ? { confirm: move, enter: 'room.move' as const } : {}),
    };
    row.tabIndex = -1;
    row.append(kit.picker(item, text('span', 'menu-value', difficultyLabelOf(level))));
    if (isTeam) row.append(kit.iconButton(icon('swap'), 'room.move', move));
    row.append(kit.iconButton(icon('remove'), 'room.remove', remove));
    kit.add(item);
  }

  private controlButtons(kit: ScreenKit, status: RoomStatus): HTMLElement[] {
    const { actions } = this;
    const out: HTMLElement[] = [];
    if (status.inProgress) {
      if (status.observing) {
        out.push(kit.action('primary', t('observe.watchMatch'), () => actions.watchMatch(), { className: 'menu-start' }));
      }
    } else {
      if (status.isHost) {
        const blocked = status.emptyTeam || status.noPilots;
        const start = (): void => {
          if (!blocked) actions.startMatch(); // powód stoi obok, w `roomNote`
        };
        const b = kit.action('primary', t('field.start'), start, { className: 'menu-start' });
        b.classList.toggle('is-off', blocked);
        out.push(b);
      } else if (!status.observing) {
        const ready = status.me?.ready ?? false;
        const b = kit.action('primary', t(ready ? 'room.unready' : 'room.ready'), () => actions.setReady(!ready), {
          className: 'menu-ready',
        });
        b.classList.toggle('is-on', ready);
        out.push(b);
      }
    }
    out.push(text('p', 'menu-room-note', roomNote(status)));
    out.push(
      kit.action('settings', t('menu.settings'), () => this.openSettings(), { className: 'menu-minor' }),
      kit.action('leave', t('room.leave'), () => actions.leaveRoom(), { className: 'menu-minor' }),
    );
    return out;
  }
}

function pilotState(view: RoomView, p: RoomPlayer): string {
  if (p.disconnected) return t('room.state.away');
  if (p.isBot) return p.botDifficulty ? t('room.state.bot', { level: difficultyLabelOf(p.botDifficulty) }) : t('room.state.botOnly');
  if (p.id === view.hostId) return t('room.state.host');
  return t(p.ready ? 'room.state.ready' : 'room.state.notReady');
}

function roomNote({ isHost, inProgress, observing, noPilots, noOpponents, emptyTeam, guests, ready }: RoomStatus): string {
  if (inProgress) return t(observing ? 'room.note.observing' : 'room.note.inProgress');
  if (!isHost) return t('room.note.guest');
  if (noPilots) return t('room.note.noPilots');
  if (emptyTeam) return t('room.note.emptyTeam');
  if (noOpponents) return t('room.note.noOpponents');
  return guests > 0 ? t('room.note.ready', { ready, total: guests }) : '';
}
