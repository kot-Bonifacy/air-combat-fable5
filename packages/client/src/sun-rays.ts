import {
  type DepthTexture,
  type IUniform,
  type PerspectiveCamera,
  RedFormat,
  type Texture,
  UnsignedByteType,
  Vector2,
  Vector3,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { FRAME_ALPHA_GLSL } from './frame-alpha';
import { FullScreenPass, passTarget } from './full-screen-pass';
import { SUN_DIR } from './island-light';
import { createDepthUniforms, sceneDepthGlsl, setDepth } from './scene-depth';

// Promienie słońca zza góry i zza chmur (docs/grafika-v3-rtx.md, etap W3): dla każdego piksela liczymy, jaka część drogi do słońca
// na ekranie to odsłonięte niebo. Powietrze za przeszkodą nie świeci, a przed zboczem świeci tym mocniej, im jest go więcej.

/** Słońce może być tak daleko za krawędzią ekranu (1 = krawędź), zanim promienie zgasną. */
const OFF_SCREEN = 1.5;
/** Najdłuższa droga na ekranie, z której zbiera się światło (część wysokości). */
const REACH = 0.7;

const sun = new Vector3();

export class SunRays {
  private readonly sky: WebGLRenderTarget = passTarget(RedFormat, UnsignedByteType, true);
  private readonly rays: WebGLRenderTarget = passTarget(RedFormat, UnsignedByteType, true);
  private readonly soft: WebGLRenderTarget = passTarget(RedFormat, UnsignedByteType, true);
  private readonly depth = createDepthUniforms();
  private readonly uFrame: IUniform<Texture | null> = { value: null };
  /** Słońce na ekranie (0..1) i proporcje ekranu. */
  private readonly uSun: IUniform<Vector2> = { value: new Vector2() };
  private readonly uAspect: IUniform<number> = { value: 1 };
  private readonly mask: FullScreenPass;
  private readonly march: FullScreenPass;
  private readonly blur: FullScreenPass;

  constructor(renderer: WebGLRenderer, fine: boolean) {
    this.mask = new FullScreenPass(
      /* glsl */ `
        uniform highp sampler2D uFrame;
        ${sceneDepthGlsl(renderer)}
        ${FRAME_ALPHA_GLSL}
        void main() {
          float open = 0.0;
          ivec2 p = ivec2(gl_FragCoord.xy) * 4;
          for (int i = 0; i < 4; i++) {
            ivec2 q = p + ivec2(i & 1, i >> 1) * 2;
            float alpha = texelFetch(uFrame, q, 0).a;
            // samolot jest za mały, żeby rzucić smugę cienia w powietrzu, a na tle słońca ma być czytelny
            if (isPlane(alpha)) open += 0.25;
            else if (isSky(depthM(q))) open += 0.25 * seenThrough(alpha);
          }
          outColor = vec4(open);
        }
      `,
      { uFrame: this.uFrame, ...this.depth },
    );
    this.march = new FullScreenPass(
      /* glsl */ `
        uniform sampler2D uSky;
        uniform vec2 uSun;
        uniform float uAspect;
        void main() {
          vec2 to = uSun - vUv;
          float away = length(to * vec2(uAspect, 1.0));
          to *= min(1.0, ${REACH.toFixed(2)} / max(away, 1e-4));
          ivec2 p = ivec2(gl_FragCoord.xy);
          float shift = float((((p.x & 3) + 4 * (p.y & 3)) * 7 + 3) & 15) / 16.0;
          float sum = 0.0, weights = 0.0;
          for (int i = 0; i < STEPS; i++) {
            float t = (float(i) + shift) / float(STEPS);
            float w = 0.4 + t; // bliżej słońca powietrze świeci mocniej
            sum += w * textureLod(uSky, vUv + to * t, 0.0).r;
            weights += w;
          }
          outColor = vec4(sum / weights);
        }
      `,
      { uSky: { value: this.sky.texture }, uSun: this.uSun, uAspect: this.uAspect },
    );
    this.march.material.defines = { STEPS: fine ? 32 : 16 };
    this.blur = new FullScreenPass(
      /* glsl */ `
        uniform sampler2D uRays;
        void main() {
          vec2 px = 1.0 / vec2(textureSize(uRays, 0));
          float sum = 0.0; // cztery odczyty między pikselami = pole 4 × 4, okres szumu
          for (int i = 0; i < 4; i++) sum += texture(uRays, vUv + (vec2(i & 1, i >> 1) * 2.0 - 1.0) * px).r;
          outColor = vec4(0.25 * sum);
        }
      `,
      { uRays: { value: this.rays.texture } },
    );
  }

  setSize(width: number, height: number): void {
    for (const t of [this.sky, this.rays, this.soft]) t.setSize(Math.max(1, width >> 2), Math.max(1, height >> 2));
  }

  readonly texture = this.soft.texture;

  /** Zwraca siłę 0..1; przy 0 (słońce za plecami albo daleko za kadrem) nic nie liczy i tekstury nie wolno czytać. */
  render(renderer: WebGLRenderer, frame: Texture, depth: DepthTexture, camera: PerspectiveCamera): number {
    sun.copy(SUN_DIR).transformDirection(camera.matrixWorldInverse);
    if (sun.z >= 0) return 0;
    sun.applyMatrix4(camera.projectionMatrix);
    const strength = Math.min(1, (OFF_SCREEN - Math.max(Math.abs(sun.x), Math.abs(sun.y))) / (OFF_SCREEN - 1));
    if (strength <= 0) return 0;
    this.uSun.value.set(sun.x * 0.5 + 0.5, sun.y * 0.5 + 0.5);
    this.uAspect.value = camera.aspect;
    this.uFrame.value = frame;
    setDepth(this.depth, depth, camera);
    this.mask.render(renderer, this.sky);
    this.march.render(renderer, this.rays);
    this.blur.render(renderer, this.soft);
    return strength;
  }

  dispose(): void {
    for (const t of [this.sky, this.rays, this.soft]) t.dispose();
  }
}

/** Barwa powietrza oświetlonego słońcem, blisko kierunku na słońce. */
const GLOW = 'vec3(1.0, 0.80, 0.52)';
/**
 * Tyle światła dodaje powietrze przed zboczem po drodze nieskończonej i droga [m], po której jest go 63 %. `AIR_NEAR` = część,
 * która jest zawsze: bez niej między drzewami nie byłoby widać nic. Samolot jej nie dostaje, bo blednąłby pod słońce.
 */
const AIR_GAIN = 0.75;
const AIR_M = 5_000;
const AIR_NEAR = 0.3;
/** Tyle światła traci niebo w smudze cienia tuż przy słońcu. */
const SHADE = 0.35;

/** `withRays(światło, odległość, kierunek w układzie kamery, czwarta składowa)`; wymaga `sceneDepthGlsl` i `FRAME_ALPHA_GLSL`. */
export const SUN_RAYS_GLSL = /* glsl */ `
  uniform sampler2D uRays;
  uniform float uRayStrength;
  uniform vec3 uSunDir;
  vec3 withRays(vec3 light, float meters, vec3 dir, float alpha) {
    float lit = texture(uRays, vUv).r;
    float s = max(dot(dir, uSunDir), 0.0);
    float s2 = s * s, s4 = s2 * s2;
    vec3 glow = ${GLOW} * (s4 * s4 * s2 * uRayStrength);
    // chmura i dym zasłaniają także promienie, inaczej prześwitywałby przez nie zarys góry
    glow *= seenThrough(alpha);
    if (isSky(meters)) return light * (1.0 - ${SHADE.toFixed(2)} * (1.0 - lit) * glow.r);
    float air = mix(isPlane(alpha) ? 0.0 : ${AIR_NEAR.toFixed(2)}, 1.0, 1.0 - exp(-meters / ${AIR_M.toFixed(1)}));
    return light + glow * ${AIR_GAIN.toFixed(2)} * lit * sqrt(lit) * air;
  }
`;
