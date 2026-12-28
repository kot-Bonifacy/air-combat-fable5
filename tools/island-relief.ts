// Rzeźba wyspy (docs/grafika-v3-rtx.md, etap W4): liczby dla `tools/blender/island_relief.py`, który sam to uruchamia:
//   node --import tsx tools/island-relief.ts <katalog>
// Bez katalogu kończy po ok. 20 s i zapisuje tylko `island-cover-v1.bin`, z którego las wie, gdzie jest skała, a gdzie piarg.
//
// Kształt do kolizji zostaje; tu powstaje to, co na nim widać. Kolejność: gładka powierzchnia przez węzły gry → żebra
// bazaltu → erozja wodna i osypywanie (siatka 8 m, potem 4 m) → języki lawy → drobna rzeźba co 1 m (tylko w mapie
// wypukłości). Różnica wysokości to ta sama rzeźba ściśnięta do −2..+6 m i wyzerowana tam, gdzie coś stoi na gruncie.
// Plaża (etap W6): wydmy, bazaltowe półki pod skałami z `ground.json` i rośliny na piasku; wysokości się od nich nie zmieniają.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { deflateSync } from 'node:zlib';
import { createNoise2D } from 'simplex-noise';
import { islandLightKey, SUN_DIR } from '../packages/client/src/island-light';
import {
  RELIEF_FLAT_BELOW_M,
  RELIEF_HALF_M as HALF,
  RELIEF_MAX_M,
  RELIEF_MIN_M,
  RELIEF_NODES,
  RELIEF_STEP_M,
  SHORE_PLANTS_BELOW_M,
} from '../packages/client/src/island-relief';
import { drawnTerrainHeightM } from '../packages/client/src/wreck-pose';
import { createRng } from '../packages/shared/src/math/rng';
import { airfieldToWorld } from '../packages/shared/src/world/airfield';
import { emplacementBasePositions } from '../packages/shared/src/world/emplacement';
import { createTerrain, type Terrain } from '../packages/shared/src/world/terrain';

/** Siatka rzeźby i światła [m] oraz bok mapy wypukłości [px]. */
const STEP = 4;
const N = (2 * HALF) / STEP + 1;
const NORMAL_PX = 8192;
const SEED = 77;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const noiseOf = (seed: number) => createNoise2D(createRng(SEED + seed));
const shared = (length: number): Float32Array => new Float32Array(new SharedArrayBuffer(length * 4));

// --- powierzchnia bazowa ------------------------------------------------------------------------------------------

/** Gładka powierzchnia (Catmull-Rom) przez węzły gry, `k` oczek na komórkę 48 m. */
function smoothBase(terrain: Terrain, k: number): Float32Array {
  const cell = terrain.gridSpacingM;
  const first = (terrain.nodeCoordM(terrain.gridN - 1) - HALF) / cell;
  const n = ((2 * HALF) / cell) * k + 1;
  const weights = Array.from({ length: k }, (_, i) => {
    const t = i / k;
    return [-t + 2 * t * t - t ** 3, 2 - 5 * t * t + 3 * t ** 3, t + 4 * t * t - 3 * t ** 3, t ** 3 - t * t].map((w) => w / 2);
  });
  const out = new Float32Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const [ix, iz] = [Math.floor(i / k) + first, Math.floor(j / k) + first];
      const [wx, wz] = [weights[i % k]!, weights[j % k]!];
      let sum = 0;
      for (let b = 0; b < 4; b++)
        for (let a = 0; a < 4; a++) sum += wz[b]! * wx[a]! * terrain.nodeHeightM(ix + a - 1, iz + b - 1);
      out[j * n + i] = sum;
    }
  return out;
}

/** Rozmycie: trzy przebiegi średniej ruchomej o promieniu `r` oczek. */
function blur(src: Float32Array, n: number, r: number): Float32Array {
  let a = Float32Array.from(src);
  let b = new Float32Array(n * n);
  for (let pass = 0; pass < 6; pass++) {
    const [step, line] = pass % 2 === 0 ? [1, n] : [n, 1];
    for (let j = 0; j < n; j++) {
      const o = j * line;
      const at = (i: number): number => a[o + clamp(i, 0, n - 1) * step]!;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < n; i++) {
        b[o + i * step] = sum / (2 * r + 1);
        sum += at(i + r + 1) - at(i - r);
      }
    }
    [a, b] = [b, a];
  }
  return a;
}

/** Odległość [oczka] do najbliższego zaznaczonego oczka (przybliżenie 3-4). */
function distanceTo(marked: Uint8Array, n: number): Float32Array {
  const d = Float32Array.from(marked, (m) => (m ? 0 : 1e9));
  const relax = (p: number, q: number, w: number): void => {
    if (d[q]! + w < d[p]!) d[p] = d[q]! + w;
  };
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const p = j * n + i;
      if (i > 0) relax(p, p - 1, 1);
      if (j > 0) {
        relax(p, p - n, 1);
        if (i > 0) relax(p, p - n - 1, Math.SQRT2);
        if (i < n - 1) relax(p, p - n + 1, Math.SQRT2);
      }
    }
  for (let j = n - 1; j >= 0; j--)
    for (let i = n - 1; i >= 0; i--) {
      const p = j * n + i;
      if (i < n - 1) relax(p, p + 1, 1);
      if (j < n - 1) {
        relax(p, p + n, 1);
        if (i < n - 1) relax(p, p + n + 1, Math.SQRT2);
        if (i > 0) relax(p, p + n - 1, Math.SQRT2);
      }
    }
  return d;
}

// --- erozja -------------------------------------------------------------------------------------------------------

const DX = [1, 1, 0, -1, -1, -1, 0, 1];
const DZ = [0, 1, 1, 1, 0, -1, -1, -1];

interface Flow {
  /** Oczka lądu od morza w górę. */
  order: Int32Array;
  count: number;
  /** Oczko, do którego spływa woda. */
  receiver: Int32Array;
  /** Powierzchnia zlewni [m²]. */
  area: Float64Array;
}

