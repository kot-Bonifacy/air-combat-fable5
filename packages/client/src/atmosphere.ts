import { Color, DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat, Vector3 } from 'three';
import { SUN_DIR } from './island-light';

// Fizyczny model powietrza (docs/grafika-v3-rtx.md, etap W2): rozpraszanie na cząsteczkach (Rayleigh) i na zamgleniu (Mie)
// oraz pochłanianie w ozonie, według S. Hillaire, „A Scalable and Production Ready Sky and Atmosphere Rendering Technique”
// (2020). Słońce stoi w miejscu, więc całe niebo mieści się w jednej małej teksturze liczonej raz na procesorze; dzięki temu
// przeżywa utratę kontekstu WebGL. Z tego samego modelu biorą się barwy słońca i nieba dla terenu, lasu, chmur i wody.

type Rgb = [number, number, number];

const GROUND_KM = 6360;
const TOP_KM = 6460;
/** Współczynniki na poziomie morza [1/km], składowe R, G, B. */
const RAYLEIGH: Rgb = [0.005802, 0.013558, 0.0331];
const RAYLEIGH_HEIGHT_KM = 8;
/** Zamglenie nadmorskie: trzy razy gęstsze niż w czystym powietrzu ze źródła. */
const MIE_SCATTER = 0.012;
const MIE_EXTINCTION = 0.0133;
const MIE_HEIGHT_KM = 1.2;
const MIE_G = 0.78;
const OZONE: Rgb = [0.00065, 0.001881, 0.000085];
/** Udział światła odbitego od morza i wyspy. */
const GROUND_ALBEDO = 0.1;
/** Wysokość patrzącego: typowy pułap walki. Między 0 a 3 km niebo różni się mało. */
const VIEWER_KM = 0.8;

const VIEW_STEPS = 32;
const SUN_STEPS = 16;
const LAYERS = 32;
/**
 * Niebo jaśniejsze niż w modelu: przy ekspozycji, w której biała kartka w słońcu jest prawie biała, prawdziwe byłoby granatowe.
 * Fotograf też rozjaśnia niebo, a na jasnym tle lepiej widać samolot.
 */
const SKY_GAIN = 3.3;
/** Rozmiar tekstury nieba: kąt od słońca w poziomie i wysokość nad horyzontem. */
export const SKY_MAP_SIZE = [96, 64] as const;

const LUMA: Rgb = [0.2126, 0.7152, 0.0722];
export const luminance = (c: Readonly<Rgb>): number => c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];
const rgb = (f: (channel: 0 | 1 | 2) => number): Rgb => [f(0), f(1), f(2)];

interface Air {
  scatterR: Rgb;
  scatterM: number;
  extinction: Rgb;
}
function airAt(heightKm: number): Air {
  const r = Math.exp(-heightKm / RAYLEIGH_HEIGHT_KM);
  const m = Math.exp(-heightKm / MIE_HEIGHT_KM);
  const o = Math.max(0, 1 - Math.abs(heightKm - 25) / 15);
  return {
    scatterR: rgb((i) => RAYLEIGH[i] * r),
    scatterM: MIE_SCATTER * m,
    extinction: rgb((i) => RAYLEIGH[i] * r + MIE_EXTINCTION * m + OZONE[i] * o),
  };
}

/** Odległość do kuli o promieniu `radius` od punktu na promieniu `r` w kierunku o cosinusie `mu` względem pionu; -1 = brak. */
function toSphere(r: number, mu: number, radius: number): number {
  const d = radius * radius - r * r * (1 - mu * mu);
  if (d < 0) return -1;
  const far = -r * mu + Math.sqrt(d);
  const near = -r * mu - Math.sqrt(d);
  return near > 0 ? near : far;
}

