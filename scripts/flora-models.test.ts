import { readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLANT_NAMES, TREE_NAMES } from '../packages/client/src/forest-layout';
import { PACKED_RANGE_M } from '../packages/client/src/plant-material';
import { readGlb, root } from './read-glb';

// Kontrakt plików z tools/blender/flora.py i boulders.py (grafika v3, W9): nazwy węzłów, budżety trójkątów, dane do wiatru.

const dir = resolve(root, 'assets/models/trees');
const near = readGlb(resolve(dir, 'trees-near-v2.glb'));
const rest = readGlb(resolve(dir, 'trees-v2.glb'));
const bushes = readGlb(resolve(dir, 'bushes-v2.glb'));
const boulders = readGlb(resolve(dir, 'boulders-v2.glb'));
type File = typeof near;

const LEVELS = ['near', 'mid', 'far'] as const;
const plants: [string, File, number, number][] = [
  // nazwa, plik, limit trójkątów, najmniejsza wysokość [m]
  ...TREE_NAMES.flatMap((n): [string, File, number, number][] => [
    [`${n}_near`, near, 6_000, 15],
    [`${n}_mid`, rest, 3_000, 15],
    [`${n}_far`, rest, 500, 15],
  ]),
  ...['bush_a', 'bush_b', 'bush_c'].flatMap((n) =>
    LEVELS.map((level, i): [string, File, number, number] => [`${n}_${level}`, bushes, [1_500, 420, 110][i]!, 1.5]),
  ),
];
const stones = ['a', 'b', 'c', 'd'].flatMap((n) =>
  LEVELS.map((level, i): [string, number] => [`boulder_${n}_${level}`, [2_000, 450, 100][i]!]),
);

const triangles = (file: File, name: string): number => file.glb.accessors[file.prims(name)[0]!.indices]!.count / 3;
const boxOf = (file: File, name: string): { min?: number[]; max?: number[] } =>
  file.glb.accessors[file.prims(name)[0]!.attributes.POSITION!]!;

describe.each(plants)('%s', (name, file, limit, height) => {
  it('jeden draw call w budżecie, pień zagłębiony w gruncie, klatka obrazka obejmuje całość', () => {
    expect(file.prims(name)).toHaveLength(1);
    expect(Object.keys(file.prims(name)[0]!.attributes).sort()).toEqual(['COLOR_0', 'NORMAL', 'POSITION', 'TEXCOORD_0']);
    expect(triangles(file, name)).toBeLessThanOrEqual(limit);
    const { min, max } = boxOf(file, name);
    expect(min![1]).toBeLessThanOrEqual(0.1);
    expect(min![1]).toBeGreaterThan(-1);
    const { heightM, frameM } = file.node(name).extras!;
    expect(heightM).toBeGreaterThan(height);
    expect(heightM).toBeCloseTo(max![1]!, 1);
    expect(frameM).toBeGreaterThanOrEqual(heightM!);
  });

  it('dane do wiatru: nasada stoi, czubek i końce liści się ruszają, a wnętrze korony jest ciemniejsze', () => {
    const { geometry } = file.mesh(name);
    const [at, flex] = [geometry.getAttribute('position'), geometry.getAttribute('color')];
    const top = file.node(name).extras!.heightM!;
    let [foot, tip, leaf, dark, bright] = [0, 0, 0, 1, 0];
    for (let i = 0; i < at.count; i++) {
      for (let k = 0; k < 4; k++) {
        expect(flex.getComponent(i, k)).toBeGreaterThanOrEqual(0);
        expect(flex.getComponent(i, k)).toBeLessThanOrEqual(1.001);
      }
      if (at.getY(i) < 0.05 * top) foot = Math.max(foot, flex.getX(i));
      if (at.getY(i) > 0.95 * top) tip = Math.max(tip, flex.getX(i));
      leaf = Math.max(leaf, flex.getZ(i));
      dark = Math.min(dark, flex.getW(i));
      bright = Math.max(bright, flex.getW(i));
    }
    expect(foot).toBeLessThan(0.03);
    expect(tip).toBeGreaterThan(0.85);
    expect(leaf).toBeCloseTo(1, 2);
    expect(bright - dark).toBeGreaterThan(0.3);
  });
});

it.each(TREE_NAMES)('%s: sylwetka taka sama na każdym poziomie, więc zamiana nie skacze', (name) => {
  const boxes = [boxOf(near, `${name}_near`), boxOf(rest, `${name}_mid`), boxOf(rest, `${name}_far`)];
  const [first, ...others] = boxes as { min: number[]; max: number[] }[];
  for (const box of others) {
    expect(Math.abs(box.max[1]! - first!.max[1]!)).toBeLessThan(1);
    for (const axis of [0, 2])
      for (const side of ['min', 'max'] as const) expect(Math.abs(box[side][axis]! - first![side][axis]!)).toBeLessThan(2.2);
  }
});

it.each(stones)('%s: w budżecie i częściowo zakopany', (name, limit) => {
  expect(boulders.prims(name)).toHaveLength(1);
  expect(triangles(boulders, name)).toBeLessThanOrEqual(limit);
  const { min, max } = boxOf(boulders, name);
  expect(min![1]).toBeLessThan(-0.05);
  expect(max![1]).toBeGreaterThan(0.3);
});

it('każdy wierzchołek mieści się w zakresie, w którym gra zapisuje współrzędne', () => {
  const files: Record<string, File[]> = { tree: [near, rest], bush: [bushes], boulder: [boulders] };
  for (const name of PLANT_NAMES)
    for (const file of files[/^(bush|boulder)/.exec(name)?.[1] ?? 'tree']!)
      for (const level of LEVELS.filter((l) => file.glb.nodes.some((n) => n.name === `${name}_${l}`))) {
        const { min, max } = boxOf(file, `${name}_${level}`);
        for (const v of [...min!, ...max!]) expect(Math.abs(v)).toBeLessThan(PACKED_RANGE_M);
      }
});

it('modele i tekstury inne niż tekstury zależne od poziomu ważą poniżej 20 MB', () => {
  const sizeOf = (path: string): number =>
    readdirSync(path, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && !f.name.endsWith('.avif')) // limity tamtych są wyżej i w island-relief.test.ts
      .reduce((sum, f) => sum + statSync(resolve(f.parentPath, f.name)).size, 0);
  expect(sizeOf(resolve(root, 'assets/models')) + sizeOf(resolve(root, 'assets/textures'))).toBeLessThan(20_000_000);
});

it('wszystkie pliki ważą najwyżej 8 MB, a „niska” pobiera z nich poniżej 2 MB', () => {
  const files = readdirSync(dir);
  const size = (list: string[]): number => list.reduce((sum, f) => sum + statSync(resolve(dir, f)).size, 0);
  expect(files).toHaveLength(14);
  expect(size(files)).toBeLessThan(8_000_000);
  expect(
    size(['trees-v2.glb', 'flora-v2-color-1k.avif', 'flora-v2-detail-1k.avif', 'trees-v2-impostor.avif', 'trees-v2-impostor-shape.avif']),
  ).toBeLessThan(2_000_000);
});
