import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createRng } from '../packages/shared/src/math/rng';
import { mistPass } from '../packages/client/src/sky-shader';
import { cloudMist, type CloudPuff, hidesAtM, MIST_DENSITY, placeClouds } from '../packages/client/src/clouds';
import { CLOUD_MAP_PX, paintCloudMap } from '../packages/client/src/cloud-shadow';
import { SUN_DIR } from '../packages/client/src/island-light';
import { CLEAR_M, cloudSigma, FIELD_M, NOISE_M, NOISE_PX, NOISE_SMALL, SHAPE, shapeAt, shapeOf } from '../packages/client/src/cloud-volume';

// Chmury na „niskiej” i „średniej” to obrazki, a na „wysokiej” i „ultra” bryły. Poziom grafiki nie może dawać przewagi, więc
// oba rodzaje muszą zasłaniać tyle samo (docs/grafika-v3-rtx.md, D6 i etap W7).

const root = resolve(import.meta.dirname, '..');
const read = (file: string): Uint8Array => new Uint8Array(inflateSync(readFileSync(resolve(root, file))));
const shapes = read('assets/textures/fx/cloud-shapes-v1.bin');
const noise = read('assets/textures/fx/cloud-noise-v1.bin');
/** Krycie obrazków z atlasu: 8 pól 64 × 40, górny wiersz pierwszy. */
const atlas = read('assets/textures/fx/cloud-cover-v1.bin');
const [CELL_W, CELL_H] = [64, 40];

function noiseAt(p: Vector3): number {
  const tile = (side: number): number => {
    const [x, y, z] = p.toArray().map((v) => ((Math.floor((v / side) * NOISE_PX) % NOISE_PX) + NOISE_PX) % NOISE_PX) as [number, number, number];
    return noise[(z * NOISE_PX + y) * NOISE_PX + x]! / 255;
  };
  return tile(NOISE_M[0]) + NOISE_SMALL * (tile(NOISE_M[1]) - 0.5);
}

const STEP_M = 10;
const point = new Vector3();
/** Prześwit całej bryły wzdłuż prostej przez `at`. */
function volumePass(puff: CloudPuff, index: number, at: Vector3, dir: Vector3): number {
  const reach = 0.75 * puff.sizeM;
  let depth = 0;
  for (let t = -reach; t < reach; t += STEP_M) {
    const shape = shapeAt(shapes, puff, index, point.copy(at).addScaledVector(dir, t));
    if (shape > 0) depth += cloudSigma(shape, noiseAt(point)) * STEP_M;
  }
  return Math.exp(-depth);
}

/** Pary krycia (obrazek, bryła) na promieniach przez kłąb, z podziałem na odległość od środka obrazka. */
function compare(): { flat: number[]; solid: number[] } {
  const zones = 5;
  const [flat, solid, count] = [0, 1, 2].map(() => new Array<number>(zones).fill(0)) as [number[], number[], number[]];
  const up = new Vector3();
  const right = new Vector3();
  const at = new Vector3();
  placeClouds().forEach((puff, index) => {
    if (index % 2) return;
    for (const [heading, climb] of [[index * 0.7, 0.05], [index * 0.7 + 2.1, -0.25], [index * 0.7 + 4.2, 0.3]] as const) {
      const dir = new Vector3(Math.cos(climb) * Math.cos(heading), Math.sin(climb), Math.cos(climb) * Math.sin(heading));
      right.set(-dir.z, 0, dir.x).normalize();
      up.crossVectors(right, dir);
      for (let j = 2; j < CELL_H; j += 4)
        for (let i = 2; i < CELL_W; i += 4) {
          const [u, v] = [(i + 0.5) / CELL_W - 0.5, 0.5 - (j + 0.5) / CELL_H];
          at.copy(puff.position).addScaledVector(right, u * puff.sizeM).addScaledVector(up, v * 0.62 * puff.sizeM);
          const zone = Math.min(zones - 1, Math.floor(2 * Math.hypot(u, v) * zones * 0.85));
          flat[zone] = flat[zone]! + atlas[(shapeOf(index).variant * CELL_H + j) * CELL_W + i]! / 255;
          solid[zone] = solid[zone]! + 1 - volumePass(puff, index, at, dir);
          count[zone] = count[zone]! + 1;
        }
    }
  });
  const mean = (sums: number[]): number[] => sums.map((s, k) => s / count[k]!);
  return { flat: mean(flat), solid: mean(solid) };
}

