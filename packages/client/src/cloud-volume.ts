import { Data3DTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping, UnsignedByteType, type Vector3 } from 'three';
import type { CloudPuff } from './clouds';

// Chmury jako bryły (docs/grafika-v3-rtx.md, etap W7): kształty z tools/blender/cloud_volumes.py i przepis na gęstość, wspólny dla
// shaderów (cloud-field.ts, cloud-march.ts) i testu krycia. To te same kłęby, które „niska” i „średnia” rysują jako obrazki.

/** Pole chmur ±N m wokół środka mapy (kwadrat — proste zawijanie przy dryfie). */
export const CLOUD_FIELD_HALF_M = 11_000;
/** Kłęby zawijają się na brzegu, więc wzór powtarza się co tyle [m]. */
export const FIELD_M = 2 * CLOUD_FIELD_HALF_M;
/** Kłęby rozpływają się na tej wysokości nad gruntem i morzem [m], zamiast urywać się prostą kreską. */
export const GROUND_FADE_M = 110;

/** Bryły w pliku: szerokość, głębokość, wysokość [punkty] i ich liczba. */
export const SHAPE = { w: 128, d: 102, h: 80, count: 8 } as const;
/** Połowy boków bryły jako część szerokości kłębu (`sizeM`): szerokość, wysokość, głębokość. */
export const SHAPE_HALF = [0.5, 0.3125, 0.48] as const;
export const NOISE_PX = 128;
/** Boki kafla szumu [m], dużego i małego: całkowita część pola, żeby wzór się domykał. */
export const NOISE_M = [FIELD_M / 46, FIELD_M / 150] as const;
/** Udział małego szumu. */
export const NOISE_SMALL = 0.55;

/** Gęstość przy brzegu [1/m], przy której bryła zasłania tyle co obrazek z atlasu. */
const SIGMA = 0.046;
/** W głębi chmura jest rzadsza: widać tam na ok. 100 m, a krycie całego kłębu i tak jest pełne. */
const CORE = 0.25;
/** Między tymi wartościami kształtu powietrze przechodzi w chmurę; szum przesuwa granicę o `RAGGED`. */
const EDGE = [0.04, 0.30] as const;
const RAGGED = 0.5;

/** Bliżej niż tyle od kamery chmura jest przejrzysta [m]: własny samolot zawsze widać, jak przy chmurach z obrazków. */
export const CLEAR_M = [25, 260] as const;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Gęstość [1/m] z wartości kształtu i szumu (0,5 = średnia); to samo liczy `cloudSigma` w shaderze. */
export function cloudSigma(shape: number, noise = 0.5): number {
  const edge = shape + RAGGED * (noise - 0.5) * (1 - smooth(0.4, 0.6, shape));
  return SIGMA * smooth(EDGE[0], EDGE[1], edge) * smooth(0, 0.06, shape) * (1 + (CORE - 1) * clamp01(2 * shape - 1));
}

const f = (v: number): string => v.toFixed(4);
export const CLOUD_SIGMA_GLSL = /* glsl */ `
  float cloudSigma(float shape, float noise) {
    float edge = shape + ${f(RAGGED)} * (noise - 0.5) * (1.0 - smoothstep(0.4, 0.6, shape));
    return ${f(SIGMA)} * smoothstep(${f(EDGE[0])}, ${f(EDGE[1])}, edge) * smoothstep(0.0, 0.06, shape)
      * mix(1.0, ${f(CORE)}, clamp(2.0 * shape - 1.0, 0.0, 1.0));
  }
`;

/** Która bryła i o ile ćwierci obrotu; pion się nie zmienia. */
export function shapeOf(index: number): { variant: number; turn: number } {
  return { variant: index % SHAPE.count, turn: Math.floor(index / SHAPE.count) % 4 };
}

/** Obrót o ćwierci: przesunięcie w świecie → w osiach bryły. To samo robi shader w cloud-field.ts. */
export function toShape(turn: number, x: number, z: number): [number, number] {
  const turns: [number, number][] = [[x, z], [z, -x], [-x, -z], [-z, x]];
  return turns[turn]!;
}

/** Wartość kształtu [0..1] jednego kłębu w punkcie świata, z wygładzaniem jak na karcie. */
export function shapeAt(shapes: Uint8Array, puff: CloudPuff, index: number, point: Vector3): number {
  const { variant, turn } = shapeOf(index);
  const [x, z] = toShape(turn, point.x - puff.position.x, point.z - puff.position.z);
  const at = [x, z, point.y - puff.position.y].map((v, k) => {
    const half = [SHAPE_HALF[0], SHAPE_HALF[2], SHAPE_HALF[1]][k]!;
    return (v / puff.sizeM / half) * 0.5 + 0.5;
  });
  if (at.some((v) => v <= 0 || v >= 1)) return 0;
  const size = [SHAPE.w, SHAPE.d, SHAPE.h];
  const cell = at.map((v, k) => Math.min(size[k]! - 1.001, Math.max(0, v * size[k]! - 0.5)));
  const [i, j, k] = cell.map(Math.floor) as [number, number, number];
  let sum = 0;
  for (let c = 0; c < 8; c++) {
    const o = [c & 1, (c >> 1) & 1, c >> 2];
    const w = cell.reduce((acc, v, a) => acc * (o[a] ? v - Math.floor(v) : 1 - (v - Math.floor(v))), 1);
    sum += w * shapes[(((variant * SHAPE.h + k + o[2]!) * SHAPE.d + j + o[1]!) * SHAPE.w) + i + o[0]!]!;
  }
  return sum / 255;
}

export async function unpack(file: string, bytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(`/textures/fx/${file}.bin`);
  if (!response.ok || !response.body) throw new Error(`${file}: HTTP ${String(response.status)}`);
  const data = new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  if (data.length !== bytes) throw new Error(`${file}: ${String(data.length)} bajtów`);
  return data;
}

export interface CloudFiles {
  shapes: Data3DTexture;
  noise: Data3DTexture;
}

export async function loadCloudFiles(): Promise<CloudFiles> {
  const texture = (data: Uint8Array<ArrayBuffer>, w: number, h: number, d: number): Data3DTexture => {
    const t = new Data3DTexture(data, w, h, d);
    t.format = RedFormat;
    t.type = UnsignedByteType;
    t.minFilter = t.magFilter = LinearFilter;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    return t;
  };
  const [shapes, noise] = await Promise.all([
    unpack('cloud-shapes-v1', SHAPE.w * SHAPE.d * SHAPE.h * SHAPE.count),
    unpack('cloud-noise-v1', NOISE_PX ** 3),
  ]);
  const ragged = texture(noise, NOISE_PX, NOISE_PX, NOISE_PX);
  ragged.wrapS = ragged.wrapT = ragged.wrapR = RepeatWrapping;
  ragged.minFilter = LinearMipmapLinearFilter;
  ragged.generateMipmaps = true;
  return { shapes: texture(shapes, SHAPE.w, SHAPE.d, SHAPE.h * SHAPE.count), noise: ragged };
}
