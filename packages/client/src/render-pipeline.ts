import {
  DepthTexture,
  FloatType,
  GLSL3,
  HalfFloatType,
  type IUniform,
  NearestFilter,
  type Object3D,
  type PerspectiveCamera,
  RawShaderMaterial,
  RGBAFormat,
  RGBFormat,
  type Scene,
  type Texture,
  UnsignedInt101111Type,
  Vector2,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { SunFlare } from './sun-flare';
import { DITHER_GLSL, TONE_MAPPING_GLSL } from './tone-mapping';

// Jedyna droga klatki na ekran (docs/grafika-v3-rtx.md, etap W1): scena rysuje się w świetle liniowym do bufora HDR,
// a ostatni przebieg zamienia je na barwy ekranu. Własny bufor zamiast wbudowanego `WebGLOutput` z three, bo tamten ma
// 24-bitową głębię (odwrócona potrzebuje zmiennoprzecinkowej) i nie wygładza krawędzi.

const MSAA_SAMPLES = 4;

export interface RenderPipeline {
  /** Rysuje całą klatkę na ekran. Bufor sam dopasowuje się do rozmiaru ekranu. */
  render(scene: Scene, camera: PerspectiveCamera): void;
  /** Sama obróbka ostatnio narysowanej sceny, bez niej; osobno tylko do pomiaru kosztu. */
  finish(camera: PerspectiveCamera): void;
  /** `true` = 16 bitów na kanał, `false` = 32 bity na piksel, tyle co zwykły ekran (wtedy `world.ts` odszumia niebo). */
  setHdr(hdr: boolean): void;
  /**
   * Kompiluje shadery obiektu poza klatką. `renderer.compileAsync` wprost przygotowałby je do rysowania na ekran,
   * czyli inne niż te, których użyje klatka.
   */
  compileAsync(object: Object3D, camera: PerspectiveCamera, scene: Scene): Promise<void>;
}

function createTarget(hdr: boolean): WebGLRenderTarget {
  return new WebGLRenderTarget(1, 1, {
    format: hdr ? RGBAFormat : RGBFormat,
    type: hdr ? HalfFloatType : UnsignedInt101111Type,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
    samples: MSAA_SAMPLES,
    depthTexture: new DepthTexture(1, 1, FloatType),
  });
}

export function createRenderPipeline(renderer: WebGLRenderer, startHdr: boolean): RenderPipeline {
  let hdr = startHdr;
  let target = createTarget(hdr);
  const size = new Vector2();

  const uFrame: IUniform<Texture | null> = { value: null };
  const output = new FullScreenQuad(
    new RawShaderMaterial({
      glslVersion: GLSL3,
      depthTest: false,
      depthWrite: false,
      uniforms: { uFrame },
      vertexShader: /* glsl */ `
        in vec3 position;
        void main() {
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform highp sampler2D uFrame;
        out vec4 outColor;
        ${DITHER_GLSL}
        ${TONE_MAPPING_GLSL}
        void main() {
          vec3 light = clamp(texelFetch(uFrame, ivec2(gl_FragCoord.xy), 0).rgb, 0.0, 1000.0);
          vec3 c = toneMapped(light);
          c = mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, 12.92 * c, vec3(lessThanEqual(c, vec3(0.0031308))));
          outColor = vec4(c + (dither() - 0.5) / 255.0, 1.0);
        }
      `,
    }),
  );
  const flare = new SunFlare(renderer.capabilities.reversedDepthBuffer ? 0 : 1);

  const finish = (camera: PerspectiveCamera): void => {
    uFrame.value = target.texture;
    renderer.setRenderTarget(null);
    output.render(renderer);
    const { autoClear } = renderer;
    renderer.autoClear = false;
    flare.render(renderer, camera, target.depthTexture!);
    renderer.autoClear = autoClear;
  };

  return {
    render(scene, camera) {
      renderer.getDrawingBufferSize(size);
      if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      finish(camera);
    },
    finish,
    setHdr(next) {
      if (next === hdr) return;
      hdr = next;
      target.dispose();
      target = createTarget(hdr);
    },
    async compileAsync(object, camera, scene) {
      const before = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      const compiled = renderer.compileAsync(object, camera, scene);
      renderer.setRenderTarget(before); // wersję shaderów three wybiera od razu, czeka tylko na kartę
      await compiled;
    },
  };
}
