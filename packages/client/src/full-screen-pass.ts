import {
  BufferGeometry,
  GLSL3,
  type IUniform,
  LinearFilter,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  type PixelFormat,
  RawShaderMaterial,
  type TextureDataType,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/** Przebiegi, które jeszcze ani razu nie rysowały. */
const unused = new Set<FullScreenPass>();

/** Przebieg na całym ekranie: shader dostaje `vUv` i zapisuje `outColor` (a przy `second` także `outSecond`, do drugiej tekstury bufora). */
export class FullScreenPass {
  readonly material: RawShaderMaterial;
  private readonly quad: FullScreenQuad;

  constructor(fragmentShader: string, uniforms: Record<string, IUniform>, second = false) {
    this.material = new RawShaderMaterial({
      glslVersion: GLSL3,
      depthTest: false,
      depthWrite: false,
      uniforms,
      vertexShader: /* glsl */ `
        in vec3 position;
        out highp vec2 vUv;
        void main() {
          vUv = position.xy * 0.5 + 0.5;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `precision highp float;\nin highp vec2 vUv;\nlayout(location = 0) out vec4 outColor;\n${second ? 'layout(location = 1) out vec4 outSecond;\n' : ''}${fragmentShader}`,
    });
    this.quad = new FullScreenQuad(this.material);
    unused.add(this);
  }

  /** `layer` = warstwa bufora 3D. */
  render(renderer: WebGLRenderer, target: WebGLRenderTarget | null, layer = 0): void {
    unused.delete(this);
    renderer.setRenderTarget(target, layer);
    this.quad.render(renderer);
  }

  /** Zleca karcie kompilację wszystkich przebiegów, których jeszcze nie było; `screen` = ten jeden, który rysuje na ekran. */
  static compileUnused(renderer: WebGLRenderer, into: WebGLRenderTarget, screen: FullScreenPass): Promise<unknown>[] {
    const before = renderer.getRenderTarget();
    const jobs = [...unused].map((pass) => {
      renderer.setRenderTarget(pass === screen ? null : into); // od celu zależy wersja shadera
      const mesh = new Mesh(new BufferGeometry(), pass.material);
      return renderer.compileAsync(mesh, new OrthographicCamera());
    });
    renderer.setRenderTarget(before);
    unused.clear();
    return jobs;
  }
}

/** Bufor pośredni bez głębi; `smooth` = odczyt z wygładzaniem między pikselami. */
export function passTarget(format: PixelFormat, type: TextureDataType, smooth: boolean): WebGLRenderTarget {
  const filter = smooth ? LinearFilter : NearestFilter;
  return new WebGLRenderTarget(1, 1, { format, type, minFilter: filter, magFilter: filter, depthBuffer: false });
}
