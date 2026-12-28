import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { DoubleSide, type Mesh, MeshBasicMaterial, Quaternion, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { IslandMesh } from '../packages/client/src/island-mesh';
import { plantIsland } from '../packages/client/src/forest-layout';
import { type DrawnTerrain, drawnTerrainHeightM, wreckPose } from '../packages/client/src/wreck-pose';
import { createTerrain } from '../packages/shared/src/world/terrain';

const terrain = createTerrain();
const bytes = new Uint8Array(
  inflateSync(readFileSync(resolve(import.meta.dirname, '../assets/textures/terrain/island-height-v1.bin'))),
);

describe.each([null, 48, 24, 12])('siatka wyspy co %s m', (stepM) => {
  const drawn: DrawnTerrain = { ...terrain, relief: stepM ? { bytes, stepM } : null };
  const island = new IslandMesh(new MeshBasicMaterial({ side: DoubleSide }));
  island.build(drawn);
  const tiles = island.object.children as Mesh[];

  it('leży tam, gdzie mówi drawnTerrainHeightM', () => {
    const down = new Vector3(0, -1, 0);
    for (let i = 0; i < 40; i++) {
      const [x, z] = [Math.cos(i * 2.4) * i * 60 + 0.37, Math.sin(i * 2.4) * i * 60 + 0.61];
      const hit = new Raycaster(new Vector3(x, 5000, z), down).intersectObject(island.object)[0];
      expect(hit?.point.y, `(${String(x)}, ${String(z)})`).toBeCloseTo(drawnTerrainHeightM(drawn, x, z), 1);
    }
  });

  it('kafle schodzą się bez szpar, a oczka na lądzie nie giną', () => {
    // każda krawędź trójkąta nad wodą musi należeć do dwóch trójkątów, także na styku kafli
    const open = new Map<string, number>();
    for (const { geometry, position } of tiles) {
      const at = geometry.getAttribute('position');
      const index = geometry.index!.array;
      const key = (i: number): string => `${String(at.getX(i) + position.x)},${String(at.getY(i))},${String(at.getZ(i) + position.z)}`;
      const keys = Array.from({ length: at.count }, (_, i) => key(i));
      for (let t = 0; t < index.length; t += 3)
        for (const [p, q] of [[0, 1], [1, 2], [2, 0]] as const) {
          const [a, b] = [index[t + p]!, index[t + q]!];
          if (at.getY(a) < 0 && at.getY(b) < 0) continue;
          // krawędź wspólna jest w sąsiedzie przechodzona w drugą stronę
          const [there, back] = [`${keys[a]!}|${keys[b]!}`, `${keys[b]!}|${keys[a]!}`];
          if (open.has(back)) open.delete(back);
          else open.set(there, t);
        }
    }
    expect([...open.keys()]).toEqual([]);
  });
});

const cover = new Uint8Array(bytes.length); // bez skał: liczy się tylko wysokość

describe('to, co stoi na gruncie, po zmianie poziomu grafiki', () => {
  const at = (stepM: number): DrawnTerrain => ({ ...terrain, relief: { bytes, stepM } });

  it('wrak ułożony na nowo leży na gruncie i nie obraca się', () => {
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.7);
    for (const [x, z] of [[700, -900], [-1200, 400], [300, 1100]] as const) {
      const before = wreckPose(at(48), new Vector3(x, 0, z), turn);
      const after = wreckPose(at(12), before.position, before.quaternion);
      expect(Math.abs(after.position.y - drawnTerrainHeightM(at(12), x, z))).toBeLessThan(1);
      expect(before.quaternion.angleTo(after.quaternion)).toBeLessThan(0.6);
    }
  });

  it('las rośnie w tych samych miejscach, a pnie stoją na rysowanym gruncie', () => {
    const [coarse, fine] = [plantIsland(at(48), cover, 800).trees, plantIsland(at(12), cover, 800).trees];
    expect(fine.map((t) => [t.x, t.z])).toEqual(coarse.map((t) => [t.x, t.z]));
    for (const t of fine) expect(t.y).toBe(drawnTerrainHeightM(at(12), t.x, t.z));
  });
});
