import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TREE_NAMES } from '../packages/client/src/forest-layout';

// Kontrakt plików z tools/blender/trees.py (grafika v2, G1): nazwy węzłów, budżety §4, dane klatek impostora.
interface GlbJson {
  nodes: { name: string; mesh?: number; extras?: { heightM?: number; frameM?: number } }[];
  meshes: { primitives: { indices: number; attributes: Record<string, number> }[] }[];
  accessors: { count: number; min?: number[]; max?: number[] }[];
}

const assets = resolve(import.meta.dirname, '../assets');
const dir = resolve(assets, 'models/trees');
const bytes = readFileSync(resolve(dir, 'trees-v1.glb'));
const glb = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8')) as GlbJson;

describe.each(TREE_NAMES)('%s', (name) => {
  it.each([
    [0, 3_000],
    [1, 500],
  ])('LOD%i: jeden draw call, w budżecie, pień w zerze', (lod, limit) => {
    const node = glb.nodes.find((n) => n.name === `${name}_lod${String(lod)}`);
    const prims = glb.meshes[node?.mesh ?? -1]?.primitives ?? [];
    expect(prims).toHaveLength(1);
    const prim = prims[0]!;
    expect(Object.keys(prim.attributes).sort()).toEqual([
      'COLOR_0',
      'NORMAL',
      'POSITION',
      'TEXCOORD_0',
    ]);
    expect(glb.accessors[prim.indices]!.count / 3).toBeLessThanOrEqual(limit);
    const box = glb.accessors[prim.attributes.POSITION!]!;
    expect(Math.abs(box.min![1]!)).toBeLessThan(0.5);
    // klatka impostora musi objąć całe drzewo
    expect(node?.extras?.heightM).toBeGreaterThan(15);
    expect(node?.extras?.frameM).toBeGreaterThanOrEqual(node?.extras?.heightM ?? Infinity);
  });
});

it('drzewa i wszystkie modele z teksturami mieszczą się w budżecie pobierania (§4)', () => {
  const sizeOf = (path: string): number =>
    readdirSync(path, { recursive: true, withFileTypes: true })
      // mapy i tekstury wyspy z grafiki v3 zależą od poziomu; ich limity są w island-relief.test.ts
      .filter((f) => f.isFile() && !f.name.endsWith('.avif'))
      .reduce((sum, f) => sum + statSync(resolve(f.parentPath, f.name)).size, 0);
  expect(sizeOf(dir)).toBeLessThan(3_000_000);
  expect(sizeOf(resolve(assets, 'models')) + sizeOf(resolve(assets, 'textures'))).toBeLessThan(
    20_000_000,
  );
});
