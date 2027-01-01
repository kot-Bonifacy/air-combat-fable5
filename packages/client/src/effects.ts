import {
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  type PerspectiveCamera,
  PlaneGeometry,
  type Scene,
  type ShaderMaterial,
  type Texture,
  TextureLoader,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { BLAST_GRID, blastFrame, type BlastName, BLASTS, BOUNDS_PX, frameBounds } from './blast-frames';
import { EFFECT_ATTRIBUTES, effectsMaterial, type EffectTextures } from './effects-material';
import { fireLights } from './fire-light';
import { frameDepth } from './frame-depth';
import { addHotAir } from './heat-haze';
import { type Albedo, SmokeTrail, trailDepth, trailHeat, type TrailPoint, trailRadiusM } from './smoke-trail';

// Wybuchy, plusk, dym i ogień (docs/grafika-v3-rtx.md, etap W13) w jednym draw callu: obrazki z atlasu i odcinki smug, ułożone razem
// od najdalszego. Math.random jest tu w porządku: to czysty efekt wizualny, nie symulacja.

export interface BlastLook {
  clip: BlastName;
  lifetimeS: number;
  /** Bok obrazka na początku i na końcu [m]. Wybuch rośnie już w samych klatkach. */
  sizeStartM: number;
  sizeEndM: number;
  opacity: number;
  /** Wykładnik gaśnięcia: 0 = klatki gasną same, 1 = równo. */
  fade: number;
  albedoStart: Albedo;
  albedoEnd: Albedo;
  /** Jasność ognia (biała kartka w słońcu ma 1,9). */
  fire: number;
  /** Jaka część boku świeci i do której chwili życia. */
  glow?: { radius: number; until: number };
  /** Hamowanie w powietrzu [1/s]. */
  dragPerS: number;
}

interface Blast {
  look: BlastLook;
  position: Vector3;
  velocity: Vector3;
  ageS: number;
  angle: number;
}

/** Miejsce w buforze: obrazek albo odcinek smugi między punktami `index` i `index + 1`. */
interface Item {
  blast: Blast | null;
  trail: SmokeTrail | null;
  index: number;
  away: number;
}

const FLOATS = 4;
/** Przekrój rury z postrzępionym brzegiem jest średnio tyle rzadszy od pełnego walca o tej samej średnicy. */
const FILL = 0.55;

const dirA = new Vector3();
const dirB = new Vector3();
const toPoint = new Vector3();
const ahead = new Vector3();
const middle = new Vector3();

/** Krycie wczytanego atlasu pomniejszone do `BOUNDS_PX` pikseli na klatkę. */
function smallAlpha(image: CanvasImageSource): Uint8Array {
  const [w, h] = [BLAST_GRID.cols * BOUNDS_PX, BLAST_GRID.rows * BOUNDS_PX];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return new Uint8Array(w * h).fill(255);
  context.drawImage(image, 0, 0, w, h);
  const { data } = context.getImageData(0, 0, w, h);
  return Uint8Array.from({ length: w * h }, (_, i) => data[i * 4 + 3]!);
}

export class Effects {
  private readonly blasts: Blast[] = [];
  private readonly trails = new Set<SmokeTrail>();
  private readonly items: Item[] = [];
  private readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly attrs: Record<(typeof EFFECT_ATTRIBUTES)[number], InstancedBufferAttribute>;
  private readonly textures: EffectTextures = { uBlastA: { value: null }, uBlastB: { value: null }, uBlastMotion: { value: null } };
  private bounds: Float32Array | null = null;
  private request = 0;
  private timeS = 0;

  constructor(
    scene: Scene,
    private readonly renderer: WebGLRenderer,
    private readonly capacity: number,
    detail: 0 | 1 | 2,
  ) {
    const quad = new PlaneGeometry(1, 1);
    const geometry = new InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.getAttribute('position'));
    this.attrs = Object.fromEntries(
      EFFECT_ATTRIBUTES.map((name) => {
        const a = new InstancedBufferAttribute(new Float32Array(capacity * FLOATS), FLOATS);
        a.setUsage(DynamicDrawUsage);
        geometry.setAttribute(name, a);
        return [name, a];
      }),
    ) as typeof this.attrs;
    geometry.instanceCount = 0;
    this.mesh = new Mesh(geometry, effectsMaterial(renderer, this.textures));
    this.mesh.name = 'effects';
    this.mesh.frustumCulled = false; // rozsiane po całym świecie
    this.mesh.visible = false;
    this.mesh.onBeforeRender = (r, _scene, camera) => {
      frameDepth.ensure(r, camera as PerspectiveCamera);
    };
    this.setDetail(detail);
    scene.add(this.mesh);
  }

  /** Obiekt do skompilowania przed meczem. */
  get object(): Mesh {
    return this.mesh;
  }

  get count(): number {
    return this.blasts.length;
  }

  get trailCount(): number {
    return this.trails.size;
  }

  /** Środek widocznych efektów (po nim three układa kolejność rysowania) albo null, gdy nic nie widać. */
  get center(): Vector3 | null {
    return this.mesh.visible ? this.mesh.position : null;
  }

  /** 0 = oszczędnie, 1 = dokładny dym, 2 = najdokładniejszy. Krycie zostaje to samo, żeby poziom grafiki nie dawał przewagi. */
  setDetail(detail: 0 | 1 | 2): void {
    this.mesh.material.defines = { STEPS: [4, 9, 16][detail], ...(detail && { RELIEF: '' }) };
    this.mesh.material.needsUpdate = true;
  }

  /** Atlas wybuchów; `large` = klatki 512 px dla „ultra”. Do wczytania wybuchów nie widać. */
  async load(large: boolean): Promise<void> {
    const own = ++this.request;
    const size = large ? '4k' : '2k';
    const files = [`a-${size}.avif`, `b-${size}.avif`, 'motion.png'];
    const loaded = await Promise.all(files.map((file) => new TextureLoader().loadAsync(`/textures/fx/blasts-v1-${file}`)));
    if (own !== this.request) {
      for (const t of loaded) t.dispose();
      return;
    }
    this.bounds ??= frameBounds(smallAlpha(loaded[0]!.image as CanvasImageSource));
    const { uBlastA, uBlastB, uBlastMotion } = this.textures;
    [uBlastA, uBlastB, uBlastMotion].forEach((slot, i) => {
      slot.value?.dispose();
      const next: Texture = loaded[i]!;
      this.renderer.initTexture(next); // od razu na kartę, żeby pierwszy wybuch nie szarpnął obrazem
      slot.value = next;
    });
  }

  spawn(look: BlastLook, position: Vector3, velocity: Vector3, delayS = 0, angle = Math.random() * Math.PI * 2): void {
    this.blasts.push({ look, position: position.clone(), velocity: velocity.clone(), ageS: -delayS, angle });
  }

  /** Nowa smuga; prowadzi ją wołający (`follow`), a po `release` albo gdy wołający zamilknie, rozpływa się sama. */
  startTrail(): SmokeTrail {
    const trail = new SmokeTrail();
    this.trails.add(trail);
    return trail;
  }

  clear(): void {
    this.blasts.length = 0;
    for (const trail of this.trails) trail.live = false; // źródło zacznie nową smugę
    this.trails.clear();
    this.mesh.geometry.instanceCount = 0;
    this.mesh.visible = false;
    fireLights.begin();
    fireLights.commit();
  }

  /** Starzenie, światła ognia i bufory instancji. Wołać po ustawieniu kamery i po wszystkich źródłach dymu. */
  update(dtS: number, camera: PerspectiveCamera): void {
    this.timeS += dtS;
    let alive = 0;
    for (const b of this.blasts) {
      b.ageS += dtS;
      if (b.ageS >= b.look.lifetimeS) continue;
      if (b.ageS > 0) {
        b.position.addScaledVector(b.velocity, dtS);
        const drag = Math.exp(-b.look.dragPerS * dtS);
        b.velocity.x *= drag;
        b.velocity.z *= drag;
      }
      this.blasts[alive++] = b;
    }
    this.blasts.length = alive;
    if (dtS > 0)
      for (const trail of this.trails) {
        if (trail.live && !trail.fed) trail.release(); // źródło zniknęło razem z samolotem
        if (!trail.live && !trail.age(dtS)) this.trails.delete(trail);
        trail.fed = false;
      }
    this.light(camera.position);
    this.upload(camera);
  }

  private light(eye: Vector3): void {
    fireLights.begin();
    for (const { look, position, ageS } of this.blasts) {
      if (!look.glow || ageS < 0) continue;
      const life = ageS / (look.lifetimeS * look.glow.until);
      if (life >= 1) continue;
      const size = look.sizeStartM;
      const start = Math.min(1, 0.35 + ageS / 0.12);
      middle.copy(position);
      if (BLASTS[look.clip].upright) middle.y += 0.2 * size;
      fireLights.add(middle, look.glow.radius * size * start, 1.4 * look.fire * (1 - life) ** 2, eye);
    }
    for (const { points, live } of this.trails) {
      const light = live ? points[0]?.look.light : undefined;
      if (!light) continue;
      const flicker = 0.8 + 0.2 * Math.sin(this.timeS * 31 + points[0]!.swell * 40) * Math.sin(this.timeS * 17);
      fireLights.add(points[0]!.at, light.radiusM, light.brightness * flicker, eye);
      // gorące powietrze unosi się nad płomieniem
      toPoint.copy(points[points.length - 1]!.at).y += 4 * light.radiusM;
      addHotAir(points[0]!.at, toPoint, 1.7 * light.radiusM, 1, eye);
    }
    fireLights.commit();
  }

  private item(blast: Blast | null, trail: SmokeTrail | null, index: number, away: number, n: number): void {
    const item = (this.items[n] ??= { blast, trail, index, away });
    item.blast = blast;
    item.trail = trail;
    item.index = index;
    item.away = away;
  }

  private upload(camera: PerspectiveCamera): void {
    const eye = camera.position;
    camera.getWorldDirection(ahead);
    let n = 0;
    if (this.textures.uBlastA.value)
      for (const b of this.blasts) {
        if (b.ageS < 0) continue;
        toPoint.subVectors(b.position, eye);
        if (toPoint.dot(ahead) > -b.look.sizeEndM) this.item(b, null, 0, toPoint.length(), n++);
      }
    for (const trail of this.trails) {
      const { points } = trail;
      for (let i = 0; i + 1 < points.length; i++) {
        const [p, q] = [points[i]!, points[i + 1]!];
        const reach = trailRadiusM(q);
        const [dp, dq] = [toPoint.subVectors(p.at, eye).dot(ahead), toPoint.subVectors(q.at, eye).dot(ahead)];
        if (Math.max(dp, dq) < reach) continue; // cały za kamerą
        middle.addVectors(p.at, q.at).multiplyScalar(0.5);
        this.item(null, trail, i, middle.distanceTo(eye), n++);
      }
    }
    const { mesh } = this;
    mesh.visible = n > 0;
    if (n === 0) {
      mesh.geometry.instanceCount = 0;
      return;
    }
    const all = this.items.slice(0, n).sort((a, b) => b.away - a.away);
    const drawn = all.slice(Math.max(0, n - this.capacity)); // przy przepełnieniu znikają najdalsze
    const center = mesh.position.set(0, 0, 0); // three układa przezroczyste obiekty po ich położeniu
    drawn.forEach((item, i) => {
      if (item.blast) this.writeBlast(i, item.blast);
      else this.writeSegment(i, item.trail!, item.index);
      center.add(item.blast ? item.blast.position : item.trail!.points[item.index]!.at);
    });
    center.divideScalar(drawn.length);
    mesh.geometry.instanceCount = drawn.length;
    for (const a of Object.values(this.attrs)) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, drawn.length * FLOATS);
      a.needsUpdate = true;
    }
  }

  private writeBlast(i: number, { look, position: p, ageS, angle }: Blast): void {
    const { iA, iB, iNormalA, iTintA, iSideA, iKind } = this.attrs;
    const { first, count, light, upright } = BLASTS[look.clip];
    const life = ageS / look.lifetimeS;
    const size = look.sizeStartM + (look.sizeEndM - look.sizeStartM) * (1 - (1 - life) ** 2);
    // lekko zanurzony, żeby prosta dolna krawędź pola zniknęła pod ziemią i wodą
    iA.setXYZW(i, p.x, p.y + (upright ? size * 0.4 : 0), p.z, size);
    const frame = blastFrame(look.clip, life);
    iB.setXYZW(i, upright ? 10 : angle, frame, first + count - 1, light);
    // prostokąt obejmujący obie klatki, między którymi jest animacja
    const [now, next] = [Math.floor(frame) * 4, Math.min(Math.floor(frame) + 1, first + count - 1) * 4];
    const edge = (k: number, pick: (a: number, b: number) => number, whole: number): number =>
      this.bounds ? pick(this.bounds[now + k]!, this.bounds[next + k]!) : whole;
    iSideA.setXYZW(i, edge(0, Math.min, 0), edge(1, Math.min, 0), edge(2, Math.max, 1), edge(3, Math.max, 1));
    iNormalA.setXYZW(i, look.opacity * (1 - life) ** look.fade, look.fire, 0, 0);
    const tint = (k: 0 | 1 | 2): number => look.albedoStart[k] + (look.albedoEnd[k] - look.albedoStart[k]) * life;
    iTintA.setXYZW(i, tint(0), tint(1), tint(2), 0);
    iKind.setXYZW(i, 0, 0, 0, 0);
  }

  /** Kierunek smugi w punkcie: ta sama płaszczyzna zamyka jeden odcinek i otwiera następny. Liczony szeroko, żeby się nie przecinały. */
  private across(points: readonly TrailPoint[], index: number, out: Vector3): void {
    out.subVectors(points[Math.min(points.length - 1, index + 2)]!.at, points[Math.max(0, index - 2)]!.at).normalize();
  }

  private writeSegment(i: number, { points }: SmokeTrail, index: number): void {
    const { iA, iB, iNormalA, iNormalB, iTintA, iTintB, iSideA, iSideB, iKind } = this.attrs;
    const [a, b] = [points[index]!, points[index + 1]!];
    this.across(points, index, dirA);
    this.across(points, index + 1, dirB);
    const [ra, rb] = [trailRadiusM(a), trailRadiusM(b)];
    iA.setXYZW(i, a.at.x, a.at.y, a.at.z, ra);
    iB.setXYZW(i, b.at.x, b.at.y, b.at.z, rb);
    iNormalA.setXYZW(i, dirA.x, dirA.y, dirA.z, trailDepth(a) / (2 * ra * FILL));
    iNormalB.setXYZW(i, dirB.x, dirB.y, dirB.z, trailDepth(b) / (2 * rb * FILL));
    const { look } = a;
    const life = Math.min(1, a.ageS / look.lifetimeS);
    const tint = (k: 0 | 1 | 2): number => look.albedoStart[k] + (look.albedoEnd[k] - look.albedoStart[k]) * life;
    iTintA.setXYZW(i, tint(0), tint(1), tint(2), a.along);
    iTintB.setXYZW(i, trailHeat(a), trailHeat(b), 0, b.along);
    iSideA.setXYZW(i, a.side.x, a.side.y, a.side.z, 0);
    iSideB.setXYZW(i, b.side.x, b.side.y, b.side.z, 0);
    iKind.setXYZW(i, 0, Math.sqrt(look.radiusStartM * look.radiusEndM), 0, 1);
  }
}
