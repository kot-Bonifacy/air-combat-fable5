import { Quaternion, Raycaster, Vector3, BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, DoubleSide } from 'three';
import { describe, expect, it } from 'vitest';
import { createTerrain, getForward, getUp } from '@air-combat/shared';
import { opaqueNearFirst, type SortItem, transparentFarFirst } from './depth-sort';
import { drawnTerrainHeightM, wreckPose } from './wreck-pose';

const terrain = createTerrain();

describe('drawnTerrainHeightM', () => {
  it('trafia w narysowane trójkąty komórki', () => {
    const [ix, iz] = [110, 95];
    const corner = (dx: number, dz: number) => [
      terrain.nodeCoordM(ix + dx),
      terrain.nodeHeightM(ix + dx, iz + dz),
      terrain.nodeCoordM(iz + dz),
    ];
    const [a, b, c, d] = [corner(0, 0), corner(1, 0), corner(0, 1), corner(1, 1)];
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([a, c, b, b, c, d].flat()), 3)); // jak createTerrainMesh
    const cell = new Mesh(g, new MeshBasicMaterial({ side: DoubleSide }));
    for (const [fx, fz] of [[0.2, 0.3], [0.7, 0.8], [0.9, 0.05], [0.45, 0.5]] as const) {
      const x = terrain.nodeCoordM(ix) + fx * terrain.gridSpacingM;
      const z = terrain.nodeCoordM(iz) + fz * terrain.gridSpacingM;
      const hit = new Raycaster(new Vector3(x, 5000, z), new Vector3(0, -1, 0)).intersectObject(cell)[0];
      expect(drawnTerrainHeightM(terrain, x, z)).toBeCloseTo(hit?.point.y ?? NaN, 1);
    }
  });
});

describe('wreckPose', () => {
  it('kładzie wrak na stoku nosem w stronę lotu, także przy uderzeniu pionowym', () => {
    const dive = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 1.2); // nos w dół
    const straight = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
    for (const q of [dive, straight])
      for (const [x, z] of [[700, -900], [300, -2300], [-1200, 400]] as const) {
        const { position, quaternion } = wreckPose(terrain, new Vector3(x, 0, z), q);
        expect(quaternion.length()).toBeCloseTo(1);
        expect(getUp(quaternion, new Vector3()).y).toBeGreaterThan(0.3);
        const nose = getForward(quaternion, new Vector3());
        for (const reach of [-4, 0, 4]) {
          const p = position.clone().addScaledVector(nose, reach);
          expect(Math.abs(p.y - drawnTerrainHeightM(terrain, p.x, p.z))).toBeLessThan(1);
        }
        if (q === dive) expect(nose.z).toBeGreaterThan(0.2);
      }
  });
});

describe('kolejność rysowania przy odwróconej głębi', () => {
  const item = (id: number, z: number): SortItem => ({ id, z, groupOrder: 0, renderOrder: 0, materialVariant: 0, material: { id: 1 } });
  it('większe z = bliżej: przezroczyste od tyłu, nieprzezroczyste od przodu', () => {
    const [near, mid, far] = [item(1, 0.9), item(2, 0.5), item(3, 0.1)];
    expect([near, far, mid].sort(transparentFarFirst)).toEqual([far, mid, near]);
    expect([far, near, mid].sort(opaqueNearFirst)).toEqual([near, mid, far]);
  });
});
