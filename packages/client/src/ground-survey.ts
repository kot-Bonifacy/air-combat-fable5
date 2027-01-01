import {
  DataTexture,
  FloatType,
  HalfFloatType,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  RedFormat,
  Scene,
  type ShaderMaterial,
  type Texture,
  Vector3,
  Vector4,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import type { IslandMaterial } from './island-material';
import { RELIEF_STEP_M } from './island-relief';
import { type DrawnTerrain, drawnTerrainHeightM } from './wreck-pose';

// Mapa gruntu wokół kamery widziana z góry (docs/grafika-v3-rtx.md, etap W11): shader wyspy zapisuje w niej barwę, światło i to, co
// w danym miejscu leży. Czyta ją trawa, więc rośnie dokładnie tam, gdzie widać łąkę, i ma jej barwę.

/** Najwięcej miejsc, w których nic nie rośnie: budynki poza lotniskiem i stanowiska AA, a po nich ślady po rozbiciach. */
export const MAX_HOUSES = 16;
export const MAX_BURNS = 12;
export const MAX_CLEARINGS = MAX_HOUSES + MAX_BURNS;
/** Mapę rysuje się od nowa, gdy kamera odejdzie tyle [m] od jej środka; o tyle (i jedno oczko) jest większa niż zasięg trawy. */
const RECENTER_M = 24;
/** Piksel mapy [m]; oczko gruntu musi mieć ich całkowitą liczbę, inaczej po przesunięciu mapy kępy zmieniałyby barwę i miejsce. */
export const PIXEL_M = 0.75;

/**
 * `groundAt(xz)`: punkt rysowanego gruntu, dokładnie na trójkątach siatki. Węzły co 12 m wystarczą każdej siatce (48, 24 i 12 m),
 * bo jej trójkąty dzielą się na nie bez reszty. `groundLean` = nachylenie [m/m] tego samego trójkąta.
 */
export const NODES_GLSL = /* glsl */ `
  uniform highp sampler2D uNodes;
  uniform vec3 uWindow; // róg mapy (x, z) i jej bok [m]
  vec2 groundLean;
  vec3 groundAt(vec2 at) {
    vec2 g = (at - uWindow.xy) / ${RELIEF_STEP_M.toFixed(1)};
    vec2 cell = clamp(floor(g), vec2(0.0), vec2(textureSize(uNodes, 0) - 2));
    vec2 f = g - cell;
    ivec2 i = ivec2(cell);
    float b = texelFetch(uNodes, i + ivec2(1, 0), 0).r, c = texelFetch(uNodes, i + ivec2(0, 1), 0).r;
    bool first = f.x + f.y <= 1.0;
    float a = texelFetch(uNodes, first ? i : i + ivec2(1, 1), 0).r;
    vec2 rise = first ? vec2(b - a, c - a) : vec2(a - c, a - b);
    groundLean = rise / ${RELIEF_STEP_M.toFixed(1)};
    float y = first ? a + dot(rise, f) : a - dot(rise, 1.0 - f);
    return vec3(at.x, y, at.y);
  }
`;

const VERTEX = /* glsl */ `
  uniform vec3 uWindow;
  varying vec3 vWorldPos;
  void main() {
    vWorldPos = vec3(uWindow.x + uv.x * uWindow.z, 0.0, uWindow.y + uv.y * uWindow.z);
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/** Miejsce bez roślin: środek i promień [m]. */
export interface Clearing {
  x: number;
  z: number;
  r: number;
}

/** Wysokości węzłów kwadratu `sizeM` o rogu (x0, z0), wiersz po wierszu. */
export function nodeHeights(terrain: DrawnTerrain, x0: number, z0: number, sizeM: number): Float32Array {
  const n = sizeM / RELIEF_STEP_M + 1;
  const heights = new Float32Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) heights[j * n + i] = drawnTerrainHeightM(terrain, x0 + i * RELIEF_STEP_M, z0 + j * RELIEF_STEP_M);
  return heights;
}

export class GroundSurvey {
  /**
   * `uGround`: barwa gruntu, A = ile tu łąki. `uGroundMore`: R słońce z cieniami i pochyleniem, G odsłonięcie nieba, B kamienie (> 0)
   * albo kępy na wydmach (< 0), A korony drzew nad gruntem.
   */
  readonly uniforms: { uNodes: { value: Texture }; uWindow: { value: Vector3 }; uGround: { value: Texture }; uGroundMore: { value: Texture } };
  private readonly target: WebGLRenderTarget;
  private readonly nodes: DataTexture;
  private readonly sizeM: number;
  private readonly scene = new Scene();
  private readonly material: ShaderMaterial;
  private readonly center = new Vector3(Infinity, 0, 0);

  /** `reachM` = jak daleko od kamery mapa ma sięgać na pewno. */
  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly terrain: DrawnTerrain,
    ground: IslandMaterial,
    clearings: { value: Vector4[] },
    reachM: number,
  ) {
    const halfM = Math.ceil((reachM + RECENTER_M) / RELIEF_STEP_M + 0.5) * RELIEF_STEP_M;
    this.sizeM = 2 * halfM;
    const px = this.sizeM / PIXEL_M;
    this.target = new WebGLRenderTarget(px, px, {
      count: 2,
      type: HalfFloatType,
      // bez wygładzania: karta zaokrągla ułamek piksela i po przesunięciu mapy kępy zmieniałyby wysokość o parę procent
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      depthBuffer: false,
    });
    const n = this.sizeM / RELIEF_STEP_M + 1;
    this.nodes = new DataTexture(new Float32Array(n * n), n, n, RedFormat, FloatType);
    this.nodes.minFilter = this.nodes.magFilter = NearestFilter;
    this.uniforms = {
      uNodes: { value: this.nodes },
      uWindow: { value: new Vector3() },
      uGround: { value: this.target.textures[0]! },
      uGroundMore: { value: this.target.textures[1]! },
    };
    this.material = ground.surveyMaterial({ uNodes: this.uniforms.uNodes, uWindow: this.uniforms.uWindow, uClear: clearings }, VERTEX);
    const quad = new Mesh(new PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  /** Grunt zmienił kształt, wygląd albo cienie. */
  invalidate(): void {
    this.center.x = Infinity;
  }

  /** Wołać przed rysowaniem trawy; prawie zawsze nie robi nic. */
  update({ x, z }: Vector3): void {
    const { center, renderer, sizeM } = this;
    if (Math.max(Math.abs(x - center.x), Math.abs(z - center.z)) <= RECENTER_M) return;
    // środek na węźle siatki: piksele mapy nie przesuwają się o ułamek, a oczka trafiają w oczka gruntu
    const snap = (v: number): number => Math.round(v / RELIEF_STEP_M) * RELIEF_STEP_M;
    center.set(snap(x), 0, snap(z));
    const window = this.uniforms.uWindow.value.set(center.x - sizeM / 2, center.z - sizeM / 2, sizeM);
    (this.nodes.image.data as Float32Array).set(nodeHeights(this.terrain, window.x, window.y, sizeM));
    this.nodes.needsUpdate = true;
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, camera);
    renderer.setRenderTarget(before);
  }

  dispose(): void {
    this.target.dispose();
    this.nodes.dispose();
    this.material.dispose();
    (this.scene.children[0] as Mesh).geometry.dispose();
  }
}
const camera = new OrthographicCamera();
