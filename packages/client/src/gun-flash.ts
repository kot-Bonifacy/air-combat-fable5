import {
  CustomBlending,
  Mesh,
  type Object3D,
  OneFactor,
  OneMinusSrcAlphaFactor,
  type PerspectiveCamera,
  type Scene,
  ShaderMaterial,
  type Texture,
  Vector3,
} from 'three';
import { instancedQuad, pixelScale, uploadInstances } from './axial-quad';
import { hideBehind } from './frame-alpha';
import { SCREEN_COLOR_GLSL } from './tone-mapping';

// Płomienie z luf wszystkich samolotów i dział w jednym draw callu. Obraz płomienia (tools/blender/gunfire.py) jest w dwóch
// ujęciach: z boku leży wzdłuż lufy, z przodu zwraca się do kamery. Shader miesza je według kąta patrzenia, więc błysk
// ma bryłę z każdej strony. Trzyma się lufy, bo położenie liczy co klatkę z obiektu, do którego należy.

/** Odmian obrazu na rodzaj broni; działko stoi w rzędzie atlasu za karabinem, ujęcie z przodu rząd niżej. */
const VARIANTS = 4;
const ATLAS_GRID = 8;
/** Długość płomienia [m] i czas życia [s]: 2–3 klatki, jak prawdziwy błysk. */
const LOOKS = {
  gun: { lengthM: 1.25, lifetimeS: 0.042 },
  cannon: { lengthM: 2.3, lifetimeS: 0.055 },
} as const;
/** Lufy jednej salwy nie błyskają w tej samej chwili [s]: w prawdziwym samolocie zamki nie są zsynchronizowane. */
const STAGGER_S = 0.022;
/** Najmniejszy błysk na ekranie [px]: widać, że daleki samolot strzela. */
const MIN_SIZE_PX = 5;

interface Flash {
  host: Object3D;
  /** Wylot i kierunek w układzie obiektu `host`. */
  muzzle: Vector3;
  dir: Vector3;
  cannon: boolean;
  ageS: number;
  variant: number;
  roll: number;
  scale: number;
}

const at = new Vector3();
const axis = new Vector3();

export class GunFlashes {
  private readonly flashes: Flash[] = [];
  private readonly mesh: Mesh<ReturnType<typeof instancedQuad>['geometry'], ShaderMaterial>;
  private readonly attrs;

