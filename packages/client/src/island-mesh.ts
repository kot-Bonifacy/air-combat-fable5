import { BufferAttribute, BufferGeometry, Group, type Material, Mesh, Sphere, Vector3 } from 'three';
import { RELIEF_HALF_M } from './island-relief';
import { type DrawnTerrain, drawnTerrainHeightM } from './wreck-pose';

// Siatka wyspy (docs/grafika-v3-rtx.md, etap W5) w kaflach, z których rysują się tylko widoczne. Węzły biorą wysokość
// z `drawnTerrainHeightM`, więc rysunek i wszystko, co na nim stoi, zgadzają się z definicji.

/** Bok kafla [m]: wielokrotność 48 m, żeby kafel każdej siatki składał się z całych oczek. */
const TILE_M = 1440;
/** Woda jest nieprzezroczysta, więc oczka leżące całe poniżej tego poziomu [m] pomijamy. */
const MIN_VISIBLE_M = -1;

/** Geometria kafla o rogu (x0, z0), w układzie jego środka; null = samo dno. */
function tileGeometry(terrain: DrawnTerrain, stepM: number, x0: number, z0: number): BufferGeometry | null {
  const n = TILE_M / stepM + 1;
  const positions = new Float32Array(n * n * 3);
  let [low, high] = [Infinity, -Infinity];
  for (let iz = 0; iz < n; iz++)
    for (let ix = 0; ix < n; ix++) {
      const y = drawnTerrainHeightM(terrain, x0 + ix * stepM, z0 + iz * stepM);
      positions.set([ix * stepM - TILE_M / 2, y, iz * stepM - TILE_M / 2], (iz * n + ix) * 3);
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
  if (high <= MIN_VISIBLE_M) return null;
  const visible = (i: number): boolean => positions[i * 3 + 1]! > MIN_VISIBLE_M;
  const index: number[] = [];
  for (let iz = 0; iz < n - 1; iz++)
    for (let ix = 0; ix < n - 1; ix++) {
      const a = iz * n + ix;
      const [b, c, d] = [a + 1, a + n, a + n + 1];
      if (visible(a) || visible(b) || visible(c) || visible(d)) index.push(a, c, b, b, c, d);
    }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.boundingSphere = new Sphere(
    new Vector3(0, (low + high) / 2, 0),
    Math.hypot(TILE_M / 2, TILE_M / 2, (high - low) / 2),
  );
  return geometry;
}

export class IslandMesh {
  readonly object = new Group();

  constructor(
    private readonly material: Material,
    private readonly renderOrder = 0,
  ) {
    this.object.name = 'island';
  }

  /** Buduje kafle od nowa z bieżącego kształtu gruntu; bez rzeźby siatką 48 m. */
  build(terrain: DrawnTerrain): void {
    for (const old of this.object.children) (old as Mesh).geometry.dispose();
    this.object.clear();
    const stepM = terrain.relief?.stepM ?? terrain.gridSpacingM;
    for (let z = -RELIEF_HALF_M; z < RELIEF_HALF_M; z += TILE_M)
      for (let x = -RELIEF_HALF_M; x < RELIEF_HALF_M; x += TILE_M) {
        const geometry = tileGeometry(terrain, stepM, x, z);
        if (!geometry) continue;
        // własny środek kafla porządkuje rysowanie od najbliższego; współrzędne są całkowite, więc krawędzie się schodzą
        const tile = new Mesh(geometry, this.material);
        tile.position.set(x + TILE_M / 2, 0, z + TILE_M / 2);
        tile.renderOrder = this.renderOrder;
        tile.updateMatrixWorld();
        tile.matrixAutoUpdate = false;
        this.object.add(tile);
      }
  }
}
