import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Mesh,
  MeshBasicMaterial,
  type PerspectiveCamera,
  type Scene,
  Vector3,
} from 'three';
import { setCoverLikeScreen } from './tone-mapping';

// Smugi pary z końcówek skrzydeł przy dużym przeciążeniu (zaległe z fazy 21). Wszystkie wstęgi w jednej siatce,
// czyli jednym draw callu; wstęga to pas zwrócony do kamery, rozciągnięty między kolejnymi próbkami toru.

/** Przeciążenie [G], przy którym smuga się pojawia i przy którym jest pełna. Trzeźwość pilota kończy się ok. 5 G. */
const START_G = 3.6;
const FULL_G = 5.2;
/** Poniżej tej prędkości [m/s] wir jest za słaby. */
const MIN_SPEED_MS = 55;
const FULL_SPEED_MS = 85;

const LIFE_S = 0.9;
const SAMPLE_S = 0.03;
const SAMPLES = Math.ceil(LIFE_S / SAMPLE_S) + 1;
const HALF_WIDTH_M = 0.045;
const WIDEN_M_PER_S = 0.1;
const PEAK_OPACITY = 0.5;
const TELEPORT_M = 200;
const MAX_FRAME_G = 80;
/** Bliżej kamery [m] wstęga gaśnie: w kamerze pościgowej przelatywałaby przez pół ekranu. */
const NEAR_FADE_M = [8, 24] as const;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Siła smugi 0..1 dla przeciążenia i prędkości. */
export function vaporStrength(loadG: number, speedMs: number): number {
  return smooth(START_G, FULL_G, Math.abs(loadG)) * smooth(MIN_SPEED_MS, FULL_SPEED_MS, speedMs);
}

interface Trail {
  points: { at: Vector3; strength: number; ageS: number }[];
  sinceSampleS: number;
}

const dir = new Vector3();
const side = new Vector3();
const toCam = new Vector3();

export class WingVapor {
  private readonly trails = new Map<string, Trail>();
  private readonly positions: BufferAttribute;
  private readonly colors: BufferAttribute;
  private readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>;

  constructor(
    scene: Scene,
    private readonly maxTrails: number,
  ) {
    const vertices = maxTrails * SAMPLES * 2;
    this.positions = new BufferAttribute(new Float32Array(vertices * 3), 3).setUsage(DynamicDrawUsage);
    this.colors = new BufferAttribute(new Float32Array(vertices * 4).fill(1), 4).setUsage(DynamicDrawUsage);
    const index: number[] = [];
    for (let t = 0; t < maxTrails; t++)
      for (let s = 0; s < SAMPLES - 1; s++) {
        const a = (t * SAMPLES + s) * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', this.positions);
    geometry.setAttribute('color', this.colors);
    geometry.setIndex(index);
    this.mesh = new Mesh(
      geometry,
      new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true }),
    );
    setCoverLikeScreen(this.mesh.material);
    this.mesh.name = 'wing_vapor';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** Dokłada próbkę toru końcówki `key`; wołać co klatkę dla każdej końcówki, `strength` 0 = brak pary. */
  track(key: string, tip: Vector3, strength: number, dtS: number): void {
    let trail = this.trails.get(key);
    if (!trail) {
      if (strength <= 0 || this.trails.size >= this.maxTrails) return;
      this.trails.set(key, (trail = { points: [], sinceSampleS: SAMPLE_S }));
    }
    const { points } = trail;
    const head = points[0];
    if (head && head.at.distanceTo(tip) > TELEPORT_M) points.length = 0;
    trail.sinceSampleS += dtS;
    if (points.length < 2 || trail.sinceSampleS >= SAMPLE_S) {
      trail.sinceSampleS = 0;
      const spare = points.length >= SAMPLES ? points.pop() : undefined;
      points.unshift({ at: (spare?.at ?? new Vector3()).copy(tip), strength, ageS: 0 });
    } else if (points[0]) {
      points[0].at.copy(tip); // początek wstęgi trzyma się skrzydła
      points[0].strength = strength;
    }
  }

  clear(): void {
    this.trails.clear();
    this.mesh.visible = false;
  }

  update(dtS: number, camera: PerspectiveCamera): void {
    let used = 0;
    for (const [key, { points }] of this.trails) {
      for (const p of points) p.ageS += dtS;
      while (points.length && points[points.length - 1]!.ageS > LIFE_S) points.pop();
      if (!points.some((p) => p.strength > 0)) {
        this.trails.delete(key);
        continue;
      }
      this.write(used++, points, camera);
    }
    this.mesh.visible = used > 0;
    this.mesh.geometry.setDrawRange(0, used * (SAMPLES - 1) * 6);
    if (used === 0) return;
    this.positions.needsUpdate = true;
    this.colors.needsUpdate = true;
  }

  private write(slot: number, points: Trail['points'], camera: PerspectiveCamera): void {
    const last = points.length - 1;
    for (let s = 0; s < SAMPLES; s++) {
      const i = Math.min(s, last); // nadmiarowe pary wierzchołków schodzą się w ostatnim punkcie
      const p = points[i]!;
      const ahead = points[Math.max(0, i - 1)]!.at;
      dir.subVectors(ahead, points[Math.min(last, i + 1)]!.at);
      side.crossVectors(dir, toCam.subVectors(camera.position, p.at)).normalize();
      const half = HALF_WIDTH_M + WIDEN_M_PER_S * p.ageS;
      const near = smooth(NEAR_FADE_M[0], NEAR_FADE_M[1], camera.position.distanceTo(p.at));
      const alpha = PEAK_OPACITY * p.strength * near * (1 - p.ageS / LIFE_S);
      for (const [k, sign] of [
        [0, 1],
        [1, -1],
      ] as const) {
        const v = (slot * SAMPLES + s) * 2 + k;
        this.positions.setXYZ(v, p.at.x + side.x * half * sign, p.at.y + side.y * half * sign, p.at.z + side.z * half * sign);
        this.colors.setW(v, s > last ? 0 : Math.max(0, alpha));
      }
    }
  }
}

/** Przeciążenie wzdłuż pionu samolotu z kolejnych prędkości (obcych samolotów snapshot nie podaje wprost). */
export class LoadFactorEstimate {
  private readonly last = new Vector3();
  private has = false;
  private value = 1;

  get loadG(): number {
    return this.value;
  }

  update(velocity: Vector3, up: Vector3, dtS: number): number {
    if (this.has && dtS > 0) {
      dir.subVectors(velocity, this.last).divideScalar(dtS);
      dir.y += 9.81;
      const g = dir.dot(up) / 9.81;
      // własna prędkość zmienia się 60×/s, więc przy 240 fps pojedyncza klatka pokazuje 4-krotność; więcej = teleport
      if (Math.abs(g) < MAX_FRAME_G) this.value += (g - this.value) * (1 - Math.exp(-dtS / 0.2));
    }
    this.last.copy(velocity);
    this.has = true;
    return this.value;
  }
}
