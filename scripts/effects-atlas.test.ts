import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { EFFECT_CLIPS } from '../packages/client/src/effect-sprites';

const root = resolve(import.meta.dirname, '..');

it('gra i skrypt atlasu efektów mają tę samą tabelę klatek', () => {
  const py = readFileSync(resolve(root, 'tools/blender/effects.py'), 'utf8');
  const rows = [...py.matchAll(/"(\w+)": dict\(first=(\d+), .*, (\d+)\)\)\.astype/g)];
  expect(rows).toHaveLength(3);
  for (const [, name, first, count] of rows)
    expect(EFFECT_CLIPS[name as 'smoke']).toEqual([Number(first), Number(count)]);
  expect(statSync(resolve(root, 'assets/textures/fx/effects-v1.webp')).size).toBeLessThan(1_500_000);
});
