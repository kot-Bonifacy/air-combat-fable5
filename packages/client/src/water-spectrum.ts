import { createRng, GRAVITY_MS2 } from '@air-combat/shared';

// Morze jako suma fal o energii z pomiarów oceanograficznych (Horvath 2015, „Empirical Directional Wave Spectra for
// Computer Graphics”): fala wiatrowa JONSWAP i długa martwa fala. Czysta logika; falowanie liczy z tego karta (water-sim.ts).

/** Kierunek, W KTÓRYM wieje wiatr i biegną fale, w płaszczyźnie xz [rad]; ten sam co ruch podmuchów w water.ts. */
export const WIND_ANGLE = Math.atan2(0.6, 0.8);
/** Wiatr [m/s] i droga, na której rozpędza fale [m]: umiarkowany, najdłuższe fale wiatrowe ok. 45 m, pojedyncze grzywacze. */
export const WIND_MS = 7.8;
const FETCH_M = 85_000;
/** Martwa fala z dalekiego sztormu: długość [m], wysokość znacząca [m] i odchylenie od wiatru [rad]. */
const SWELL = { lengthM: 128, heightM: 0.95, turn: -0.42 };

/**
 * Trzy skale fal, każda na własnym kaflu bez szwów. `longestM`/`shortestM` = długości fal; zakresy się stykają, więc żadna
 * fala nie jest liczona dwa razy. Boki kafli podane dla siatki 256; mniejsza siatka ma mniejszy kafel, a te same fale.
 */
export const CASCADES = [
  { tileM: 1370, longestM: 480, shortestM: 21 },
  { tileM: 151, longestM: 21, shortestM: 2.3 },
  { tileM: 17.3, longestM: 2.3, shortestM: 0.27 },
] as const;
export const FULL_GRID = 256;

export const cascadeTileM = (cascade: number, n: number): number => (CASCADES[cascade]!.tileM * n) / FULL_GRID;

/** Częstość powtarzania się całego morza [rad/s]: czas w shaderze może zawijać się bez skoku i nie traci dokładności. */
export const LOOP_S = 1200;
const LOOP_OMEGA = (2 * Math.PI) / LOOP_S;
/** Powyżej tej liczby falowej [rad/m] rządzi napięcie powierzchniowe. */
export const CAPILLARY_K = 370;

/** Częstość fali na głębokiej wodzie, zaokrąglona do wielokrotności `LOOP_OMEGA`. */
export function waveOmega(k: number): number {
  const omega = Math.sqrt(GRAVITY_MS2 * k * (1 + (k / CAPILLARY_K) ** 2));
  return Math.round(omega / LOOP_OMEGA) * LOOP_OMEGA;
}

const PEAK_OMEGA = 22 * Math.cbrt(GRAVITY_MS2 ** 2 / (WIND_MS * FETCH_M));
const ALPHA = 0.076 * (WIND_MS ** 2 / (FETCH_M * GRAVITY_MS2)) ** 0.22;

/** Energia fal wiatrowych na jednostkę częstości [m²·s] (JONSWAP). */
function windEnergy(omega: number): number {
  const width = omega <= PEAK_OMEGA ? 0.07 : 0.09;
  const peak = Math.exp(-((omega - PEAK_OMEGA) ** 2) / (2 * (width * PEAK_OMEGA) ** 2));
  return ((ALPHA * GRAVITY_MS2 ** 2) / omega ** 5) * Math.exp(-1.25 * (PEAK_OMEGA / omega) ** 4) * 3.3 ** peak;
}

/** Skupienie fal wokół kierunku wiatru (Hasselmann): najdłuższe biegną prawie równolegle, krótkie w każdą stronę. */
function windFocus(omega: number): number {
  const ratio = omega / PEAK_OMEGA;
  if (ratio <= 1) return 6.97 * ratio ** 4.06;
  return 9.77 * ratio ** (-2.33 - 1.45 * ((WIND_MS * PEAK_OMEGA) / GRAVITY_MS2 - 1.17));
}

