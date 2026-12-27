import {
  GLSL3,
  type IUniform,
  LinearFilter,
  NearestFilter,
  type PixelFormat,
  RawShaderMaterial,
  type TextureDataType,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/** Przebieg na całym ekranie: shader dostaje `vUv` i zapisuje `outColor`. */
export class FullScreenPass {
  readonly material: RawShaderMaterial;
  private readonly quad: FullScreenQuad;

  constructor(fragmentShader: string, uniforms: Record<string, IUniform>) {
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
      fragmentShader: `precision highp float;\nin highp vec2 vUv;\nout vec4 outColor;\n${fragmentShader}`,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  render(renderer: WebGLRenderer, target: WebGLRenderTarget | null): void {
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
  }
}

/** Bufor pośredni bez głębi; `smooth` = odczyt z wygładzaniem między pikselami. */
export function passTarget(format: PixelFormat, type: TextureDataType, smooth: boolean): WebGLRenderTarget {
  const filter = smooth ? LinearFilter : NearestFilter;
  return new WebGLRenderTarget(1, 1, { format, type, minFilter: filter, magFilter: filter, depthBuffer: false });
}
