import {
  BackSide,
  CubeCamera,
  DepthTexture,
  FloatType,
  HalfFloatType,
  type IUniform,
  LinearFilter,
  LinearMipmapLinearFilter,
  type Material,
  type Light,
  Mesh,
  NormalBlending,
  type Object3D,
  type PerspectiveCamera,
  type Scene,
  ShaderChunk,
  ShaderMaterial,
  SphereGeometry,
  type Texture,
  Vector2,
  Vector3,
  WebGLCubeRenderTarget,
  WebGLCoordinateSystem,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { CIRRUS_GLSL } from './cirrus';
import { CLOUD_SHADOW_GLSL, cloudShadow } from './cloud-shadow';
import { FullScreenPass } from './full-screen-pass';
import { CLOUD_INSIDE, SKY_GLSL, skyUniforms } from './sky-shader';

// Wyspa, morze i chmury odbite w lakierze i szybach samolotów (docs/grafika-v3-rtx.md, etap W17). Wokół oglądanego samolotu
// powstaje mała kostka z obrazem świata: co klatkę jedna ściana, wtopiona w poprzednią. Zmienia się tylko odbicie; światło
// rozproszone zostaje z mapy nieba, żeby wróg był tak samo widoczny na każdym poziomie grafiki.

/** Warstwa obiektów, które widać w odbiciach; główna kamera ich dodatkowo nie rysuje. */
const LAYER = 5;
/** Od koła samolotu do gruntu jest niewiele więcej niż metr, więc bliżej niż tyle [m] nie wolno ucinać. */
const NEAR_M = 0.5;
/** Udział nowego obrazu ściany: reszta to poprzedni, więc iskry słońca na wodzie nie migają w lakierze. */
const FRESH = 0.35;
/** Skok samolotu [m] (nowe życie, inny oglądany), po którym stary obraz nie ma już nic wspólnego z miejscem. */
const JUMP_M = 150;
/** Jaśniejsze punkty, głównie iskry na wodzie, są przycięte: w kilku pikselach ściany skakałyby z klatki na klatkę. */
const BRIGHTEST = 6;

const uniforms: Record<string, IUniform> = {
  uSurroundings: { value: null } as IUniform<Texture | null>,
  /** x = bok ściany [px], 0 = odbicia tylko z mapy nieba. */
  uSurroundingsPx: { value: new Vector2() },
};

const GLSL = /* glsl */ `
  #ifdef SURROUNDINGS
    uniform samplerCube uSurroundings;
    uniform vec2 uSurroundingsPx;
    vec3 surroundingsSeen(vec3 viewDir, vec3 normal, float roughness) {
      vec3 dir = normalize(mix(reflect(-viewDir, normal), normal, pow4(roughness)));
      // im bardziej matowo, tym mniejsza mipmapa: stożek odbicia ma ok. 2,5 · roughness² radiana
      float lod = max(log2(uSurroundingsPx.x * roughness * roughness * 1.6), 0.0);
      return textureLod(uSurroundings, inverseTransformDirection(dir, viewMatrix), lod).rgb;
    }
  #endif
`;

/** Wołać raz, po `installCloudShadow` i przed skompilowaniem pierwszego materiału. */
export function installSurroundings(): void {
  ShaderChunk.lights_pars_begin += GLSL;
  const from = 'radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );';
  const chunk = ShaderChunk.lights_fragment_maps;
  const start = chunk.indexOf(from);
  const end = chunk.indexOf('#endif', start);
  if (start < 0 || end < 0) throw new Error('three zmienił lights_fragment_maps: odbicia nie mają się gdzie podpiąć');
  const sky = chunk.slice(start, end); // odbicie z mapy nieba razem z chmurami
  ShaderChunk.lights_fragment_maps = `${chunk.slice(0, start)}
    #ifdef SURROUNDINGS
      if (uSurroundingsPx.x > 0.0) radiance += surroundingsSeen(geometryViewDir, geometryNormal, material.roughness);
      else {
        ${sky}
      }
    #else
      ${sky}
    #endif
  ${chunk.slice(end)}`;
}

/** Materiał odbija otoczenie samolotu. Wołać po ustawieniu `onBeforeCompile`; `clone()` gubi to ustawienie. */
export function reflectSurroundings(material: Material): void {
  material.defines = { ...material.defines, SURROUNDINGS: '' };
  const before = material.onBeforeCompile.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
  };
}

/** Obiekt ma być widoczny w odbiciach; jego materiał nie może potrzebować świateł sceny. */
export function showInReflections(object: Object3D): void {
  object.traverse((o) => {
    o.layers.enable(LAYER);
  });
}

