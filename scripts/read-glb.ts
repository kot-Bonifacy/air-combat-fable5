import { readFileSync } from 'node:fs';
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
  Vector3,
} from 'three';

// Czytnik plików GLB dla testów kontraktu. Siatki są w Draco, więc rozpakowuje je ten sam dekoder, którego używa three.
interface GlbJson {
  nodes: {
    name: string;
    mesh?: number;
    translation?: [number, number, number];
    rotation?: [number, number, number, number];
    extras?: Record<string, number>;
  }[];
  meshes: {
    primitives: {
      material: number;
      indices: number;
      attributes: Record<string, number>;
      extensions: {
        KHR_draco_mesh_compression: { bufferView: number; attributes: { POSITION: number; COLOR_0?: number; TEXCOORD_0?: number } };
      };
    }[];
  }[];
  accessors: { count: number; type: string; min?: number[]; max?: number[] }[];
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

export const root = resolve(import.meta.dirname, '..');
/** Dekoder ładuje się raz, przy imporcie pliku. */
async function loadDraco(): Promise<Draco> {
  const code = readFileSync(
    resolve(root, 'node_modules/three/examples/jsm/libs/draco/gltf/draco_decoder.js'),
    'utf8',
  );
  // plik jest skryptem UMD w pakiecie ESM, więc `import` go nie wczyta
  const load = new Function('require', '__dirname', `${code}; return DracoDecoderModule;`) as (
    ...args: [NodeJS.Require, string]
  ) => () => Promise<Draco>;
  return load(createRequire(import.meta.url), import.meta.dirname)();
}
const draco = await loadDraco();

export function readGlb(file: string) {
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
    if (!decoder.DecodeArrayToMesh(data, data.byteLength, packed).ok())
      throw new Error(`${file}: zepsuta siatka ${name}`);
    const [points, faces] = [packed.num_points(), packed.num_faces()];
    const ptr = draco._malloc(Math.max(points, faces) * 16);
    const position = decoder.GetAttributeByUniqueId(packed, ext.attributes.POSITION);
    decoder.GetAttributeDataArrayForAllPoints(packed, position, draco.DT_FLOAT32, points * 12, ptr);
    const xyz = draco.HEAPF32.slice(ptr / 4, ptr / 4 + points * 3);
    const geometry = new BufferGeometry();
    if (ext.attributes.COLOR_0 !== undefined) {
      const color = decoder.GetAttributeByUniqueId(packed, ext.attributes.COLOR_0);
      decoder.GetAttributeDataArrayForAllPoints(packed, color, draco.DT_FLOAT32, points * 16, ptr);
      geometry.setAttribute('color', new BufferAttribute(draco.HEAPF32.slice(ptr / 4, ptr / 4 + points * 4), 4));
    }
    if (ext.attributes.TEXCOORD_0 !== undefined) {
      const uv = decoder.GetAttributeByUniqueId(packed, ext.attributes.TEXCOORD_0);
      decoder.GetAttributeDataArrayForAllPoints(packed, uv, draco.DT_FLOAT32, points * 8, ptr);
      geometry.setAttribute('uv', new BufferAttribute(draco.HEAPF32.slice(ptr / 4, ptr / 4 + points * 2), 2));
    }
    decoder.GetTrianglesUInt32Array(packed, faces * 12, ptr);
    const index = draco.HEAPU32.slice(ptr / 4, ptr / 4 + faces * 3);
    draco._free(ptr);
    geometry.setAttribute('position', new BufferAttribute(xyz, 3));
    geometry.setIndex(new BufferAttribute(index, 1));
    return new Mesh(geometry, new MeshBasicMaterial({ side: DoubleSide }));
  };
  /** Transformacja węzła (bez rodziców; pliki z Blendera są płaskie). */
  const matrix = (name: string): Matrix4 => {
    const { translation = [0, 0, 0], rotation = [0, 0, 0, 1] } = node(name);
    return new Matrix4().compose(
      new Vector3(...translation),
      new Quaternion(...rotation),
      new Vector3(1, 1, 1),
    );
  };
  return { glb, node, prims, mesh, matrix };
}

export const verticesOf = (m: Mesh, where: (v: Vector3) => boolean = () => true): Vector3[] => {
  const a = m.geometry.getAttribute('position');
  return Array.from({ length: a.count }, (_, i) => new Vector3().fromBufferAttribute(a, i)).filter(
    where,
  );
};