/** Spływ po lądzie: zagłębienia zalane aż do progu, a woda dzieli się na wszystkich niższych sąsiadów. */
function route(h: Float32Array, n: number, step: number): Flow {
  const total = n * n;
  const near = DX.map((dx, q) => dx + DZ[q]! * n);
  const dist = DX.map((dx, q) => Math.hypot(dx, DZ[q]!) * step);
  const level = Float32Array.from(h);
  const seen = new Uint8Array(total); // 1 = w kolejce, 2 = morze
  const heap = new Int32Array(total);
  let size = 0;
  const push = (v: number): void => {
    let i = size++;
    for (; i > 0; ) {
      const up = (i - 1) >> 1;
      if (level[heap[up]!]! <= level[v]!) break;
      heap[i] = heap[up]!;
      i = up;
    }
    heap[i] = v;
  };
  const pop = (): number => {
    const top = heap[0]!;
    const v = heap[--size]!;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= size) break;
      if (c + 1 < size && level[heap[c + 1]!]! < level[heap[c]!]!) c++;
      if (level[heap[c]!]! >= level[v]!) break;
      heap[i] = heap[c]!;
      i = c;
    }
    heap[i] = v;
    return top;
  };
  for (let p = 0; p < total; p++) if (h[p]! <= 0) seen[p] = 2;
  for (let p = 0; p < total; p++)
    if (seen[p] === 2)
      for (const d of near)
        if (seen[p + d] === 0) {
          seen[p + d] = 1;
          push(p + d);
        }
  const order = new Int32Array(total);
  let count = 0;
  while (size > 0) {
    const p = pop();
    order[count++] = p;
    for (const d of near)
      if (seen[p + d] === 0) {
        seen[p + d] = 1;
        level[p + d] = Math.max(h[p + d]!, level[p]! + 1e-3);
        push(p + d);
      }
  }
  const receiver = Int32Array.from({ length: total }, (_, p) => p);
  const area = new Float64Array(total).fill(step * step);
  for (let k = count - 1; k >= 0; k--) {
    const p = order[k]!;
    let [sum, best] = [0, 0];
    for (let q = 0; q < 8; q++) {
      const s = (level[p]! - level[p + near[q]!]!) / dist[q]!;
      if (s <= 0) continue;
      sum += s * s;
      if (s > best) {
        best = s;
        receiver[p] = p + near[q]!;
      }
    }
    for (let q = 0; q < 8; q++) {
      const s = (level[p]! - level[p + near[q]!]!) / dist[q]!;
      if (s > 0) area[p + near[q]!]! += (area[p]! * s * s) / sum;
    }
  }
  return { order, count, receiver, area };
}

/** Erozja rzeczna (szybkość ∝ √zlewni · spadek, rozwiązanie niejawne) i osypywanie ponad kąt `talus`. */
function erode(h: Float32Array, n: number, step: number, softness: Float32Array, rounds: number, rate: number): Flow {
  const near = DX.map((dx, q) => dx + DZ[q]! * n);
  const dist = DX.map((dx, q) => Math.hypot(dx, DZ[q]!) * step);
  const talus = 0.95;
  for (let round = 0; round < rounds; round++) {
    const { order, count, receiver, area } = route(h, n, step);
    for (let k = 0; k < count; k++) {
      const p = order[k]!;
      const r = receiver[p]!;
      const low = Math.max(h[r]!, 0);
      if (r === p || h[p]! <= low) continue;
      const diagonal = Math.abs(p - r) !== 1 && Math.abs(p - r) !== n;
      const f = (softness[p]! * rate * Math.sqrt(area[p]!)) / (step * (diagonal ? Math.SQRT2 : 1));
      h[p] = (h[p]! + f * low) / (1 + f);
    }
    for (let pass = 0; pass < 2; pass++)
      for (let k = 0; k < count; k++) {
        const p = order[k]!;
        for (let q = 0; q < 8; q++) {
          const over = h[p]! - h[p + near[q]!]! - talus * dist[q]!;
          if (over <= 0) continue;
          h[p]! -= over * 0.2;
          h[p + near[q]!]! += over * 0.2;
        }
      }
  }
  return route(h, n, step);
}

// --- żebra bazaltu i języki lawy ----------------------------------------------------------------------------------

/** Siła żeber (0..1): pionowe ściany zakrzepłej lawy, promieniście od szczytu, wystające kawałkami. */
function ribs(n: number, step: number, base: Float32Array): Float32Array {
  const wobble = noiseOf(1);
  const gate = noiseOf(2);
  const rng = createRng(SEED + 3);
  const [cx, cz] = summit(n, step, base);
  const angles = Array.from({ length: 22 }, (_, i) => ((i + rng() * 0.8) / 22) * 2 * Math.PI);
  const out = new Float32Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const p = j * n + i;
      if (base[p]! < 60) continue;
      const [x, z] = [i * step - HALF, j * step - HALF];
      const r = Math.hypot(x - cx, z - cz);
      const a = Math.atan2(z - cz, x - cx) + 0.12 * wobble(x / 420, z / 420) + 0.012 * wobble(x / 60, z / 60);
      for (let k = 0; k < angles.length; k++) {
        const off = Math.atan2(Math.sin(a - angles[k]!), Math.cos(a - angles[k]!)) * r;
        if (Math.abs(off) > 16) continue;
        const piece = smooth(0.05, 0.4, gate(r / 260, k * 7.3)) * smooth(250, 420, r) * smooth(2300, 1700, r);
        // poszarpany zarys, a końce zwężają się i giną w stoku
        const half = piece * (9 + 5 * wobble(x / 31, z / 31) + 3 * wobble(x / 12, z / 12));
        if (half < 2.5) continue;
        out[p] = Math.max(out[p]!, smooth(half, 0.4 * half, Math.abs(off)) * smooth(0.1, 0.6, piece) * smooth(60, 130, base[p]!));
      }
    }
  return out;
}

function summit(n: number, step: number, base: Float32Array): [number, number] {
  let top = 0;
  for (let p = 0; p < base.length; p++) if (base[p]! > base[top]!) top = p;
  return [(top % n) * step - HALF, Math.floor(top / n) * step - HALF];
}

