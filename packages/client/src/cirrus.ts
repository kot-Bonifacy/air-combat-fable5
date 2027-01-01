import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGFormat } from 'three';
import { createRng } from '@air-combat/shared';
import { atmosphere, tinted } from './atmosphere';
import { SUN_DIR } from './island-light';

// Pierzaste chmury wysoko nad polem walki (docs/grafika-v3-rtx.md, etap W8): sama ozdoba kopuły nieba, jednakowa na każdym poziomie.
// Nie ma ich w `skyAt`, bo z tamtej barwy powstaje mgła, a ta musi być gładka.

const PX = 512;

/** Kafelkowy szum [0..1] o podanej liczbie oczek w obu osiach. */
function tileNoise(rng: () => number, cellsX: number, cellsY: number): (x: number, y: number) => number {
  const values = Float32Array.from({ length: cellsX * cellsY }, rng);
  const ease = (t: number): number => t * t * (3 - 2 * t);
  const wrap = (i: number, n: number): number => ((i % n) + n) % n;
  return (x, y) => {
    const [u, v] = [x * cellsX, y * cellsY];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [a, b] = [ease(u - i), ease(v - j)];
    const [i0, i1] = [wrap(i, cellsX), wrap(i + 1, cellsX)];
    const [j0, j1] = [wrap(j, cellsY) * cellsX, wrap(j + 1, cellsY) * cellsX];
    return (values[j0 + i0]! * (1 - a) + values[j0 + i1]! * a) * (1 - b) + (values[j1 + i0]! * (1 - a) + values[j1 + i1]! * a) * b;
  };
}

/** r = włókna rozciągnięte wiatrem, g = płaty, w których w ogóle są chmury. */
function paintCirrus(): Uint8Array<ArrayBuffer> {
  const rng = createRng(0xc1225);
  const bend = [tileNoise(rng, 3, 3), tileNoise(rng, 7, 7)] as const;
  const fibres = [[3, 10], [6, 22], [10, 46], [18, 96], [36, 190]].map(([x, y]) => tileNoise(rng, x!, y!));
  const patches = [3, 6, 13, 27].map((n) => tileNoise(rng, n, n));
  const data = new Uint8Array(PX * PX * 2);
  for (let j = 0; j < PX; j++)
    for (let i = 0; i < PX; i++) {
      const [x, y] = [(i + 0.5) / PX, (j + 0.5) / PX];
      const curved = y + 0.16 * bend[0](x, y) + 0.05 * bend[1](x, y); // włókna zakręcają jak w prawdziwych „końskich ogonach”
      let [fibre, patch, weight] = [0, 0, 0.36];
      for (const noise of fibres) {
        fibre += weight * noise(x, curved);
        weight *= 0.72;
      }
      weight = 0.53;
      for (const noise of patches) {
        patch += weight * noise(x, y);
        weight *= 0.5;
      }
      data.set([255 * Math.min(1, fibre), 255 * Math.min(1, patch)], (j * PX + i) * 2);
    }
  return data;
}

export function cirrusTexture(): DataTexture {
  const t = new DataTexture(paintCirrus(), PX, PX, RGFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const glsl = (v: readonly number[]): string => `vec3(${v.map((n) => n.toFixed(4)).join(', ')})`;

/** `withCirrus(niebo, kierunek)`; przy horyzoncie giną w powietrzu, więc mgła dalej pasuje do nieba. */
export const CIRRUS_GLSL = /* glsl */ `
  uniform sampler2D uCirrus;
  vec3 withCirrus(vec3 sky, vec3 dir) {
    if (dir.y < 0.05) return sky;
    vec2 at = dir.xz / (dir.y + 0.12);
    vec2 fine = vec2(0.8 * at.x + 0.6 * at.y, 0.8 * at.y - 0.6 * at.x);
    float patchy = texture2D(uCirrus, at * 0.055 + 0.31).g;
    float fibre = 0.65 * texture2D(uCirrus, fine * 0.13).r + 0.35 * texture2D(uCirrus, fine * 0.47).r;
    float cover = smoothstep(0.38, 0.6, patchy) * smoothstep(0.4, 0.66, fibre) * smoothstep(0.05, 0.3, dir.y);
    float s = max(dot(dir, ${glsl(SUN_DIR.toArray())}), 0.0);
    return mix(sky, ${glsl(tinted(atmosphere().sun, 0.95).toArray())} * (0.9 + 0.6 * pow(s, 12.0)), 0.55 * cover);
  }
`;
