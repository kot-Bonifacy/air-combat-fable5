import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Box3, Quaternion, Vector3 } from 'three';
import { allMuzzles, PLANE_TYPES, planeConfigOf } from '@air-combat/shared';
import { LOD_DISTANCES_M } from '../packages/client/src/plane-lod';
import { PLANE_LOOKS } from '../packages/client/src/planes';

// Kontrakt plików z tools/blender (grafika v2, §4 i §5): nazwy węzłów, budżety, położenie względem fizyki.
// Plik z pipeline'u Blendera czytamy wprost z nagłówka JSON — bez dekodera Draco i WebGL.
interface GlbJson {
  nodes: { name: string; mesh?: number; translation?: [number, number, number]; rotation?: [number, number, number, number] }[];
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
const CONTROLS = ['aileron_L', 'aileron_R', 'elevator', 'rudder', 'flap_L', 'flap_R'] as const;
/** Tylko Bf 109: klapa sięga za podział skrzydła, a na krawędzi natarcia są sloty. */
const EXTRA_CONTROLS = ['flap_L_outer', 'flap_R_outer', 'slat_L', 'slat_R'] as const;

// Położenie wobec fizyki: skrajne punkty modelu sprzed przeróbki [m] w układzie gry.
const PLANES = [
  {
    type: 'spitfire',
    file: 'spitfire/spitfire-v3.glb',
    kit: 'v2',
    controls: CONTROLS,
    guns: ['L1', 'L2', 'L3', 'L4', 'R1', 'R2', 'R3', 'R4'].map((g) => `mg303_${g}`),
    halfSpan: 5.617,
    tailZ: -4.34, // światło ogonowe
    topY: 1.586, // zaczep anteny na stateczniku
    canopyY: 0.92,
    noseZ: 4.34,
  },
  {
    type: 'bf109',
    file: 'bf109/bf109-v3.glb',
    kit: 'v2',
    controls: [...CONTROLS, 'flap_L_outer', 'flap_R_outer', 'slat_L', 'slat_R'],
    guns: ['mg17_L', 'mg17_R', 'mgff_L', 'mgff_R'],
    halfSpan: 4.964,
    tailZ: -4.353, // naroże pudełka steru kierunku pochylonego o 3,5°; sam ster kończy się jak dawniej na −4,296
    topY: 1.364, // maszt anteny
    canopyY: 0.908,
    noseZ: 4.341,
  },
  {
    type: 'zero',
    file: 'zero/zero-v3.glb',
    kit: 'v2',
    controls: CONTROLS,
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

it('sprawdza wszystkie samoloty z gry', () => {
  expect(PLANES.map((p) => p.type)).toEqual([...PLANE_TYPES]);
});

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
  /** Kadłub albo skrzydło razem ze sterami, w układzie samolotu. */
  const whole = (part: string, ...controls: string[]) => {
    const box = new Box3();
    for (const name of [part, ...controls.filter((c) => (plane.controls as readonly string[]).includes(c))]) {
      const { min, max } = bounds(`${name}_lod0`);
      const { rotation = [0, 0, 0, 1], translation = [0, 0, 0] } = node(`${name}_lod0`);
      for (let i = 0; i < 8; i++) {
        const corner = [0, 1, 2].map((k) => ((i >> k) & 1 ? max[k] : min[k]) ?? NaN) as [number, number, number];
        box.expandByPoint(new Vector3(...corner).applyQuaternion(new Quaternion(...rotation)).add(new Vector3(...translation)));
      }
    }
    return box;
  };

  it('stery mają własne węzły na dwóch bliższych poziomach, z osią X na zawiasie', () => {
    for (const name of [...CONTROLS, ...EXTRA_CONTROLS])
      for (const level of LOD_DISTANCES_M.keys()) {
        const wanted = level < 2 && (plane.controls as readonly string[]).includes(name);
        const found = glb.nodes.find((n) => n.name === `${name}_lod${String(level)}`);
        expect(!!found, `${name}_lod${String(level)}`).toBe(wanted);
        if (!found) continue;
        expect(prims(found.name)).toHaveLength(1);
        const axis = new Vector3(1, 0, 0).applyQuaternion(new Quaternion(...(found.rotation ?? [0, 0, 0, 1])));
        // oś w lewo (w sterze kierunku w górę): od niej zależy strona wychylenia
        expect(name === 'rudder' ? axis.y : axis.x).toBeGreaterThan(0.95);
        const { min, max } = bounds(found.name);
        expect(Math.max(...[min[2], max[2]].map((z) => Math.abs(z ?? NaN)))).toBeLessThan(1); // nie zabiera kawałka innej części
        if (name.startsWith('slat')) {
          // slot leży nad swoją osią, więc obrót nosem w dół wysuwa go w przód
          expect(min[1]).toBeGreaterThan(0.05);
          continue;
        }
        // ster leży za swoim zawiasem; do przodu wystaje najwyżej nosek i odciążenie rogowe
        expect(Math.abs(min[2] ?? NaN)).toBeGreaterThan(1.1 * Math.abs(max[2] ?? NaN));
        expect(max[2]).toBeLessThan(0.33);
      }
  });

  it('ma komplet węzłów, po jednym draw callu na część', () => {
    for (const level of LOD_DISTANCES_M.keys())
      for (const part of PARTS) expect(prims(`${part}_lod${String(level)}`)).toHaveLength(1);
    expect(prims('prop_disc')).toHaveLength(1);
  });

  it('mieści się w budżecie trójkątów i rozmiaru (§4)', () => {
    [40_000, 8_000, 1_500].forEach((limit, level) => {
      const parts = [...PARTS, ...(level < 2 ? plane.controls : [])];
      const sum = parts.reduce((s, p) => s + triangles(`${p}_lod${String(level)}`), 0);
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
    const body = whole('airframe', 'rudder');
    near(body.min.z, plane.tailZ);
    near(body.max.y, plane.topY);
    near(bounds('glass_lod0').max[1], plane.canopyY);
    const spinner = node('prop_spinner_lod0');
    near((spinner.translation?.[2] ?? NaN) + (bounds('prop_spinner_lod0').max[2] ?? NaN), plane.noseZ);
  });

  it('zestaw uszkodzeń ma komplet części, mieści się w budżecie i pasuje do modelu', () => {
    const base = file.replace(/-v\d\.glb$/, `-damage-${plane.kit}`);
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

  it('atlas 4K dla „ultra” jest kompletny i lekki', () => {
    const { fineUrl } = PLANE_LOOKS[plane.type];
    if (!fineUrl) return;
    expect(`${fineUrl}.glb`).toBe(PLANE_LOOKS[plane.type].url); // ten sam układ UV, więc ten sam numer
    const size = ['color', 'orm', 'normal'].reduce((sum, k) => sum + statSync(resolve(import.meta.dirname, `../assets${fineUrl}-${k}-4k.avif`)).size, 0);
    expect(size).toBeLessThan(8_000_000);
  });

  it('błysk z luf wychodzi z luf modelu', () => {
    const inFile = plane.guns.map((n) => node(`muzzle_${n}`).translation ?? []);
    const visual = PLANE_LOOKS[plane.type].muzzlesM;
    expect(visual).toHaveLength(allMuzzles(planeConfigOf(plane.type).armament).length);
    visual.forEach((m, i) => {
      m.forEach((v, k) => {
        expect(Math.abs(v - (inFile[i]?.[k] ?? NaN))).toBeLessThan(0.02);
      });
    });
  });
});