/** Ujścia lawy: kąt w płaszczyźnie XZ, odległość od szczytu [m] i szerokość u dołu [m]; z dala od AA i portu. */
const VENTS = [
  { angleDeg: 38, distM: 420, widthM: 62 },
  { angleDeg: 108, distM: 380, widthM: 70 },
  { angleDeg: 178, distM: 430, widthM: 58 },
  { angleDeg: 246, distM: 360, widthM: 66 },
  { angleDeg: 318, distM: 450, widthM: 74 },
] as const;
const LAVA_REACH_M = 150;
/** Wartość `across` z dala od lawy. */
const OUTSIDE = 1.8;

interface Lava {
  /** Miejsce w poprzek języka (0 = oś, 1 = brzeg; w dolinach brzeg jest dalej) i droga od ujścia [m]. */
  across: Float32Array;
  along: Float32Array;
}

/** Języki lawy: spływają po erodowanym zboczu dolinami i nakrywają je grubą, pomarszczoną warstwą. */
function lava(h: Float32Array, base: Float32Array): Lava {
  const across = new Float32Array(N * N).fill(OUTSIDE);
  const along = new Float32Array(N * N);
  const way = blur(h, N, 14);
  const bed = blur(h, N, 3);
  const bend = noiseOf(4);
  const [cx, cz] = summit(N, STEP, base);
  const at = (f: Float32Array, x: number, z: number): number =>
    f[clamp(Math.round((z + HALF) / STEP), 1, N - 2) * N + clamp(Math.round((x + HALF) / STEP), 1, N - 2)]!;
  VENTS.forEach(({ angleDeg, distM, widthM }, v) => {
    const a = (angleDeg * Math.PI) / 180;
    let [x, z] = [cx + distM * Math.cos(a), cz + distM * Math.sin(a)];
    let [dx, dz] = [Math.cos(a), Math.sin(a)];
    for (let s = 0; s < 4000 && at(base, x, z) > 18; s += STEP) {
      const [gx, gz] = [at(way, x + 24, z) - at(way, x - 24, z), at(way, x, z + 24) - at(way, x, z - 24)];
      const g = Math.hypot(gx, gz) || 1;
      dx = dx * 0.9 - (gx / g) * 0.1;
      dz = dz * 0.9 - (gz / g) * 0.1;
      const len = Math.hypot(dx, dz) || 1;
      [dx, dz] = [dx / len, dz / len];
      x += dx * STEP;
      z += dz * STEP;
      const spread = smooth(0, 900, s);
      const half = (0.3 + 0.7 * spread) * widthM * (1 + 0.45 * bend(s / 210, v * 5)) * smooth(-10, 90, s + 10);
      const level = at(bed, x, z);
      const [ci, cj] = [Math.round((x + HALF) / STEP), Math.round((z + HALF) / STEP)];
      const reach = Math.ceil(LAVA_REACH_M / STEP);
      for (let j = cj - reach; j <= cj + reach; j++)
        for (let i = ci - reach; i <= ci + reach; i++) {
          const [px, pz] = [i * STEP - HALF - x, j * STEP - HALF - z];
          const p = j * N + i;
          const ahead = px * dx + pz * dz;
          // lawa zalewa zagłębienia, a wzniesienia omija; spadek wzdłuż języka nie liczy się jako wzniesienie
          const climb = bed[p]! - level + (ahead * g) / 48;
          const lobes = 0.28 * bend((i * STEP) / 60, (j * STEP) / 60) + 0.12 * bend((i * STEP) / 21, (j * STEP) / 21);
          const d = Math.max(0, Math.hypot(px, pz) / half + clamp(climb / 14, -0.55, 1.5) + lobes);
          if (d >= across[p]!) continue;
          across[p] = d;
          along[p] = s + ahead;
        }
    }
  });
  // gładko, żeby brzeg nie miał ząbków z siatki
  const eased = (f: Float32Array): Float32Array => {
    const out = shared(N * N);
    out.set(blur(f, N, 1));
    return out;
  };
  return { across: eased(across), along: eased(along) };
}

// --- drobna rzeźba, liczona punktowo w wątkach --------------------------------------------------------------------

interface Fields {
  /** Rzeźba co 4 m i siły: skała, piarg, żużel z lawą. */
  height: Float32Array;
  rock: Float32Array;
  scree: Float32Array;
  across: Float32Array;
  along: Float32Array;
  /** Spadek z szerszego otoczenia: rowki mają iść w dół stoku, a nie wokół każdej nierówności. */
  slopeX: Float32Array;
  slopeZ: Float32Array;
  /** 0 tam, gdzie stoją obiekty i na plaży: grunt bez drobnej rzeźby. */
  detail: Float32Array;
  /** Ile wydm (0 = lotnisko, mokry brzeg i wszystko powyżej plaży). */
  dunes: Float32Array;
}

/**
 * Wydmy: grzbiety w poprzek wiatru, łagodne od nawietrznej i strome od zawietrznej, a na nich mniejsze fałdy.
 * Zwraca wysokość [m]; wiatr wieje tam, gdzie płyną chmury (`CLOUD_WIND`).
 */
function duneShape(): (x: number, z: number) => number {
  const [warp, swell] = [noiseOf(20), noiseOf(21)];
  const wind = Math.atan2(6, 11);
  const [wx, wz] = [Math.cos(wind), Math.sin(wind)];
  /** Asymetryczny grzbiet 0..1: 70 % długości to podejście, 30 % stok zawietrzny. */
  const ridge = (t: number): number => {
    const k = t - Math.floor(t);
    return k < 0.7 ? smooth(0, 0.7, k) : smooth(1, 0.7, k);
  };
  return (x, z) => {
    const [along, across] = [x * wx + z * wz, -x * wz + z * wx];
    const bend = 24 * warp(across / 90, along / 210) + 9 * warp(across / 31, along / 70);
    const big = smooth(-0.55, 0.5, swell(x / 190, z / 190));
    const small = 0.4 + 0.6 * smooth(-0.4, 0.4, swell(x / 47, z / 47));
    return (
      2.8 * big * small * ridge((along + bend) / 43) +
      0.3 * ridge((along + 0.6 * bend + 5 * warp(x / 17, z / 17)) / 9.5) +
      0.9 * big * warp(x / 26, z / 26)
    );
  };
}

