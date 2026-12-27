// Heightmapa i słońce z kodu gry dla `tools/blender/island_relief.py` (uruchamia go sam skrypt Blendera):
//   node --import tsx tools/export-island.ts <katalog>
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTerrain } from '../packages/shared/src/world/terrain';
import { ISLAND_LIGHT_HALF_M, islandLightKey, SUN_DIR } from '../packages/client/src/island-light';

const out = process.argv[2];
if (!out) throw new Error('podaj katalog wyjściowy');
const terrain = createTerrain();
const n = terrain.gridN;
const heights = Float32Array.from({ length: n * n }, (_, i) =>
  terrain.nodeHeightM(i % n, Math.floor(i / n)),
);
writeFileSync(join(out, 'heights.f32'), heights);
writeFileSync(
  join(out, 'island.json'),
  JSON.stringify({
    n,
    spacingM: terrain.gridSpacingM,
    halfM: ISLAND_LIGHT_HALF_M,
    sunDir: SUN_DIR.toArray(),
    key: islandLightKey(terrain),
  }),
);
