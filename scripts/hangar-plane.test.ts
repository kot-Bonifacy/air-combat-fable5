import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HANGAR, hangarStand } from '../packages/client/src/hangar-plane';
import { planeFiles } from '../packages/client/src/plane-mesh';
import { drawnTerrainHeightM } from '../packages/client/src/wreck-pose';
import { createTerrain } from '../packages/shared/src/world/terrain';
import { readGlb, root, verticesOf } from './read-glb';

// Zero w hangarze za stanowiskiem z menu: miejsce zgodne z tools/blender/ground.py i prawdziwa siatka samolotu.
interface Placed {
  kind: string;
  x: number;
  z: number;
  axis: [number, number];
}
const models = resolve(root, 'assets/models');
const { placed } = JSON.parse(readFileSync(resolve(models, 'ground/ground.json'), 'utf8')) as { placed: Placed[] };
const terrain = createTerrain();
const groundM = (x: number, z: number) => drawnTerrainHeightM(terrain, x, z);

const gear = readGlb(resolve(models, 'zero/zero-gear-v1.glb'));
const body = readGlb(`${root}/assets${planeFiles('zero').url}`);
const stand = hangarStand(groundM);
const inWorld = (file: typeof gear, node: string, at: Matrix4): Vector3[] =>
  verticesOf(file.mesh(node)).map((v) => v.applyMatrix4(at));
const toWorld = stand.clone().multiply(gear.matrix('stance'));

describe('Zero w hangarze', () => {
  it('hangar stoi tam, gdzie go postawił ground.py, i nie ma w nim makiety', () => {
    const hangar = placed.find((p) => p.kind === 'hangar' && Math.hypot(p.x - HANGAR.x, p.z - HANGAR.z) < 0.01);
    expect(hangar).toBeDefined();
    expect(-hangar!.axis[1]).toBeCloseTo(HANGAR.mouth[0], 3);
    expect(hangar!.axis[0]).toBeCloseTo(HANGAR.mouth[1], 3);
    const near = placed.filter((p) => p !== hangar && Math.hypot(p.x - HANGAR.x, p.z - HANGAR.z) < 7);
    expect(near.map((p) => p.kind)).toEqual([]);
  });

  it('mieści się pod łukiem dachu i między skrzydłami wrót', () => {
    const [mx, mz] = HANGAR.mouth;
    const floor = groundM(HANGAR.x, HANGAR.z);
    for (const node of ['airframe_lod0', 'wing_L_outer_lod0', 'wing_R_outer_lod0'])
      for (const v of inWorld(body, node, toWorld)) {
        const [dx, dz] = [v.x - HANGAR.x, v.z - HANGAR.z];
        const ahead = dx * mx + dz * mz;
        const across = Math.abs(dx * mz - dz * mx);
        expect(ahead).toBeGreaterThan(-6.5);
        expect((across / 7.6) ** 2 + ((v.y - floor) / 5.2) ** 2, `${node} w dachu`).toBeLessThan(1);
        if (across > 4.5) expect(ahead, `${node} we wrotach`).toBeLessThan(HANGAR.mouthM - 0.1);
      }
  });

  it('stoi kołami na gruncie', () => {
    const wheels = inWorld(gear, 'gear', toWorld).map((v) => v.y - groundM(v.x, v.z));
    expect(Math.abs(Math.min(...wheels))).toBeLessThan(0.04);
  });
});
