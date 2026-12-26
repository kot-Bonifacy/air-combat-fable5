import { describe, expect, it } from 'vitest';
import { isGestureKey, restoreAfterExit } from './fullscreen';

const press = (key: string, mods = {}) => ({ key, ctrlKey: false, altKey: false, metaKey: false, ...mods });

describe('pełny ekran', () => {
  it('gestem jest zwykły klawisz, a nie Esc, modyfikator, klawisz funkcyjny ani skrót', () => {
    for (const key of ['a', 'F', 'Enter', ' ', 'ArrowUp']) expect(isGestureKey(press(key))).toBe(true);
    for (const key of ['Escape', 'Shift', 'Control', 'Alt', 'F5', 'F11']) expect(isGestureKey(press(key))).toBe(false);
    expect(isGestureKey(press('r', { ctrlKey: true }))).toBe(false);
  });

  it('Esc w Firefoksie zamyka ekran tylko do następnego kliknięcia', () => {
    expect(restoreAfterExit(false, true)).toBe(true);
  });

  it('gdy Esc należy do gry, wyjście jest świadome i zostaje', () => {
    expect(restoreAfterExit(true, true)).toBe(false);
  });

  it('po otwarciu linku pełny ekran wraca', () => {
    expect(restoreAfterExit(true, false)).toBe(true);
  });
});
