import {
  CustomBlending,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearMipmapLinearFilter,
  Mesh,
  type PerspectiveCamera,
  PlaneGeometry,
  type Scene,
  ShaderMaterial,
  type Texture,
  TextureLoader,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Vector3,
  Color,
} from 'three';
import { SCREEN_COLOR_GLSL } from './tone-mapping';

// Wybuchy, dym, ogień i plusk (docs/grafika-v2-blender.md, etap G5): sprite'y z atlasu wyrenderowanego w Blenderze
// (tools/blender/effects.py), wszystkie w jednym draw callu. Barwa atlasu jest ekranowa i wymnożona przez krycie,
// więc ogień i dym mieszają się tym samym równaniem i wystarczy jedno sortowanie od tyłu. Na światło zamienia ją shader.
// Math.random jest tu OK: to czysty efekt wizualny, nie symulacja.

const ATLAS_GRID = 8;

/**
 * Klatki atlasu: [pierwsza, liczba]. `fire` to wycinek wybuchu, w którym widać sam płomień. Od `spark` w dół klatki
 * leżą w osobnym atlasie strzelania (`gunfire`), więc rzuca się je do puli, która go dostała.
 */
export const EFFECT_CLIPS = {
  explosion: [0, 32],
  fire: [3, 8],
  smoke: [32, 16],
  splash: [48, 16],
  spark: [16, 8],
  burst: [24, 16],
  dirt: [40, 8],
  spout: [48, 8],
  puff: [56, 8],
} as const;
export type EffectClip = keyof typeof EFFECT_CLIPS;

/** Barwa ekranowa (sRGB 0..1) z zapisu 0xrrggbb, z pominięciem zarządzania barwą three. */
export type ScreenColor = readonly [number, number, number];
export function screenColor(hex: number): ScreenColor {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

export interface SpriteLook {
  clip: EffectClip;
  lifetimeS: number;
  /** Bok kwadratu na starcie i na końcu życia [m]; rośnie szybko, potem coraz wolniej. */
  sizeStartM: number;
  sizeEndM: number;
  /** Krycie na starcie; gaśnie do zera. */
  opacity: number;
  colorStart: ScreenColor;
  colorEnd: ScreenColor;
  /** 0 = zasłania tło jak dym, 1 = tylko świeci. */
  glow?: number;
  /** Pion zawsze do góry i podstawa w punkcie (słup wody). */
  upright?: boolean;
  /** Hamowanie w powietrzu [1/s]; 0 = leci bez oporu (płomień niesiony przez maszynę). */
  dragPerS?: number;
  /** Wykładnik gaśnięcia: 1 = liniowo, mniej = trzyma krycie do końca życia. */
  fadePower?: number;
}

interface Sprite {
  look: SpriteLook;
  position: Vector3;
  velocity: Vector3;
  ageS: number;
  angle: number;
  viewDistSq: number;
}

/** Hamowanie powietrza dla rozlatujących się kłębów [1/s]. */
const DRAG_PER_S = 1.2;

export class EffectSprites {
  private readonly sprites: Sprite[] = [];
  private readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly place: InstancedBufferAttribute;
  private readonly look: InstancedBufferAttribute;
  private readonly tint: InstancedBufferAttribute;

  constructor(
    scene: Scene,
    atlas: Texture,
    private readonly capacity: number,
  ) {
    const quad = new PlaneGeometry(1, 1);
    const geometry = new InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.getAttribute('position'));
    const attr = (name: string): InstancedBufferAttribute => {
      const a = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
      a.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, a);
      return a;
    };
    this.place = attr('iPlace'); // środek (świat), bok
    this.look = attr('iLook'); // obrót (rad) albo 10 = pion, klatka, krycie, świecenie
    this.tint = attr('iTint'); // barwa, ostatnia klatka klipu
    geometry.instanceCount = 0;
    this.mesh = new Mesh(geometry, spriteMaterial(atlas));
    this.mesh.name = 'effect_sprites';
    this.mesh.frustumCulled = false; // rozsiane po całym świecie
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  get count(): number {
    return this.sprites.length;
  }

  /** Środek widocznych kłębów (po nim three układa kolejność rysowania) albo null, gdy nic nie widać. */
  get center(): Vector3 | null {
    return this.mesh.visible ? this.mesh.position : null;
  }

  /** Dodaje sprite; `delayS` opóźnia pojawienie się. Pełna pula oddaje miejsce najstarszego. */
  spawn(look: SpriteLook, position: Vector3, velocity: Vector3, delayS = 0, angle = Math.random() * Math.PI * 2): void {
    const s: Sprite =
      this.sprites.length >= this.capacity
        ? this.sprites.shift()!
        : { look, position: new Vector3(), velocity: new Vector3(), ageS: 0, angle: 0, viewDistSq: 0 };
    s.look = look;
    s.position.copy(position);
    s.velocity.copy(velocity);
    s.ageS = -delayS;
    s.angle = angle;
    this.sprites.push(s);
  }

  clear(): void {
    this.sprites.length = 0;
    this.mesh.geometry.instanceCount = 0;
    this.mesh.visible = false;
  }

  /** Starzenie i ruch, potem bufory instancji od najdalszego do najbliższego. Wołać po ustawieniu kamery. */
  update(dtS: number, camera: PerspectiveCamera): void {
    let alive = 0;
    for (const s of this.sprites) {
      s.ageS += dtS;
      if (s.ageS >= s.look.lifetimeS) continue;
      if (s.ageS > 0) {
        s.position.addScaledVector(s.velocity, dtS);
        const drag = Math.exp(-(s.look.dragPerS ?? DRAG_PER_S) * dtS);
        s.velocity.x *= drag;
        s.velocity.z *= drag;
      }
      this.sprites[alive++] = s;
    }
    this.sprites.length = alive;
    this.upload(camera);
  }

  private upload(camera: PerspectiveCamera): void {
    const visible = this.sprites.filter((s) => s.ageS >= 0);
    this.mesh.visible = visible.length > 0;
    this.mesh.geometry.instanceCount = visible.length;
    if (visible.length === 0) return;
    for (const s of visible) s.viewDistSq = s.position.distanceToSquared(camera.position);
    visible.sort((a, b) => b.viewDistSq - a.viewDistSq);
    const center = this.mesh.position.set(0, 0, 0); // three układa przezroczyste obiekty po ich położeniu
    visible.forEach((s, i) => {
      const { look } = s;
      const life = s.ageS / look.lifetimeS;
      const grow = 1 - (1 - life) ** 2;
      const [first, count] = EFFECT_CLIPS[look.clip];
      const size = look.sizeStartM + (look.sizeEndM - look.sizeStartM) * grow;
      this.place.setXYZW(i, s.position.x, s.position.y, s.position.z, size);
      this.look.setXYZW(
        i,
        look.upright ? 10 : s.angle,
        first + life * (count - 1),
        look.opacity * (1 - life) ** (look.fadePower ?? 1),
        look.glow ?? 0,
      );
      const c = (k: 0 | 1 | 2): number => look.colorStart[k] + (look.colorEnd[k] - look.colorStart[k]) * life;
      this.tint.setXYZW(i, c(0), c(1), c(2), first + count - 1);
      center.add(s.position);
    });
    center.divideScalar(visible.length);
    for (const a of [this.place, this.look, this.tint]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, visible.length * 4);
      a.needsUpdate = true;
    }
  }
}