/** Prześwit obrazków między kamerą a celem: każdy zasłania to, co jest dalej niż jego przysunięta głębia (clouds.ts), a wokół kamery w chmurze jest mgła. */
function flatPass(near: readonly [CloudPuff, number][], camera: Vector3, dir: Vector3, away: number): number {
  let pass = mistPass(away, MIST_DENSITY * cloudMist(near.map(([puff]) => puff), camera));
  const up = new Vector3();
  const right = new Vector3();
  const from = new Vector3();
  for (const [puff, index] of near) {
    from.copy(puff.position).sub(camera);
    const dist = from.length();
    const toPuff = from.clone().divideScalar(dist);
    const along = dir.dot(toPuff);
    if (along <= 0.05) continue;
    const ratio = hidesAtM(dist, puff.sizeM) / dist;
    if (away * along < dist * ratio) continue; // cel przed obrazkiem
    from.copy(dir).multiplyScalar(dist / along).addScaledVector(toPuff, -dist); // przecięcie z obrazkiem, od jego środka
    right.set(-toPuff.z, 0, toPuff.x).normalize();
    up.crossVectors(right, toPuff);
    const [u, v] = [from.dot(right) / puff.sizeM + 0.5, 0.5 - from.dot(up) / (0.62 * puff.sizeM)];
    if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
    const fade = Math.min(1, Math.max(0, (dist / puff.sizeM - 0.02) / 0.14));
    const cover = atlas[(shapeOf(index).variant * CELL_H + Math.floor(v * CELL_H)) * CELL_W + Math.floor(u * CELL_W)]! / 255;
    pass *= 1 - cover * fade * fade * (3 - 2 * fade);
  }
  return pass;
}

/** To samo dla brył, z przejrzystym powietrzem tuż przed kamerą. */
function solidPass(near: readonly [CloudPuff, number][], camera: Vector3, dir: Vector3, away: number): number {
  let depth = 0;
  for (let t = CLEAR_M[0]; t < away; t += STEP_M) {
    point.copy(camera).addScaledVector(dir, t);
    const shape = Math.max(...near.map(([puff, index]) => shapeAt(shapes, puff, index, point)));
    if (shape === 0) continue;
    const clear = Math.min(1, (t - CLEAR_M[0]) / (CLEAR_M[1] - CLEAR_M[0]));
    depth += cloudSigma(shape, noiseAt(point)) * clear * clear * (3 - 2 * clear) * STEP_M;
  }
  return Math.exp(-depth);
}

/** Losowe pościgi w chmurach (`inside` = w chmurze jest kamera, a nie cel): jak często cel 200–800 m dalej niknie za obrazkami i w bryłach. */
function chases(inside: boolean): { flat: number; solid: number; same: number } {
  const puffs = placeClouds();
  const rng = createRng(11);
  const n = 1500;
  const sum = { flat: 0, solid: 0, same: 0 };
  const [camera, target, dir] = [new Vector3(), new Vector3(), new Vector3()];
  for (let k = 0; k < n; k++) {
    const puff = puffs[Math.floor(rng() * puffs.length)]!;
    target.set(rng() - 0.5, 0.6 * (rng() - 0.5), rng() - 0.5).multiplyScalar(1.1 * puff.sizeM).add(puff.position);
    const [heading, climb, away] = [rng() * 2 * Math.PI, 0.5 * (rng() - 0.5), 200 + 600 * rng()];
    dir.set(Math.cos(climb) * Math.cos(heading), Math.sin(climb), Math.cos(climb) * Math.sin(heading));
    camera.copy(target).addScaledVector(dir, inside ? 0 : -away);
    if (inside) target.addScaledVector(dir, away);
    const near = puffs.map((p, i): [CloudPuff, number] => [p, i]).filter(([p]) => p.position.distanceTo(target) < p.sizeM + away);
    const [flat, solid] = [flatPass(near, camera, dir, away) < 0.3, solidPass(near, camera, dir, away) < 0.3];
    sum.flat += Number(flat) / n;
    sum.solid += Number(solid) / n;
    sum.same += Number(flat === solid) / n;
  }
  return sum;
}

