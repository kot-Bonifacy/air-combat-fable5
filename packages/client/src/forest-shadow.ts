import {
  AddEquation,
  BufferGeometry,
  OrthographicCamera,
  Color,
  CustomBlending,
  DataTexture,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  type InterleavedBufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OneFactor,
  OneMinusSrcColorFactor,
  RGFormat,
  Scene,
  ShaderMaterial,
  type Texture,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { FOREST_SHADOW_HALF_M } from './forest-layout';
import { SUN_DIR } from './island-light';
import { FRAME_GLSL, type TreeFrames } from './plant-material';

// Cienie drzew, krzewów i głazów na gruncie (docs/grafika-v3-rtx.md, etap W10). Karta rysuje je raz, po posadzeniu lasu: obrazek
// drzewa zwrócony do słońca, zrzucony wzdłuż promieni na pochyłość stoku, daje cień o prawdziwym kształcie i długości.
// Kanał R = cień słońca, G = korony nad gruntem (pod nimi widać mniej nieba, a z gęstości wynika, jak ciemno jest w lesie).

/** Tyle z cienia zostaje w R: korona nie jest szczelna. */
const CROWN_SHADE = 0.95;
/** Na stoku, który opada jak promienie słońca, cień ciągnąłby się bez końca. */
const LONGEST = 0.13;

/** Dwa kwadraty na roślinę: z = 0 to cień, z = 1 to plama pod koroną. */
function twoQuads(): BufferGeometry {
  const corners = [-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5];
  const at = [0, 1].flatMap((z) => [0, 1, 2, 3].flatMap((i) => [corners[2 * i]!, corners[2 * i + 1]!, z]));
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(at, 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  return geometry;
}

const f = (v: number): string => v.toFixed(5);

function shadowMaterial(cards: Texture | null, frames: TreeFrames): ShaderMaterial {
  return new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    side: 2,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcColorFactor, // cienie nakładają się jak kolejne warstwy i nigdy nie przekraczają pełnego
    defines: cards ? { TREES: '' } : {},
    uniforms: { uMap: { value: cards }, uFrames: { value: frames.map((t) => new Vector3(t.frameM, t.heightM, t.radiusM)) } },
    vertexShader: /* glsl */ `
      #include <common>
      attribute vec4 iPlace, iLook;
      attribute float iRise; // o ile metrów na metr wznosi się grunt w stronę, w którą pada cień
      varying vec2 vAt;
      flat varying float vPart;
      flat varying vec2 vCell;
      const vec3 SUN = vec3(${SUN_DIR.toArray().map(f).join(', ')});
      ${FRAME_GLSL}
      #ifdef TREES
        uniform vec3 uFrames[${String(Math.max(1, frames.length))}];
      #endif
      void main() {
        vAt = position.xy;
        vPart = position.z;
        vCell = vec2(0.0);
        #ifdef TREES
          vec3 frame = uFrames[int(iLook.w + 0.5)] * iPlace.w;
          vec3 local = vec3(SUN.x * iLook.x - SUN.z * iLook.y, SUN.y, SUN.z * iLook.x + SUN.x * iLook.y);
          vec3 D, R, U;
          pickFrame(local, iLook.w, 0.0, D, R, U, vCell);
          float blob = 0.42 * frame.x;
        #else
          vec2 frame = vec2(2.8, 1.8) * iPlace.w;
          float blob = 3.4 * iPlace.w;
        #endif
        vec2 off;
        if (position.z > 0.5) off = position.xy * blob;
        else {
          vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), SUN));
          vec3 p = vec3(0.0, 0.5 * frame.y, 0.0) + (right * position.x + cross(SUN, right) * position.y) * frame.x;
          float flatSun = length(SUN.xz);
          vec2 away = -SUN.xz / flatSun;
          float reach = (p.y - iRise * dot(p.xz, away)) / max(SUN.y + iRise * flatSun, ${f(LONGEST)});
          off = p.xz - SUN.xz * reach;
        }
        gl_Position = vec4((iPlace.xz + off) / ${f(FOREST_SHADOW_HALF_M)}, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      uniform sampler2D uMap;
      varying vec2 vAt;
      flat varying float vPart;
      flat varying vec2 vCell;
      ${FRAME_GLSL}
      void main() {
        float round = 1.0 - smoothstep(0.3, 1.0, 2.0 * length(vAt));
        float shade = round;
        #ifdef TREES
          if (vPart < 0.5) shade = smoothstep(0.2, 0.6, texture2D(uMap, frameUv(vCell, vAt + 0.5)).a);
        #endif
        gl_FragColor = vPart < 0.5 ? vec4(${f(CROWN_SHADE)} * shade, 0.0, 0.0, 1.0) : vec4(0.0, 0.9 * round, 0.0, 1.0);
      }
    `,
  });
}

/** Rośliny do narysowania: bufor instancji taki jak w `forest.ts` i wznoszenie gruntu w stronę cienia. */
export interface ShadowCaster {
  place: InterleavedBufferAttribute;
  look: InterleavedBufferAttribute;
  rise: Float32Array;
}

export class ForestShadow {
  /** Uniform wspólny dla gruntu i roślin. */
  readonly uniform: { value: Texture };
  private target: WebGLRenderTarget | null = null;

  constructor(private readonly renderer: WebGLRenderer) {
    const none = new DataTexture(new Uint8Array(4), 1, 1);
    none.needsUpdate = true;
    this.uniform = { value: none };
  }

  paint(px: number, trees: ShadowCaster, small: ShadowCaster, cards: Texture, frames: TreeFrames): void {
    const { renderer } = this;
    const size = Math.min(px, renderer.capabilities.maxTextureSize);
    if (this.target?.width !== size) {
      this.target?.dispose();
      this.target = new WebGLRenderTarget(size, size, {
        format: RGFormat,
        depthBuffer: false,
        generateMipmaps: true,
        minFilter: LinearMipmapLinearFilter,
        magFilter: LinearFilter,
        anisotropy: size > 2048 ? 8 : 1,
      });
      this.uniform.value = this.target.texture;
    }
    const scene = new Scene();
    const quads = twoQuads();
    for (const [caster, map] of [[trees, cards], [small, null]] as const) {
      const geometry = new InstancedBufferGeometry();
      geometry.index = quads.index;
      geometry.setAttribute('position', quads.getAttribute('position'));
      geometry.setAttribute('iPlace', caster.place);
      geometry.setAttribute('iLook', caster.look);
      geometry.setAttribute('iRise', new InstancedBufferAttribute(caster.rise, 1));
      geometry.instanceCount = caster.rise.length;
      const mesh = new Mesh(geometry, shadowMaterial(map, map ? frames : []));
      mesh.frustumCulled = false;
      mesh.visible = caster.rise.length > 0;
      scene.add(mesh);
    }
    const before = { target: renderer.getRenderTarget(), color: renderer.getClearColor(new Color()), alpha: renderer.getClearAlpha() };
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, new OrthographicCamera());
    renderer.setRenderTarget(before.target);
    renderer.setClearColor(before.color, before.alpha);
    for (const mesh of scene.children as Mesh<InstancedBufferGeometry, ShaderMaterial>[]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
