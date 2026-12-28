import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { Euler, Group, Matrix4, type Mesh, Quaternion, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { planeFiles } from '../packages/client/src/plane-mesh';
import { groundFitM } from '../packages/client/src/landing-fx';
import { drawnTerrainHeightM } from '../packages/client/src/wreck-pose';
import { wheelContactHeightM } from '../packages/shared/src/physics/gear';
import { PLANE_TYPES, planeConfigOf } from '../packages/shared/src/planes/plane-type';
import { airfieldToWorld } from '../packages/shared/src/world/airfield';
import { createTerrain } from '../packages/shared/src/world/terrain';
import { readGlb, root, verticesOf } from './read-glb';

// Kontrakt plików z tools/blender/gear_parts.py (docs/lotnisko.md, N3): budżety, zgodność z podwoziem z menu, chowanie
// w skrzydło i koła na narysowanym gruncie.

const terrain = createTerrain();
const PARTS = {
  spitfire: ['gear_L', 'gear_R'], // kółko ogonowe jest stałe, w modelu samolotu
  bf109: ['gear_L', 'gear_R', 'gear_tail'],
  zero: ['gear_L', 'gear_R', 'gear_flap_L', 'gear_flap_R', 'gear_tail'],
};

describe.each(PLANE_TYPES)('%s-gear-parts-v1.glb', (type) => {
  const dir = resolve(root, 'assets/models', type);
  const file = resolve(dir, `${type}-gear-parts-v1.glb`);
  const kit = readGlb(file);
  const menu = readGlb(resolve(dir, `${type}-gear-v1.glb`));
  const parts = PARTS[type];
  const triangles = (m: Mesh) => m.geometry.index!.count / 3;
  /** Wierzchołki części w układzie samolotu; `up` = po schowaniu. */
  const placed = (part: string, up = false) => {
    const m = kit.matrix(up ? `${part}_up` : `${part}_lod0`);
    return verticesOf(kit.mesh(`${part}_lod0`)).map((v) => v.applyMatrix4(m));
  };

  it('ma wszystkie części w dwóch poziomach, z pozycją schowaną, i nic ponadto', () => {
    const names = kit.glb.nodes.map((n) => n.name).sort();
    const wanted = parts.flatMap((p) => [`${p}_lod0`, `${p}_lod1`, `${p}_up`]);
    expect(names).toEqual([...wanted, 'wells_lod1', 'wheel_L', 'wheel_R'].sort());
  });

  it('mieści się w budżecie: 10 tys. trójkątów w LOD0, 1,5 tys. w LOD1, 100 KB', () => {
    const sum = (lod: string) => parts.reduce((n, p) => n + triangles(kit.mesh(`${p}_${lod}`)), 0);
    expect(sum('lod0') + triangles(menu.mesh('wells'))).toBeLessThanOrEqual(10_000);
    expect(sum('lod1') + triangles(kit.mesh('wells_lod1'))).toBeLessThanOrEqual(1_500);
    expect(statSync(file).size).toBeLessThan(100_000);
  });

  it('wysunięte jest tym samym podwoziem co w menu (inaczej puścić gear_parts.py jeszcze raz)', () => {
    const box = (vs: Vector3[]) => ['x', 'y', 'z'].flatMap((k) => {
      const c = vs.map((v) => v[k as 'x']);
      return [Math.min(...c), Math.max(...c)];
    });
    const now = box(parts.flatMap((p) => placed(p)));
    box(verticesOf(menu.mesh('gear'))).forEach((v, i) => expect(now[i]).toBeCloseTo(v, 2));
    expect(parts.reduce((n, p) => n + triangles(kit.mesh(`${p}_lod0`)), 0)).toBeGreaterThan(triangles(menu.mesh('gear')) * 0.99);
  });

  it('schowane koła mieszczą się w skrzydle, a zawias prawej goleni jest odbiciem lewej', () => {
    const body = readGlb(`${root}/assets${planeFiles(type).url}`).mesh('airframe_lod0');
    const hit = (v: Vector3, up: 1 | -1) =>
      new Raycaster(new Vector3(v.x, -3 * up, v.z), new Vector3(0, up, 0)).intersectObject(body)[0]?.point.y ?? NaN;
    for (const side of ['L', 'R']) {
      const all = placed(`gear_${side}`, true).filter((_, i) => i % 7 === 0);
      const above = all.map((v) => v.y - hit(v, -1)).filter((d) => !Number.isNaN(d));
      const below = all.map((v) => hit(v, 1) - v.y).filter((d) => !Number.isNaN(d));
      expect(above.length).toBeGreaterThan(all.length * 0.98);
      expect(Math.max(...above)).toBeLessThan(0.01); // nic nie wychodzi górą skrzydła
      expect(Math.max(...below)).toBeLessThan(0.12); // osłona zostaje przy poszyciu
    }
    const at = (n: string) => new Vector3().setFromMatrixPosition(kit.matrix(n));
    expect(at('gear_L_up').distanceTo(at('gear_R_up').multiply(new Vector3(-1, 1, 1)))).toBeLessThan(0.03);
  });

  it('koła stoją na narysowanym gruncie ± 5 cm na postoju i w rozbiegu', () => {
    const plane = planeConfigOf(type);
    const wheels = ['wheel_L', 'wheel_R'].map((n) => new Vector3().setFromMatrixPosition(kit.matrix(n)));
    const model = { object: new Group(), wheels: [wheels[0]!, wheels[1]!] as const };
    const legs = ['gear_L', 'gear_R'].map((p) => placed(p).filter((v) => v.y < wheels[0]!.y + 0.25));
    const { position, quaternion } = model.object;
    let [worst, raw] = [0, 0];
    for (const pitchDeg of [2, plane.gear.standPitchDeg])
      for (let along = -880; along <= 1180; along += 103)
        for (const across of [-50, 0, 45]) {
          const { x, z } = airfieldToWorld(along, across);
          const pitch = (pitchDeg * Math.PI) / 180;
          quaternion.setFromEuler(new Euler(-pitch, along * 0.01, 0, 'YXZ'));
          position.set(x, terrain.heightAt(x, z) + wheelContactHeightM(plane, pitch), z);
          const fit = groundFitM(terrain, model);
          const pose = new Matrix4().compose(position, quaternion, new Vector3(1, 1, 1));
          for (const leg of legs) {
            let gap = Infinity;
            for (const v of leg) {
              const w = v.clone().applyMatrix4(pose);
              gap = Math.min(gap, w.y - drawnTerrainHeightM(terrain, w.x, w.z));
            }
            raw = Math.max(raw, Math.abs(gap));
            worst = Math.max(worst, Math.abs(gap + fit));
          }
        }
    expect(worst).toBeLessThan(0.05);
    expect(raw).toBeGreaterThan(worst);
  });

  it('obrót chowania to jeden ruch: krótszy niż pół obrotu', () => {
    for (const p of parts) {
      const turn = new Quaternion().setFromRotationMatrix(kit.matrix(`${p}_up`)).angleTo(new Quaternion());
      expect(turn).toBeGreaterThan(0.4);
      expect(turn).toBeLessThan(2.4);
    }
  });
});
