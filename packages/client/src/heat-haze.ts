import {
  AdditiveBlending,
  DoubleSide,
  HalfFloatType,
  type IUniform,
  Mesh,
  type PerspectiveCamera,
  RGFormat,
  Scene,
  ShaderMaterial,
  type Texture,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { instancedQuad, uploadInstances } from './axial-quad';
import { passTarget } from './full-screen-pass';
import { type DepthUniforms, sceneDepthGlsl } from './scene-depth';
import { smokeNoise } from './smoke-noise';

// Drgające powietrze za wydechem i nad ogniem (docs/grafika-v3-rtx.md, etap W13). Słupy gorącego powietrza rysują się po scenie do
// osobnego bufora z samym przesunięciem obrazu, a ostatni przebieg (render-pipeline.ts) bierze obraz z przesuniętego miejsca.

const MAX_SOURCES = 48;
/** Dalej od kamery [m] drgania są mniejsze od piksela. */
const REACH_M = 260;
/** Największe przesunięcie jako część wysokości kadru: celownik ma być czytelny. */
const LARGEST = 0.0045;

interface Source {
  from: Vector3;
  to: Vector3;
  radiusM: number;
  strength: number;
}
const sources: Source[] = [];
let used = 0;

/** Słup gorącego powietrza w tej klatce; wołać co klatkę. `strength` 1 = nad ogniem. */
export function addHotAir(from: Vector3, to: Vector3, radiusM: number, strength: number, eye: Vector3): void {
  if (used >= MAX_SOURCES || strength <= 0 || from.distanceTo(eye) > REACH_M) return;
  const s = (sources[used++] ??= { from: new Vector3(), to: new Vector3(), radiusM: 0, strength: 0 });
  s.from.copy(from);
  s.to.copy(to);
  s.radiusM = radiusM;
  s.strength = strength;
}

export class HeatHaze {
  private readonly target = passTarget(RGFormat, HalfFloatType, true);
  private readonly scene = new Scene();
  private readonly attrs;
  private readonly mesh;
  private readonly uTime: IUniform<number> = { value: 0 };

  constructor(renderer: WebGLRenderer, depth: DepthUniforms) {
    const { geometry, attrs } = instancedQuad(MAX_SOURCES, ['iFrom', 'iTo']);
    this.attrs = attrs;
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        transparent: true,
        uniforms: { ...depth, uNoise: { value: smokeNoise() }, uTime: this.uTime },
        vertexShader: /* glsl */ `
          attribute vec4 iFrom, iTo; // punkt i promień; punkt i siła
          varying vec3 vWorld;
          varying vec2 vAt; // wzdłuż 0..1, w poprzek -1..1
          varying float vAway;
          flat varying vec3 vLook; // siła, promień, przesunięcie na metr
          void main() {
            vec3 axis = iTo.xyz - iFrom.xyz;
            float len = max(length(axis), 1e-3), r = iFrom.w;
            axis /= len;
            vec3 toEye = normalize(cameraPosition - iFrom.xyz);
            vec3 side = normalize(cross(axis, toEye) + vec3(1e-4, 0.0, 0.0));
            // widziany z końca słup jest krążkiem, a nie kreską
            vec3 lift = cross(toEye, side) * r * abs(dot(axis, toEye));
            float x = position.x + 0.5;
            vWorld = mix(iFrom.xyz - axis * r, iTo.xyz + axis * r, x) + side * position.y * 2.0 * r + lift * (x * 2.0 - 1.0);
            vAt = vec2(x, position.y * 2.0);
            vec4 at = viewMatrix * vec4(vWorld, 1.0);
            vAway = -at.z;
            vLook = vec3(iTo.w, r, projectionMatrix[1][1] * 0.5);
            gl_Position = projectionMatrix * at;
          }`,
        fragmentShader: /* glsl */ `
          precision highp sampler3D;
          uniform sampler3D uNoise;
          uniform float uTime;
          varying vec3 vWorld;
          varying vec2 vAt;
          varying float vAway;
          flat varying vec3 vLook;
          ${sceneDepthGlsl(renderer)}
          void main() {
            ivec2 last = textureSize(uDepth, 0) - 1;
            // co stoi przed gorącym powietrzem, nie drga
            float behind = smoothstep(-0.4, 0.6, depthM(min(ivec2(gl_FragCoord.xy) * 2, last)) - vAway);
            float edge = (1.0 - vAt.y * vAt.y) * smoothstep(0.0, 0.15, vAt.x) * smoothstep(1.0, 0.45, vAt.x);
            vec3 p = vWorld / 3.2 - vec3(0.0, uTime * 0.85, 0.0);
            vec2 wave = vec2(textureLod(uNoise, p, 0.0).r, textureLod(uNoise, p.zxy + 0.43, 0.0).r) - 0.5;
            float size = min(0.035 * vLook.z / vAway, ${LARGEST.toFixed(4)});
            gl_FragColor = vec4(wave * 2.0 * edge * behind * vLook.x * size * smoothstep(3.0, 9.0, vAway), 0.0, 1.0);
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  setSize(width: number, height: number): void {
    this.target.setSize(Math.max(1, width >> 1), Math.max(1, height >> 1));
  }

  /** Przesunięcia obrazu w częściach kadru albo null, gdy nic nie grzeje. Zużywa zgłoszone słupy. */
  render(renderer: WebGLRenderer, camera: PerspectiveCamera): Texture | null {
    const n = used;
    used = 0;
    if (n === 0) return null;
    for (let i = 0; i < n; i++) {
      const { from, to, radiusM, strength } = sources[i]!;
      this.attrs.iFrom.setXYZW(i, from.x, from.y, from.z, radiusM);
      this.attrs.iTo.setXYZW(i, to.x, to.y, to.z, strength);
    }
    uploadInstances(this.mesh.geometry, this.attrs, n);
    this.uTime.value = (performance.now() / 1000) % 1000;
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(this.scene, camera);
    return this.target.texture;
  }

  dispose(): void {
    this.target.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** Bez tego poziomu grafiki słupy trzeba porzucić, bo nikt ich nie narysuje. */
export function dropHotAir(): void {
  used = 0;
}
