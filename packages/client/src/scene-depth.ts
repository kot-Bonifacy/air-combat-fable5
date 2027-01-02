import { type DepthTexture, type IUniform, type PerspectiveCamera, Vector2, type WebGLRenderer } from 'three';

// Odczyt głębi sceny we wszystkich trzech trybach bufora (app/graphics.ts, `pickDepthMode`).

export interface DepthUniforms {
  uDepth: IUniform<DepthTexture | null>;
  /** Zasięg kamery: najbliżej i najdalej [m]. */
  uRange: IUniform<Vector2>;
}

export function createDepthUniforms(): DepthUniforms {
  return { uDepth: { value: null }, uRange: { value: new Vector2(1, 1) } };
}

export function setDepth(uniforms: DepthUniforms, depth: DepthTexture, camera: PerspectiveCamera): void {
  uniforms.uDepth.value = depth;
  uniforms.uRange.value.set(camera.near, camera.far);
}

/** Odwrotność `depthM`: odległość [m] → wartość do `gl_FragDepth`. */
export function depthOfGlsl({ capabilities }: WebGLRenderer): string {
  const depth = capabilities.logarithmicDepthBuffer
    ? 'log2(m + 1.0) / log2(uRange.y + 1.0)'
    : capabilities.reversedDepthBuffer
      ? '(uRange.x * uRange.y / m - uRange.x) / (uRange.y - uRange.x)'
      : '(uRange.y - uRange.x * uRange.y / m) / (uRange.y - uRange.x)';
  return `float depthOf(float meters) { float m = clamp(meters, uRange.x, uRange.y); return ${depth}; }`;
}

/** `depthM(piksel)` = odległość [m] wzdłuż osi patrzenia; samo niebo ma `uRange.y`, bo nie zapisuje głębi. */
export function sceneDepthGlsl({ capabilities }: WebGLRenderer): string {
  const meters = capabilities.logarithmicDepthBuffer
    ? 'exp2(d * log2(uRange.y + 1.0)) - 1.0'
    : capabilities.reversedDepthBuffer
      ? 'uRange.x * uRange.y / (uRange.x + d * (uRange.y - uRange.x))'
      : 'uRange.x * uRange.y / (uRange.y - d * (uRange.y - uRange.x))';
  return /* glsl */ `
    uniform highp sampler2D uDepth;
    uniform vec2 uRange;
    float depthM(ivec2 pixel) {
      float d = texelFetch(uDepth, pixel, 0).r;
      return ${meters};
    }
    bool isSky(float meters) { return meters > 0.98 * uRange.y; }
  `;
}