/** Ile światła przechodzi z krańca atmosfery do punktu na wysokości `heightKm`. */
function transmittance(heightKm: number, mu: number): Rgb {
  const r = GROUND_KM + heightKm;
  const length = toSphere(r, mu, TOP_KM);
  const depth: Rgb = [0, 0, 0];
  for (let k = 0; k < SUN_STEPS; k++) {
    // kroki coraz dłuższe: przy ziemi powietrze zmienia się najszybciej
    const [a, b] = [(k / SUN_STEPS) ** 2 * length, ((k + 1) / SUN_STEPS) ** 2 * length];
    const t = (a + b) / 2;
    const { extinction } = airAt(Math.sqrt(r * r + t * t + 2 * r * t * mu) - GROUND_KM);
    for (const i of [0, 1, 2] as const) depth[i] += extinction[i] * (b - a);
  }
  return rgb((i) => Math.exp(-depth[i]));
}

/** Tabela wartości w warstwach atmosfery (gęściej przy ziemi) z odczytem pośrednim. */
function byHeight(value: (heightKm: number) => Rgb): (heightKm: number) => Rgb {
  const top = TOP_KM - GROUND_KM;
  const rows = Array.from({ length: LAYERS + 1 }, (_, i) => value(Math.min((i / LAYERS) ** 3 * top, top - 0.01)));
  return (heightKm) => {
    const at = Math.cbrt(Math.max(heightKm, 0) / top) * LAYERS;
    const i = Math.min(Math.floor(at), LAYERS - 1);
    const [a, b] = [rows[i]!, rows[i + 1]!];
    return rgb((c) => a[c] + (b[c] - a[c]) * (at - i));
  };
}

const rayleighPhase = (c: number): number => (3 / (16 * Math.PI)) * (1 + c * c);
const miePhase = (c: number): number => {
  const g2 = MIE_G * MIE_G;
  return ((3 / (8 * Math.PI)) * (1 - g2) * (1 + c * c)) / ((2 + g2) * (1 + g2 - 2 * MIE_G * c) ** 1.5);
};

export interface Atmosphere {
  /** Barwa słońca nad wyspą po przejściu przez powietrze (jasność 1). */
  sun: Rgb;
  /** Światło całego nieba na poziomej powierzchni, w jednostkach białej kartki w słońcu; stosunek do słońca z modelu. */
  sky: Rgb;
  /** Jasność nieba w kierunku o danym sinusie wysokości i cosinusie kąta poziomego od słońca. */
  radiance(sinUp: number, cosAcross: number): Rgb;
}

