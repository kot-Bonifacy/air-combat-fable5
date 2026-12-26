import { describe, expect, it } from 'vitest';
import {
  unpackWaves,
  WAVE_COLS,
  WAVE_FRAMES,
  WAVE_RANGE,
  WAVE_SQUARE_RANGE,
  WAVE_TILE_PX,
  waveFrame,
} from './water-waves';

const N = WAVE_TILE_PX;
const WIDTH = N * WAVE_COLS;
const BAND_ROWS = N * (WAVE_FRAMES / WAVE_COLS);

describe('fale morza', () => {
  it('klatka atlasu trafia do swojej warstwy: nachylenia, piana i kwadrat nachylenia', () => {
    const atlas = new Uint8Array(WIDTH * BAND_ROWS * 3 * 4).fill(128);
    const [frame, x, y] = [13, 7, 200]; // wiersz 1, kolumna 5
    const at = (band: number): number =>
      ((band * BAND_ROWS + Math.floor(frame / WAVE_COLS) * N + y) * WIDTH + (frame % WAVE_COLS) * N + x) * 4;
    [atlas[at(0)], atlas[at(1)], atlas[at(2)]] = [191, 64, 250];

    const out = unpackWaves(atlas);
    expect(out).toHaveLength(N * N * WAVE_FRAMES * 4);
    const o = (frame * N * N + y * N + x) * 4;
    expect([...out.subarray(o, o + 3)]).toEqual([191, 64, 250]);
    const slope = (v: number): number => (v / 255) * 2 * WAVE_RANGE - WAVE_RANGE;
    const square = slope(191) ** 2 + slope(64) ** 2;
    expect((out[o + 3]! / 255) * WAVE_SQUARE_RANGE).toBeCloseTo(square, 1);
    expect(out[o + 4 + 3]).toBe(0); // sąsiad płaski
  });

  it('pętla wraca do początku, a większe fale płyną wolniej', () => {
    for (const tileM of [4, 100, 613])
      for (const t of [0, 3.3, 47, 7200]) {
        expect(waveFrame(t, tileM)).toBeGreaterThanOrEqual(0);
        expect(waveFrame(t, tileM)).toBeLessThan(WAVE_FRAMES);
      }
    expect(waveFrame(1, 100)).toBeCloseTo(5);
    expect(waveFrame(1, 400)).toBeCloseTo(2.5);
    expect(waveFrame(6.4 + 1, 100)).toBeCloseTo(5);
  });
});
