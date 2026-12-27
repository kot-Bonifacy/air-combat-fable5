import {
  AdditiveBlending,
  Color,
  type DepthTexture,
  GLSL3,
  type IUniform,
  Mesh,
  type PerspectiveCamera,
  PlaneGeometry,
  RawShaderMaterial,
  Scene,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector2,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { FRAME_ALPHA_GLSL } from './frame-alpha';
import { SUN_DIR } from './island-light';
import { mist, MIST_GLSL } from './sky-shader';
import { DITHER_GLSL } from './tone-mapping';

// Tarcza słońca i odblaski w obiektywie wzdłuż osi ekran–słońce. Zamiast `Lensflare` z three, które kopiuje kawałek
// ekranu do zwykłej tekstury, więc nie działa z buforem HDR. Rysują się na gotowym obrazie, a zasłonięcie słońca
// czytają z głębi sceny.

/** Rozmiar [px] przy ekranie o wysokości 1080 px i miejsce na osi: 0 = słońce, 1 = jego odbicie względem środka ekranu. */
const ELEMENTS = [
  { texture: 'lensflare0', sizePx: 480, along: 0, color: 0xffe9c6 },
  { texture: 'lensflare3', sizePx: 60, along: 0.6, color: 0xffffff },
  { texture: 'lensflare3', sizePx: 70, along: 0.7, color: 0xffffff },
  { texture: 'lensflare3', sizePx: 120, along: 0.9, color: 0xffffff },
  { texture: 'lensflare3', sizePx: 70, along: 1, color: 0xffffff },
] as const;
const REFERENCE_HEIGHT_PX = 1080;
/** Odstęp dziewięciu punktów, w których sprawdzamy, czy coś zasłania słońce [px przy 1080]. */
const PROBE_PX = 6.4;

const sun = new Vector3();

export class SunFlare {
  private readonly scene = new Scene();
  private readonly uSun: IUniform<Vector2> = { value: new Vector2() };
  private readonly uAspect: IUniform<number> = { value: 1 };
  private readonly uDepth: IUniform<DepthTexture | null> = { value: null };
  private readonly uFrame: IUniform<Texture | null> = { value: null };

  /** `clearDepth` = głębia nieba w buforze. */
  constructor(clearDepth: number) {
    const loader = new TextureLoader();
    const textures = new Map<string, Texture>();
    const quad = new PlaneGeometry(2, 2);
    for (const { texture, sizePx, along, color } of ELEMENTS) {
      let map = textures.get(texture);
      if (!map) {
        map = loader.load(`/textures/${texture}.png`);
        map.colorSpace = SRGBColorSpace;
        textures.set(texture, map);
      }
      const material = new RawShaderMaterial({
        glslVersion: GLSL3,
        blending: AdditiveBlending,
        premultipliedAlpha: true, // samo dodawanie, bez mnożenia przez alfę
        transparent: true,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          uSun: this.uSun,
          uAspect: this.uAspect,
          uDepth: this.uDepth,
          uFrame: this.uFrame,
          uMist: { value: mist },
          uMap: { value: map },
          uColor: { value: new Color(color) },
        },
        vertexShader: /* glsl */ `
          precision highp float;
          uniform highp sampler2D uDepth, uFrame;
          uniform vec2 uSun;
          uniform float uAspect;
          in vec3 position;
          in vec2 uv;
          out vec2 vUv;
          out float vSeen;
          ${FRAME_ALPHA_GLSL}
          ${MIST_GLSL}
          void main() {
            ivec2 size = textureSize(uDepth, 0);
            vec2 center = (uSun * 0.5 + 0.5) * vec2(size);
            float stepPx = float(size.y) * ${(PROBE_PX / REFERENCE_HEIGHT_PX).toFixed(6)};
            vSeen = 0.0; // za krawędzią ekranu słońca też nie widać
            for (int i = 0; i < 9; i++) {
              ivec2 p = ivec2(floor(center + stepPx * vec2(i % 3 - 1, i / 3 - 1)));
              if (any(lessThan(p, ivec2(0))) || any(greaterThanEqual(p, size))) continue;
              if (abs(texelFetch(uDepth, p, 0).r - ${clearDepth.toFixed(1)}) > 1e-6) continue;
              vSeen += seenThrough(texelFetch(uFrame, p, 0).a) / 9.0; // chmury i dym nie zapisują głębi
            }
            vSeen *= mistPass(1e5);
            vUv = uv;
            vec2 at = uSun * ${(1 - 2 * along).toFixed(2)};
            vec2 halfSize = vec2(1.0 / uAspect, 1.0) * ${(sizePx / REFERENCE_HEIGHT_PX).toFixed(6)};
            gl_Position = vSeen > 0.0 ? vec4(at + position.xy * halfSize, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          precision highp float;
          uniform sampler2D uMap;
          uniform vec3 uColor;
          in vec2 vUv;
          in float vSeen;
          out vec4 outColor;
          ${DITHER_GLSL}
          void main() {
            vec4 t = texture(uMap, vUv);
            // zaokrąglenie losowe zamiast zwykłego: łagodne brzegi poświaty nie układają się w pierścienie
            outColor = vec4(floor(t.rgb * uColor * t.a * vSeen * 255.0 + dither()) / 255.0, 0.0);
          }
        `,
      });
      const mesh = new Mesh(quad, material);
      mesh.frustumCulled = false;
      this.scene.add(mesh);
    }
  }

  /** Dorysowuje odblaski na ekranie; `frame` i `depth` = obraz i głębia sceny z tej klatki. */
  render(renderer: WebGLRenderer, camera: PerspectiveCamera, frame: Texture, depth: DepthTexture): void {
    sun.copy(SUN_DIR).transformDirection(camera.matrixWorldInverse);
    if (sun.z >= 0) return; // za plecami
    sun.applyMatrix4(camera.projectionMatrix);
    if (Math.max(Math.abs(sun.x), Math.abs(sun.y)) > 1.05) return;
    this.uSun.value.set(sun.x, sun.y);
    this.uAspect.value = camera.aspect;
    this.uDepth.value = depth;
    this.uFrame.value = frame;
    renderer.render(this.scene, camera);
  }
}
