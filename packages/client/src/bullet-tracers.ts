import {
  CustomBlending,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  type PerspectiveCamera,
  type Scene,
  ShaderMaterial,
  Vector3,
} from 'three';
import { type Bullet, CANNON_DAMAGE_THRESHOLD } from '@air-combat/shared';
import { instancedQuad, pixelScale, uploadInstances } from './axial-quad';
import { type ScreenColor, screenColor } from './effect-sprites';
import { hideBehind } from './frame-alpha';
import { SCREEN_COLOR_GLSL } from './tone-mapping';

// Smugacze: jeden draw call na wszystkie. Każdy to świecąca kreska zwrócona do kamery (jasny rdzeń, barwna poświata,
// zaokrąglone końce), która nigdy nie jest cieńsza niż kilka pikseli. Rysujemy tylko pociski z flagą `tracer` (co 3.);
// reszta leci niewidzialnie, jak w prawdziwej taśmie. Za smugaczem działka zostaje cienki dym.

interface TracerLook {
  /** Najdłuższy ślad za pociskiem [m]. */
  lengthM: number;
  /** Połowa szerokości razem z poświatą [m]; rdzeń zajmuje ok. 1/4. */
  halfWidthM: number;
  color: ScreenColor;
}
const MACHINE_GUN: TracerLook = { lengthM: 11, halfWidthM: 0.13, color: screenColor(0xffa233) };
const CANNON: TracerLook = { lengthM: 12, halfWidthM: 0.24, color: screenColor(0xff5a1c) };
const SMOKE_LENGTH_M = 55;
const SMOKE_HALF_WIDTH_M = 0.22;
const SMOKE_COLOR = screenColor(0xd8d8d8);
/** Najmniejsza połowa szerokości na ekranie [px]. */
const MIN_HALF_WIDTH_PX = 1.7;
/** Przez ostatnie tyle sekund lotu ładunek smugowy dogasa. */
const BURN_OUT_S = 0.6;

const dir = new Vector3();
const tail = new Vector3();

export class BulletTracers {
  private readonly mesh: Mesh<ReturnType<typeof instancedQuad>['geometry'], ShaderMaterial>;
  private readonly attrs;

