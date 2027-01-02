import { Matrix4, Quaternion, Vector3 } from 'three';
import { type GameMap, getForward, SEABED_M, type Terrain } from '@air-combat/shared';
import { type GroundRelief, reliefHeightM } from './island-relief';

/** Teren gry z rzeźbą, którą się rysuje; bez niej (przed wczytaniem pliku) rysowane są gołe trójkąty 48 m. */
export interface DrawnTerrain extends Terrain {
  relief?: GroundRelief | null;
}

export type DrawnMap = GameMap & DrawnTerrain;

/**
 * Wysokość RYSOWANEGO terenu: trójkąty siatki 48 m i dodana do nich rzeźba. Kolizja (`heightAt`) interpoluje oczko
 * dwuliniowo i nie zna rzeźby, więc na stoku różni się od rysunku o metry i leżący wrak by tonął.
 */
export function drawnTerrainHeightM(terrain: DrawnTerrain, x: number, z: number): number {
  const base = baseHeightM(terrain, x, z);
  return terrain.relief ? base + reliefHeightM(terrain.relief, x, z) : base;
}

function baseHeightM(terrain: Terrain, x: number, z: number): number {
  const origin = terrain.nodeCoordM(0);
  const gx = (x - origin) / terrain.gridSpacingM;
  const gz = (z - origin) / terrain.gridSpacingM;
  const last = terrain.gridN - 1;
  if (gx < 0 || gz < 0 || gx > last || gz > last) return SEABED_M;
  const ix = Math.min(last - 1, Math.floor(gx));
  const iz = Math.min(last - 1, Math.floor(gz));
  const [fx, fz] = [gx - ix, gz - iz];
  const b = terrain.nodeHeightM(ix + 1, iz);
  const c = terrain.nodeHeightM(ix, iz + 1);
  if (fx + fz <= 1) {
    const a = terrain.nodeHeightM(ix, iz);
    return a + fx * (b - a) + fz * (c - a);
  }
  const d = terrain.nodeHeightM(ix + 1, iz + 1);
  return d + (1 - fx) * (c - d) + (1 - fz) * (b - d);
}

/** Połowa rozpiętości i długości wraku [m]: na tej odległości mierzymy pochylenie gruntu. */
const REACH_M = 4.5;

/** Ułożenie wraku w miejscu uderzenia: nos w stronę lotu, podstawa na stoku. */
export function wreckPose(
  terrain: Terrain,
  hit: Vector3,
  orientation: Quaternion,
): { position: Vector3; quaternion: Quaternion } {
  const at = (dx: number, dz: number): number => drawnTerrainHeightM(terrain, hit.x + dx, hit.z + dz);
  const [w, e, s, n] = [at(-REACH_M, 0), at(REACH_M, 0), at(0, -REACH_M), at(0, REACH_M)];
  const up = new Vector3(w - e, 2 * REACH_M, s - n).normalize();
  const nose = getForward(orientation, new Vector3());
  nose.addScaledVector(up, -nose.dot(up));
  if (nose.lengthSq() < 1e-4) nose.set(up.y, -up.x, 0); // uderzenie prosto w stok: dowolny kierunek
  nose.normalize();
  const left = new Vector3().crossVectors(up, nose);
  // na grani środek leży wyżej niż średnia z końców, w żlebie niżej
  const y = Math.max(at(0, 0), (w + e + s + n) / 4);
  return {
    position: new Vector3(hit.x, y, hit.z),
    quaternion: new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(left, up, nose)),
  };
}
