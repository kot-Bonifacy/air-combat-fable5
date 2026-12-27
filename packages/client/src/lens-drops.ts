// Krople na obiektywie po wlocie w chmurę (docs/grafika-v3-rtx.md, etap W8). Każda odwraca obraz jak mała soczewka. Środka kadru nie
// ruszają, bo tam się celuje, a poza chmurą wysychają i nic nie kosztują.

/** Ile sekund w gęstej chmurze zbierają się krople i ile schną. */
const SOAK_S = 1.5;
const DRY_S = 3.5;

/** Wilgotność obiektywu [0..1] po `dtS` sekundach; `inside` = jak głęboko kamera jest w chmurze. */
export function lensWetness(wet: number, inside: number, dtS: number): number {
  return Math.min(1, Math.max(0, wet + (inside > 0.3 ? (inside * dtS) / SOAK_S : -dtS / DRY_S)));
}

/** `lensDrops(miejsce na ekranie, proporcje)`: xy = skąd wziąć obraz (przesunięcie), z = przygaszenie na brzegu kropli. */
export const LENS_DROPS_GLSL = /* glsl */ `
  uniform float uWet, uDropTime;
  vec3 lensDrops(vec2 uv, float aspect) {
    vec3 drop = vec3(0.0, 0.0, 1.0);
    vec2 middle = (uv - 0.5) * vec2(aspect, 1.0);
    float room = uWet * smoothstep(0.2, 0.55, length(middle));
    if (room <= 0.0) return drop;
    for (int layer = 0; layer < 2; layer++) {
      float cells = layer == 0 ? 9.0 : 20.0; // na wysokość kadru
      vec2 at = middle * cells + 40.0 + 7.3 * float(layer);
      vec2 cell = floor(at);
      vec3 h = fract(sin(vec3(dot(cell, vec2(12.99, 78.23)), dot(cell, vec2(39.35, 11.14)), dot(cell, vec2(73.16, 52.24)))) * 43758.55);
      float age = fract(uDropTime * (0.05 + 0.08 * h.y) + h.x); // spada, trzyma się i znika
      float size = (0.13 + 0.2 * h.y * h.y) * smoothstep(0.0, 0.06, age) * smoothstep(1.0, 0.7, age) * room * step(h.z, 0.45);
      if (size <= 0.01) continue;
      vec2 d = at - cell - 0.5 - (h.zx - 0.5) * vec2(0.5, 0.3);
      d.y *= 0.86; // trochę wyższa niż szersza
      float r = length(d) / size;
      if (r >= 1.0) continue;
      float bulge = smoothstep(1.0, 0.75, r);
      drop.xy -= d / cells / vec2(aspect, 1.0) * (2.0 + 5.0 * r * r) * bulge;
      drop.z *= 1.0 - 0.22 * smoothstep(0.55, 0.95, r) * bulge + 0.12 * smoothstep(0.4, 0.1, length(d / size - vec2(-0.3, 0.35)));
    }
    return drop;
  }
`;
