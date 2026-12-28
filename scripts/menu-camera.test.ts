import { resolve } from 'node:path';
import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  MenuCamera,
  PITCH_LIMITS_DEG,
  YAW_LIMITS_DEG,
} from '../packages/client/src/menu-camera';
import { planeFiles } from '../packages/client/src/plane-mesh';
import { drawnTerrainHeightM } from '../packages/client/src/wreck-pose';
import { PLANE_TYPES } from '../packages/shared/src';
import { createTerrain } from '../packages/shared/src/world/terrain';
import { readGlb, root, verticesOf } from './read-glb';

// Zakres kamery menu (docs/menu-v2.md, M5) na prawdziwych siatkach lotniska, rekwizytów i samolotów.
const terrain = createTerrain();
const groundM = (x: number, z: number) => drawnTerrainHeightM(terrain, x, z);
const models = resolve(root, 'assets/models');
const apron = readGlb(resolve(models, 'ground/apron-v1.glb'));
const field = readGlb(resolve(models, 'ground/ground-v2.glb'));

const place = (file: ReturnType<typeof readGlb>, node: string, at = file.matrix(node)): Vector3[] =>
  verticesOf(file.mesh(node)).map((v) => v.applyMatrix4(at));
const scenery = [...place(apron, 'props'), ...place(field, 'airfield')];

/** Róg bliskiej płaszczyzny kamery (`near` 1 m, 35° przy 21:9) jest 1,3 m od niej. */
const CLEAR_M = 1.4;

describe.each(PLANE_TYPES)('kamera menu wokół %s', (type) => {
  const stand = new Vector3().setFromMatrixPosition(apron.matrix(`${type}_stand`));
  const gear = readGlb(resolve(models, type, `${type}-gear-v1.glb`));
  const toWorld = apron.matrix(`${type}_stand`).multiply(gear.matrix('stance'));
  const body = readGlb(`${root}/assets${planeFiles(type).url}`);
  const solid = [
    ...scenery,
    ...['airframe_lod0', 'wing_L_outer_lod0', 'wing_R_outer_lod0'].flatMap((n) => place(body, n, toWorld)),
  ].filter((v) => v.distanceTo(stand) < 45);

  it('nie wjeżdża w nic w całym zakresie obrotu, pochylenia i zbliżenia', () => {
    const camera = new PerspectiveCamera(35, 16 / 9, 1, 100);
    const orbit = new MenuCamera(0);
    orbit.setPlane(type);
    for (const view of ['main', 'planes'] as const)
      for (const aspect of [21 / 9, 4 / 3])
        for (const notches of [-20, 0, 20])
          for (const pitch of PITCH_LIMITS_DEG)
            for (let yaw = YAW_LIMITS_DEG[0]; yaw <= YAW_LIMITS_DEG[1]; yaw += 2.5) {
              orbit.setView(view);
              orbit.zoomBy(notches);
              orbit.turnTo(yaw, pitch);
              orbit.snap();
              camera.aspect = aspect;
              orbit.apply(camera, stand, groundM);
              let nearest = Infinity;
              for (const v of solid) nearest = Math.min(nearest, v.distanceToSquared(camera.position));
              expect(Math.sqrt(nearest), `${view} ${String(yaw)}° ${String(notches)}`).toBeGreaterThan(CLEAR_M);
            }
  });
});