/** Wysokość z drobną rzeźbą w dowolnym punkcie wyspy. */
function fineSurface({ height, rock, scree, across, along, slopeX, slopeZ, detail, dunes }: Fields): (x: number, z: number) => number {
  const rough = noiseOf(5);
  const warp = noiseOf(6);
  const dune = duneShape();
  const jitterRng = createRng(SEED + 7);
  const jitter = Float32Array.from({ length: 256 * 256 * 2 }, () => jitterRng());
  const w = (t: number): [number, number, number, number] => [
    (-t + 2 * t * t - t ** 3) / 2,
    (2 - 5 * t * t + 3 * t ** 3) / 2,
    (t + 4 * t * t - 3 * t ** 3) / 2,
    (t ** 3 - t * t) / 2,
  ];
  return (x, z) => {
    const u = clamp((x + HALF) / STEP, 1, N - 2.001);
    const v = clamp((z + HALF) / STEP, 1, N - 2.001);
    const [i, j] = [Math.min(N - 3, Math.floor(u)), Math.min(N - 3, Math.floor(v))];
    const [fu, fv] = [u - i, v - j];
    const o = j * N + i;
    const [wu, wv] = [w(fu), w(fv)];
    let h = 0;
    for (let b = 0; b < 4; b++)
      for (let a = 0; a < 4; a++) h += wv[b]! * wu[a]! * height[o + (b - 1) * N + a - 1]!;
    const mix = (f: Float32Array): number =>
      (1 - fv) * ((1 - fu) * f[o]! + fu * f[o + 1]!) + fv * ((1 - fu) * f[o + N]! + fu * f[o + N + 1]!);
    const sandy = mix(dunes);
    if (sandy > 0) h += sandy * dune(x, z);
    const amount = mix(detail);
    if (amount <= 0) return h;
    const [r, s] = [mix(rock), mix(scree)];
    const onLava = 1 - smooth(0.9, 1.05, mix(across));

    let [gx, gz] = [mix(slopeX), mix(slopeZ)];
    const slope = Math.hypot(gx, gz);
    let add = 0;
    const furrows = smooth(0.12, 0.7, slope) * (1 - onLava) * (0.35 + 0.65 * r) * (1 - 0.6 * s);
    if (furrows > 0.01)
      for (const [wave, size] of FURROWS) {
        const len = Math.hypot(gx, gz) + 1e-3;
        const [sx, sz] = [-gz / len, gx / len]; // w poprzek stoku
        const [cu, cv] = [(x + HALF) / wave, (z + HALF) / wave];
        const [iu, iv] = [Math.floor(cu), Math.floor(cv)];
        let [cos, sin, sum] = [0, 0, 1e-6];
        for (let b = -1; b <= 1; b++)
          for (let a = -1; a <= 1; a++) {
            const q = (((iv + b) & 255) * 256 + ((iu + a) & 255)) * 2;
            const px = (cu - iu - a - jitter[q]!) * wave;
            const pz = (cv - iv - b - jitter[q + 1]!) * wave;
            const k = Math.exp((-2.2 * (px * px + pz * pz)) / (wave * wave));
            const phase = ((px * sx + pz * sz) * 2 * Math.PI) / wave;
            cos += k * Math.cos(phase);
            sin -= k * Math.sin(phase);
            sum += k;
          }
        add += (size * furrows * cos) / sum;
        const k = ((size * furrows * sin) / sum) * ((2 * Math.PI) / wave);
        gx += k * sx;
        gz += k * sz;
      }
    // skała: warstwy dawnych potoków jako półki i spękana powierzchnia
    if (r > 0.02) {
      const bent = h + add + 11 * warp(x / 110, z / 110) + 3 * warp(x / 31, z / 31);
      const ledge = smooth(0.5, 0.95, slope) * r * (1 - onLava) * smooth(-0.35, 0.45, rough(x / 85, z / 85));
      for (const [layer, size] of LEDGES) {
        const t = bent / layer - Math.floor(bent / layer);
        add += ledge * size * layer * (smooth(0.55, 1, t) - t);
      }
      add += r * (1.6 * (0.5 - Math.abs(rough(x / 17, z / 17))) + 0.7 * (0.5 - Math.abs(rough(x / 7, z / 7))) + 0.22 * rough(x / 4.3, z / 4.3));
    }
    // piarg: grube okruchy; trawa: łagodne kępy
    add += s * (0.34 * rough(x / 6.1, z / 6.1) + 0.14 * rough(x / 3.7, z / 3.7));
    add += 0.35 * (1 - r) * (1 - s) * rough(x / 23, z / 23);
    // lawa: poprzeczne fałdy wygięte w dół stoku i gruzłowata skorupa
    if (onLava > 0) {
      const d = mix(across);
      const fold = mix(along) - 26 * (1 - d * d) + 9 * warp(x / 40, z / 40);
      add += onLava * (0.75 * Math.sin((fold * 2 * Math.PI) / 19) + 0.3 * Math.sin((fold * 2 * Math.PI) / 8.3));
      add += onLava * (1.0 * Math.abs(rough(x / 11, z / 11)) + 0.4 * Math.abs(rough(x / 4.2, z / 4.2)));
    }
    return h + amount * add;
  };
}
/** Rowki [odstęp, głębokość w m] i półki skalne [grubość warstwy w m, siła]. */
const FURROWS = [[46, 3.6], [23, 2.1], [11, 1.0], [5.5, 0.42]] as const;
const LEDGES = [[13, 0.16], [4.5, 0.1]] as const;

/** Ile tarczy słońca widać ponad zboczami (0..1); półcień szerszy z odległością. */
function sunSeen(height: Float32Array, i: number, j: number): number {
  const flat = Math.hypot(SUN_DIR.x, SUN_DIR.z);
  const [dx, dz, rise] = [SUN_DIR.x / flat, SUN_DIR.z / flat, SUN_DIR.y / flat];
  const y0 = height[j * N + i]! + 0.8;
  let seen = 1;
  for (let s = 6; seen > 0; s += Math.max(4, s * 0.03)) {
    const y = y0 + rise * s;
    if (y > 1200) break;
    const [u, v] = [i + (dx * s) / STEP, j + (dz * s) / STEP];
    if (u < 0 || v < 0 || u >= N - 1 || v >= N - 1) break;
    const [iu, iv] = [Math.floor(u), Math.floor(v)];
    const [fu, fv] = [u - iu, v - iv];
    const o = iv * N + iu;
    const ground =
      (1 - fv) * ((1 - fu) * height[o]! + fu * height[o + 1]!) + fv * ((1 - fu) * height[o + N]! + fu * height[o + N + 1]!);
    seen = Math.min(seen, 0.5 + (y - ground) / (0.05 * s + 1.5));
  }
  return clamp(seen, 0, 1);
}

