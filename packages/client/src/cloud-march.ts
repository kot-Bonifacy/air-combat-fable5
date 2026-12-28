import {
  CustomBlending,
  type DataTexture,
  type DepthTexture,
  HalfFloatType,
  type IUniform,
  LinearFilter,
  Matrix3,
  Matrix4,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  type PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RedFormat,
  FloatType,
  RGBAFormat,
  RGFormat,
  ShaderMaterial,
  type Texture,
  Vector2,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
  ZeroFactor,
} from 'three';
import type { CloudLight } from './clouds';
import { type CloudVolumes, FIELD_AT_GLSL, FIELD_Y, GAP_MAX_M, GAP_SLACK_M, LIGHT_SHARE } from './cloud-field';
import { CLOUDS_PASS_GLSL, veil } from './cloud-veil';
import { CLEAR_M, CLOUD_SIGMA_GLSL, FIELD_M, GROUND_FADE_M, NOISE_M, NOISE_PX, NOISE_SMALL } from './cloud-volume';
import { FullScreenPass, passTarget } from './full-screen-pass';
import { createDepthUniforms, depthOfGlsl, sceneDepthGlsl, setDepth } from './scene-depth';
import { AIR_GLSL, CLOUD_INSIDE, skyUniforms } from './sky-shader';
import { SCREEN_COLOR_GLSL } from './tone-mapping';

// Chmury, przez które da się przelecieć (docs/grafika-v3-rtx.md, etap W7). Siatka `mesh` rysuje się w scenie zaraz po wszystkim, co
// nieprzezroczyste: tuż przed tym odczytuje głębię, w połowie rozdzielczości liczy promienie, uśrednia je z poprzednimi klatkami i
// składa z obrazem w pełnej rozdzielczości. To, co przezroczyste, rysuje się potem i samo przygasza się chmurą (cloud-veil.ts).

const f = (v: number): string => v.toFixed(4);

/**
 * Pole powtarza się co 22 km, więc za arenę (±10 km) wychodzą dalsze chmury; rzedną między tymi odległościami od środka mapy [m].
 * W arenie nie ma ani jednej powtórki, więc krycie w grze jest takie samo jak przy obrazkach.
 */
const EDGE_M = [14_000, 20_000] as const;
/** Za powierzchnią bliższą niż tyle [m] i tak liczymy chmurę: gdy własny samolot się przesunie, jest już gotowa. */
const NEAR_SURFACE_M = 120;
/** Bryła odbija słońce z całej powierzchni naraz, więc przy sile światła dobranej do obrazków byłaby prześwietlona. */
const SUN_GAIN = 0.52;
/** Udział nowej klatki w obrazie chmur. */
const FRESH = 0.1;
/** Skok kamery [m] lub obrót [rad] między klatkami, po którym poprzednie klatki do niczego się nie nadają. */
const CUT_M = 120;
const CUT_RAD = 0.35;

/** Bufor chmur: r, g, b = światło wymnożone przez krycie, a = prześwit; druga tekstura = początek i koniec chmury [m]. */
function cloudTarget(): WebGLRenderTarget {
  const target = new WebGLRenderTarget(1, 1, {
    count: 2,
    format: RGBAFormat,
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  });
  target.textures[1]!.format = RGFormat;
  return target;
}

export class CloudMarch {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;

  private readonly depth = passTarget(RedFormat, FloatType, false);
  private readonly fresh = cloudTarget();
  private history = [cloudTarget(), cloudTarget()] as const;
  private readonly scene = createDepthUniforms();
  /** Połowa kadru w odległości 1 m [m]. */
  private readonly uView: IUniform<Vector2> = { value: new Vector2() };
  private readonly uTurn: IUniform<Matrix3> = { value: new Matrix3() };
  private readonly uCamera: IUniform<Vector3> = { value: new Vector3() };
  private readonly uPhase: IUniform<number> = { value: 0 };
  /** Obrót i rzut poprzedniej klatki oraz ruch kamery względem chmur od tamtej pory. */
  private readonly uBefore: IUniform<Matrix4> = { value: new Matrix4() };
  private readonly uMoved: IUniform<Vector3> = { value: new Vector3() };
  private readonly uKeep: IUniform<number> = { value: 0 };
  private readonly halve: FullScreenPass;
  private readonly march: FullScreenPass;
  private readonly settle: FullScreenPass;

