import { BatchedMesh, Matrix4, type Object3D, Quaternion, type Scene, Vector3 } from 'three';
import type { PlaneType } from '@air-combat/shared';
import type { Effects } from './effects';
import { type DebrisKit, loadDebrisKit } from './plane-mesh';
import { SmokeEmitter, zoneSmokeTier } from './smoke';
import type { TrailLook } from './smoke-trail';

// Odłamki z poszycia rozbitego samolotu (tools/blender/debris.py; jeden draw call na typ) i urwane końcówki skrzydeł: lot
// balistyczny z oporem, czysto wizualny. Co spadnie na ląd, leży tam, dopóki nie zabraknie miejsca; w wodzie znika z pluskiem.

const GRAVITY_MS2 = 9.81;
/** Odłamków jednego typu samolotu naraz; pełna pula oddaje miejsce najstarszych. */
const MAX_SHARDS = 90;
const SHARD_DRAG_PER_S = 0.35;
/** Co który kawałek ciągnie dym i jak długo [s]. */
const SMOKING_EVERY = 6;
const SHARD_SMOKE_S = 1.6;
const SHARD_SMOKE: TrailLook = {
  lifetimeS: 1.3,
  radiusStartM: 0.12,
  radiusEndM: 0.75,
  density: 1.3,
  thinning: 1,
  albedoStart: [0.05, 0.047, 0.045],
  albedoEnd: [0.22, 0.21, 0.2],
  riseMs: 0.8,
  wanderMs: 0.5,
  carry: 0,
  stepS: 0.08,
  fire: 0,
  fireS: 1,
};
/** Dym leżącej końcówki skrzydła. */
const WING_SMOULDER: TrailLook = { ...SHARD_SMOKE, lifetimeS: 5, radiusEndM: 2.2, density: 0.9, riseMs: 2.5, stepS: 0.6 };
/** Urwane skrzydło ma dużą powierzchnię: szybko traci prędkość i opada z ok. 40 m/s. */
const WING_DRAG_PER_M = GRAVITY_MS2 / 40 ** 2;
const WING_SMOKE_S = 6;
const MAX_WINGS = 16;

interface Shard {
  slot: number;
  position: Vector3;
  velocity: Vector3;
  axis: Vector3;
  turn: Quaternion;
  spin: number;
  ageS: number;
  landed: boolean;
  smoke: SmokeEmitter | null;
}

/** Odłamki jednego typu samolotu. */
interface Pile {
  mesh: BatchedMesh;
  pieces: number[];
  shards: Shard[];
}

interface LooseWing {
  object: Object3D;
  velocity: Vector3;
  axis: Vector3;
  spin: number;
  ageS: number;
  landed: boolean;
  smoke: SmokeEmitter;
}

const randomAxis = (out: Vector3): Vector3 =>
  out.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
const mat = new Matrix4();
const quat = new Quaternion();
const still = new Vector3(1, 1, 1);
const UP = new Vector3(0, 1, 0);

/** Wszystkie kawałki w jednej siatce; na początku żadnego nie widać. */
function pileOf({ pieces, material }: DebrisKit): Pile {
  const vertices = pieces.reduce((n, g) => n + g.getAttribute('position').count, 0);
  const indices = pieces.reduce((n, g) => n + (g.index?.count ?? 0), 0);
  const mesh = new BatchedMesh(MAX_SHARDS, vertices, indices, material);
  mesh.name = 'debris';
  mesh.frustumCulled = mesh.perObjectFrustumCulled = mesh.sortObjects = false;
  mesh.visible = false;
  return { mesh, pieces: pieces.map((g) => mesh.addGeometry(g)), shards: [] };
}

export class Debris {
  private readonly piles = new Map<PlaneType, Pile | null>();
  private readonly wings: LooseWing[] = [];

  /** `floorHeightM` = wysokość lądu albo tafli; `isWater` rozstrzyga, czy coś tam zostaje, czy tonie. */
  constructor(
    private readonly scene: Scene,
    private readonly floorHeightM: (x: number, z: number) => number,
    private readonly isWater: (x: number, z: number) => boolean,
    private readonly onSplash: (at: Vector3, size: number) => void,
    private readonly load: (type: PlaneType) => Promise<DebrisKit | null> = loadDebrisKit,
  ) {}

  get wingCount(): number {
    return this.wings.length;
  }

  get shardCount(): number {
    let n = 0;
    for (const pile of this.piles.values()) n += pile?.shards.length ?? 0;
    return n;
  }

  /** Wczytuje odłamki tego samolotu z wyprzedzeniem; bez tego jego pierwszy wybuch byłby bez nich. */
  async prepare(type: PlaneType): Promise<void> {
    if (this.piles.has(type)) return;
    this.piles.set(type, null);
    const kit = await this.load(type);
    if (!kit) return;
    const pile = pileOf(kit);
    this.scene.add(pile.mesh);
    this.piles.set(type, pile);
  }

