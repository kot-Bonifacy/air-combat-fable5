import {
  CustomBlending,
  DynamicDrawUsage,
  GLSL3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  MaxEquation,
  Mesh,
  OneFactor,
  OrthographicCamera,
  type PixelFormat,
  PlaneGeometry,
  RawShaderMaterial,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  Scene,
  UnsignedByteType,
  Vector4,
  WebGL3DRenderTarget,
  type WebGLRenderer,
} from 'three';
import type { CloudPuff } from './clouds';
import { CLOUD_FIELD_HALF_M, CLOUD_SIGMA_GLSL, type CloudFiles, FIELD_M, SHAPE, SHAPE_HALF, shapeOf } from './cloud-volume';
import { FullScreenPass } from './full-screen-pass';
import { SUN_DIR } from './island-light';

// Całe pole chmur w jednej teksturze 3D: kłęby dryfują razem, a na brzegu pola zawijają się, więc wzór powtarza się co 22 km i wystarczy
// złożyć go raz. Osobna, rzadsza tekstura mówi, ile słońca i nieba dochodzi w głąb i jak daleko jest do najbliższego kłębu.

/** Najniższy i najwyższy punkt, do którego sięga jakikolwiek kłąb [m]. */
export const FIELD_Y = [90, 2_130] as const;
const DENSE = { side: 1024, layers: 104 };
const COARSE = { side: 256, layers: 52 };
/** Odległość do kłębu zapisana jako 1 [m]. */
export const GAP_MAX_M = 1_500;
/** Światło jest zapisane jako przejście przez piątą część drogi optycznej: inaczej głębokie cienie zlałyby się w zero. */
export const LIGHT_SHARE = 0.2;

const f = (v: number): string => v.toFixed(4);
const HEIGHT_M = FIELD_Y[1] - FIELD_Y[0];

/** Punkt (z odjętym dryfem) → miejsce w teksturach pola. */
export const FIELD_AT_GLSL = /* glsl */ `
  vec3 fieldAt(vec3 p) {
    return vec3(p.xz / ${f(FIELD_M)} + 0.5, (p.y - ${f(FIELD_Y[0])}) / ${f(HEIGHT_M)});
  }
`;

export class CloudVolumes {
  private readonly dense = volume(DENSE, RedFormat);
  private readonly coarse = volume(COARSE, RGBAFormat);
  readonly shape = this.dense.texture;
  /** r = słońce, g = niebo, b = odległość do najbliższego kłębu. */
  readonly light = this.coarse.texture;

  constructor(private readonly files: CloudFiles) {}

  /** Składa pole z bieżących położeń kłębów; od tej chwili liczy się dryf. */
  bake(renderer: WebGLRenderer, puffs: readonly CloudPuff[]): void {
    const { autoClear } = renderer;
    renderer.autoClear = true;
    this.placeShapes(renderer, puffs);
    this.spreadLight(renderer, puffs);
    renderer.autoClear = autoClear;
    renderer.setRenderTarget(null);
    this.files.shapes.dispose(); // z karty; kopia w pamięci zostaje na wypadek utraty kontekstu
  }

