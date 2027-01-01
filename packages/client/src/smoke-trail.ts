import { Vector3 } from 'three';

// Smuga dymu albo język ognia jako ciągła rura (docs/grafika-v3-rtx.md, etap W13): punkty toru, które rosną, unoszą się i rzedną.
// Shader (effects-material.ts) liczy, ile dymu jest na drodze każdego promienia, więc smuga nie rozpada się na kłęby ani z boku,
// ani wtedy, gdy leci się dokładnie za nią.

/** Barwa w świetle liniowym: jaką część światła oddaje dym. */
export type Albedo = readonly [number, number, number];

export interface TrailLook {
  lifetimeS: number;
  radiusStartM: number;
  radiusEndM: number;
  /** Grubość dymu patrząc w poprzek świeżej smugi: 1 zasłania 63 %, 3 zasłania 95 %. Maleje do zera. */
  density: number;
  /** Jak szybko rzednie: 1 = równo, więcej = najpierw szybko. */
  thinning: number;
  albedoStart: Albedo;
  albedoEnd: Albedo;
  /** Unoszenie [m/s] i losowe błądzenie. */
  riseMs: number;
  wanderMs: number;
  /** Jaka część prędkości źródła przechodzi na gaz: płomień trzyma się silnika, dym zostaje w tyle. */
  carry: number;
  /** Odstęp punktów [s]. */
  stepS: number;
  /** Żar przy źródle (0 = sam dym) i czas [s], w którym gaśnie. */
  fire: number;
  fireS: number;
  /** Światło, które ogień rzuca wokół: promień kuli [m] i jasność. */
  light?: { radiusM: number; brightness: number };
}

export interface TrailPoint {
  at: Vector3;
  velocity: Vector3;
  ageS: number;
  /** 0 na końcach smugi, żeby nie była ucięta. */
  strength: number;
  /** Losowa grubość: smuga pęcznieje i chudnie. */
  swell: number;
  /** Droga wzdłuż smugi [m]: trzyma się gazu, więc strzępy płyną razem z nim. */
  along: number;
  /** W bok od smugi; przenoszony z punktu na punkt, żeby wzór strzępów nie skręcał się na zakrętach. */
  side: Vector3;
  look: TrailLook;
}

/** Wiatr przy ziemi i nad nią [m/s], w tę samą stronę co chmury; pochyla słupy dymu. */
const WIND = new Vector3(2.4, 0, 1.4);
/** Gaz niesiony przez samolot hamuje [1/s]. */
const DRAG_PER_S = 1.4;

const direction = new Vector3();
const jitter = (k: number): number => (Math.random() * 2 - 1) * k;

export function trailRadiusM({ look, ageS, swell }: TrailPoint): number {
  const life = Math.min(1, ageS / look.lifetimeS);
  return (look.radiusStartM + (look.radiusEndM - look.radiusStartM) * (1 - (1 - life) ** 2)) * swell;
}

export function trailHeat({ look, ageS }: TrailPoint): number {
  return look.fire * Math.max(0, 1 - ageS / look.fireS);
}

/** Grubość optyczna w poprzek smugi w tym punkcie. */
export function trailDepth({ look, ageS, strength }: TrailPoint): number {
  return look.density * strength * Math.max(0, 1 - ageS / look.lifetimeS) ** look.thinning;
}

export class SmokeTrail {
  /** Od najmłodszego. W smudze, która jeszcze się ciągnie, pierwszy punkt stoi w źródle. */
  readonly points: TrailPoint[] = [];
  /** Źródło jeszcze dymi. */
  live = true;
  /** Źródło odezwało się w tej klatce; pilnuje tego `Effects`. */
  fed = true;
  private debtS = 0;
  private readonly before = new Vector3();

  /** Prowadzi smugę za źródłem: wołać co klatkę. Punkty wypadają równo co `stepS`, także przy małej liczbie klatek. */
  follow(at: Vector3, sourceVelocity: Vector3, look: TrailLook, dtS: number): void {
    this.fed = true;
    if (this.points.length === 0) {
      this.push(at, look, 0);
      this.launch(this.points[0]!, sourceVelocity);
      this.push(at, look, 1);
      this.before.copy(at);
      this.debtS = 0;
    }
    this.age(dtS);
    this.debtS = Math.min(this.debtS + dtS, look.lifetimeS);
    while (this.debtS >= look.stepS) {
      this.debtS -= look.stepS; // tyle sekund temu źródło minęło to miejsce
      const head = this.points[0]!;
      this.launch(head, sourceVelocity);
      head.at.copy(at).lerp(this.before, dtS > 0 ? Math.min(1, this.debtS / dtS) : 0).addScaledVector(head.velocity, this.debtS);
      head.ageS = this.debtS;
      this.measure();
      this.push(at, look, 1);
    }
    const head = this.points[0]!;
    head.at.copy(at);
    head.look = look;
    this.measure();
    this.before.copy(at);
  }

  private launch({ velocity, look }: TrailPoint, sourceVelocity: Vector3): void {
    const w = look.wanderMs;
    velocity.set(jitter(w), look.riseMs + jitter(0.5 * w), jitter(w)).addScaledVector(sourceVelocity, look.carry);
  }

  private push(at: Vector3, look: TrailLook, strength: number): void {
    const along = this.points[0]?.along ?? Math.random() * 100;
    this.points.unshift({ at: at.clone(), velocity: new Vector3(), ageS: 0, strength, swell: 0.78 + 0.44 * Math.random(), along, side: new Vector3(), look });
  }

  private measure(): void {
    const [head, next] = this.points;
    if (!head || !next) return;
    head.along = next.along + head.at.distanceTo(next.at);
    if (next.side.lengthSq() === 0) next.side.set(0.6, 0.1, 0.8);
    direction.subVectors(head.at, next.at);
    if (direction.lengthSq() > 1e-6) direction.normalize();
    head.side.copy(next.side).addScaledVector(direction, -next.side.dot(direction));
    if (head.side.lengthSq() < 0.01) head.side.set(direction.y, direction.z, direction.x).cross(direction);
    head.side.normalize();
  }

  /** Koniec dymienia: czubek rozpływa się, a reszta żyje dalej. */
  release(): void {
    this.live = false;
    if (this.points[0]) this.points[0].strength = 0;
  }

  /** Starzenie i ruch gazu; false = nic już nie zostało. */
  age(dtS: number): boolean {
    const drag = Math.exp(-DRAG_PER_S * dtS);
    const calm = -Math.expm1(-0.5 * dtS); // dym z czasem płynie z wiatrem
    const { points } = this;
    for (let i = this.live ? 1 : 0; i < points.length; i++) {
      const p = points[i]!;
      p.ageS += dtS;
      p.at.addScaledVector(p.velocity, dtS);
      if (p.look.carry > 0) {
        p.velocity.x *= drag;
        p.velocity.z *= drag;
        p.velocity.y += (p.look.riseMs - p.velocity.y) * (1 - drag);
      } else {
        p.velocity.x += (WIND.x - p.velocity.x) * calm;
        p.velocity.z += (WIND.z - p.velocity.z) * calm;
      }
    }
    while (points.length > 0 && points[points.length - 1]!.ageS >= points[points.length - 1]!.look.lifetimeS) points.pop();
    return this.live || points.length > 1;
  }
}