export function loadEffectAtlas(name: 'effects' | 'gunfire'): Texture {
  const t = new TextureLoader().load(`/textures/fx/${name}-v1.webp`);
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 1;
  return t; // bez przestrzeni barw: atlas jest już ekranowy
}

function spriteMaterial(atlas: Texture): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    fog: true,
    uniforms: {
      uAtlas: { value: atlas },
      fogColor: { value: new Color() }, // mgłę wpisuje renderer z `scene.fog`
      fogNear: { value: 0 },
      fogFar: { value: 0 },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 iPlace, iLook, iTint;
      varying vec2 vUvA, vUvB;
      varying float vMix, vOpacity, vGlow;
      varying vec3 vTint;
      const float GRID = ${ATLAS_GRID.toFixed(1)};
      vec2 cell(float frame, vec2 uv) {
        return vec2(mod(frame, GRID) + uv.x, GRID - 1.0 - floor(frame / GRID) + uv.y) / GRID;
      }
      void main() {
        vec2 corner = position.xy;
        vec2 uv01 = corner + 0.5;
        float frame = floor(iLook.y);
        vUvA = cell(frame, uv01);
        vUvB = cell(min(frame + 1.0, iTint.w), uv01);
        vMix = iLook.y - frame;
        vTint = iTint.rgb;
        vGlow = iLook.w;
        vec4 mvPosition = viewMatrix * vec4(iPlace.xyz, 1.0);
        float dist = length(mvPosition.xyz);
        if (iLook.x > 9.0) {
          // słup: pion świata, podstawa w punkcie
          vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
          vec3 right = normalize(cross(up, -mvPosition.xyz) + vec3(1e-4, 0.0, 0.0));
          mvPosition.xyz += (right * corner.x + up * (corner.y + 0.46)) * iPlace.w;
        } else {
          float c = cos(iLook.x), s = sin(iLook.x);
          mvPosition.xy += vec2(corner.x * c - corner.y * s, corner.x * s + corner.y * c) * iPlace.w;
        }
        // tuż przed kamerą gaśnie: przelot przez dym nie zasłania całego ekranu (i nie zalewa słabej karty)
        vOpacity = iLook.z * smoothstep(0.15, 0.8, dist / iPlace.w);
        gl_Position = projectionMatrix * mvPosition;
        // głębia przysunięta do kamery: grunt nie ucina kłębu prostą kreską
        vec4 nearer = projectionMatrix * vec4(mvPosition.xyz * (1.0 - min(0.5, 0.3 * iPlace.w / dist)), 1.0);
        gl_Position.z = nearer.z / nearer.w * gl_Position.w;
        #include <logdepthbuf_vertex>
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D uAtlas;
      varying vec2 vUvA, vUvB;
      varying float vMix, vOpacity, vGlow;
      varying vec3 vTint;
      ${SCREEN_COLOR_GLSL}
      void main() {
        #include <logdepthbuf_fragment>
        vec4 t = mix(texture2D(uAtlas, vUvA), texture2D(uAtlas, vUvB), vMix);
        t.a = max(0.0, (t.a * 255.0 - 2.0) / 253.0); // zapas z fxkit.py
        t *= vOpacity;
        gl_FragColor = screenOver(vec4(t.rgb * vTint, t.a * (1.0 - vGlow)));
        // mgła jak w reszcie sceny, ale na barwie wymnożonej przez krycie
        float a = gl_FragColor.a;
        if (a > 0.002) gl_FragColor.rgb = inFog(gl_FragColor.rgb / a) * a;
      }
    `,
  });
}
