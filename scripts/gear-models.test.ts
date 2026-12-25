import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  Raycaster,
  Vector3,
} from 'three';
import { beforeAll, describe, expect, it } from 'vitest';

// Kontrakt plików z tools/blender/gear.py (docs/menu-v2.md, M1–M3): węzły, budżet, a po przyłożeniu `stance` samolot
// stoi na trzech punktach. Siatki są w Draco, więc rozpakowuje je ten sam dekoder, którego używa three.
interface GlbJson {
  nodes: {
    name: string;
    mesh?: number;
    translation?: [number, number, number];
    rotation?: [number, number, number, number];
  }[];
  meshes: {
    primitives: {
      material: number;
      extensions: {
        KHR_draco_mesh_compression: { bufferView: number; attributes: { POSITION: number } };
      };
    }[];
  }[];
  bufferViews: { byteOffset?: number; byteLength: number }[];
}

// Tylko tyle z API dekodera Draco, ile potrzeba do pozycji i trójkątów.
interface DracoArray {
  ptr: number;
}
interface DracoMesh {
  num_points(): number;
  num_faces(): number;
}
interface Draco {
  HEAPF32: Float32Array;
  HEAPU32: Uint32Array;
  DT_FLOAT32: number;
  _malloc(bytes: number): number;
  _free(ptr: number): void;
  Mesh: new () => DracoMesh;
  Decoder: new () => {
    DecodeArrayToMesh(data: Int8Array, size: number, mesh: DracoMesh): { ok(): boolean };
    GetAttributeByUniqueId(mesh: DracoMesh, id: number): DracoArray;
    GetAttributeDataArrayForAllPoints(
      mesh: DracoMesh,
      attr: DracoArray,
      type: number,
      bytes: number,
      out: number,
    ): boolean;
    GetTrianglesUInt32Array(mesh: DracoMesh, bytes: number, out: number): boolean;
  };
}

const root = resolve(import.meta.dirname, '..');
let draco: Draco;

beforeAll(async () => {
  const code = readFileSync(
    resolve(root, 'node_modules/three/examples/jsm/libs/draco/gltf/draco_decoder.js'),
    'utf8',
  );
  // plik jest skryptem UMD w pakiecie ESM, więc `import` go nie wczyta
  const load = new Function('require', '__dirname', `${code}; return DracoDecoderModule;`) as (
    ...args: [NodeJS.Require, string]
  ) => () => Promise<Draco>;
  draco = await load(createRequire(import.meta.url), import.meta.dirname)();
});

function readGlb(file: string) {
  const bytes = readFileSync(file);
  const jsonLength = bytes.readUInt32LE(12);
  const glb = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8')) as GlbJson;
  const bin = bytes.subarray(20 + jsonLength + 8);
  const node = (name: string) => {
    const n = glb.nodes.find((x) => x.name === name);
    if (!n) throw new Error(`brak węzła ${name}`);
    return n;
  };
  const prims = (name: string) => glb.meshes[node(name).mesh ?? -1]?.primitives ?? [];
  const mesh = (name: string): Mesh => {
    const ext = prims(name)[0]!.extensions.KHR_draco_mesh_compression;
    const view = glb.bufferViews[ext.bufferView]!;
    const start = view.byteOffset ?? 0;
    const data = new Int8Array(bin.subarray(start, start + view.byteLength));
    const decoder = new draco.Decoder();
    const packed = new draco.Mesh();
    expect(decoder.DecodeArrayToMesh(data, data.byteLength, packed).ok()).toBe(true);
    const [points, faces] = [packed.num_points(), packed.num_faces()];
    const ptr = draco._malloc(Math.max(points, faces) * 12);
    const position = decoder.GetAttributeByUniqueId(packed, ext.attributes.POSITION);
    decoder.GetAttributeDataArrayForAllPoints(packed, position, draco.DT_FLOAT32, points * 12, ptr);
    const xyz = draco.HEAPF32.slice(ptr / 4, ptr / 4 + points * 3);
    decoder.GetTrianglesUInt32Array(packed, faces * 12, ptr);
    const index = draco.HEAPU32.slice(ptr / 4, ptr / 4 + faces * 3);
    draco._free(ptr);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(xyz, 3));
    geometry.setIndex(new BufferAttribute(index, 1));
    return new Mesh(geometry, new MeshBasicMaterial({ side: DoubleSide }));
  };
  return { node, prims, mesh };
}

