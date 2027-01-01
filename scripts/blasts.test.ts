import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { planeFiles } from '../packages/client/src/plane-mesh';
import { BOUNDS_PX, frameBounds, BLAST_GRID, BLAST_MOTION_MAX, blastFrame, type BlastName, BLASTS, SPARE_255 } from '../packages/client/src/blast-frames';
import { PLANE_TYPES } from '../packages/shared/src/planes/plane-type';
import { readGlb, root } from './read-glb';

// Kontrakt plików z blasts.py, debris.py i crater.py (grafika v3, W12).

const NAMES = Object.keys(BLASTS) as BlastName[];
const asset = (path: string): string => resolve(root, 'assets', path);
/** Na Windows git zapisuje pliki z CRLF, a wzorce poniżej kończą się na `\n`. */
const scriptText = (name: string): string => readFileSync(resolve(root, 'tools/blender', name), 'utf8').replaceAll('\r\n', '\n');
const sizeOf = (...paths: string[]): number => paths.reduce((sum, p) => sum + statSync(asset(p)).size, 0);

describe('klatki wybuchów', () => {
  const script = scriptText('blasts.py');

  it('gra i skrypt mają tę samą tabelę', () => {
    const rows = [...script.matchAll(/"(\w+)": dict\(first=(\d+), count=(\d+), last=\d+, pace=([\d.]+), light=([\d.]+), upright=(\w+)/g)];
    expect(rows.map((r) => r[1])).toEqual(NAMES);
    for (const [, name, first, count, pace, light, upright] of rows)
      expect(BLASTS[name as BlastName]).toEqual({
        first: Number(first),
        count: Number(count),
        pace: Number(pace),
        light: Number(light),
        upright: upright === 'True',
      });
    expect(script).toContain(`COLS, ROWS = ${String(BLAST_GRID.cols)}, ${String(BLAST_GRID.rows)}\n`);
    expect(scriptText('scankit.py')).toContain(`SPARE = ${String(SPARE_255)} / 255\n`);
    expect(script).toContain(`MOTION_MAX = ${String(BLAST_MOTION_MAX)} `);
  });

  it('efekty wypełniają atlas bez dziur, a czas idzie od pierwszej do ostatniej klatki', () => {
    let next = 0;
    for (const name of NAMES) {
      const { first, count } = BLASTS[name];
      expect(first).toBe(next);
      next = first + count;
      expect(blastFrame(name, 0)).toBe(first);
      expect(blastFrame(name, 1)).toBeCloseTo(next - 1, 6);
      expect(blastFrame(name, 2)).toBeLessThanOrEqual(next - 1);
      for (let life = 0; life < 1; life += 0.05) expect(blastFrame(name, life + 0.05)).toBeGreaterThan(blastFrame(name, life));
    }
    expect(next).toBe(BLAST_GRID.cols * BLAST_GRID.rows);
  });
});

it('prostokąt klatki obejmuje wszystko, co na niej widać, i nic ponadto', () => {
  const alpha = new Uint8Array(BLAST_GRID.cols * BLAST_GRID.rows * BOUNDS_PX ** 2).fill(SPARE_255);
  const width = BLAST_GRID.cols * BOUNDS_PX;
  // klatka 17 (drugi wiersz, druga kolumna): plama od 10 do 20 w poziomie, od 40 do 50 od góry
  for (let y = 40; y < 50; y++) for (let x = 10; x < 20; x++) alpha[(BOUNDS_PX + y) * width + BOUNDS_PX + x] = 90;
  const [left, bottom, right, top] = frameBounds(alpha).subarray(17 * 4, 18 * 4);
  expect([left, bottom, right, top].map((v) => v! * BOUNDS_PX)).toEqual([7, 11, 23, 27]);
});

describe.each(PLANE_TYPES)('odłamki: %s', (plane) => {
  const file = readGlb(asset(planeFiles(plane).debrisUrl.slice(1)));

  it('dziesięć kawałków w budżecie, każdy jednym draw callem i wyśrodkowany', () => {
    expect(file.glb.nodes.map((n) => n.name).sort()).toEqual(['blade', 'cowl', 'fin', 'ribs', 'side', 'spine', 'tail', 'tip', 'wing_a', 'wing_b']);
    let total = 0;
    for (const { name } of file.glb.nodes) {
      const [prim, ...more] = file.prims(name);
      expect(more).toHaveLength(0);
      expect(Object.keys(prim!.attributes).sort()).toEqual(['COLOR_0', 'NORMAL', 'POSITION', 'TEXCOORD_0']);
      total += file.glb.accessors[prim!.indices]!.count / 3;
      const { min, max } = file.glb.accessors[prim!.attributes.POSITION!]!;
      for (let k = 0; k < 3; k++) {
        expect((min![k]! + max![k]!) / 2).toBeCloseTo(0, 1);
        expect(max![k]! - min![k]!).toBeLessThan(2.3);
      }
    }
    expect(total).toBeLessThanOrEqual(2_500);
  });

  it('dane w barwie: poszycie ma farbę, żebra goły metal, a brzegi są okopcone', () => {
    const paintOf = (name: string): { painted: number; bare: number; soot: number } => {
      const flags = file.mesh(name).geometry.getAttribute('color');
      let [painted, bare, soot] = [0, 0, 0];
      for (let i = 0; i < flags.count; i++) {
        if (flags.getX(i) > 0.5) painted++;
        else bare++;
        soot = Math.max(soot, flags.getY(i));
      }
      return { painted, bare, soot };
    };
    expect(paintOf('ribs').painted).toBe(0);
    for (const name of ['wing_a', 'wing_b', 'side', 'spine', 'cowl']) {
      const { painted, bare, soot } = paintOf(name);
      expect(painted).toBeGreaterThan(40);
      expect(bare).toBeGreaterThan(10);
      expect(soot).toBeGreaterThan(0.3);
    }
  });
});

describe('ślady na ziemi', () => {
  const file = readGlb(asset('models/ground/crater-v1.glb'));

  it.each([
    ['crater', 0, 1_400, 0.6],
    ['scorch', 0.5, 800, 0.2],
  ] as const)('%s: płaski na brzegu, nad gruntem w środku, w swojej połowie tekstury', (name, half, limit, high) => {
    const [prim] = file.prims(name);
    expect(file.glb.accessors[prim!.indices]!.count / 3).toBeLessThanOrEqual(limit);
    const { geometry } = file.mesh(name);
    const [at, uv] = [geometry.getAttribute('position'), geometry.getAttribute('uv')];
    let top = 0;
    for (let i = 0; i < at.count; i++) {
      const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
      top = Math.max(top, y);
      expect(y).toBeGreaterThan(-0.25); // bryły ziemi są wciśnięte w grunt
      if (Math.max(Math.abs(x), Math.abs(z)) > 11.5) expect(y).toBeLessThan(0.01);
      expect(uv.getX(i)).toBeGreaterThanOrEqual(half);
      expect(uv.getX(i)).toBeLessThanOrEqual(half + 0.5);
    }
    expect(top).toBeGreaterThan(high);
    expect(top).toBeLessThan(2);
  });
});

it('wszystko poza plikami dla „ultra” waży najwyżej 8 MB', () => {
  expect(
    sizeOf(
      ...['a-2k.avif', 'b-2k.avif', 'motion.png'].map((f) => `textures/fx/blasts-v1-${f}`),
      ...['.glb', '-color.avif', '-detail.avif'].map((f) => `models/ground/crater-v1${f}`),
      ...PLANE_TYPES.map((p) => planeFiles(p).debrisUrl.slice(1)),
    ),
  ).toBeLessThan(8_000_000);
  expect(sizeOf('textures/fx/blasts-v1-a-4k.avif', 'textures/fx/blasts-v1-b-4k.avif')).toBeLessThan(20_000_000);
});
