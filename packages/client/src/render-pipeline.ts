import {
  DepthTexture,
  FloatType,
  HalfFloatType,
  type IUniform,
  LinearFilter,
  Matrix3,
  Matrix4,
  type Object3D,
  type PerspectiveCamera,
  Quaternion,
  RGBAFormat,
  RGBFormat,
  type Scene,
  type Texture,
  UnsignedInt101111Type,
  Vector2,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { AmbientOcclusion, OCCLUSION_GLSL } from './ambient-occlusion';
import { Bloom } from './bloom';
import { installPlaneMark } from './frame-alpha';
import { frameDepth } from './frame-depth';
import { FullScreenPass } from './full-screen-pass';
import type { QualityPreset } from './graphics-quality';
import { dropHotAir, HeatHaze } from './heat-haze';
import { SUN_DIR } from './island-light';
import { LENS_DROPS_GLSL } from './lens-drops';
import { MOTION_BLUR_GLSL, shutterTurn } from './motion-blur';
import { createDepthUniforms, sceneDepthGlsl, setDepth } from './scene-depth';
import { SunFlare } from './sun-flare';
import { SUN_RAYS_GLSL, SunRays } from './sun-rays';
import { COLOR_GRADE_GLSL, DITHER_GLSL, TONE_MAPPING_GLSL } from './tone-mapping';

// Jedyna droga klatki na ekran (docs/grafika-v3-rtx.md, etapy W1 i W3): scena rysuje się w świetle liniowym do bufora HDR,
// z niego i z głębi powstają efekty, a ostatni przebieg składa całość i zamienia na barwy ekranu. Własny bufor zamiast
// wbudowanego `WebGLOutput` z three, bo tamten ma 24-bitową głębię (odwrócona potrzebuje zmiennoprzecinkowej) i nie wygładza
// krawędzi.

const MSAA_SAMPLES = 4;
/** Udział poświaty w obrazie. */
const BLOOM_GAIN = 0.35;

/** To, co z presetu dotyczy obrazu. */
export type PipelinePreset = Pick<QualityPreset, 'hdr' | 'bloom' | 'depthEffects' | 'motionBlur'>;

export interface RenderPipeline {
  /** Rysuje całą klatkę na ekran. Bufor sam dopasowuje się do rozmiaru ekranu. */
  render(scene: Scene, camera: PerspectiveCamera): void;
  /** Sama obróbka ostatnio narysowanej sceny, bez niej; osobno tylko do pomiaru kosztu. */
  finish(camera: PerspectiveCamera): void;
  setPreset(preset: PipelinePreset): void;
  /** Rozmycie ruchu w tej chwili: wołający wyłącza je przy lunecie, w menu i gdy gracz go nie chce. Działa tylko na „ultra”. */
  motionBlur: boolean;
  /** Krople na obiektywie [0..1]. */
  wetness: number;
  /**
   * Kompiluje shadery obiektu poza klatką. `renderer.compileAsync` wprost przygotowałby je do rysowania na ekran,
   * czyli inne niż te, których użyje klatka.
   */
  compileAsync(object: Object3D, camera: PerspectiveCamera, scene: Scene): Promise<void>;
  /**
   * Kompiluje naraz shadery całej sceny i obróbki obrazu. Przy pierwszym wejściu do gry pierwsza klatka czekałaby na nie
   * po kolei ponad 10 s, bo karta kompiluje równolegle tylko to, co dostanie razem.
   */
  warmUp(scene: Scene, camera: PerspectiveCamera): Promise<void>;
}

/** `hdr` = 16 bitów na kanał; bez niego 32 bity na piksel, tyle co zwykły ekran (wtedy `world.ts` odszumia niebo). */
function createTarget(hdr: boolean): WebGLRenderTarget {
  return new WebGLRenderTarget(1, 1, {
    format: hdr ? RGBAFormat : RGBFormat,
    type: hdr ? HalfFloatType : UnsignedInt101111Type,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    samples: MSAA_SAMPLES,
    depthTexture: new DepthTexture(1, 1, FloatType),
  });
}

export function createRenderPipeline(renderer: WebGLRenderer, preset: PipelinePreset): RenderPipeline {
  installPlaneMark();
  let target: WebGLRenderTarget;
  let bloom: Bloom | null = null;
  let occlusion: AmbientOcclusion | null = null;
  let rays: SunRays | null = null;
  let haze: HeatHaze | null = null;
  let canBlur = false;
  const size = new Vector2();

  const uFrame: IUniform<Texture | null> = { value: null };
  const uBloom: IUniform<Texture | null> = { value: null };
  const uOpen: IUniform<Texture | null> = { value: null };
  const uHaze: IUniform<Texture | null> = { value: null };
  const uHazy: IUniform<boolean> = { value: false };
  const uRays: IUniform<Texture | null> = { value: null };
  const uRayStrength: IUniform<number> = { value: 0 };
  /** Kierunek do słońca w układzie kamery. */
  const uSunDir: IUniform<Vector3> = { value: new Vector3() };
  /** Połowa kadru w odległości 1 m [m]. */
  const uView: IUniform<Vector2> = { value: new Vector2() };
  const uTurn: IUniform<Matrix3> = { value: new Matrix3() };
  const uMoving: IUniform<boolean> = { value: false };
  const uWet: IUniform<number> = { value: 0 };
  const uDropTime: IUniform<number> = { value: 0 };
  const depth = createDepthUniforms();
  const output = new FullScreenPass(
    /* glsl */ `
      uniform highp sampler2D uFrame;
      uniform vec2 uView;
      ${DITHER_GLSL}
      ${TONE_MAPPING_GLSL}
      ${COLOR_GRADE_GLSL}
      ${LENS_DROPS_GLSL}
      #ifdef BLOOM
        uniform sampler2D uBloom;
      #endif
      #ifdef DEPTH_EFFECTS
        uniform sampler2D uHaze;
        uniform bool uHazy;
        ${sceneDepthGlsl(renderer)}
        ${MOTION_BLUR_GLSL}
        ${OCCLUSION_GLSL}
        ${SUN_RAYS_GLSL}
      #endif
      void main() {
        ivec2 pixel = ivec2(gl_FragCoord.xy);
        vec2 at = vUv;
        float rim = 1.0;
        if (uWet > 0.0) {
          vec3 drop = lensDrops(vUv, uView.x / uView.y);
          at = clamp(vUv + drop.xy, 0.0, 0.9999);
          rim = drop.z;
          pixel = ivec2(at * vec2(textureSize(uFrame, 0)));
        }
        #ifdef DEPTH_EFFECTS
          if (uHazy) {
            vec2 hot = texture(uHaze, vUv).rg;
            if (dot(hot, hot) > 1e-9) {
              at = clamp(at + hot * vec2(uView.y / uView.x, 1.0), 0.0, 0.9999);
              pixel = ivec2(at * vec2(textureSize(uFrame, 0)));
            }
          }
        #endif
        vec4 frame = clamp(texelFetch(uFrame, pixel, 0), 0.0, 1000.0);
        vec3 light = frame.rgb;
        #ifdef DEPTH_EFFECTS
          float meters = depthM(pixel);
          vec3 dir = vec3((at * 2.0 - 1.0) * uView, -1.0);
          light = blurred(frame, pixel, dir);
          if (!isSky(meters)) light *= openness(pixel, meters, dot(light, vec3(0.2126, 0.7152, 0.0722)), frame.a);
          if (uRayStrength > 0.0) light = withRays(light, meters, normalize(dir), frame.a);
        #endif
        #ifdef BLOOM
          light += ${BLOOM_GAIN.toFixed(2)} * texture(uBloom, at).rgb;
        #endif
        light *= rim;
        vec3 c = toneMapped(light);
        c = mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, 12.92 * c, vec3(lessThanEqual(c, vec3(0.0031308))));
        outColor = vec4(graded(c) + (dither() - 0.5) / 255.0, 1.0);
      }
    `,
    { uFrame, uBloom, uOpen, uHaze, uHazy, uRays, uRayStrength, uSunDir, uView, uTurn, uMoving, uWet, uDropTime, ...depth },
  );
  const flare = new SunFlare(renderer.capabilities.reversedDepthBuffer ? 0 : 1);

  const setPreset = (next: PipelinePreset): void => {
    for (const old of [target, bloom, occlusion, rays, haze]) old?.dispose();
    target = createTarget(next.hdr);
    bloom = next.bloom ? new Bloom() : null;
    const fine = next.depthEffects > 1;
    occlusion = next.depthEffects ? new AmbientOcclusion(renderer, fine) : null;
    rays = next.depthEffects ? new SunRays(renderer, fine) : null;
    haze = next.depthEffects ? new HeatHaze(renderer, depth) : null;
    uRays.value = rays?.texture ?? null;
    uRayStrength.value = 0;
    canBlur = next.motionBlur;
    output.material.defines = { ...(bloom && { BLOOM: '' }), ...(occlusion && { DEPTH_EFFECTS: '' }) };
    output.material.needsUpdate = true;
  };
  setPreset(preset);

  const turnBefore = new Quaternion();
  const turnNow = new Quaternion();
  const turn = new Quaternion();
  const turnMatrix = new Matrix4();
  let lastMs = 0;
  let blurOn = true;
  /** Obrót kamery od poprzedniej klatki, także wtedy, gdy rozmycie jest wyłączone: po włączeniu nie może widzieć skoku. */
  const trackCamera = (camera: PerspectiveCamera): void => {
    const now = performance.now();
    camera.getWorldQuaternion(turnNow);
    shutterTurn(turnBefore, turnNow, (now - lastMs) / 1000, turn);
    uMoving.value = canBlur && blurOn && turn.w < 1 - 1e-9;
    uTurn.value.setFromMatrix4(turnMatrix.makeRotationFromQuaternion(turn));
    turnBefore.copy(turnNow);
    lastMs = now;
  };

  const finish = (camera: PerspectiveCamera): void => {
    const frame = target.texture;
    const depthTexture = target.depthTexture!;
    uDropTime.value = (performance.now() / 1000) % 3600;
    const { elements } = camera.projectionMatrix;
    uView.value.set(1 / elements[0]!, 1 / elements[5]!);
    uSunDir.value.copy(SUN_DIR).transformDirection(camera.matrixWorldInverse);
    setDepth(depth, depthTexture, camera);
    if (occlusion) uOpen.value = occlusion.render(renderer, depthTexture, camera);
    if (rays) uRayStrength.value = rays.render(renderer, frame, depthTexture, camera);
    uHaze.value = haze?.render(renderer, camera) ?? null;
    uHazy.value = uHaze.value !== null;
    dropHotAir();
    if (bloom) uBloom.value = bloom.render(renderer, frame);
    uFrame.value = frame;
    output.render(renderer, null);
    const { autoClear } = renderer;
    renderer.autoClear = false;
    flare.render(renderer, camera, frame, depthTexture);
    renderer.autoClear = autoClear;
  };

  return {
    render(scene, camera) {
      renderer.getDrawingBufferSize(size);
      if (target.width !== size.x || target.height !== size.y)
        for (const buffer of [target, bloom, occlusion, rays, haze]) buffer?.setSize(size.x, size.y);
      trackCamera(camera);
      frameDepth.begin();
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      finish(camera);
    },
    finish,
    setPreset,
    get motionBlur() {
      return blurOn;
    },
    set motionBlur(on) {
      blurOn = on;
    },
    get wetness() {
      return uWet.value;
    },
    set wetness(wet) {
      uWet.value = wet;
    },
    async compileAsync(object, camera, scene) {
      const before = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      const compiled = renderer.compileAsync(object, camera, scene);
      renderer.setRenderTarget(before); // wersję shaderów three wybiera od razu, czeka tylko na kartę
      await compiled;
    },
    async warmUp(everything, camera) {
      await Promise.all([this.compileAsync(everything, camera, everything), ...FullScreenPass.compileUnused(renderer, target, output)]);
    },
  };
}