  constructor(
    scene: Scene,
    private readonly capacity: number,
  ) {
    const { geometry, attrs } = instancedQuad(capacity, ['iHead', 'iTail', 'iColor']);
    this.attrs = attrs;
    this.mesh = new Mesh(geometry, tracerMaterial());
    this.mesh.name = 'tracers';
    this.mesh.frustumCulled = false; // pociski rozsiane szeroko
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  get count(): number {
    return this.mesh.geometry.instanceCount;
  }

  update(bullets: readonly Bullet[], camera: PerspectiveCamera, viewportHeightPx: number): void {
    let n = 0;
    const center = this.mesh.position.set(0, 0, 0); // three układa przezroczyste obiekty po ich położeniu
    const put = (b: Bullet, lengthM: number, halfWidthM: number, fade: number, c: ScreenColor, smoke: number): void => {
      if (n >= this.capacity) return;
      // ślad nie wychodzi za lufę: tuż po strzale jest krótszy
      const len = Math.min(lengthM, b.position.distanceTo(b.origin));
      tail.copy(b.position).addScaledVector(dir, -len);
      this.attrs.iHead.setXYZW(n, b.position.x, b.position.y, b.position.z, halfWidthM);
      this.attrs.iTail.setXYZW(n, tail.x, tail.y, tail.z, fade);
      this.attrs.iColor.setXYZW(n, c[0], c[1], c[2], smoke);
      center.add(b.position);
      n++;
    };
    for (const b of bullets) {
      if (!b.active || !b.tracer) continue;
      dir.copy(b.velocity).normalize();
      const fade = Math.min(1, (b.lifetimeS - b.ageS) / BURN_OUT_S);
      const cannon = b.damage >= CANNON_DAMAGE_THRESHOLD;
      if (cannon) put(b, SMOKE_LENGTH_M, SMOKE_HALF_WIDTH_M, fade, SMOKE_COLOR, 1);
      const look = cannon ? CANNON : MACHINE_GUN;
      put(b, look.lengthM, look.halfWidthM, fade, look.color, 0);
    }
    this.mesh.visible = n > 0;
    if (n > 0) center.divideScalar(n);
    this.mesh.material.uniforms.uPixel!.value = pixelScale(camera.fov, viewportHeightPx);
    uploadInstances(this.mesh.geometry, this.attrs, n);
  }
}

function tracerMaterial(): ShaderMaterial {
  return hideBehind(new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    uniforms: { uPixel: { value: 0.001 } },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 iHead, iTail, iColor;
      uniform float uPixel;
      varying vec3 vShape; // w poprzek, wzdłuż (w połówkach szerokości), długość
      varying vec4 vColor;
      varying float vFade;
      void main() {
        vec3 h = (viewMatrix * vec4(iHead.xyz, 1.0)).xyz;
        vec3 t = (viewMatrix * vec4(iTail.xyz, 1.0)).xyz;
        // koniec za kamerą: przycięcie do płaszczyzny tuż przed nią, żeby kreska nie wywinęła się na drugą stronę
        const float NEAR = -0.4;
        vFade = iTail.w;
        if (h.z > NEAR && t.z > NEAR) vFade = 0.0;
        else if (t.z > NEAR) t = mix(h, t, (NEAR - h.z) / (t.z - h.z));
        else if (h.z > NEAR) h = mix(t, h, (NEAR - t.z) / (h.z - t.z));
        vec3 p = mix(t, h, position.y + 0.5);
        float dist = max(length(p), 1e-3);
        float w = max(iHead.w, ${MIN_HALF_WIDTH_PX.toFixed(2)} * uPixel * dist);
        vec3 toEye = -p / dist;
        vec3 flat_ = (h - t) - toEye * dot(h - t, toEye); // część odcinka widoczna na ekranie
        float len = length(flat_);
        vec3 along = len > 1e-4 ? flat_ / len : normalize(cross(toEye, vec3(0.31, 0.95, 0.0)));
        vec3 side = cross(along, toEye);
        // zapas na zaokrąglone końce: smugacz lecący prosto na kamerę zostaje świecącą kropką
        p += side * position.x * 2.0 * w + along * position.y * 2.0 * w;
        vShape = vec3(position.x * 2.0, mix(-1.0, len / w + 1.0, position.y + 0.5), len / w);
        vColor = iColor;
        gl_Position = vFade > 0.0 ? projectionMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec3 vShape;
      varying vec4 vColor;
      varying float vFade;
      ${SCREEN_COLOR_GLSL}
      void main() {
        #include <logdepthbuf_fragment>
        float beyond = max(0.0, max(-vShape.y, vShape.y - vShape.z));
        float d = length(vec2(vShape.x, beyond));
        float ahead = clamp((vShape.y + 1.0) / (vShape.z + 1.0), 0.0, 1.0); // 0 = ogon, 1 = pocisk
        float soft = exp(-4.5 * d * d) * smoothstep(1.0, 0.75, d);
        if (vColor.a > 0.5) {
          float cover = soft * ahead * ahead * 0.30 * vFade;
          gl_FragColor = screenOver(vec4(vColor.rgb * cover, cover));
          return;
        }
        float strength = vFade * mix(0.05, 1.0, ahead * ahead);
        float core = smoothstep(0.40, 0.10, d) * strength * ahead;
        float halo = soft * strength;
        vec3 rgb = mix(vColor.rgb * halo, mix(vColor.rgb, vec3(1.0, 0.97, 0.80), 0.8), core);
        gl_FragColor = screenOver(vec4(rgb, max(core, 0.6 * halo))); // częściowo zasłania: na jasnym niebie samo dodawanie znika
        gl_FragColor.rgb *= 1.5; // świeci: cienka kreska wygładzona w świetle liniowym blednie na jasnym niebie
      }
    `,
  }));
}
