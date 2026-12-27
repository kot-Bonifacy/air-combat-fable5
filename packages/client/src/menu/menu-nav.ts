// Nawigacja menu bez DOM: klawisze, zaznaczenie, zmiana wartości i powroty między ekranami.

export type MenuScreen =
  | 'title'
  | 'main'
  | 'solo'
  | 'multiplayer'
  | 'room'
  | 'replays'
  | 'planes'
  | 'settings'
  | 'controls'
  | 'credits';
export type MenuKey = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back' | 'remove';

const KEY_OF_CODE: Record<string, MenuKey> = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Enter: 'confirm',
  NumpadEnter: 'confirm',
  Space: 'confirm',
  Delete: 'remove',
  Escape: 'back',
  Backspace: 'back', // w Firefoksie Esc zamyka pełny ekran i do strony nie dociera
};
/** W polu tekstowym reszta klawiszy należy do wpisywania. */
const KEYS_WHILE_TYPING = new Set(['ArrowUp', 'ArrowDown', 'Enter', 'NumpadEnter', 'Escape']);

export function menuKeyOf(code: string, typing: boolean): MenuKey | null {
  if (typing && !KEYS_WHILE_TYPING.has(code)) return null;
  return KEY_OF_CODE[code] ?? null;
}

/** Ekran, do którego prowadzi „Wróć”; null = nie ma dokąd (z pokoju wychodzi się, a nie wraca). */
export function parentOf(screen: MenuScreen, inRoom = false): MenuScreen | null {
  if (screen === 'title' || screen === 'main' || screen === 'room') return null;
  return inRoom ? 'room' : 'main';
}

/** Zaznaczenie po ruchu w górę (-1) lub w dół (1); lista się zawija. */
export function moveSelection(index: number, count: number, step: -1 | 1): number {
  return count === 0 ? 0 : (index + step + count) % count;
}

/** Następna wartość z listy; lista się zawija, a wartość spoza niej zaczyna od początku. */
export function cycleValue<T>(values: readonly T[], current: T, step: -1 | 1): T {
  const at = values.indexOf(current);
  return values[at < 0 ? 0 : (at + step + values.length) % values.length]!;
}

/** Głośność [0..1] w krokach co 10 %, bez zawijania. */
export function stepVolume(volume: number, step: -1 | 1): number {
  return Math.min(10, Math.max(0, Math.round(volume * 10) + step)) / 10;
}
