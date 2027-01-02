import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { MAP_FILES } from '../packages/client/src/map-files';
import { MAP_NAMES } from '../packages/shared/src';

it.each(MAP_NAMES)('pliki mapy %s leżą w assets/', (name) => {
  const { relief, cover, normals, masks, light, groundModel, groundList, apron } = MAP_FILES[name];
  const urls = [relief, cover, ...[2, 4, 8].map(normals), masks, light, groundModel, groundList, apron];
  const missing = urls.filter((url) => !existsSync(resolve(import.meta.dirname, `../assets${url}`)));
  expect(missing).toEqual([]);
});
