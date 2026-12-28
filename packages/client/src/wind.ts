import { CLOUD_WIND } from './clouds';

// Wiatr w koronach drzew (docs/grafika-v3-rtx.md, etap W10): wieje tam, dokąd płyną chmury. Podmuchy to fale jasnych i ciemnych pasów,
// które idą przez las z wiatrem, więc sąsiednie drzewa uginają się po kolei, a nie razem.

const speed = Math.hypot(CLOUD_WIND.x, CLOUD_WIND.z);
const f = (v: number): string => v.toFixed(4);

/** Zegar wiatru [s], wspólny dla wszystkich materiałów. */
export const windUniforms = { uWindTime: { value: 0 } };

/**
 * `swayed(punkt, nasada, dane, wysokość)`: punkt rośliny przesunięty przez wiatr. Dane jak w barwach wierzchołków z flora.py:
 * R ugięcie pnia, G wychylenie konaru, B trzepot liścia. `gustAt` = siła podmuchu [0..1] w miejscu na mapie.
 */
export const WIND_GLSL = /* glsl */ `
  uniform float uWindTime;
  const vec2 WIND = vec2(${f(CLOUD_WIND.x / speed)}, ${f(CLOUD_WIND.z / speed)});
  float gustAt(vec2 at) {
    float along = dot(at, WIND), across = dot(at, vec2(-WIND.y, WIND.x));
    float wave = sin(along / 38.0 - uWindTime * 0.33 + 1.3 * sin(across / 90.0));
    return 0.5 + 0.32 * wave + 0.18 * sin(along / 13.0 - uWindTime * 0.95 + across / 31.0);
  }
  /** Odchylenie czubka rośliny [m] na metr jej wysokości. */
  float leanAt(vec2 root) {
    float own = dot(root, vec2(0.37, 0.61));
    return 0.004 + 0.016 * gustAt(root) + 0.005 * sin(uWindTime * 1.5 + own);
  }
  vec3 swayed(vec3 p, vec3 root, vec3 flex, float heightM) {
    float gust = gustAt(root.xz), own = dot(p, vec3(0.9, 1.3, 1.1));
    float lean = leanAt(root.xz) * heightM * flex.r;
    float bough = flex.g * (0.03 + 0.09 * gust) * sin(uWindTime * 2.1 + dot(p, vec3(0.31, 0.17, 0.27)));
    p.xz += WIND * (lean + bough);
    p.y += 0.7 * bough;
    #ifdef FLUTTER
      p += flex.b * (0.008 + 0.022 * gust) * vec3(sin(uWindTime * 7.3 + own), sin(uWindTime * 8.9 + 1.7 * own), sin(uWindTime * 6.1 - own));
    #endif
    return p;
  }
`;
