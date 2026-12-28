import type { Texture } from 'three';

// Klatki wybuchów, plusku i dymu z tools/blender/blasts.py (docs/grafika-v3-rtx.md, etap W12). Atlas niesie dane, nie barwy:
// krycie, światło z sześciu stron, temperaturę i ruch do następnej klatki, więc barwę dymu, słońce i żar dobiera gra.

export const BLAST_GRID = { cols: 16, rows: 10 } as const;
/** Największe przesunięcie w mapie ruchu, w bokach pola. */
export const BLAST_MOTION_MAX = 0.25;
/** Alfa plików z W12 zaczyna się od tylu 255-tych (`SPARE` w tools/blender/scankit.py). */
export const SPARE_255 = 2;

/**
 * Tabela klatek, ta sama co w skrypcie. `pace` = wykładnik czasu: klatki są gęściej na początku, gdy wszystko dzieje się szybko.
 * `light` = światło zapisane w atlasie jako 1 (1 = biała kartka zwrócona do słońca). `upright` = stoi na dolnej krawędzi pola.
 */
export const BLASTS = {
  fireball: { first: 0, count: 48, pace: 1.35, light: 0.36, upright: false },
  ground: { first: 48, count: 32, pace: 1.35, light: 0.36, upright: true },
  water: { first: 80, count: 32, pace: 1.25, light: 0.7, upright: true },
  airburst: { first: 112, count: 32, pace: 1.35, light: 0.36, upright: false },
  smoke: { first: 144, count: 16, pace: 1, light: 0.6, upright: false },
} as const;
export type BlastName = keyof typeof BLASTS;

/** Klatka atlasu (z ułamkiem) w chwili `life` 0..1 życia efektu; tempo zgadza się z symulacją. */
export function blastFrame(name: BlastName, life: number): number {
  const { first, count, pace } = BLASTS[name];
  return first + Math.min(1, Math.max(0, life)) ** (1 / pace) * (count - 1);
}

/** Piksele na bok klatki w pomniejszonym obrazie, z którego mierzy się `frameBounds`. */
export const BOUNDS_PX = 64;

/**
 * Niepusty prostokąt każdej klatki (lewo, dół, prawo, góra; części boku pola, v w górę), z miejscem na ruch do następnej klatki.
 * Obrazek przycięty do niego kosztuje kartę tyle, ile widać. `alpha` = krycie atlasu z `BOUNDS_PX` pikselami na klatkę, od góry.
 */
export function frameBounds(alpha: Uint8Array): Float32Array {
  const { cols, rows } = BLAST_GRID;
  const px = BOUNDS_PX;
  const out = new Float32Array(cols * rows * 4);
  for (let frame = 0; frame < cols * rows; frame++) {
    const [x0, y0] = [(frame % cols) * px, Math.floor(frame / cols) * px];
    let [left, bottom, right, top] = [px, px, 0, 0];
    for (let y = 0; y < px; y++)
      for (let x = 0; x < px; x++) {
        if (alpha[(y0 + y) * cols * px + x0 + x]! <= SPARE_255) continue;
        left = Math.min(left, x);
        right = Math.max(right, x + 1);
        bottom = Math.min(bottom, px - 1 - y);
        top = Math.max(top, px - y);
      }
    const spare = 3;
    const inside = (v: number): number => Math.min(1, Math.max(0, v / px));
    out.set([inside(left - spare), inside(bottom - spare), inside(right + spare), inside(top + spare)], frame * 4);
  }
  return out;
}

export interface BlastTextures {
  /** Światło z prawej, od kamery i z góry; alfa = krycie. */
  a: Texture;
  /** Światło z lewej, zza kłębu i z dołu; alfa = temperatura. */
  b: Texture;
  motion: Texture;
}

/**
 * `blastSample` czyta klatkę `frame` w miejscu `uv` pola (0..1, v w górę). `last` = ostatnia klatka efektu.
 * `sixWay(sun)`: ile światła oddaje dym w stronę kamery, gdy słońce stoi w kierunku `sun` (x w prawo, y w górę, z do kamery pola).
 */
export const BLAST_GLSL = /* glsl */ `
  uniform sampler2D uBlastA, uBlastB, uBlastMotion;
  struct Blast { float cover; float heat; vec3 plus; vec3 minus; };
  vec2 blastCell(float frame, vec2 uv) {
    const vec2 GRID = vec2(${BLAST_GRID.cols.toFixed(1)}, ${BLAST_GRID.rows.toFixed(1)});
    vec2 inside = clamp(uv, 0.004, 0.996);
    return vec2(mod(frame, GRID.x) + inside.x, GRID.y - 1.0 - floor(frame / GRID.x) + inside.y) / GRID;
  }
  Blast blastSample(float frame, float last, vec2 uv) {
    float now = floor(frame), k = frame - now, next = min(now + 1.0, last);
    // obie klatki przesuwają się ku sobie, więc kłąb płynie, zamiast przenikać
    vec2 m = texture2D(uBlastMotion, blastCell(now, uv)).rg * (255.0 / 127.0) - 128.0 / 127.0;
    m *= abs(m) * ${BLAST_MOTION_MAX.toFixed(3)};
    vec2 from = blastCell(now, uv - m * k), to = blastCell(next, uv + m * (1.0 - k));
    // ta sama mipmapa mimo skoku współrzędnych na brzegach pola
    vec2 dx = dFdx(uv) / vec2(${BLAST_GRID.cols.toFixed(1)}, ${BLAST_GRID.rows.toFixed(1)}), dy = dFdy(uv) / vec2(${BLAST_GRID.cols.toFixed(1)}, ${BLAST_GRID.rows.toFixed(1)});
    vec4 a = mix(textureGrad(uBlastA, from, dx, dy), textureGrad(uBlastA, to, dx, dy), k);
    if (a.a * 255.0 <= ${SPARE_255.toFixed(1)} + 0.3) return Blast(0.0, 0.0, vec3(0.0), vec3(0.0)); // pusty róg pola
    vec4 b = mix(textureGrad(uBlastB, from, dx, dy), textureGrad(uBlastB, to, dx, dy), k);
    vec2 extra = max(vec2(a.a, b.a) * 255.0 - ${SPARE_255.toFixed(1)}, 0.0) / ${(255 - SPARE_255).toFixed(1)};
    return Blast(extra.x, extra.y, a.rgb * a.rgb, b.rgb * b.rgb);
  }
  float sixWay(Blast s, vec3 sun) {
    vec3 w = sun * sun;
    vec3 side = mix(s.minus, s.plus, step(0.0, sun.xzy)); // w atlasie: bok, przód–tył, góra–dół
    return dot(side, w.xzy);
  }
  /** Światło ognia o temperaturze 0..1: ciemna czerwień, pomarańcz, żółć. Jasność rośnie z sześcianem. */
  vec3 blastFire(float heat) {
    vec3 hue = mix(vec3(1.0, 0.13, 0.012), vec3(1.0, 0.36, 0.06), smoothstep(0.15, 0.55, heat));
    hue = mix(hue, vec3(1.0, 0.66, 0.24), smoothstep(0.5, 1.0, heat));
    return hue * heat * heat * heat;
  }
`;
