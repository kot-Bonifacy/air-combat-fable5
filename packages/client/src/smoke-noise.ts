import { Data3DTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping } from 'three';
import { createRng } from '@air-combat/shared';

// Kłębiasty szum w bryle (docs/grafika-v3-rtx.md, etap W13): z niego są strzępy dymu i drganie gorącego powietrza. Powtarza się bez
// szwu, liczy się raz na procesorze (ok. 0,1 s) i jest taki sam na każdym poziomie grafiki.

export const SMOKE_NOISE_PX = 64;
/** Kłębów na bok bryły, od największych; `share` = ich udział. */
const OCTAVES = [
  { cells: 4, share: 0.55 },
  { cells: 8, share: 0.3 },
  { cells: 16, share: 0.15 },
] as const;

/** Wartości 0..255 o średniej ok. 128: jasno w środku kłębu, ciemno w szczelinach między kłębami. */
export function paintSmokeNoise(n: number): Uint8Array<ArrayBuffer> {
  const sum = new Float32Array(n ** 3);
  const rng = createRng(0x5309e);
  for (const { cells, share } of OCTAVES) {
    const size = n / cells;
    // po jednym punkcie w każdej kratce; piksel rozjaśnia najbliższy z nich
    const points = Float32Array.from({ length: cells ** 3 * 3 }, () => rng());
    for (let cz = 0; cz < cells; cz++)
      for (let cy = 0; cy < cells; cy++)
        for (let cx = 0; cx < cells; cx++) {
          const near: number[] = [];
          for (let k = -1; k <= 1; k++)
            for (let j = -1; j <= 1; j++)
              for (let i = -1; i <= 1; i++) {
                const wrap = (v: number): number => (v + cells) % cells;
                const at = ((wrap(cz + k) * cells + wrap(cy + j)) * cells + wrap(cx + i)) * 3;
                near.push(i + points[at]!, j + points[at + 1]!, k + points[at + 2]!);
              }
          for (let z = 0; z < size; z++)
            for (let y = 0; y < size; y++)
              for (let x = 0; x < size; x++) {
                const px = (x + 0.5) / size;
                const py = (y + 0.5) / size;
                const pz = (z + 0.5) / size;
                let best = 1; // dalej niż jedną kratkę i tak nie świeci
                for (let q = 0; q < 81; q += 3) {
                  const dx = near[q]! - px;
                  const dy = near[q + 1]! - py;
                  const dz = near[q + 2]! - pz;
                  const d = dx * dx + dy * dy + dz * dz;
                  if (d < best) best = d;
                }
                const index = ((cz * size + z) * n + cy * size + y) * n + cx * size + x;
                sum[index] = sum[index]! + share * (1 - Math.sqrt(best));
              }
        }
  }
  let mean = 0;
  for (const v of sum) mean += v / sum.length;
  let spread = 0;
  for (const v of sum) spread += (v - mean) ** 2 / sum.length;
  const gain = 45 / Math.sqrt(spread);
  const out = new Uint8Array(sum.length);
  for (let i = 0; i < out.length; i++) out[i] = Math.min(255, Math.max(0, 128 + (sum[i]! - mean) * gain));
  return out;
}

let texture: Data3DTexture | null = null;
export function smokeNoise(): Data3DTexture {
  if (texture) return texture;
  const n = SMOKE_NOISE_PX;
  texture = new Data3DTexture(paintSmokeNoise(n), n, n, n);
  texture.format = RedFormat;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}