/** Jasności względem białej matowej powierzchni ustawionej przodem do słońca. */
export function computeAtmosphere(sunDir: Vector3 = SUN_DIR): Atmosphere {
  const sunMu = sunDir.y;
  const sunAcross = Math.sqrt(1 - sunMu * sunMu);
  const sunAt = byHeight((h) => transmittance(h, sunMu));

  /** Marsz wzdłuż promienia; `source` = światło rozproszone na jednostkę drogi. */
  const march = (heightKm: number, mu: number, source: (air: Air, heightKm: number) => Rgb): Rgb => {
    const r = GROUND_KM + heightKm;
    const ground = mu < 0 ? toSphere(r, mu, GROUND_KM) : -1;
    const length = ground > 0 ? ground : toSphere(r, mu, TOP_KM);
    const through: Rgb = [1, 1, 1];
    const light: Rgb = [0, 0, 0];
    for (let k = 0; k < VIEW_STEPS; k++) {
      const [a, b] = [(k / VIEW_STEPS) ** 2 * length, ((k + 1) / VIEW_STEPS) ** 2 * length];
      const t = (a + b) / 2;
      const h = Math.max(0, Math.sqrt(r * r + t * t + 2 * r * t * mu) - GROUND_KM);
      const air = airAt(h);
      const s = source(air, h);
      for (const i of [0, 1, 2] as const) {
        const pass = Math.exp(-air.extinction[i] * (b - a));
        light[i] += (through[i] * s[i] * (1 - pass)) / Math.max(air.extinction[i], 1e-9);
        through[i] *= pass;
      }
    }
    if (ground > 0) {
      const lit = sunAt(0);
      for (const i of [0, 1, 2] as const) light[i] += (through[i] * lit[i] * sunMu * GROUND_ALBEDO) / Math.PI;
    }
    return light;
  };

  // światło rozproszone wiele razy: średnia po kuli z drugiego rozproszenia i suma dalszych jako szereg geometryczny
  const manyTimes = byHeight((h) => {
    const second: Rgb = [0, 0, 0];
    const again: Rgb = [0, 0, 0];
    const n = 16;
    for (let k = 0; k < n; k++) {
      const mu = ((k + 0.5) / n) * 2 - 1;
      const once = march(h, mu, (air, y) => {
        const lit = sunAt(y);
        return rgb((i) => ((air.scatterR[i] + air.scatterM) * lit[i]) / (4 * Math.PI));
      });
      const uniform = march(h, mu, (air) => rgb((i) => air.scatterR[i] + air.scatterM));
      for (const i of [0, 1, 2] as const) {
        second[i] += once[i] / n;
        again[i] += uniform[i] / n;
      }
    }
    return rgb((i) => second[i] / (1 - Math.min(again[i], 0.95)));
  });

  const sunHere = sunAt(VIEWER_KM);
  const unit = Math.PI / luminance(sunHere); // natężenie słońca nad atmosferą, przy którym biała kartka ma jasność 1
  const radiance = (sinUp: number, cosAcross: number): Rgb => {
    const up = Math.max(sinUp, 0);
    const c = up * sunMu + Math.sqrt(1 - up * up) * sunAcross * cosAcross;
    const [pr, pm] = [rayleighPhase(c), miePhase(c)];
    const l = march(VIEWER_KM, up, (air, h) => {
      const lit = sunAt(h);
      const many = manyTimes(h);
      return rgb((i) => (air.scatterR[i] * pr + air.scatterM * pm) * lit[i] + (air.scatterR[i] + air.scatterM) * many[i]);
    });
    return rgb((i) => l[i] * unit);
  };

  const sky: Rgb = [0, 0, 0];
  const [rows, columns] = [8, 12];
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < columns; x++) {
      const l = radiance(Math.sqrt((y + 0.5) / rows), Math.cos(((x + 0.5) / columns) * Math.PI)); // równe udziały cosinusa
      for (const i of [0, 1, 2] as const) sky[i] += l[i] / (rows * columns);
    }
  return { sun: rgb((i) => sunHere[i] / luminance(sunHere)), sky, radiance };
}

let shared: Atmosphere | null = null;
/** Powietrze gry, liczone przy pierwszym użyciu. */
export function atmosphere(): Atmosphere {
  return (shared ??= computeAtmosphere());
}

/** Barwa z modelu o zadanej jasności: siłę światła stroi gra, barwę daje powietrze. */
export function tinted(colour: Readonly<Rgb>, brightness: number): Color {
  return new Color(...colour).multiplyScalar(brightness / luminance(colour));
}

/** Kierunek → miejsce w teksturze nieba [0..1]; ta sama funkcja jest w `SKY_GLSL` (sky-shader.ts). */
export function skyMapUv(sinUp: number, cosAcross: number): [number, number] {
  return [Math.sqrt(Math.max(0.5 - 0.5 * cosAcross, 0)), Math.sqrt(1 - Math.sqrt(1 - Math.min(Math.max(sinUp, 0), 1)))];
}

/** Niebo w teksturze: gęściej przy słońcu (oś pozioma) i przy horyzoncie (oś pionowa). */
export function paintSkyMap(air: Atmosphere): Uint16Array<ArrayBuffer> {
  const [w, h] = SKY_MAP_SIZE;
  const data = new Uint16Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sinUp = 1 - (1 - (y / (h - 1)) ** 2) ** 2;
    for (let x = 0; x < w; x++) {
      const l = air.radiance(sinUp, 1 - 2 * (x / (w - 1)) ** 2);
      data.set([...l.map((v) => v * SKY_GAIN), 1].map(DataUtils.toHalfFloat), (y * w + x) * 4);
    }
  }
  return data;
}

let map: DataTexture | null = null;
export function skyMap(): DataTexture {
  if (map) return map;
  map = new DataTexture(paintSkyMap(atmosphere()), ...SKY_MAP_SIZE, RGBAFormat, HalfFloatType);
  map.minFilter = map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}