interface Job extends Fields {
  fine: Float32Array;
  sun: Uint8Array;
  normal: Uint8Array;
  part: number;
  parts: number;
}

function runJob(job: Job): void {
  const surface = fineSurface(job);
  const { fine, sun, normal, part, parts } = job;
  for (let j = part; j < N; j += parts)
    for (let i = 0; i < N; i++) fine[j * N + i] = surface(i * STEP - HALF, j * STEP - HALF);
  for (let j = part; j < N; j += parts)
    for (let i = 0; i < N; i++) sun[j * N + i] = Math.round(255 * sunSeen(job.height, i, j));
  // wypukłości: normalna świata (x, z) z różnic wysokości, pasami po kilka wierszy
  const px = (2 * HALF) / NORMAL_PX;
  const BAND = 32;
  const rows = Array.from({ length: BAND + 2 }, () => new Float32Array(NORMAL_PX + 2));
  for (let top = part * BAND; top < NORMAL_PX; top += parts * BAND) {
    rows.forEach((row, k) => {
      const z = (top + k - 0.5) * px - HALF;
      for (let i = 0; i < row.length; i++) row[i] = surface((i - 0.5) * px - HALF, z);
    });
    for (let k = 1; k <= BAND; k++)
      for (let i = 0; i < NORMAL_PX; i++) {
        const gx = (rows[k]![i + 2]! - rows[k]![i]!) / (2 * px);
        const gz = (rows[k + 1]![i + 1]! - rows[k - 1]![i + 1]!) / (2 * px);
        const len = Math.hypot(gx, 1, gz);
        const o = ((top + k - 1) * NORMAL_PX + i) * 2;
        normal[o] = Math.round(127.5 - (127.5 * gx) / len);
        normal[o + 1] = Math.round(127.5 - (127.5 * gz) / len);
      }
  }
}

// --- różnica wysokości i strefy zerowe ----------------------------------------------------------------------------

interface GlbJson {
  nodes: { name: string; mesh?: number; translation?: number[]; rotation?: number[] }[];
  meshes: { primitives: { attributes: Record<string, number> }[] }[];
  accessors: { min?: number[]; max?: number[] }[];
}

/** Punkty gęsto pokrywające wszystko, co stoi na wyspie: obiekty i ich ścieżki, stanowisko menu, lądowisko, AA. */
function groundedPoints(terrain: Terrain): [number, number][] {
  const points: [number, number][] = [];
  const dir = resolve(import.meta.dirname, '../assets/models/ground');
  const fill = (lo: [number, number], hi: [number, number], place: (a: number, b: number) => [number, number]): void => {
    const steps = [0, 1].map((k) => Math.max(1, Math.ceil((hi[k]! - lo[k]!) / 8)));
    for (let a = 0; a <= steps[0]!; a++)
      for (let b = 0; b <= steps[1]!; b++)
        points.push(place(lo[0] + ((hi[0] - lo[0]) * a) / steps[0]!, lo[1] + ((hi[1] - lo[1]) * b) / steps[1]!));
  };
  for (const file of ['ground-v2.glb', 'apron-v1.glb']) {
    const bytes = readFileSync(join(dir, file));
    const glb = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8')) as GlbJson;
    for (const node of glb.nodes) {
      // skały na brzegu leżą poniżej 15 m, gdzie rzeźby i tak nie ma, a ich obrys sięgałby na zbocze
      if (node.mesh === undefined || node.name.startsWith('coast_')) continue;
      const box = glb.accessors[glb.meshes[node.mesh]!.primitives[0]!.attributes['POSITION']!]!;
      const [x = 0, , z = 0] = node.translation ?? [];
      const [, qy = 0, , qw = 1] = node.rotation ?? []; // miejsca są obrócone tylko wokół pionu
      const [c, s] = [1 - 2 * qy * qy, 2 * qy * qw];
      fill([box.min![0]! - 2, box.min![2]! - 2], [box.max![0]! + 2, box.max![2]! + 2], (a, b) => [
        x + a * c + b * s,
        z - a * s + b * c,
      ]);
    }
  }
  fill([-900, -60], [1200, 60], (along, across) => {
    const p = airfieldToWorld(along, across);
    return [p.x, p.z];
  });
  for (const p of emplacementBasePositions(terrain)) fill([-10, -10], [10, 10], (a, b) => [p.x + a, p.z + b]);
  return points;
}

/** Skały z `tools/blender/ground.py`, bez falochronu w porcie: pod nimi brzeg jest z litego bazaltu. */
function coastRocks(): { x: number; z: number; r: number }[] {
  const file = resolve(import.meta.dirname, '../assets/models/ground/ground.json');
  const { placed } = JSON.parse(readFileSync(file, 'utf8')) as { placed: { kind: string; x: number; z: number; r: number }[] };
  return placed.filter((p) => p.kind === 'rock' && Math.hypot(p.x - 660, p.z - 2310) > 150);
}

/** Lity bazalt na brzegu (0..1): płaty wokół skał, najszersze przy największych. */
function shoreRock(): Float32Array {
  const near = new Float32Array(N * N);
  for (const { x, z, r } of coastRocks()) {
    const reach = 9 + 4.5 * r;
    const [ci, cj, k] = [(x + HALF) / STEP, (z + HALF) / STEP, (2 * reach) / STEP];
    for (let j = Math.ceil(cj - k); j <= cj + k; j++)
      for (let i = Math.ceil(ci - k); i <= ci + k; i++) {
        const p = j * N + i;
        near[p] = Math.max(near[p]!, Math.exp(-((((i - ci) ** 2 + (j - cj) ** 2) * STEP * STEP) / reach ** 2)));
      }
  }
  const torn = noiseOf(22);
  return near.map((v, p) => {
    if (v < 0.02) return 0;
    const [x, z] = [(p % N) * STEP, Math.floor(p / N) * STEP];
    return smooth(0.42, 0.72, v + 0.3 * torn(x / 30, z / 30) + 0.16 * torn(x / 11, z / 11));
  });
}

