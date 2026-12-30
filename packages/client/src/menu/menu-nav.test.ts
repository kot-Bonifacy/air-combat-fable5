import { describe, expect, it } from 'vitest';
import { cycleValue, menuKeyOf, moveSelection, parentOf, stepVolume } from './menu-nav';

describe('nawigacja menu', () => {
  it('zaznaczenie zawija się w obie strony', () => {
    expect(moveSelection(0, 6, -1)).toBe(5);
    expect(moveSelection(5, 6, 1)).toBe(0);
    expect(moveSelection(2, 6, 1)).toBe(3);
    expect(moveSelection(0, 0, 1)).toBe(0);
  });

  it('wartości się zawijają, a nieznana zaczyna od początku', () => {
    const values = ['low', 'medium', 'high'];
    expect(cycleValue(values, 'high', 1)).toBe('low');
    expect(cycleValue(values, 'low', -1)).toBe('high');
    expect(cycleValue(values, 'inna', -1)).toBe('low');
  });

  it('głośność chodzi co 10 % i nie zawija się', () => {
    expect(stepVolume(0.7, 1)).toBe(0.8);
    expect(stepVolume(1, 1)).toBe(1);
    expect(stepVolume(0, -1)).toBe(0);
    // suwak w menu pauzy ustawia co 1 %
    expect(stepVolume(0.73, 1)).toBe(0.8);
  });

  it('w polu tekstowym litery, strzałki w bok i Delete należą do pola', () => {
    for (const code of ['KeyW', 'KeyA', 'ArrowLeft', 'Space', 'Delete']) {
      expect(menuKeyOf(code, false)).not.toBeNull();
      expect(menuKeyOf(code, true)).toBeNull();
    }
    expect(menuKeyOf('ArrowDown', true)).toBe('down');
    expect(menuKeyOf('Enter', true)).toBe('confirm');
    expect(menuKeyOf('Escape', true)).toBe('back');
    expect(menuKeyOf('KeyM', false)).toBeNull();
    expect(menuKeyOf('Backspace', false)).toBeNull(); // wraca tylko Esc
  });

  it('z każdego ekranu wraca się do menu głównego, a z niego nigdzie', () => {
    expect(parentOf('main')).toBeNull();
    expect(parentOf('title')).toBeNull();
    for (const screen of ['solo', 'multiplayer', 'planes', 'settings', 'controls', 'credits'] as const) {
      expect(parentOf(screen)).toBe('main');
    }
  });

  it('z ustawień otwartych w pokoju wraca się do pokoju, a z pokoju nigdzie', () => {
    expect(parentOf('settings', true)).toBe('room');
    expect(parentOf('room', true)).toBeNull();
  });
});