/** ∫cos²ˢ(θ/2)dθ po pełnym kole = 2√π·Γ(s+½)/Γ(s+1), tu z tablicy całkowanej liczbowo. */
const SPREAD_AREA = Array.from({ length: 400 }, (_, i) => {
  const [s, steps] = [i / 4, 720];
  let sum = 0;
  for (let j = 0; j < steps; j++) sum += Math.abs(Math.cos((j * Math.PI) / steps)) ** (2 * s);
  return (sum * 2 * Math.PI) / steps;
});
function spread(angle: number, s: number): number {
  const at = Math.min(s * 4, SPREAD_AREA.length - 1.001);
  const i = Math.floor(at);
  const area = SPREAD_AREA[i]! + (SPREAD_AREA[i + 1]! - SPREAD_AREA[i]!) * (at - i);
  return Math.abs(Math.cos(angle / 2)) ** (2 * s) / area;
}

const SWELL_K = (2 * Math.PI) / SWELL.lengthM;
/** Względna szerokość pasma martwej fali: grupy po kilka grzbietów zamiast równej blachy. */
const SWELL_BAND = 0.16;
const SWELL_FOCUS = 55;

/** Gęstość energii fal o wektorze falowym (kx, kz) [m⁴]. */
export function waveEnergy(kx: number, kz: number): number {
  const k = Math.hypot(kx, kz);
  const omega = Math.sqrt(GRAVITY_MS2 * k * (1 + (k / CAPILLARY_K) ** 2));
  const perK = GRAVITY_MS2 / (2 * omega); // dω/dk
  const angle = Math.atan2(kz, kx) - WIND_ANGLE;
  const wind = (windEnergy(omega) * perK * spread(angle, windFocus(omega))) / k;
  const band = SWELL_BAND * SWELL_K;
  const bell = Math.exp(-((k - SWELL_K) ** 2) / (2 * band ** 2)) / (Math.sqrt(2 * Math.PI) * band);
  const swell = ((SWELL.heightM / 4) ** 2 * bell * spread(angle - SWELL.turn, SWELL_FOCUS)) / k;
  return wind + swell;
}

export interface SeaSpectrum {
  /** Piksele RGBA siatki n×n: amplituda fali k i sprzężona amplituda fali −k; indeks = częstość z zawinięciem. */
  pixels: Float32Array;
  tileM: number;
  /** Wariancja wysokości [m²] i suma wariancji nachyleń w obu osiach. */
  heightVariance: number;
  slopeVariance: number;
}

/** Losowe amplitudy jednej skali fal, gotowe do odwrotnej FFT bez dzielenia przez n². */
export function paintSpectrum(cascade: number, n: number, seed = 11): SeaSpectrum {
  const { longestM, shortestM } = CASCADES[cascade]!;
  const tileM = cascadeTileM(cascade, n);
  const step = (2 * Math.PI) / tileM;
  const [from, to] = [(2 * Math.PI) / longestM, (2 * Math.PI) / shortestM];
  const rng = createRng(seed + cascade * 7919);
  const amplitude = new Float32Array(n * n * 2);
  let [heightVariance, slopeVariance] = [0, 0];
  const signed = (i: number): number => (i < n / 2 ? i : i - n) * step;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const [kx, kz] = [signed(i), signed(j)];
      const k = Math.hypot(kx, kz);
      const radius = Math.sqrt(-2 * Math.log(1 - rng()));
      const phase = 2 * Math.PI * rng();
      if (k < from || k >= to) continue;
      const energy = waveEnergy(kx, kz) * step * step;
      heightVariance += energy;
      slopeVariance += energy * k * k;
      // połowa energii: rzeczywista fala to suma składowej k i sprzężonej −k
      const a = Math.sqrt(energy) / 2;
      amplitude[(j * n + i) * 2] = a * radius * Math.cos(phase);
      amplitude[(j * n + i) * 2 + 1] = a * radius * Math.sin(phase);
    }
  const pixels = new Float32Array(n * n * 4);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const at = (j * n + i) * 2;
      const mirror = (((n - j) % n) * n + ((n - i) % n)) * 2;
      pixels.set([amplitude[at]!, amplitude[at + 1]!, amplitude[mirror]!, -amplitude[mirror + 1]!], at * 2);
    }
  return { pixels, tileM, heightVariance, slopeVariance };
}
