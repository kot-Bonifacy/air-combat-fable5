import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import * as waves from '../packages/client/src/water-waves';

const root = resolve(import.meta.dirname, '..');
const py = readFileSync(resolve(root, 'tools/blender/waves.py'), 'utf8');

it('gra i skrypt fal mają te same wymiary atlasu', () => {
  for (const name of ['WAVE_TILE_PX', 'WAVE_FRAMES', 'WAVE_COLS', 'WAVE_RANGE'] as const)
    expect(Number(new RegExp(`^${name} = ([\\d.]+)`, 'm').exec(py)?.[1])).toBe(waves[name]);
});

it('plik fal ma trzy pasma klatek i mieści się w budżecie', () => {
  const file = resolve(root, `assets${waves.WAVES_URL}`);
  const bytes = readFileSync(file);
  expect(bytes.toString('latin1', 0, 4) + bytes.toString('latin1', 8, 16)).toBe('RIFFWEBPVP8 ');
  // nagłówek klatki VP8: szerokość i wysokość po 14 bitów
  const [width, height] = [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
  expect(width).toBe(waves.WAVE_COLS * waves.WAVE_TILE_PX);
  expect(height).toBe((3 * waves.WAVE_FRAMES * waves.WAVE_TILE_PX) / waves.WAVE_COLS);
  expect(statSync(file).size).toBeLessThan(800_000);
});
