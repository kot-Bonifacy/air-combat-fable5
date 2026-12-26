import { createRng } from '@air-combat/shared';

// Dźwięki lądowania (docs/lotnisko.md, N3), liczone raz przy starcie zamiast wczytywanych próbek. Czyste funkcje: zwracają
// próbki -1..1, a bufory robi z nich `AudioManager`.

const TAU = Math.PI * 2;
const PEAK = 0.9;

type Synth = (rate: number) => Float32Array<ArrayBuffer>;

function normalize(x: Float32Array<ArrayBuffer>): Float32Array<ArrayBuffer> {
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < x.length; i++) x[i] = (x[i]! / peak) * PEAK;
  return x;
}

/** Szum po filtrze pasmowym; `lowHz` 0 = sam dolnoprzepustowy. Dwa stopnie, czyli 12 dB na oktawę. */
function bandNoise(n: number, rate: number, lowHz: number, highHz: number, seed: number): Float32Array<ArrayBuffer> {
  const rng = createRng(seed);
  const out = new Float32Array(n);
  const [a, b] = [1 - Math.exp((-TAU * highHz) / rate), 1 - Math.exp((-TAU * lowHz) / rate)];
  let [l1, l2, h1, h2] = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    l1 += (rng() * 2 - 1 - l1) * a;
    l2 += (l1 - l2) * a;
    h1 += (l2 - h1) * b;
    h2 += (l2 - h1 - h2) * b;
    out[i] = l2 - h1 - h2;
  }
  return out;
}

/** Zamienia nagranie w pętlę bez szwu: ogon dłuższy o `fade` próbek przenika w początek. */
function seamless(x: Float32Array<ArrayBuffer>, length: number): Float32Array<ArrayBuffer> {
  const fade = x.length - length;
  const out = x.slice(0, length);
  for (let i = 0; i < fade; i++) {
    const k = ((i / fade) * Math.PI) / 2;
    out[i] = x[i]! * Math.sin(k) + x[length + i]! * Math.cos(k);
  }
  return out;
}

/** Przyziemienie: głuche uderzenie amortyzatorów, krótki pisk opon i chrzęst piasku. */
export const touchdownSamples: Synth = (rate) => {
  const n = Math.round(0.75 * rate);
  const low = bandNoise(n, rate, 0, 160, 1);
  const chirp = bandNoise(n, rate, 700, 1500, 2);
  const sand = bandNoise(n, rate, 1200, 5000, 3);
  const x = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    phase += (TAU * (42 + 40 * Math.exp(-t / 0.05))) / rate;
    const attack = 1 - Math.exp(-t / 0.002);
    x[i] =
      attack *
      (0.75 * Math.sin(phase) * Math.exp(-t / 0.11) +
        3.2 * low[i]! * Math.exp(-t / 0.13) +
        1.1 * chirp[i]! * Math.exp(-t / 0.045) +
        0.45 * sand[i]! * Math.exp(-t / 0.2) * (1 - t / 0.75));
  }
  return normalize(x);
};

/** Zatrzaśnięcie zamka podwozia: kilka gasnących tonów metalu i suchy stuk. */
export const gearLockSamples: Synth = (rate) => {
  const n = Math.round(0.4 * rate);
  const click = bandNoise(n, rate, 500, 3500, 4);
  const modes = [
    [118, 0.07, 1],
    [287, 0.05, 0.6],
    [641, 0.035, 0.32],
    [1130, 0.022, 0.16],
  ] as const;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let v = 1.4 * click[i]! * Math.exp(-t / 0.012);
    for (const [hz, decay, gain] of modes) v += gain * Math.sin(TAU * hz * t) * Math.exp(-t / decay);
    x[i] = v * (1 - Math.exp(-t / 0.001)) * (1 - t / 0.4);
  }
  return normalize(x);
};

const LOOP_S = 2;

/** Siłowniki podwozia: buczenie pompy i syk oleju; wszystkie tony mają w pętli całkowitą liczbę okresów. */
export const gearMotorSamples: Synth = (rate) => {
  const length = LOOP_S * rate;
  const hiss = seamless(bandNoise(length + Math.round(0.2 * rate), rate, 500, 2200, 5), length);
  const x = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const t = i / rate;
    const throb = 1 + 0.18 * Math.sin(TAU * 11 * t);
    let v = 0.5 * hiss[i]!;
    for (let k = 1; k <= 7; k++) v += (0.24 / k) * Math.sin(TAU * 87 * k * t + k * k);
    x[i] = v * throb;
  }
  return normalize(x);
};

/** Toczenie po ubitym piasku: niski pomruk z nierównym łomotem i cichy szelest. */
export const rollingSamples: Synth = (rate) => {
  const length = LOOP_S * rate;
  const n = length + Math.round(0.25 * rate);
  const rumble = bandNoise(n, rate, 25, 140, 6);
  const grit = bandNoise(n, rate, 500, 2600, 7);
  const sway = bandNoise(n, rate, 0, 7, 8);
  let swayPeak = 0;
  for (const v of sway) swayPeak = Math.max(swayPeak, Math.abs(v));
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = (rumble[i]! * 5 + grit[i]! * 0.35) * (1 + (0.55 * sway[i]!) / swayPeak);
  return normalize(seamless(x, length));
};
