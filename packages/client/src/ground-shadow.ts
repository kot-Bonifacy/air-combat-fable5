import {
  CustomBlending,
  DstColorFactor,
  DoubleSide,
  type IUniform,
  LessDepth,
  type PerspectiveCamera,
  ShaderMaterial,
  Vector2,
  type Vector3,
  Vector4,
  ZeroFactor,
} from 'three';
import { inLandingArea, type Terrain } from '@air-combat/shared';
import { CLOUD_SHADOW_GLSL, cloudShadow } from './cloud-shadow';
import { SUN_DIR } from './island-light';
import { drawnTerrainHeightM } from './wreck-pose';

// Cień samolotu na lotnisku (docs/lotnisko.md, N3): bez niego stojący samolot wygląda, jakby wisiał nad piaskiem. Siatka LOD2
// zrzutowana wzdłuż słońca na płaszczyznę gruntu; tylko nad obszarem lądowania, bo gdzie indziej grunt nie jest płaski.

/** Od tej wysokości [m] cień słabnie i na końcu znika. */
const FADE_FROM_M = 15;
const FADE_TO_M = 60;
/** Połowa rozstawu punktów, z których bierzemy nachylenie gruntu [m]. */
const REACH_M = 5;
/** Ile światła zostaje w pełnym cieniu: samo niebo, więc trochę chłodniejsze. */
const SHADE = [0.29, 0.32, 0.38] as const;
/** O tyle wyżej [m] i o taki ułamek odległości bliżej kamery leży cień, żeby wygrał z gruntem. */
const LIFT_M = 0.04;
const PULL = 0.003;

/** Wspólne dla wszystkich cieni. */
const frame = {
  uViewport: { value: new Vector2(1, 1) } satisfies IUniform<Vector2>,
  uCameraFar: { value: 1 } satisfies IUniform<number>,
};

/** Wołać raz na klatkę przed renderem. */
export function updateGroundShadows(camera: PerspectiveCamera, bufferSize: Vector2): void {
  frame.uViewport.value.copy(bufferSize);
  frame.uCameraFar.value = camera.far;
}

/** Płaszczyzna gruntu (n·p = w) pod cieniem samolotu ; zwraca siłę cienia 0..1. */
export function shadowGround(terrain: Terrain, at: Vector3, ground: Vector4): number {
  if (!inLandingArea(at.x, at.z)) return 0;
  const heightM = at.y - drawnTerrainHeightM(terrain, at.x, at.z);
  const strength = Math.min(1, Math.max(0, (FADE_TO_M - heightM) / (FADE_TO_M - FADE_FROM_M)));
  if (strength === 0) return 0;
  const k = Math.max(0, heightM) / SUN_DIR.y;
  const [x, z] = [at.x - SUN_DIR.x * k, at.z - SUN_DIR.z * k];
  const h = (dx: number, dz: number): number => drawnTerrainHeightM(terrain, x + dx, z + dz);
  const [w, e, s, n] = [h(-REACH_M, 0), h(REACH_M, 0), h(0, -REACH_M), h(0, REACH_M)];
  const length = Math.hypot(w - e, 2 * REACH_M, s - n);
  ground.set((w - e) / length, (2 * REACH_M) / length, (s - n) / length, 0);
  ground.w = ground.x * x + ground.y * ((w + e + s + n) / 4 + LIFT_M) + ground.z * z;
  return strength;
}

/** Materiał jednego samolotu; `uGround` i `uStrength` ustawia `PlaneModel.setGroundShadow`. */
export function groundShadowMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    side: DoubleSide,
    depthFunc: LessDepth,
    blending: CustomBlending,
    blendSrc: DstColorFactor,
    blendDst: ZeroFactor,
    uniforms: {
      ...frame,
      ...cloudShadow.uniforms,
      uGround: { value: new Vector4(0, 1, 0, 0) },
      uStrength: { value: 0 },
      uSun: { value: SUN_DIR },
    },
    vertexShader: /* glsl */ `
      uniform vec4 uGround;
      uniform vec3 uSun;
      varying float vAbove;
      void main() {
        vec3 p = (modelMatrix * vec4(position, 1.0)).xyz;
        vAbove = dot(uGround.xyz, p) - uGround.w;
        p -= uSun * (vAbove / dot(uGround.xyz, uSun));
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    // głębia liczona z samego piksela: wszystkie trójkąty mają ją identyczną, więc drugi już nie przejdzie testu
    // i nakładające się części (skrzydło, kadłub) nie przyciemniają gruntu dwa razy
    fragmentShader: /* glsl */ `
      uniform mat4 projectionMatrix;
      uniform vec4 uGround;
      uniform vec2 uViewport;
      uniform float uCameraFar, uStrength;
      varying float vAbove;
      ${CLOUD_SHADOW_GLSL}
      void main() {
        if (vAbove < 0.0) discard;
        vec2 ndc = gl_FragCoord.xy / uViewport * 2.0 - 1.0;
        vec3 ray = vec3(ndc.x / projectionMatrix[0][0], ndc.y / projectionMatrix[1][1], -1.0) * mat3(viewMatrix);
        float dist = (uGround.w - dot(uGround.xyz, cameraPosition)) / dot(uGround.xyz, ray);
        float near = dist * ${(1 - PULL).toFixed(4)};
        #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
          gl_FragDepth = log2(1.0 + near) / log2(1.0 + uCameraFar);
        #else
          float z = projectionMatrix[3][2] / near - projectionMatrix[2][2];
          #ifdef USE_REVERSED_DEPTH_BUFFER
            gl_FragDepth = z;
          #else
            gl_FragDepth = 0.5 * z + 0.5;
          #endif
        #endif
        float strength = uStrength * (1.0 - smoothstep(1500.0, 4000.0, dist)) * cloudSun(cameraPosition + ray * dist); // w cieniu chmury nie ma słońca do zasłonięcia
        gl_FragColor = vec4(mix(vec3(1.0), vec3(${SHADE.join(', ')}), strength), 1.0);
      }
    `,
  });
}