  private placeShapes(renderer: WebGLRenderer, puffs: readonly CloudPuff[]): void {
    const geometry = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(1, 1);
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.getAttribute('position'));
    const most = puffs.length * 4; // kłąb na rogu pola pojawia się po wszystkich czterech stronach
    const place = new InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(DynamicDrawUsage);
    const look = new InstancedBufferAttribute(new Float32Array(most * 2), 2).setUsage(DynamicDrawUsage);
    geometry.setAttribute('iPlace', place);
    geometry.setAttribute('iLook', look);
    const material = new RawShaderMaterial({
      glslVersion: GLSL3,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: CustomBlending,
      blendEquation: MaxEquation,
      blendSrc: OneFactor,
      blendDst: OneFactor,
      uniforms: { uShapes: { value: this.files.shapes }, uY: { value: 0 } },
      vertexShader: /* glsl */ `
        precision highp float;
        in vec3 position;
        in vec4 iPlace; // x, y, z, szerokość
        in vec2 iLook; // bryła, ćwierci obrotu
        out vec2 vFrom;
        flat out vec4 vPlace;
        flat out vec2 vLook;
        void main() {
          vFrom = position.xy * iPlace.w;
          vPlace = iPlace;
          vLook = iLook;
          gl_Position = vec4((iPlace.xz + vFrom) / ${f(FIELD_M / 2)}, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        precision highp sampler3D;
        uniform sampler3D uShapes;
        uniform float uY;
        in vec2 vFrom;
        flat in vec4 vPlace;
        flat in vec2 vLook;
        out vec4 outColor;
        void main() {
          vec2 h = vLook.y < 0.5 ? vFrom : vLook.y < 1.5 ? vec2(vFrom.y, -vFrom.x) : vLook.y < 2.5 ? -vFrom : vec2(-vFrom.y, vFrom.x);
          vec3 at = vec3(h, uY - vPlace.y) / vPlace.w / (2.0 * vec3(${f(SHAPE_HALF[0])}, ${f(SHAPE_HALF[2])}, ${f(SHAPE_HALF[1])})) + 0.5;
          if (any(lessThan(at, vec3(0.0))) || any(greaterThan(at, vec3(1.0)))) discard;
          at.z = (vLook.x + clamp(at.z, ${f(0.5 / SHAPE.h)}, ${f(1 - 0.5 / SHAPE.h)})) / ${f(SHAPE.count)};
          outColor = vec4(textureLod(uShapes, at, 0.0).r);
        }
      `,
    });
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    const scene = new Scene().add(mesh);
    const camera = new OrthographicCamera();
    for (let layer = 0; layer < DENSE.layers; layer++) {
      const y = FIELD_Y[0] + ((layer + 0.5) / DENSE.layers) * HEIGHT_M;
      let n = 0;
      puffs.forEach(({ position: p, sizeM }, i) => {
        if (Math.abs(y - p.y) > SHAPE_HALF[1] * sizeM) return;
        const { variant, turn } = shapeOf(i);
        const sides = (v: number): number[] => [v, v > 0 ? v - FIELD_M : v + FIELD_M].filter((c) => Math.abs(c) < CLOUD_FIELD_HALF_M + sizeM / 2);
        for (const x of sides(p.x))
          for (const z of sides(p.z)) {
            place.setXYZW(n, x, p.y, z, sizeM);
            look.setXY(n++, variant, turn);
          }
      });
      geometry.instanceCount = n;
      place.needsUpdate = look.needsUpdate = true;
      material.uniforms.uY!.value = y;
      renderer.setRenderTarget(this.dense, layer);
      renderer.render(scene, camera);
    }
    geometry.dispose();
    quad.dispose();
    material.dispose();
  }

  private spreadLight(renderer: WebGLRenderer, puffs: readonly CloudPuff[]): void {
    const uY = { value: 0 };
    const pass = new FullScreenPass(
      /* glsl */ `
        precision highp sampler3D;
        uniform sampler3D uShape;
        uniform vec4 uPuffs[${String(puffs.length)}];
        uniform float uTurned[${String(puffs.length)}];
        uniform float uY;
        const vec3 SUN = vec3(${SUN_DIR.toArray().map(f).join(', ')});
        ${FIELD_AT_GLSL}
        ${CLOUD_SIGMA_GLSL}
        float depthAlong(vec3 p, vec3 dir, int steps, float stepM) {
          float sum = 0.0;
          for (int i = 0; i < steps; i++) sum += cloudSigma(textureLod(uShape, fieldAt(p + dir * (float(i) + 0.5) * stepM), 0.0).r, 0.5);
          return sum * stepM;
        }
        void main() {
          vec3 p = vec3((vUv.x - 0.5) * ${f(FIELD_M)}, uY, (vUv.y - 0.5) * ${f(FIELD_M)});
          float gap = ${f(GAP_MAX_M)};
          for (int i = 0; i < ${String(puffs.length)}; i++) {
            vec3 d = p - uPuffs[i].xyz;
            d.xz -= ${f(FIELD_M)} * round(d.xz / ${f(FIELD_M)});
            vec3 half_ = uPuffs[i].w * (uTurned[i] > 0.5 ? vec3(${f(SHAPE_HALF[2])}, ${f(SHAPE_HALF[1])}, ${f(SHAPE_HALF[0])}) : vec3(${SHAPE_HALF.map(f).join(', ')}));
            gap = min(gap, length(max(abs(d) - half_, 0.0)));
          }
          float sun = depthAlong(p, SUN, 28, 50.0);
          float sky = 0.0;
          for (int i = 0; i < 5; i++) {
            float a = 6.2832 * float(i) / 4.0;
            vec3 dir = i == 4 ? vec3(0.0, 1.0, 0.0) : normalize(vec3(cos(a), 0.7, sin(a)));
            sky += 0.2 * exp(-0.3 * depthAlong(p, dir, 8, 50.0));
          }
          outColor = vec4(exp(-${f(LIGHT_SHARE)} * sun), sky, gap / ${f(GAP_MAX_M)}, 1.0);
        }
      `,
      {
        uShape: { value: this.shape },
        uPuffs: { value: puffs.map(({ position: p, sizeM }) => new Vector4(p.x, p.y, p.z, sizeM)) },
        uTurned: { value: puffs.map((_, i) => shapeOf(i).turn % 2) },
        uY,
      },
    );
    for (let layer = 0; layer < COARSE.layers; layer++) {
      uY.value = FIELD_Y[0] + ((layer + 0.5) / COARSE.layers) * HEIGHT_M;
      pass.render(renderer, this.coarse, layer);
    }
    pass.material.dispose();
  }

  dispose(): void {
    this.dense.dispose();
    this.coarse.dispose();
  }
}

/** Zapas odległości do kłębu: punkt między oczkami rzadkiej tekstury może leżeć bliżej niż one [m]. */
export const GAP_SLACK_M = Math.hypot(FIELD_M / COARSE.side, FIELD_M / COARSE.side, HEIGHT_M / COARSE.layers) + GAP_MAX_M / 255;

function volume({ side, layers }: { side: number; layers: number }, format: PixelFormat): WebGL3DRenderTarget {
  return new WebGL3DRenderTarget(side, side, layers, {
    format,
    type: UnsignedByteType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    wrapS: RepeatWrapping,
    wrapT: RepeatWrapping,
    depthBuffer: false,
  });
}