  burst(type: PlaneType, positionM: Vector3, carry: Vector3, count: number, speedMs: number): void {
    const pile = this.piles.get(type);
    if (!pile) return;
    for (let i = 0; i < count; i++) {
      if (pile.shards.length >= MAX_SHARDS) this.remove(pile, 0);
      const velocity = randomAxis(new Vector3()).multiplyScalar(speedMs * (0.4 + Math.random()));
      velocity.y = Math.abs(velocity.y) + speedMs * 0.3;
      pile.shards.push({
        slot: pile.mesh.addInstance(pile.pieces[i % pile.pieces.length]!),
        position: positionM.clone(),
        velocity: velocity.addScaledVector(carry, 0.5),
        axis: randomAxis(new Vector3()),
        turn: new Quaternion().setFromAxisAngle(randomAxis(new Vector3()), Math.random() * 6),
        spin: 3 + Math.random() * 10,
        ageS: 0,
        landed: false,
        smoke: i % SMOKING_EVERY === 0 ? new SmokeEmitter() : null,
      });
    }
    pile.mesh.visible = pile.shards.length > 0;
  }

  private remove(pile: Pile, index: number): void {
    const [shard] = pile.shards.splice(index, 1);
    if (shard) pile.mesh.deleteInstance(shard.slot);
  }

  /** Urwana końcówka: `object` ma już pozycję i obrót świata, `side` = +1 lewa, −1 prawa. */
  addWing(object: Object3D, planeVelocity: Vector3, side: 1 | -1): void {
    if (this.wings.length >= MAX_WINGS) this.scene.remove(this.wings.shift()!.object);
    this.scene.add(object);
    const outward = new Vector3(side * 6, 5, -3).applyQuaternion(object.quaternion);
    this.wings.push({
      object,
      velocity: outward.add(planeVelocity),
      axis: new Vector3(0.25, 0.15, -side).normalize(),
      spin: 5 + Math.random() * 3,
      ageS: 0,
      landed: false,
      smoke: new SmokeEmitter(),
    });
  }

  clear(): void {
    for (const pile of this.piles.values()) {
      while (pile?.shards.length) this.remove(pile, pile.shards.length - 1);
      if (pile) pile.mesh.visible = false;
    }
    for (const w of this.wings) this.scene.remove(w.object);
    this.wings.length = 0;
  }

  update(dtS: number, effects: Effects): void {
    for (const pile of this.piles.values()) if (pile) this.updateShards(pile, dtS, effects);
    for (let i = this.wings.length - 1; i >= 0; i--) {
      const w = this.wings[i]!;
      const p = w.object.position;
      w.ageS += dtS;
      const smoking = w.ageS < WING_SMOKE_S;
      if (w.landed) {
        w.smoke.update(effects, smoking ? WING_SMOULDER : null, p, dtS);
        continue;
      }
      w.velocity.multiplyScalar(1 / (1 + WING_DRAG_PER_M * w.velocity.length() * dtS));
      w.velocity.y -= GRAVITY_MS2 * dtS;
      p.addScaledVector(w.velocity, dtS);
      w.object.rotateOnAxis(w.axis, w.spin * dtS);
      w.smoke.update(effects, smoking ? zoneSmokeTier(2) : null, p, dtS);
      const floor = this.floorHeightM(p.x, p.z);
      if (p.y > floor) continue;
      p.y = floor;
      if (this.isWater(p.x, p.z)) {
        this.onSplash(p, 0.3);
        this.scene.remove(w.object);
        this.wings.splice(i, 1);
      } else {
        w.landed = true; // leży płasko do końca meczu
        w.object.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.random() * Math.PI * 2);
        p.y += 0.12;
      }
    }
  }

  private updateShards(pile: Pile, dtS: number, effects: Effects): void {
    const drag = Math.exp(-SHARD_DRAG_PER_S * dtS);
    const { mesh, shards } = pile;
    for (let i = shards.length - 1; i >= 0; i--) {
      const s = shards[i]!;
      if (s.landed) continue;
      s.ageS += dtS;
      const { position: p } = s;
      s.velocity.multiplyScalar(drag).y -= GRAVITY_MS2 * dtS;
      p.addScaledVector(s.velocity, dtS);
      s.turn.premultiply(quat.setFromAxisAngle(s.axis, s.spin * dtS));
      s.smoke?.update(effects, s.ageS < SHARD_SMOKE_S ? SHARD_SMOKE : null, p, dtS);
      const floor = this.floorHeightM(p.x, p.z);
      if (p.y <= floor && s.ageS > 0.05) {
        p.y = floor;
        s.smoke?.update(effects, null, p, dtS);
        if (this.isWater(p.x, p.z)) {
          if (i % 3 === 0) this.onSplash(p, 0.12);
          this.remove(pile, i);
          continue;
        }
        s.landed = true;
        // blacha kładzie się prawie płasko, trochę wbita w ziemię
        s.turn.setFromAxisAngle(UP, Math.random() * 6).multiply(quat.setFromAxisAngle(s.axis, 0.25));
      }
      mesh.setMatrixAt(s.slot, mat.compose(p, s.turn, still));
    }
    mesh.visible = shards.length > 0;
  }
}
