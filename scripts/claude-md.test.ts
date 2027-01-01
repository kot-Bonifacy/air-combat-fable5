import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { root } from './read-glb';

// CLAUDE.md wczytuje się do każdej sesji. Do 2027-01-01 urósł do 139 KB, bo historia etapów trafiała do niego.
const MAX_BYTES = 20_000;

it('CLAUDE.md jest krótki: historia należy do docs/historia.md', () => {
  const text = readFileSync(resolve(root, 'CLAUDE.md'), 'utf8').replaceAll('\r\n', '\n');
  expect(Buffer.byteLength(text)).toBeLessThanOrEqual(MAX_BYTES);
});