/** Krycie cienia jednego kłębu na poziomie morza: z mapy i policzone wprost przez bryłę, wzdłuż promieni słońca. */
function shadows(): { map: number; solid: number; apart: number } {
  const sum = { map: 0, solid: 0, apart: 0 };
  const n = 1024;
  placeClouds().forEach((puff, index) => {
    if (index % 9) return;
    const map = paintCloudMap([Object.assign(puff, { position: new Vector3(0, puff.position.y, 0) })], atlas.slice(shapeOf(index).variant * CELL_W * CELL_H));
    const layer = puff.position.y > 1100 ? 1 : 0;
    const at = new Vector3();
    for (let k = 0; k < n; k++) {
      const [x, z] = [(((k * 0.618034) % 1) - 0.5) * 3000, (((k * 0.7548777) % 1) - 0.5) * 4000];
      at.set(x, puff.position.y, z); // punkt na wysokości kłębu, a jego cień leży tam, gdzie promień dochodzi do morza
      const [sx, sz] = [x - (SUN_DIR.x / SUN_DIR.y) * at.y, z - (SUN_DIR.z / SUN_DIR.y) * at.y];
      const cell = (v: number): number => Math.floor((v / FIELD_M + 0.5) * CLOUD_MAP_PX);
      const a = 1 - map[(cell(sz) * CLOUD_MAP_PX + cell(sx)) * 4 + layer]! / 255;
      const b = 1 - volumePass(puff, index, at, SUN_DIR);
      sum.map += a;
      sum.solid += b;
      sum.apart += Math.abs(a - b);
    }
  });
  return sum;
}

describe('chmury z brył', () => {
  it('pliki mają umówione rozmiary i mieszczą się w limicie pobierania', () => {
    expect(shapes).toHaveLength(SHAPE.w * SHAPE.d * SHAPE.h * SHAPE.count);
    expect(noise).toHaveLength(NOISE_PX ** 3);
    const bytes = ['cloud-shapes', 'cloud-noise'].map((n) => statSync(resolve(root, `assets/textures/fx/${n}-v1.bin`)).size);
    expect(bytes[0]! + bytes[1]!).toBeLessThan(4_000_000);
  });

  it('szum ma średnią 0,5, więc strzępi brzeg, a nie powiększa ani nie zmniejsza chmury', () => {
    expect(noise.reduce((a, b) => a + b, 0) / noise.length / 255).toBeCloseTo(0.5, 2);
  });

  it('zasłaniają tyle co obrazki: w środku kłębu, na brzegu i razem', () => {
    const { flat, solid } = compare();
    flat.forEach((v, zone) => {
      expect(Math.abs(solid[zone]! - v), `pierścień ${String(zone)}`).toBeLessThan(0.05);
    });
  });

  it('rzucają taki cień, jaki pokazuje wspólna mapa cieni', () => {
    const { map, solid, apart } = shadows();
    expect(Math.abs(map / solid - 1)).toBeLessThan(0.1);
    expect(apart / solid).toBeLessThan(0.35);
  });

  it.each([false, true])('samolot znika w nich równie często i zwykle w tym samym miejscu co za obrazkiem (kamera w chmurze: %s)', (inside) => {
    const { flat, solid, same } = chases(inside);
    expect(Math.abs(flat - solid)).toBeLessThan(0.04);
    expect(same).toBeGreaterThan(0.85);
  });
});