  constructor(
    scene: Scene,
    atlas: Texture,
    private readonly capacity: number,
  ) {
    const { geometry, attrs } = instancedQuad(capacity * 2, ['iPlace', 'iAxis', 'iLook']);
    this.attrs = attrs;
    this.mesh = new Mesh(geometry, flashMaterial(atlas));
    this.mesh.name = 'gun_flashes';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  get count(): number {
    return this.flashes.length;
  }

  /** Błysk jednej lufy; `muzzleBody` i `dirBody` w układzie `host`. */
  spawn(host: Object3D, muzzleBody: Vector3, dirBody: Vector3, cannon: boolean): void {
    const f: Flash =
      this.flashes.length >= this.capacity
        ? this.flashes.shift()!
        : { host, muzzle: new Vector3(), dir: new Vector3(), cannon, ageS: 0, variant: 0, roll: 0, scale: 1 };
    f.host = host;
    f.muzzle.copy(muzzleBody);
    f.dir.copy(dirBody);
    f.cannon = cannon;
    f.ageS = -Math.random() * STAGGER_S;
    f.variant = Math.floor(Math.random() * VARIANTS);
    f.roll = Math.random() * Math.PI * 2;
    f.scale = 0.75 + Math.random() * 0.45;
    this.flashes.push(f);
  }

  clear(): void {
    this.flashes.length = 0;
    this.mesh.visible = false;
    this.mesh.geometry.instanceCount = 0;
  }

  update(dtS: number, camera: PerspectiveCamera, viewportHeightPx: number): void {
    let alive = 0;
    let n = 0;
    const center = this.mesh.position.set(0, 0, 0);
    for (const f of this.flashes) {
      const { lengthM, lifetimeS } = f.cannon ? LOOKS.cannon : LOOKS.gun;
      // błysk krótszy niż klatka i tak musi być raz narysowany, dlatego wiek rośnie dopiero po narysowaniu
      if (f.ageS >= lifetimeS) continue;
      this.flashes[alive++] = f;
      if (f.ageS >= 0) {
        const life = f.ageS / lifetimeS;
        at.copy(f.muzzle).applyQuaternion(f.host.quaternion).add(f.host.position);
        axis.copy(f.dir).applyQuaternion(f.host.quaternion);
        const size = lengthM * f.scale * (1 - 0.35 * life);
        const opacity = 1 - 0.6 * life ** 3;
        const frame = f.variant + (f.cannon ? VARIANTS : 0);
        for (const front of [0, 1]) {
          this.attrs.iPlace.setXYZW(n, at.x, at.y, at.z, size);
          this.attrs.iAxis.setXYZW(n, axis.x, axis.y, axis.z, front);
          this.attrs.iLook.setXYZW(n, frame + front * ATLAS_GRID, opacity, f.roll, 0);
          n++;
        }
        center.add(at);
      }
      f.ageS += dtS;
    }
    this.flashes.length = alive;
    this.mesh.visible = n > 0;
    if (n > 0) center.multiplyScalar(2 / n);
    this.mesh.material.uniforms.uPixel!.value = pixelScale(camera.fov, viewportHeightPx);
    uploadInstances(this.mesh.geometry, this.attrs, n);
  }
}

function flashMaterial(atlas: Texture): ShaderMaterial {
  return hideBehind(new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    uniforms: { uAtlas: { value: atlas }, uPixel: { value: 0.001 } },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 iPlace, iAxis, iLook;
      uniform float uPixel;
      varying vec2 vUv;
      varying float vOpacity;
      const float GRID = ${ATLAS_GRID.toFixed(1)};
      void main() {
        vec3 p = (viewMatrix * vec4(iPlace.xyz, 1.0)).xyz;
        vec3 axis = normalize((viewMatrix * vec4(iAxis.xyz, 0.0)).xyz);
        float dist = length(p);
        vec3 toEye = -p / max(dist, 1e-3);
        float facing = abs(dot(axis, toEye)); // 1 = patrzymy wzdłuż lufy
        float size = iPlace.w;
        vec2 uv = position.xy + 0.5;
        if (iAxis.w < 0.5) {
          vec3 side = normalize(cross(axis, toEye) + vec3(1e-4, 0.0, 0.0));
          float flip = sin(iLook.z) > 0.0 ? 1.0 : -1.0;
          p += axis * uv.x * size + side * position.y * flip * size;
          vOpacity = iLook.y * smoothstep(0.98, 0.75, facing);
        } else {
          size = max(size, ${MIN_SIZE_PX.toFixed(1)} * uPixel * dist * 2.0);
          p += axis * 0.22 * iPlace.w;
          float c = cos(iLook.z), s = sin(iLook.z);
          p.xy += vec2(position.x * c - position.y * s, position.x * s + position.y * c) * size;
          vOpacity = iLook.y * (0.12 + 0.88 * smoothstep(0.65, 0.97, facing));
        }
        vUv = vec2(mod(iLook.x, GRID) + uv.x, GRID - 1.0 - floor(iLook.x / GRID) + uv.y) / GRID;
        gl_Position = projectionMatrix * vec4(p, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D uAtlas;
      varying vec2 vUv;
      varying float vOpacity;
      ${SCREEN_COLOR_GLSL}
      void main() {
        #include <logdepthbuf_fragment>
        vec4 t = texture2D(uAtlas, vUv);
        t.a = max(0.0, (t.a * 255.0 - 2.0) / 253.0); // zapas z fxkit.py
        gl_FragColor = screenOver(t * vOpacity);
      }
    `,
  }));
}
