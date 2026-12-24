import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allMuzzles, planeConfigOf } from '@air-combat/shared';
import { LOD_DISTANCES_M } from '../packages/client/src/plane-lod';
import { visualMuzzles } from '../packages/client/src/plane-mesh';

// Kontrakt plików z tools/blender (grafika v2, §4 i §5): nazwy węzłów, budżety, położenie względem fizyki.
// Plik z pipeline'u Blendera czytamy wprost z nagłówka JSON — bez dekodera Draco i WebGL.
interface GlbJson {
  nodes: { name: string; mesh?: number; translation?: number[]; rotation?: number[] }[];
  meshes: {
    primitives: { indices: number; material: number; attributes: { POSITION: number } }[];
  }[];
  accessors: { count: number; min?: number[]; max?: number[] }[];
  materials: { name: string }[];
}

const PARTS = [
  'airframe',
  'glass',
  'prop_blades',
  'prop_spinner',
  'wing_L_outer',
  'wing_R_outer',
] as const;

// Położenie wobec fizyki: skrajne punkty modelu sprzed przeróbki [m] w układzie gry.
const PLANES = [
  {
    type: 'spitfire',
    file: 'spitfire/spitfire-v2.glb',
    guns: ['L1', 'L2', 'L3', 'L4', 'R1', 'R2', 'R3', 'R4'].map((g) => `mg303_${g}`),
    halfSpan: 5.617,
    tailZ: -4.34, // światło ogonowe
    topY: 1.586, // zaczep anteny na stateczniku
    canopyY: 0.92,
    noseZ: 4.34,
  },
  {
    type: 'bf109',
    file: 'bf109/bf109-v2.glb',
    guns: ['mg17_L', 'mg17_R', 'mgff_L', 'mgff_R'],
    halfSpan: 4.964,
    tailZ: -4.296, // ster kierunku
    topY: 1.364, // maszt anteny
    canopyY: 0.908,
    noseZ: 4.341,
  },
  {
    type: 'zero',
    file: 'zero/zero-v2.glb',
    guns: ['mg97_L', 'mg97_R', 'mg99_L', 'mg99_R'],
    halfSpan: 6.001,
    tailZ: -4.993, // stożek ogonowy
    topY: 1.597, // statecznik
    canopyY: 0.804,
    noseZ: 4.752,
  },
] as const;

function readGlb(file: string): GlbJson {
  const b = readFileSync(file);
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8')) as GlbJson;
}

describe.each(PLANES)('$file', (plane) => {
  const file = resolve(import.meta.dirname, '../assets/models', plane.file);
  const glb = readGlb(file);
  const node = (name: string) => {
    const n = glb.nodes.find((x) => x.name === name);
    if (!n) throw new Error(`brak węzła ${name}`);
    return n;
  };
  const prims = (name: string) => glb.meshes[node(name).mesh ?? -1]?.primitives ?? [];
  const triangles = (name: string) =>
    prims(name).reduce((s, p) => s + (glb.accessors[p.indices]?.count ?? 0) / 3, 0);
  const bounds = (name: string) => {
    const a = glb.accessors[prims(name)[0]?.attributes.POSITION ?? -1];
    return { min: a?.min ?? [], max: a?.max ?? [] };
  };

  it('ma komplet węzłów, po jednym draw callu na część', () => {
    for (const level of LOD_DISTANCES_M.keys())
      for (const part of PARTS) expect(prims(`${part}_lod${String(level)}`)).toHaveLength(1);
    expect(prims('prop_disc')).toHaveLength(1);
  });

  it('mieści się w budżecie trójkątów i rozmiaru (§4)', () => {
    [40_000, 8_000, 1_500].forEach((limit, level) => {
      const sum = PARTS.reduce((s, p) => s + triangles(`${p}_lod${String(level)}`), 0);
      expect(sum).toBeGreaterThan(limit / 3);
      expect(sum).toBeLessThanOrEqual(limit);
    });
    expect(statSync(file).size).toBeLessThan(3_000_000);
  });

  it('leży względem fizyki tak jak model sprzed przeróbki (±2 cm)', () => {
    const near = (got: number | undefined, want: number) => {
      expect(Math.abs((got ?? NaN) - want)).toBeLessThan(0.02);
    };
    near(bounds('wing_L_outer_lod0').max[0], plane.halfSpan);
    near(bounds('wing_R_outer_lod0').min[0], -plane.halfSpan);
    near(bounds('airframe_lod0').min[2], plane.tailZ);
    near(bounds('airframe_lod0').max[1], plane.topY);
    near(bounds('glass_lod0').max[1], plane.canopyY);
    const spinner = node('prop_spinner_lod0');
    near((spinner.translation?.[2] ?? NaN) + (bounds('prop_spinner_lod0').max[2] ?? NaN), plane.noseZ);
  });

  it('zestaw uszkodzeń ma komplet części, mieści się w budżecie i pasuje do modelu', () => {
    const base = file.replace('-v2.glb', '-damage-v1');
    const kit = readGlb(`${base}.glb`);
    const part = (name: string) => {
      const prim = kit.meshes[kit.nodes.find((n) => n.name === name)?.mesh ?? -1]?.primitives[0];
      if (!prim) throw new Error(`brak części ${name}`);
      const pos = kit.accessors[prim.attributes.POSITION];
      return { tris: (kit.accessors[prim.indices]?.count ?? 0) / 3, min: pos?.min ?? [], max: pos?.max ?? [] };
    };
    const cut = bounds('wing_L_outer_lod0').min[0] ?? NaN;
    for (const [side, sign] of [['L', 1], ['R', -1]] as const) {
      const [stub, tip] = [part(`stub_${side}`), part(`tip_${side}`)];
      const root = sign > 0 ? stub.min[0] : -(stub.max[0] ?? NaN);
      const end = sign > 0 ? tip.max[0] : -(tip.min[0] ?? NaN);
      expect(Math.abs((root ?? NaN) - cut)).toBeLessThan(0.02); // kikut zaczyna się tam, gdzie znika końcówka
      expect(Math.abs((end ?? NaN) - plane.halfSpan)).toBeLessThan(0.02);
      expect(stub.tris + part(`stub_${side}_inner`).tris).toBeLessThan(6_000);
      expect(tip.tris + part(`tip_${side}_inner`).tris).toBeLessThan(6_000);
    }
    const wreck = ['wreck_body', 'wreck_inner', 'wreck_wing_L', 'wreck_wing_L_inner', 'wreck_wing_R'].map(part);
    expect(wreck.reduce((n, p) => n + p.tris, 0)).toBeLessThan(30_000);
    const floor = Math.min(...wreck.map((p) => p.min[1] ?? NaN));
    expect(Math.abs(floor)).toBeLessThan(0.35); // stoi na y = 0, najwyżej lekko wgnieciony w grunt
    expect(statSync(`${base}.glb`).size + statSync(`${base}.webp`).size).toBeLessThan(700_000);
  });

  it('błysk z luf wychodzi z luf modelu', () => {
    const inFile = plane.guns.map((n) => node(`muzzle_${n}`).translation ?? []);
    const visual = visualMuzzles(plane.type);
    expect(visual).toHaveLength(allMuzzles(planeConfigOf(plane.type).armament).length);
    visual.forEach((m, i) => {
      m.forEach((v, k) => {
        expect(Math.abs(v - (inFile[i]?.[k] ?? NaN))).toBeLessThan(0.02);
      });
    });
  });
});
