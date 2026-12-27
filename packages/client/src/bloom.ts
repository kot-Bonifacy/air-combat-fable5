import { HalfFloatType, type IUniform, RGBAFormat, type Texture, Vector2, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { FullScreenPass, passTarget } from './full-screen-pass';
import { PAPER_WHITE } from './world';

// Poświata (docs/grafika-v3-rtx.md, etap W3): światło jaśniejsze od białej kartki w słońcu rozlewa się wokół. Kolejne poziomy są
// o połowę mniejsze, a po drodze w górę dodają się do siebie, więc szeroka poświata nie wymaga szerokiego rozmycia.

/** Najjaśniejsze, co jeszcze się liczy: pojedynczy błysk na fali nie może rozświetlić pół ekranu. */
const BRIGHTEST = 16;
const LEVELS = 6;
/** Udział szerszych poziomów przy dodawaniu w górę: więcej = szersza i łagodniejsza poświata. */
const SPREAD = 0.62;

export class Bloom {
  private readonly down: WebGLRenderTarget[] = [];
  private readonly up: WebGLRenderTarget[] = [];
  private readonly uSource: IUniform<Texture | null> = { value: null };
  private readonly uWide: IUniform<Texture | null> = { value: null };
  private readonly uStep: IUniform<Vector2> = { value: new Vector2() };

  private readonly bright = new FullScreenPass(
    /* glsl */ `
      uniform sampler2D uSource;
      uniform vec2 uStep;
      vec4 over(vec2 uv) {
        vec3 c = clamp(texture(uSource, uv).rgb, 0.0, ${BRIGHTEST.toFixed(1)});
        float peak = max(c.r, max(c.g, c.b));
        c *= max(peak - ${PAPER_WHITE.toFixed(2)}, 0.0) / max(peak, 1e-3);
        // średnia z wagą odwrotną do jasności: iskry na wodzie nie migoczą całymi plamami
        return vec4(c, 1.0) / (1.0 + max(c.r, max(c.g, c.b)));
      }
      void main() {
        vec4 sum = vec4(0.0);
        for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) sum += over(vUv + (vec2(x, y) * 2.0 - 1.0) * uStep); // z wygładzaniem to 16 pikseli
        outColor = vec4(sum.rgb / sum.a, 1.0);
      }
    `,
    { uSource: this.uSource, uStep: this.uStep },
  );
  private readonly shrink = new FullScreenPass(
    /* glsl */ `
      uniform sampler2D uSource;
      uniform vec2 uStep;
      // 13 odczytów (Jimenez 2014): bez migotania, gdy jasny punkt przesuwa się o ułamek piksela
      vec3 at(float x, float y) { return texture(uSource, vUv + vec2(x, y) * uStep).rgb; }
      void main() {
        vec3 c = 0.125 * at(0.0, 0.0);
        c += 0.125 * (at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0));
        c += 0.0625 * (at(-2.0, 0.0) + at(2.0, 0.0) + at(0.0, -2.0) + at(0.0, 2.0));
        c += 0.03125 * (at(-2.0, -2.0) + at(2.0, -2.0) + at(-2.0, 2.0) + at(2.0, 2.0));
        outColor = vec4(c, 1.0);
      }
    `,
    { uSource: this.uSource, uStep: this.uStep },
  );
  private readonly spread = new FullScreenPass(
    /* glsl */ `
      uniform sampler2D uSource, uWide;
      uniform vec2 uStep;
      vec3 at(float x, float y) { return texture(uWide, vUv + vec2(x, y) * uStep).rgb; }
      void main() {
        vec3 wide = 0.25 * at(0.0, 0.0) + 0.125 * (at(-1.0, 0.0) + at(1.0, 0.0) + at(0.0, -1.0) + at(0.0, 1.0))
          + 0.0625 * (at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0));
        outColor = vec4(mix(texture(uSource, vUv).rgb, wide, ${SPREAD.toFixed(2)}), 1.0);
      }
    `,
    { uSource: this.uSource, uWide: this.uWide, uStep: this.uStep },
  );

  constructor() {
    for (let i = 0; i < LEVELS; i++) this.down.push(passTarget(RGBAFormat, HalfFloatType, true));
    for (let i = 0; i < LEVELS - 1; i++) this.up.push(passTarget(RGBAFormat, HalfFloatType, true));
  }

  setSize(width: number, height: number): void {
    this.down.forEach((level, i) => level.setSize(Math.max(1, width >> (i + 1)), Math.max(1, height >> (i + 1))));
    this.up.forEach((level, i) => level.setSize(this.down[i]!.width, this.down[i]!.height));
  }

  /** Zwraca samą poświatę w połowie rozdzielczości, do dodania do obrazu. */
  render(renderer: WebGLRenderer, frame: Texture): Texture {
    this.down.forEach((level, i) => {
      const from = i === 0 ? frame : this.down[i - 1]!.texture;
      this.uSource.value = from;
      this.uStep.value.set(0.5 / level.width, 0.5 / level.height); // piksel źródła
      (i === 0 ? this.bright : this.shrink).render(renderer, level);
    });
    let wide = this.down[LEVELS - 1]!;
    for (let i = LEVELS - 2; i >= 0; i--) {
      this.uSource.value = this.down[i]!.texture;
      this.uWide.value = wide.texture;
      this.uStep.value.set(1 / wide.width, 1 / wide.height);
      this.spread.render(renderer, this.up[i]!);
      wide = this.up[i]!;
    }
    return wide.texture;
  }

  dispose(): void {
    for (const t of [...this.down, ...this.up]) t.dispose();
  }
}