/** Oczka siatki 48 m, na których rysowany grunt ma zostać taki jak dotąd (1 = tak); indeks jak w `Terrain`. */
function flatCells(terrain: Terrain, points: [number, number][]): { all: Uint8Array; objects: Uint8Array } {
  const n = terrain.gridN;
  const objects = new Uint8Array(n * n);
  for (const [x, z] of points) {
    const [u, v] = [x, z].map((c) => (c - terrain.nodeCoordM(0)) / terrain.gridSpacingM) as [number, number];
    objects[Math.floor(v) * n + Math.floor(u)] = 1;
  }
  const all = Uint8Array.from(objects);
  for (let iz = 0; iz < n - 1; iz++)
    for (let ix = 0; ix < n - 1; ix++) {
      const low = Math.min(...[0, 1].flatMap((a) => [0, 1].map((b) => terrain.nodeHeightM(ix + a, iz + b))));
      if (low < RELIEF_FLAT_BELOW_M) all[iz * n + ix] = 1;
    }
  return { all, objects };
}

/** Odległość [m] węzłów siatki o boku `n` i kroku `step` od zaznaczonych oczek 48 m (0 także na ich brzegach). */
function distanceFromCells(terrain: Terrain, cells: Uint8Array, n: number, step: number): Float32Array {
  const marked = new Uint8Array(n * n);
  const [k, first] = [terrain.gridSpacingM / step, (terrain.nodeCoordM(terrain.gridN - 1) - HALF) / terrain.gridSpacingM];
  const count = (n - 1) / k;
  for (let cz = 0; cz < count; cz++)
    for (let cx = 0; cx < count; cx++)
      if (cells[(cz + first) * terrain.gridN + cx + first])
        for (let b = 0; b <= k; b++) for (let a = 0; a <= k; a++) marked[(cz * k + b) * n + cx * k + a] = 1;
  return distanceTo(marked, n).map((d) => d * step);
}

/** Bajty różnicy wysokości względem rysowanych trójkątów 48 m. */
function heightOffsets(terrain: Terrain, height: Float32Array, away: Float32Array): Uint8Array {
  const soft = blur(height, N, 1);
  const out = new Uint8Array(RELIEF_NODES * RELIEF_NODES).fill(64);
  const k = RELIEF_STEP_M / STEP;
  for (let j = 0; j < RELIEF_NODES; j++)
    for (let i = 0; i < RELIEF_NODES; i++) {
      const o = j * RELIEF_NODES + i;
      if (away[o] === 0) continue;
      const [x, z] = [i * RELIEF_STEP_M - HALF, j * RELIEF_STEP_M - HALF];
      const drawn = drawnTerrainHeightM(terrain, x, z);
      const solid = terrain.heightAt(x, z); // kolizja; od trójkątów odchodzi nawet o 2,4 m
      const middle = (RELIEF_MIN_M + RELIEF_MAX_M) / 2;
      const wanted = middle + 4 * Math.tanh((soft[j * k * N + i * k]! - drawn) / 9);
      const offset = clamp(
        wanted * smooth(0, 110, away[o]!),
        Math.max(RELIEF_MIN_M, solid - drawn + RELIEF_MIN_M),
        Math.min(RELIEF_MAX_M, solid - drawn + RELIEF_MAX_M),
      );
      out[o] = 64 + clamp(offset > 0 ? Math.floor(offset * 32) : Math.ceil(offset * 32), -64, 191);
    }
  return out;
}

// --- całość -------------------------------------------------------------------------------------------------------

/** Skrót masek dla rozmieszczenia lasu (`GroundCover` w forest-layout.ts): średnie z pola 12 × 12 m wokół węzła rzeźby. */
function saveCover(masks: Uint8Array): void {
  const k = RELIEF_STEP_M / STEP;
  const cover = Uint8Array.from({ length: RELIEF_NODES ** 2 }, (_, p) => {
    const [ix, iz] = [(p % RELIEF_NODES) * k, Math.floor(p / RELIEF_NODES) * k];
    let [bare, scree, n] = [0, 0, 0];
    for (let j = Math.max(0, iz - 1); j <= Math.min(N - 1, iz + 1); j++)
      for (let i = Math.max(0, ix - 1); i <= Math.min(N - 1, ix + 1); i++, n++) {
        const at = (j * N + i) * 4;
        bare += Math.max(masks[at]!, masks[at + 2]!);
        scree += masks[at + 1]!;
      }
    return (Math.round((15 * bare) / n / 255) << 4) | Math.round((15 * scree) / n / 255);
  });
  writeFileSync(resolve(import.meta.dirname, '../assets/textures/terrain/island-cover-v1.bin'), deflateSync(cover, { level: 9 }));
}

