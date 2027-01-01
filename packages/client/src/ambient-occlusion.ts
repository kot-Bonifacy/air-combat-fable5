import {
  type DepthTexture,
  FloatType,
  HalfFloatType,
  type IUniform,
  type PerspectiveCamera,
  RedFormat,
  RGFormat,
  type Texture,
  Vector2,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { FullScreenPass, passTarget } from './full-screen-pass';
import { createDepthUniforms, sceneDepthGlsl, setDepth } from './scene-depth';

// Cienie w zakamarkach (docs/grafika-v3-rtx.md, etap W3): styk skrzydła z kadłubem, wnętrze hangaru, grunt pod drzewami.
// Metoda horyzontów (Jimenez i in. 2016, GTAO) w połowie rozdzielczości, z samej głębi; `occlusionGlsl` składa wynik z obrazem.

/** Zasięg cienia rośnie z odległością, więc na ekranie jest mniej więcej stały: 1 m na skrzydle z 16 m, 6 m przy hangarze ze 100 m. */
const REACH_PER_M = 0.06;
const REACH_MIN_M = 0.45;
const REACH_MAX_M = 7;
/** Dalej zasięg to parę pikseli, a wzgórza mają cień wypieczony: efekt gaśnie między tymi odległościami [m]. */
const FADE_M = [450, 900] as const;
const STEPS = 5;
/** Kąt [sinus], poniżej którego zagłębienie się nie liczy: oczka siatki terenu nie mogą się rysować. */
const FLAT = 0.06;

/** Tyle bliżej kamery (część odległości) wolno leżeć sąsiadowi: cień samolotu na gruncie jest przysunięty i miałby obwódkę. */
const LIFT = 0.005;

const f = (v: number): string => v.toFixed(4);

export class AmbientOcclusion {
  private readonly depth: WebGLRenderTarget = passTarget(RedFormat, FloatType, false);
  private readonly raw: WebGLRenderTarget = passTarget(RGFormat, HalfFloatType, false);
  private readonly smooth: WebGLRenderTarget = passTarget(RGFormat, HalfFloatType, false);
  private readonly scene = createDepthUniforms();
  private readonly uHalf: IUniform<Texture> = { value: this.depth.texture };
  /** Połowa kadru w odległości 1 m [m]. */
  private readonly uView: IUniform<Vector2> = { value: new Vector2() };
  private readonly halve: FullScreenPass;
  private readonly occlude: FullScreenPass;
  private readonly blur = new FullScreenPass(
    /* glsl */ `
      uniform highp sampler2D uRaw;
      void main() {
        ivec2 p = ivec2(gl_FragCoord.xy);
        ivec2 last = textureSize(uRaw, 0) - 1;
        vec2 here = texelFetch(uRaw, p, 0).rg;
        float sum = 0.0, weights = 0.0;
        // pole 4 × 4 = okres szumu w kierunkach; sąsiad z innej odległości się nie liczy
        for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
          vec2 t = texelFetch(uRaw, clamp(p + ivec2(x, y), ivec2(0), last), 0).rg;
          float w = max(0.0, 1.0 - abs(t.g - here.g) / (0.02 * here.g + 0.05)) + 1e-4;
          sum += t.r * w;
          weights += w;
        }
        outColor = vec4(sum / weights, here.g, 0.0, 1.0);
      }
    `,
    { uRaw: { value: this.raw.texture } },
  );

  /** `fine` = więcej kierunków na piksel, czyli mniej szumu do rozmycia. */
  constructor(renderer: WebGLRenderer, fine: boolean) {
    this.halve = new FullScreenPass(
      /* glsl */ `
        ${sceneDepthGlsl(renderer)}
        void main() {
          outColor = vec4(depthM(ivec2(gl_FragCoord.xy) * 2), 0.0, 0.0, 1.0);
        }
      `,
      { ...this.scene },
    );
    this.occlude = new FullScreenPass(
      /* glsl */ `
        uniform highp sampler2D uHalf;
        uniform vec2 uView;
        const float PI = 3.14159265;
        ivec2 last;
        vec3 at(ivec2 p) {
          p = clamp(p, ivec2(0), last);
          float z = texelFetch(uHalf, p, 0).r;
          return vec3(((vec2(p) + 0.5) / vec2(last + 1) * 2.0 - 1.0) * uView * z, -z);
        }
        vec3 shorter(vec3 a, vec3 b) { return abs(a.z) < abs(b.z) ? a : b; }
        void main() {
          ivec2 p = ivec2(gl_FragCoord.xy);
          last = textureSize(uHalf, 0) - 1;
          vec3 P = at(p);
          float away = -P.z;
          float fade = 1.0 - smoothstep(${f(FADE_M[0])}, ${f(FADE_M[1])}, away);
          outColor = vec4(1.0, away, 0.0, 1.0);
          if (fade <= 0.0) return;

          ivec2 q = clamp(p, ivec2(1), last - 1); // na krawędzi ekranu sąsiad jest tylko z jednej strony
          vec3 Q = at(q);
          vec3 dx = shorter(at(q + ivec2(1, 0)) - Q, Q - at(q - ivec2(1, 0)));
          vec3 dy = shorter(at(q + ivec2(0, 1)) - Q, Q - at(q - ivec2(0, 1)));
          vec3 N = normalize(cross(dx, dy));
          vec3 V = normalize(-P);
          float reachM = clamp(away * ${f(REACH_PER_M)}, ${f(REACH_MIN_M)}, ${f(REACH_MAX_M)});
          float reachPx = reachM / away * 0.5 * float(last.y + 1) / uView.y;

          // 16 kierunków i przesunięć rozłożonych na polu 4 × 4 pikseli; resztę uśrednia rozmycie
          int cell = (p.x & 3) + 4 * (p.y & 3);
          float turn = float((cell * 7 + 3) & 15) / 16.0;
          float shift = float((cell * 11 + 5) & 15) / 16.0 + 0.03;
          float open = 0.0;
          for (int s = 0; s < SLICES; s++) {
            float phi = (float(s) + turn) * PI / float(SLICES);
            vec2 dir = vec2(cos(phi), sin(phi));
            vec3 across = vec3(dir, 0.0);
            vec3 side = normalize(cross(across, V));
            vec3 along = cross(V, side);
            vec3 flatN = N - side * dot(N, side);
            float len = max(length(flatN), 1e-4);
            float tilt = atan(dot(flatN, along), dot(flatN, V)); // normalna w płaszczyźnie przekroju
            vec2 horizon = cos(tilt + vec2(0.5, -0.5) * PI); // w obie strony: sama płaszczyzna
            vec2 low = horizon;
            for (int i = 0; i < ${String(STEPS)}; i++) {
              float t = (float(i) + shift) / ${f(STEPS)};
              ivec2 step_ = ivec2(round(dir * max(t * t * reachPx, 1.0 + float(i))));
              vec3 a = at(p + step_) - P, b = at(p - step_) - P;
              vec2 dist = vec2(length(a), length(b));
              vec2 rise = (vec2(dot(a, V), dot(b, V)) - away * ${f(LIFT)}) / max(dist, 1e-4);
              vec2 near = clamp(1.5 - 1.5 * dist / reachM, 0.0, 1.0);
              horizon = max(horizon, mix(low, rise - ${f(FLAT)}, near));
            }
            vec2 h = vec2(1.0, -1.0) * acos(clamp(horizon, -1.0, 1.0));
            vec2 arc = (cos(tilt) + 2.0 * h * sin(tilt) - cos(2.0 * h - tilt)) * 0.25;
            open += len * (arc.x + arc.y);
          }
          outColor.r = mix(1.0, clamp(open / float(SLICES), 0.0, 1.0), fade);
        }
      `,
      { uHalf: this.uHalf, uView: this.uView },
    );
    this.occlude.material.defines = { SLICES: fine ? 3 : 2 };
  }

  setSize(width: number, height: number): void {
    for (const t of [this.depth, this.raw, this.smooth]) t.setSize(Math.max(1, width >> 1), Math.max(1, height >> 1));
  }

  /** Zwraca otwartość (r) i odległość (g) w połowie rozdzielczości, do odczytu przez `occlusionGlsl`. */
  render(renderer: WebGLRenderer, depth: DepthTexture, camera: PerspectiveCamera): Texture {
    setDepth(this.scene, depth, camera);
    this.uView.value.set(1 / camera.projectionMatrix.elements[0]!, 1 / camera.projectionMatrix.elements[5]!);
    this.halve.render(renderer, this.depth);
    this.occlude.render(renderer, this.raw);
    this.blur.render(renderer, this.smooth);
    return this.smooth.texture;
  }

  dispose(): void {
    for (const t of [this.depth, this.raw, this.smooth]) t.dispose();
  }
}

/** Siła efektu i jego udział w pełnym słońcu, gdzie zakamarek i tak oświetla wprost słońce. */
const STRENGTH = 1.6;
const IN_SUN = 0.55;

/** Na samolocie efekt gaśnie wcześniej [m]: szczegółów i tak nie widać, a przyciemniony wróg ginąłby na tle lasu. */
const PLANE_FADE_M = [60, 180] as const;

/** `openness(piksel, odległość, jasność, czwarta składowa)`: mnożnik światła. Wymaga `sceneDepthGlsl` i `FRAME_ALPHA_GLSL`. */
export const OCCLUSION_GLSL = /* glsl */ `
  uniform highp sampler2D uOpen;
  float openness(ivec2 pixel, float meters, float bright, float alpha) {
    float share = seenThrough(alpha);
    if (isPlane(alpha)) share *= 1.0 - smoothstep(${f(PLANE_FADE_M[0])}, ${f(PLANE_FADE_M[1])}, meters);
    if (share <= 0.0) return 1.0;
    vec2 at = (vec2(pixel) - 0.5) * 0.5;
    ivec2 base = ivec2(floor(at)), last = textureSize(uOpen, 0) - 1;
    vec2 part = at - vec2(base);
    float sum = 0.0, weights = 0.0;
    for (int i = 0; i < 4; i++) {
      ivec2 o = ivec2(i & 1, i >> 1);
      vec2 t = texelFetch(uOpen, clamp(base + o, ivec2(0), last), 0).rg;
      vec2 b = mix(1.0 - part, part, vec2(o));
      // próbka z innej powierzchni się nie liczy: bez jasnych i ciemnych obwódek wokół samolotu
      float w = (b.x * b.y + 1e-3) * max(0.0, 1.0 - abs(t.g - meters) / (0.03 * meters + 0.05)) + 1e-5;
      sum += t.r * w;
      weights += w;
    }
    float open = pow(sum / weights, ${f(STRENGTH)});
    return mix(1.0, open, share * mix(1.0, ${f(IN_SUN)}, smoothstep(0.25, 1.0, bright)));
  }
`;