/** Niebo widziane w odbiciu: bez tarczy słońca (jej odblask daje światło kierunkowe), z chmurami z mapy cieni. */
function reflectedSky(cirrus: Texture, radiusM: number): Mesh<SphereGeometry, ShaderMaterial> {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: { ...skyUniforms(), ...cloudShadow.uniforms, uCirrus: { value: cirrus } },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      ${SKY_GLSL}
      ${CIRRUS_GLSL}
      ${CLOUD_SHADOW_GLSL}
      varying vec3 vDir;
      void main() {
        #include <logdepthbuf_fragment>
        vec3 dir = normalize(vDir);
        vec4 cloud = cloudMirror(cameraPosition, dir);
        gl_FragColor = vec4(mix(withCirrus(skyAt(dir), dir), cloud.rgb, cloud.a * smoothstep(-0.02, 0.04, dir.y)), 1.0);
      }
    `,
  });
  const dome = new Mesh(new SphereGeometry(radiusM, 24, 12), material);
  dome.name = 'reflected_sky';
  dome.layers.set(LAYER);
  dome.renderOrder = 10; // po tym, co je zasłania
  return dome;
}

export class Surroundings {
  private cube: WebGLCubeRenderTarget | null = null;
  private face: WebGLRenderTarget | null = null;
  private readonly cameras: PerspectiveCamera[];
  private readonly dome: Mesh;
  private readonly uFace: IUniform<Texture | null> = { value: null };
  private readonly uShare = { value: 1 };
  private readonly uInside = { value: 0 };
  private readonly blend: FullScreenPass;
  private readonly last = new Vector3(Infinity, 0, 0);
  private readonly at = new Vector3();
  private next = 0;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly scene: Scene,
    sun: Light,
    cirrus: Texture,
    skyRadiusM: number,
    farM: number,
  ) {
    const rig = new CubeCamera(NEAR_M, farM, new WebGLCubeRenderTarget(1));
    rig.renderTarget.dispose();
    rig.coordinateSystem = WebGLCoordinateSystem;
    rig.updateCoordinateSystem();
    this.cameras = [...rig.children] as PerspectiveCamera[];
    for (const c of this.cameras) {
      c.removeFromParent();
      c.layers.set(LAYER);
    }
    this.dome = reflectedSky(cirrus, skyRadiusM);
    scene.add(this.dome);
    // liczba świateł sceny wybiera wersję każdego shadera: bez słońca karta kompilowałaby wyspę i morze po raz drugi
    sun.layers.enable(LAYER);
    const inside = CLOUD_INSIDE.toArray().map((v) => v.toFixed(4)).join(', ');
    this.blend = new FullScreenPass(
      /* glsl */ `
        uniform highp sampler2D uFace;
        uniform float uShare, uInside;
        void main() {
          vec3 light = clamp(texelFetch(uFace, ivec2(gl_FragCoord.xy), 0).rgb, 0.0, ${BRIGHTEST.toFixed(1)});
          outColor = vec4(mix(light, vec3(${inside}), uInside), uShare);
        }
      `,
      { uFace: this.uFace, uShare: this.uShare, uInside: this.uInside },
    );
    this.blend.material.transparent = true;
    this.blend.material.blending = NormalBlending;
  }

  /** `px` = bok ściany; 0 = bez odbić otoczenia. */
  setSize(px: number): void {
    if (px === (this.cube?.width ?? 0)) return;
    this.cube?.dispose();
    this.face?.depthTexture?.dispose();
    this.face?.dispose();
    this.cube = this.face = null;
    (uniforms['uSurroundingsPx']!.value as Vector2).x = 0;
    uniforms['uSurroundings']!.value = null;
    this.reset();
    if (px === 0) return;
    this.cube = new WebGLCubeRenderTarget(px, {
      type: HalfFloatType,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: true,
      depthBuffer: false,
    });
    this.face = new WebGLRenderTarget(px, px, { type: HalfFloatType, depthTexture: new DepthTexture(px, px, FloatType) });
    this.uFace.value = this.face.texture;
    uniforms['uSurroundings']!.value = this.cube.texture;
  }

  /** Następna klatka rysuje wszystkie ściany od nowa. */
  reset(): void {
    this.last.x = Infinity;
  }

  /** Wołać co klatkę, gdy świat jest już ustawiony. `at` = oglądany samolot, `inside` = jak głęboko kamera jest w chmurze [0..1]. */
  update(at: Vector3 | null, inside: number): void {
    const { cube, renderer } = this;
    if (!cube || !at) return;
    const jumped = !(at.distanceToSquared(this.last) < JUMP_M ** 2);
    this.last.copy(at);
    this.uInside.value = inside;
    this.dome.position.copy(at);
    const { autoClear } = renderer;
    const { matrixWorldAutoUpdate } = this.scene;
    const { shadowMap } = renderer;
    const { autoUpdate, needsUpdate } = shadowMap;
    shadowMap.autoUpdate = shadowMap.needsUpdate = false; // mapę cienia narysuje właściwa klatka
    // położenia policzy zaraz właściwa klatka; tu wystarczą poprzednie, bo ruszają się tylko niebo i morze
    this.scene.matrixWorldAutoUpdate = jumped;
    this.dome.updateMatrixWorld();
    if (jumped) for (let i = 0; i < 6; i++) this.draw(i, at, 1);
    else this.draw((this.next = (this.next + 1) % 6), at, FRESH);
    this.scene.matrixWorldAutoUpdate = matrixWorldAutoUpdate;
    shadowMap.autoUpdate = autoUpdate;
    shadowMap.needsUpdate = needsUpdate;
    renderer.autoClear = autoClear;
    renderer.setRenderTarget(null);
    (uniforms['uSurroundingsPx']!.value as Vector2).x = cube.width;
  }

  /** To samo co `update` w miejscu ostatniej klatki. */
  redraw(): void {
    if (Number.isFinite(this.last.x)) this.update(this.at.copy(this.last), this.uInside.value);
  }

  private draw(index: number, at: Vector3, share: number): void {
    const { renderer } = this;
    const camera = this.cameras[index]!;
    camera.position.copy(at);
    camera.updateMatrixWorld();
    renderer.autoClear = true;
    renderer.setRenderTarget(this.face);
    renderer.render(this.scene, camera);
    renderer.autoClear = false;
    this.uShare.value = share;
    this.blend.render(renderer, this.cube, index);
  }
}