async function main(out: string | undefined): Promise<void> {
  if (out) mkdirSync(out, { recursive: true });
  const t0 = performance.now();
  const say = (what: string): void => console.log(`INFO ${((performance.now() - t0) / 1000).toFixed(1)} s: ${what}`);
  const terrain = createTerrain();
  const flat = flatCells(terrain, groundedPoints(terrain));
  const base = smoothBase(terrain, terrain.gridSpacingM / STEP);
  const n8 = (N + 1) / 2;
  const base8 = Float32Array.from({ length: n8 * n8 }, (_, p) => base[Math.floor(p / n8) * 2 * N + (p % n8) * 2]!);

  // erozja na 8 m, potem dokończenie na 4 m; bez obniżenia całej góry (odjęte szerokie rozmycie)
  const [n1, n2, n3] = [noiseOf(8), noiseOf(9), noiseOf(10)];
  const softRock = (n: number, step: number, hard: Float32Array): Float32Array =>
    Float32Array.from({ length: n * n }, (_, p) => {
      const [x, z] = [(p % n) * step, Math.floor(p / n) * step];
      return (1 + 0.55 * n1(x / 520, z / 520)) * (1 - 0.85 * hard[p]!);
    });
  const rib8 = ribs(n8, 2 * STEP, base8);
  const h8 = base8.map((h, p) => {
    const [x, z] = [(p % n8) * 8, Math.floor(p / n8) * 8];
    const bumps = 10 * n2(x / 230, z / 230) + 5 * n3(x / 95, z / 95) + 2.5 * n2(x / 40, z / 40) + 1.5 * n3(x / 18, z / 18);
    return h + clamp(h / 80, 0, 1) * (bumps + 5 * rib8[p]!);
  });
  erode(h8, n8, 2 * STEP, softRock(n8, 2 * STEP, rib8), 34, 0.013);
  const rib4 = ribs(N, STEP, base);
  const height = shared(N * N);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const [a, b, p] = [i >> 1, j >> 1, j * N + i];
      const [a1, b1] = [a + (i & 1), b + (j & 1)];
      const cut = (q: number): number => h8[q]! - base8[q]!;
      height[p] =
        base[p]! +
        (cut(b * n8 + a) + cut(b * n8 + a1) + cut(b1 * n8 + a) + cut(b1 * n8 + a1)) / 4 +
        clamp(base[p]! / 80, 0, 1) * (1.2 * n1(i / 9, j / 9) + 0.8 * n2(i / 4, j / 4));
    }
  const flow = erode(height, N, STEP, softRock(N, STEP, rib4), 9, 0.007);
  say('erozja');

  const [awayAll, awayObjects] = [flat.all, flat.objects].map((c) => distanceFromCells(terrain, c, N, STEP)) as [
    Float32Array,
    Float32Array,
  ];
  // spływ liczy się w ośmiu kierunkach siatki; pofalowanie rzeźby zaciera proste krawędzie, które po tym zostają
  const [w1, w2] = [noiseOf(13), noiseOf(14)];
  const bent = (field: (p: number) => number): Float32Array =>
    Float32Array.from({ length: N * N }, (_, p) => {
      const [i, j] = [p % N, Math.floor(p / N)];
      if (base[p]! <= 0) return field(p);
      const wave = (w: typeof w1): number => 2.4 * w(i / 24, j / 24) + 1.1 * w(i / 8, j / 8);
      const [u, v] = [clamp(i + wave(w1), 0, N - 1.01), clamp(j + wave(w2), 0, N - 1.01)];
      const [a, b] = [Math.floor(u), Math.floor(v)];
      const [fu, fv] = [u - a, v - b];
      const q = b * N + a;
      return (1 - fv) * ((1 - fu) * field(q) + fu * field(q + 1)) + fv * ((1 - fu) * field(q + N) + fu * field(q + N + 1));
    });
  const rugged = bent((p) => height[p]! - base[p]!);
  const carved = rugged.map((h, p) => {
    if (base[p]! <= 0) return h;
    const cross = rugged[p - 1]! + rugged[p + 1]! + rugged[p - N]! + rugged[p + N]!;
    const corners = rugged[p - N - 1]! + rugged[p - N + 1]! + rugged[p + N - 1]! + rugged[p + N + 1]!;
    return h / 4 + cross / 8 + corners / 16;
  });
  const basin = bent((p) => Math.log(flow.area[p]!));
  const wide = blur(carved, N, 55);
  const cinderNoise = noiseOf(11);
  const cinder = new Float32Array(N * N);
  const quiet = shared(N * N); // ile rzeźby zostaje
  for (let p = 0; p < N * N; p++) {
    const [x, z] = [(p % N) * STEP, Math.floor(p / N) * STEP];
    const ragged = 90 * cinderNoise(x / 330, z / 330) + 45 * cinderNoise(x / 90, z / 90) + 18 * cinderNoise(x / 25, z / 25);
    cinder[p] = smooth(590, 700, base[p]! + ragged);
    quiet[p] = smooth(6, 45, base[p]!) * smooth(0, 70, awayObjects[p]!);
    const cut = (carved[p]! - wide[p]!) * (1 - 0.3 * cinder[p]!);
    height[p] = base[p]! + quiet[p]! * (34 * Math.tanh(cut / 34) + 6 * rib4[p]!);
  }

  const { across, along } = lava(height, base);
  const bed = blur(height, N, 6);
  for (let p = 0; p < N * N; p++) {
    const d = across[p]!;
    if (d > 1.15) continue;
    const cover = smooth(1.15, 0.85, d);
    const crust = 5.5 * Math.sqrt(Math.max(0, 1 - d ** 4)) + 2.2 * Math.exp(-(((d - 0.8) / 0.14) ** 2)); // z wałami na brzegach
    height[p]! += quiet[p]! * cover * (0.75 * (bed[p]! - height[p]!) + crust);
  }
  say('lawa');

  // maski materiałów; okruchy idą po spływie policzonym na gotowej rzeźbie
  const slide = route(Float32Array.from(height), N, STEP);
  const rock = shared(N * N);
  const scree = shared(N * N);
  const volcanic = new Float32Array(N * N);
  const wet = new Float32Array(N * N);
  const soft = blur(height, N, 1);
  const broad = blur(height, N, 9);
  const patches = noiseOf(12);
  const debris = new Float32Array(N * N);
  const slopeAt = (p: number): number =>
    Math.hypot(soft[p + 1]! - soft[p - 1]!, soft[p + N]! - soft[p - N]!) / (2 * STEP);
  for (let k = slide.count - 1; k >= 0; k--) {
    const p = slide.order[k]!;
    const [x, z] = [(p % N) * STEP, Math.floor(p / N) * STEP];
    const slope = slopeAt(p) + 0.07 * patches(x / 34, z / 34) + 0.05 * patches(x / 120, z / 120);
    const crest = smooth(1.5, 6, height[p]! - broad[p]!) * smooth(0.3, 0.6, slope);
    const high = smooth(250, 800, base[p]!);
    // stare potoki zarastają od dołu
    const bare = smooth(-0.5, 0.15, patches(x / 75, z / 75) + smooth(120, 480, base[p]!));
    const onLava = smooth(1.05, 0.9, across[p]!) * bare;
    across[p] = Math.max(across[p]!, 1.1 - 0.4 * bare); // pod trawą fałdy lawy się zacierają
    const cliff = Math.max(smooth(0.78 - 0.16 * high, 0.98 - 0.16 * high, slope), 0.9 * crest * (0.35 + 0.65 * high), smooth(0.3, 0.7, rib4[p]!));
    // okruchy lecą spod ścian w dół i zatrzymują się tam, gdzie stok łagodnieje
    debris[p]! += cliff;
    debris[slide.receiver[p]!]! += debris[p]! * 0.93;
    const pile = smooth(2, 7, debris[p]!) * smooth(0.3, 0.45, slope) * smooth(90, 220, base[p]!);
    rock[p] = quiet[p]! * Math.max(cliff * (1 - 0.65 * cinder[p]!), onLava);
    scree[p] = quiet[p]! * clamp(Math.max(pile, 0.96 * smooth(430, 640, base[p]! + 70 * patches(x / 160, z / 160))) * (1 - rock[p]!), 0, 1);
    const vent = VENTS.length > 0 && across[p]! < 1.7 ? smooth(150, 40, along[p]!) * smooth(1.7, 1.2, across[p]!) : 0;
    const streaks = 0.35 + 0.65 * smooth(-0.55, 0.35, patches(x / 95, z / 95) + 0.5 * patches(x / 28, z / 28));
    volcanic[p] = quiet[p]! * Math.max(cinder[p]! * streaks, onLava, vent);
    wet[p] = quiet[p]! * smooth(8.2, 11.2, basin[p]!) * (1 - onLava) * smooth(0, -2.5, height[p]! - broad[p]!);
  }
  const [slopeX, slopeZ] = [shared(N * N), shared(N * N)];
  const calm = blur(height, N, 2);
  for (let j = 1; j < N - 1; j++)
    for (let p = j * N + 1; p < j * N + N - 1; p++) {
      slopeX[p] = (calm[p + 1]! - calm[p - 1]!) / (2 * STEP);
      slopeZ[p] = (calm[p + N]! - calm[p - N]!) / (2 * STEP);
    }
  // plaża: w tych samych maskach skała na brzegu, wilgoć w zagłębieniach wydm i, zamiast piargu, rośliny (`SHORE_PLANTS_BELOW_M`)
  const shelf = shoreRock();
  const detail = shared(N * N);
  const dunes = shared(N * N);
  const dune = duneShape();
  const [patch, spot] = [noiseOf(23), noiseOf(24)];
  for (let p = 0; p < N * N; p++) {
    const h = base[p]!;
    detail[p] = Math.max(quiet[p]!, shelf[p]!);
    if (h < -12 || h > 60) continue;
    rock[p] = Math.max(rock[p]!, shelf[p]! * smooth(26, 12, h));
    const free = smooth(0, 60, awayObjects[p]!);
    dunes[p] = free * smooth(3, 6.5, h) * smooth(26, 13, h) * (1 - shelf[p]!);
    const [x, z] = [(p % N) * STEP - HALF, Math.floor(p / N) * STEP - HALF];
    const low = dunes[p]! * smooth(1.5, 0.3, dune(x, z));
    wet[p] = Math.max(wet[p]!, 0.5 * low);
    // rośliny: łąka wchodzi na piasek językami, dalej od niej zostają kępy w osłoniętych miejscach
    const inland = smooth(7, 13.5, h + 2.2 * patch(x / 130, z / 130));
    const oases = smooth(0.25, 0.75, patch(x / 210 + 9, z / 210)) * smooth(4.5, 8, h);
    const plants = free * Math.max(0.75 * inland, 0.62 * oases) * (0.72 + 0.4 * spot(x / 34, z / 34)) * (1 - 0.8 * shelf[p]!);
    scree[p] = h < SHORE_PLANTS_BELOW_M ? Math.max(0, Math.min(1, plants)) * smooth(SHORE_PLANTS_BELOW_M, 30, h) : scree[p]!;
  }
  const masks = new Uint8Array(N * N * 4);
  const softMasks = [rock, scree, volcanic, wet].map((m) => blur(m, N, 1));
  for (let p = 0; p < N * N; p++) for (let c = 0; c < 4; c++) masks[p * 4 + c] = Math.round(255 * softMasks[c]![p]!);
  say('maski');
  saveCover(masks);
  if (!out) return;

  const u8 = (length: number): Uint8Array => new Uint8Array(new SharedArrayBuffer(length));
  const job = {
    height,
    rock,
    scree,
    across,
    along,
    slopeX,
    slopeZ,
    detail,
    dunes,
    fine: shared(N * N),
    sun: u8(N * N),
    normal: u8(NORMAL_PX * NORMAL_PX * 2),
  };
  const parts = Math.max(1, cpus().length);
  await Promise.all(
    Array.from(
      { length: parts },
      (_, part) =>
        new Promise<void>((done, fail) => {
          const worker = new Worker(new URL(import.meta.url), { workerData: { ...job, part, parts } satisfies Job });
          worker.once('message', done);
          worker.once('error', fail);
        }),
    ),
  );
  say('drobna rzeźba i cienie');

  const nodes = Float32Array.from({ length: RELIEF_NODES * RELIEF_NODES }, (_, p) => {
    const k = RELIEF_STEP_M / STEP;
    return awayAll[Math.floor(p / RELIEF_NODES) * k * N + (p % RELIEF_NODES) * k]!;
  });
  const offsets = heightOffsets(terrain, height, nodes);
  const drawn = Float32Array.from(offsets, (_, p) =>
    drawnTerrainHeightM(terrain, (p % RELIEF_NODES) * RELIEF_STEP_M - HALF, Math.floor(p / RELIEF_NODES) * RELIEF_STEP_M - HALF),
  );
  const save = (name: string, data: Float32Array | Uint8Array): void =>
    writeFileSync(join(out, name), new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  save('fine.f32', job.fine);
  save('drawn.f32', drawn);
  save('offsets.u8', offsets);
  save('normal.u8', job.normal);
  save('masks.u8', masks);
  save('sun.u8', job.sun);
  writeFileSync(
    join(out, 'relief.json'),
    JSON.stringify({ n: N, stepM: STEP, halfM: HALF, nodes: RELIEF_NODES, normalPx: NORMAL_PX, sunDir: SUN_DIR.toArray(), key: islandLightKey(terrain) }),
  );
  say('zapisane');
}

if (isMainThread) {
  await main(process.argv[2]);
} else {
  runJob(workerData as Job);
  parentPort!.postMessage('gotowe');
}