const PLANES = [
  {
    type: 'spitfire',
    /** Środek namalowanego koła na klapie (|x|, z) i jego promień [m]. */
    painted: { x: 1.62, z: 1.66, r: 0.29 },
    tailZ: -3, // za tym z najniżej jest kółko ogonowe
    tailInGear: false, // kółko ogonowe jest w modelu z gry
  },
  {
    type: 'bf109',
    painted: { x: 1.526, z: 1.796, r: 0.312 },
    tailZ: -3,
    tailInGear: true,
  },
  {
    type: 'zero',
    // w grze nie ma tu namalowanego koła, tylko obrys klapy: okrągła część wnęki
    painted: { x: 0.6, z: 2.43, r: 0.3 },
    tailZ: -4.1, // przed tym jest hak
    tailInGear: true,
  },
] as const;

describe.each(PLANES)('$type-gear-v1.glb', (plane) => {
  const dir = resolve(root, 'assets/models', plane.type);
  const file = resolve(dir, `${plane.type}-gear-v1.glb`);
  const kit = readGlb(file);
  let gear: Mesh, wells: Mesh, body: Mesh;
  const stance = new Matrix4();

  beforeAll(() => {
    gear = kit.mesh('gear');
    wells = kit.mesh('wells');
    body = readGlb(resolve(dir, `${plane.type}-v2.glb`)).mesh('airframe_lod0');
    const s = kit.node('stance');
    stance.compose(
      new Vector3(...s.translation!),
      new Quaternion(...s.rotation!),
      new Vector3(1, 1, 1),
    );
  });

  const vertices = (m: Mesh, where: (v: Vector3) => boolean = () => true) => {
    const a = m.geometry.getAttribute('position');
    return Array.from({ length: a.count }, (_, i) =>
      new Vector3().fromBufferAttribute(a, i),
    ).filter(where);
  };
  const lowest = (vs: Vector3[]) => Math.min(...vs.map((v) => v.clone().applyMatrix4(stance).y));
  const firstHit = (from: Vector3, up: 1 | -1, m: Mesh) =>
    new Raycaster(from, new Vector3(0, up, 0)).intersectObject(m)[0]?.point.y ?? NaN;

  it('ma węzły gear, wells i pusty stance, po jednym draw callu i ze wspólnym materiałem', () => {
    expect(kit.prims('gear')).toHaveLength(1);
    expect(kit.prims('wells')).toHaveLength(1);
    expect(kit.prims('wells')[0]!.material).toBe(kit.prims('gear')[0]!.material);
    expect(kit.node('stance').mesh).toBeUndefined();
  });

  it('mieści się w budżecie (menu-v2 §5)', () => {
    const triangles = (gear.geometry.index!.count + wells.geometry.index!.count) / 3;
    expect(triangles).toBeGreaterThan(3_000);
    expect(triangles).toBeLessThanOrEqual(10_000);
    expect(statSync(file).size).toBeLessThanOrEqual(600_000);
  });

  it('stoi na trzech punktach: oba koła i kółko ogonowe na wysokości 0 ± 1 cm', () => {
    const tail = vertices(plane.tailInGear ? gear : body, (v) => v.z < plane.tailZ);
    const front = (v: Vector3) => v.z > 0;
    expect(Math.abs(lowest(vertices(gear, (v) => front(v) && v.x > 0)))).toBeLessThan(0.01);
    expect(Math.abs(lowest(vertices(gear, (v) => front(v) && v.x < 0)))).toBeLessThan(0.01);
    expect(Math.abs(lowest(tail))).toBeLessThan(0.01);
    expect(lowest(vertices(body))).toBeGreaterThan(-0.01); // nic innego nie wchodzi w ziemię
    if (plane.type === 'zero') expect(lowest(vertices(body))).toBeGreaterThan(0.1); // hak wisi nad ziemią
  });

  it('golenie wchodzą w skrzydło', () => {
    for (const side of [1, -1]) {
      const top = vertices(gear, (v) => v.z > 0 && v.x * side > 0).reduce((a, b) =>
        b.y > a.y ? b : a,
      );
      const skin = firstHit(new Vector3(top.x, top.y - 0.4, top.z), 1, body);
      expect(top.y - skin).toBeGreaterThan(0.01);
    }
  });

  it('wnęka zasłania od dołu całe namalowane koło, a odstaje najwyżej 1 cm', () => {
    const { x, z, r } = plane.painted;
    for (const side of [1, -1])
      for (let k = 0; k < 24; k++) {
        const [a, q] = [(k / 24) * 2 * Math.PI, k % 2 ? r : r / 2];
        const below = new Vector3(side * x + q * Math.cos(a), -1, z + q * Math.sin(a));
        const gap = firstHit(below, 1, body) - firstHit(below, 1, wells);
        expect(gap).toBeGreaterThan(0.001);
        expect(gap).toBeLessThan(0.01);
      }
  });
});