  /** `drift` = o ile pole przesunęło się od złożenia [m], `uInside` = jak głęboko w chmurze jest kamera [0..1]; zmienia je wołający. */
  constructor(
    renderer: WebGLRenderer,
    volumes: CloudVolumes,
    noise: Texture,
    heights: DataTexture,
    regionM: number,
    light: CloudLight,
    fine: boolean,
    private readonly drift: Vector3,
    uInside: IUniform<number>,
  ) {
    this.halve = new FullScreenPass(
      /* glsl */ `
        ${sceneDepthGlsl(renderer)}
        void main() {
          // najdalsza z czterech: brzeg samolotu nie może wyciąć dziury w chmurze za nim
          float far = 0.0;
          ivec2 last = textureSize(uDepth, 0) - 1;
          for (int i = 0; i < 4; i++) {
            float m = depthM(min(ivec2(gl_FragCoord.xy) * 2 + ivec2(i & 1, i >> 1), last));
            far = max(far, m < ${f(NEAR_SURFACE_M)} ? uRange.y : m);
          }
          outColor = vec4(far);
        }
      `,
      { ...this.scene },
    );
    const uDepthM = { value: this.depth.texture };
    this.march = new FullScreenPass(
      /* glsl */ `
        precision highp sampler3D;
        uniform sampler3D uShape, uLight, uNoise;
        uniform highp sampler2D uDepthM, uHeights;
        uniform vec2 uView;
        uniform mat3 uTurn;
        uniform vec3 uCamera, uDrift, uSun, uSky;
        uniform float uPhase, uInside;
        ${AIR_GLSL}
        ${FIELD_AT_GLSL}
        ${CLOUD_SIGMA_GLSL}
        float phase(float c, float g) {
          float g2 = g * g;
          return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * c, 1.5);
        }
        const vec3 INSIDE = vec3(${CLOUD_INSIDE.toArray().map(f).join(', ')});
        float ragged(vec3 p, float pixelM) {
          float coarse = textureLod(uNoise, p / ${f(NOISE_M[0])}, log2(max(pixelM / ${f(NOISE_M[0] / NOISE_PX)}, 1.0))).r;
          float small = textureLod(uNoise, p / ${f(NOISE_M[1])}, log2(max(pixelM / ${f(NOISE_M[1] / NOISE_PX)}, 1.0))).r;
          return coarse + ${f(NOISE_SMALL)} * (small - 0.5);
        }
        void main() {
          outColor = vec4(0.0, 0.0, 0.0, 1.0);
          float limit = texelFetch(uDepthM, ivec2(gl_FragCoord.xy), 0).r;
          outSecond = vec4(limit, limit, 0.0, 0.0);
          vec3 ray = uTurn * vec3((vUv * 2.0 - 1.0) * uView, -1.0); // na metr odległości wzdłuż osi patrzenia
          vec3 inv = 1.0 / (abs(ray) + 1e-6) * mix(vec3(-1.0), vec3(1.0), step(0.0, ray));
          vec3 a = (vec3(${f(-EDGE_M[1])}, ${f(FIELD_Y[0])}, ${f(-EDGE_M[1])}) - uCamera) * inv;
          vec3 b = (vec3(${f(EDGE_M[1])}, ${f(FIELD_Y[1])}, ${f(EDGE_M[1])}) - uCamera) * inv;
          vec3 lo = min(a, b), hi = max(a, b);
          float t = max(max(lo.x, max(lo.y, lo.z)), 0.0);
          float end = min(min(hi.x, min(hi.y, hi.z)), limit);
          if (t >= end) return;

          float stretch = length(ray);
          float pixel = 2.0 * uView.y / float(textureSize(uDepthM, 0).y);
          // szum międzyoczkowy przesuwany złotym podziałem: kolejne klatki próbują innych głębokości
          float shift = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uPhase);
          float toSun = dot(ray / stretch, SKY_SUN);
          float straight = 0.55 * phase(toSun, 0.7) + 0.45 * phase(toSun, -0.2);
          float bent = phase(toSun, 0.35);

          float through = 1.0, first = -1.0, last = 0.0, meanT = 0.0, weight = 0.0;
          vec3 light = vec3(0.0);
          int clear = 9; // tyle kroków z rzędu bez chmury
          for (int i = 0; i < STEPS && t < end; i++) {
            vec3 at = fieldAt(uCamera + ray * t - uDrift);
            vec3 around = textureLod(uLight, at, 0.0).rgb;
            float gap = around.b * ${f(GAP_MAX_M)} - ${f(GAP_SLACK_M)};
            float stepM = clamp(NEAR_STEP + FAR_STEP * t, NEAR_STEP, 90.0);
            if (gap > stepM * stretch) { t += gap / stretch; continue; }
            // w pustym powietrzu przy chmurze kroki są dłuższe, a po trafieniu na nią promień powtarza ostatni krótszymi
            bool wide = clear > 2;
            if (wide) stepM *= 3.0;
            float here = t + shift * stepM;
            if (here >= end && !wide) break;
            here = min(here, end);
            vec3 p = uCamera + ray * here;
            vec3 q = p - uDrift;
            float shape = textureLod(uShape, fieldAt(q), 0.0).r;
            if (shape < 0.004) { clear++; t += stepM; continue; }
            if (wide) { clear = 0; continue; }
            clear = 0;
            t += stepM;
            float noise = ragged(q, here * pixel);
            float sigma = cloudSigma(shape, noise);
            sigma *= smoothstep(${f(CLEAR_M[0])}, ${f(CLEAR_M[1])}, here);
            sigma *= smoothstep(${f(EDGE_M[1])}, ${f(EDGE_M[0])}, max(abs(p.x), abs(p.z)));
            if (sigma <= 1e-5) continue;
            if (dot(p.xz, p.xz) < 2.6e7) {
              float ground = texture(uHeights, p.xz / ${f(regionM)} + 0.5).r;
              sigma *= smoothstep(0.0, ${f(GROUND_FADE_M)}, p.y - ground);
            }

            // bliskie kłębki rzucają ostry cień, a resztę chmury zna rzadka tekstura
            float near = 22.0 * cloudSigma(textureLod(uShape, fieldAt(q + SKY_SUN * 16.0), 0.0).r, noise)
              + 45.0 * cloudSigma(textureLod(uShape, fieldAt(q + SKY_SUN * 50.0), 0.0).r, 0.5);
            vec3 deep = textureLod(uLight, fieldAt(q + SKY_SUN * 70.0), 0.0).rgb;
            float depth = near - log(max(deep.r, 1e-3)) / ${f(LIGHT_SHARE)};
            // światło odbite wiele razy sięga głębiej i traci kierunek
            float sun = ${f(SUN_GAIN)} * (0.42 * straight * exp(-depth) + 0.32 * bent * exp(-0.35 * depth) + 0.26 * exp(-0.10 * depth));
            float sky = mix(around.g, deep.g, 0.5);
            // zagłębienia między kłębkami są ciemniejsze: tego żadna z tekstur światła nie zna
            vec3 lit = (uSun * sun + uSky * (0.34 + 0.52 * sky) * mix(0.75, 1.0, exp(-0.6 * near))) * (0.72 + 0.5 * noise);
            // z wnętrza chmura jest równą, jasną mgłą
            lit = mix(lit, INSIDE * (0.9 + 0.2 * noise), 0.75 * uInside * exp(-here / 600.0));

            float pass = exp(-sigma * stepM * stretch);
            float part = through * (1.0 - pass);
            light += part * lit;
            meanT += part * here;
            weight += part;
            if (first < 0.0) first = here - shift * stepM;
            through *= pass;
            last = t;
            if (through < 0.006) { through = 0.0; break; }
          }
          if (weight <= 1e-4) return;
          light = inAir(light / weight, ray * (meanT / weight), uCamera.y) * (1.0 - through);
          outColor = vec4(light, through);
          outSecond = vec4(first, max(last, first + 1.0), 0.0, 0.0);
        }
      `,
      {
        uShape: { value: volumes.shape },
        uLight: { value: volumes.light },
        uNoise: { value: noise },
        uDepthM,
        uHeights: { value: heights },
        uView: this.uView,
        uTurn: this.uTurn,
        uCamera: this.uCamera,
        uDrift: { value: this.drift },
        uPhase: this.uPhase,
        uInside,
        uSun: { value: light.sun },
        uSky: { value: light.sky },
        ...skyUniforms(),
      },
      true,
    );
    this.march.material.defines = fine
      ? { STEPS: 160, NEAR_STEP: '9.0', FAR_STEP: '0.0065' }
      : { STEPS: 96, NEAR_STEP: '16.0', FAR_STEP: '0.0090' };

    const uFresh = { value: this.fresh.textures[0]! };
    const uFreshSpan = { value: this.fresh.textures[1]! };
    this.settle = new FullScreenPass(
      /* glsl */ `
        uniform highp sampler2D uFresh, uFreshSpan, uOld, uOldSpan;
        uniform vec2 uView;
        uniform mat3 uTurn;
        uniform mat4 uBefore;
        uniform vec3 uMoved;
        uniform float uKeep;
        void main() {
          ivec2 p = ivec2(gl_FragCoord.xy), last = textureSize(uFresh, 0) - 1;
          vec4 now = texelFetch(uFresh, p, 0);
          vec2 span = texelFetch(uFreshSpan, p, 0).rg;
          outColor = now;
          outSecond = vec4(span, 0.0, 0.0);
          if (uKeep <= 0.0) return;
          // zakres barw w sąsiedztwie: stary obraz spoza niego to smuga po czymś, czego już tu nie ma
          vec4 lo = now, hi = now, mean = vec4(0.0), square = vec4(0.0);
          vec2 cloud = span;
          float nearest = 1e9; // najbliższa chmura w sąsiedztwie
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            ivec2 q = clamp(p + ivec2(x, y), ivec2(0), last);
            vec4 c = texelFetch(uFresh, q, 0);
            mean += c / 9.0;
            square += c * c / 9.0;
            lo = min(lo, c);
            hi = max(hi, c);
            vec2 s = texelFetch(uFreshSpan, q, 0).rg;
            if (c.a < 0.98) nearest = min(nearest, s.x);
            if (c.a < 0.98 && s.x < cloud.x) cloud = s; // brzeg chmury porusza się razem z nią, a nie z tłem
          }
          // Promień skończył się na zboczu, a chmura jest dopiero za nim: widzi ją tylko sąsiad zasłonięty czymś bliskim
          // (NEAR_SURFACE_M). Bez tego przeciekała na zbocze przy brzegu drzewa albo samolotu.
          if (now.a > 0.999 && nearest < 1e9 && nearest > span.x) return;
          vec4 spread = 1.25 * sqrt(max(square - mean * mean, 0.0)) + 0.004;
          float meters = cloud.x + min(0.5 * (cloud.y - cloud.x), 120.0);
          vec3 from = uTurn * vec3((vUv * 2.0 - 1.0) * uView, -1.0) * meters + uMoved;
          vec4 clip = uBefore * vec4(from, 1.0);
          vec2 at = clip.xy / clip.w * 0.5 + 0.5;
          if (clip.w <= 0.0 || any(lessThan(at, vec2(0.0))) || any(greaterThan(at, vec2(1.0)))) return;
          vec4 old = clamp(texture(uOld, at), max(lo, mean - spread), min(hi, mean + spread));
          vec2 oldSpan = texture(uOldSpan, at).rg;
          outColor = mix(now, old, uKeep);
          // początek i koniec uśredniamy tylko w obrębie tej samej chmury
          if (now.a < 0.98 && abs(oldSpan.x - span.x) < 0.1 * span.x + 60.0) outSecond.rg = mix(span, oldSpan, uKeep);
        }
      `,
      {
        uFresh,
        uFreshSpan,
        uOld: { value: null },
        uOldSpan: { value: null },
        uView: this.uView,
        uTurn: this.uTurn,
        uBefore: this.uBefore,
        uMoved: this.uMoved,
        uKeep: this.uKeep,
      },
      true,
    );

    this.mesh = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        // sprzętowe porównanie głębi działa osobno dla każdej próbki MSAA, więc brzeg samolotu przed chmurą zostaje gładki
        depthTest: true,
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
        blendSrcAlpha: ZeroFactor,
        blendDstAlpha: OneMinusSrcAlphaFactor,
        uniforms: { uVeilClouds: veil.uVeilClouds, uVeilSpan: veil.uVeilSpan, uDepthM, ...this.scene },
        vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.5, 1.0); }',
        fragmentShader: /* glsl */ `
          uniform highp sampler2D uVeilClouds, uVeilSpan, uDepthM;
          ${sceneDepthGlsl(renderer)}
          ${depthOfGlsl(renderer)}
          ${CLOUDS_PASS_GLSL}
          ${SCREEN_COLOR_GLSL}
          void main() {
            ivec2 pixel = ivec2(gl_FragCoord.xy);
            float meters = depthM(pixel);
            vec2 at = (vec2(pixel) - 0.5) * 0.5;
            ivec2 base = ivec2(floor(at)), last = textureSize(uVeilClouds, 0) - 1;
            vec2 part = at - vec2(base);
            vec4 sum = vec4(0.0);
            float weights = 0.0, start = 1e9;
            for (int i = 0; i < 4; i++) {
              ivec2 o = ivec2(i & 1, i >> 1), q = clamp(base + o, ivec2(0), last);
              vec4 cloud = texelFetch(uVeilClouds, q, 0);
              vec2 span = texelFetch(uVeilSpan, q, 0).rg;
              vec2 b = mix(1.0 - part, part, vec2(o));
              // promień, który skończył się na czymś bliższym, nie wie, co jest dalej
              float w = b.x * b.y * (texelFetch(uDepthM, q, 0).r > 0.95 * meters ? 1.0 : 1e-3) + 1e-6;
              // powierzchnię przed chmurą odrzuci porównanie głębi, a tę w środku zasłania tylko część przed nią
              float through = meters <= span.x ? cloud.a : cloudsPass(cloud.a, span, meters);
              float cover = 1.0 - through;
              sum += w * vec4(cloud.rgb * (cover / max(1.0 - cloud.a, 1e-3)), cover);
              weights += w;
              if (cloud.a < 0.995) start = min(start, span.x);
            }
            sum /= weights;
            if (sum.a < 0.003) discard;
            vec3 light = sum.rgb / sum.a;
            float cover = linearCover(min(sum.a, 1.0), screenShade(light));
            gl_FragColor = vec4(light * cover, cover);
            gl_FragDepth = depthOf(start);
          }
        `,
      }),
    );
    this.mesh.name = 'clouds_volume';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -0.25; // po nakładkach na grunt i cieniach, przed dymem i szybami
    this.mesh.onBeforeRender = (r, _scene, camera) => {
      this.render(r, camera as PerspectiveCamera);
    };
  }

  private known = false;
  private frame = 0;
  private readonly size = new Vector2();
  private readonly before = { position: new Vector3(), turn: new Quaternion(), drift: new Vector3(), clip: new Matrix4() };
  private readonly rotation = new Matrix4();

  private render(renderer: WebGLRenderer, camera: PerspectiveCamera): void {
    const target = renderer.getRenderTarget() as WebGLRenderTarget;
    const [w, h] = [Math.max(1, target.width >> 1), Math.max(1, target.height >> 1)];
    if (this.size.x !== w || this.size.y !== h) {
      this.size.set(w, h);
      for (const t of [this.depth, this.fresh, ...this.history]) t.setSize(w, h);
      this.known = false;
    }
    resolveDepth(renderer, target);
    setDepth(this.scene, target.depthTexture as DepthTexture, camera);

    const { elements } = camera.projectionMatrix;
    this.uView.value.set(1 / elements[0]!, 1 / elements[5]!);
    this.uCamera.value.setFromMatrixPosition(camera.matrixWorld);
    this.uTurn.value.setFromMatrix4(camera.matrixWorld);
    this.uPhase.value = (++this.frame * 0.61803399) % 1;
    const turn = camera.getWorldQuaternion(new Quaternion());
    const { before } = this;
    const cut = before.position.distanceTo(this.uCamera.value) > CUT_M || before.turn.angleTo(turn) > CUT_RAD;
    this.uKeep.value = this.known && !cut ? 1 - FRESH : 0;
    this.uBefore.value.copy(before.clip);
    // chmura, która jest teraz w `p`, była w `p` minus dryf; oba położenia liczone od swojej kamery
    this.uMoved.value.copy(this.uCamera.value).sub(before.position).sub(driftStep(this.drift, before.drift));

    const [old, next] = this.history;
    this.settle.material.uniforms.uOld!.value = old.textures[0];
    this.settle.material.uniforms.uOldSpan!.value = old.textures[1];
    const { autoClear } = renderer;
    renderer.autoClear = false; // każdy przebieg i tak zapisuje cały bufor
    this.halve.render(renderer, this.depth);
    this.march.render(renderer, this.fresh);
    this.settle.render(renderer, next);
    renderer.autoClear = autoClear;
    renderer.setRenderTarget(target);
    this.history = [next, old];
    veil.uVeilClouds.value = next.textures[0]!;
    veil.uVeilSpan.value = next.textures[1]!;
    veil.uVeilOn.value = true;

    before.position.copy(this.uCamera.value);
    before.turn.copy(turn);
    before.drift.copy(this.drift);
    before.clip.multiplyMatrices(camera.projectionMatrix, this.rotation.extractRotation(camera.matrixWorldInverse));
    this.known = true;
  }

  dispose(): void {
    for (const t of [this.depth, this.fresh, ...this.history]) t.dispose();
    for (const pass of [this.halve, this.march, this.settle]) pass.material.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    veil.uVeilOn.value = false;
    veil.uVeilClouds.value = veil.uVeilSpan.value = null;
  }
}

const step = new Vector3();
/** Ruch pola od poprzedniej klatki; dryf zawija się co `FIELD_M`. */
function driftStep(now: Vector3, before: Vector3): Vector3 {
  step.copy(now).sub(before);
  step.x -= FIELD_M * Math.round(step.x / FIELD_M);
  step.z -= FIELD_M * Math.round(step.z / FIELD_M);
  return step;
}

/** Kopiuje głębię z bufora MSAA do `depthTexture` w środku klatki; three robi to dopiero po ostatnim obiekcie. */
function resolveDepth(renderer: WebGLRenderer, target: WebGLRenderTarget): void {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const own = renderer.properties.get(target) as { __webglFramebuffer: WebGLFramebuffer; __webglMultisampledFramebuffer: WebGLFramebuffer };
  renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, own.__webglMultisampledFramebuffer);
  renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, own.__webglFramebuffer);
  gl.blitFramebuffer(0, 0, target.width, target.height, 0, 0, target.width, target.height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
  renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
}
