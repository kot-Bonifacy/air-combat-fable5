import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  type Object3D,
  Quaternion,
  type Scene,
  Vector3,
} from 'three';
import type { EffectSprites } from './effect-sprites';
import { GROUND_FIRE_TIER, SmokeEmitter, zoneSmokeTier } from './smoke';

// Odłamki (jeden InstancedMesh) i urwane końcówki skrzydeł: lot balistyczny z oporem, czysto wizualny.

const GRAVITY_MS2 = 9.81;
const MAX_SHARDS = 96;
const SHARD_LIFE_S = 5;
const SHARD_DRAG_PER_S = 0.35;
/** Urwane skrzydło ma dużą powierzchnię: szybko traci prędkość i opada z ok. 40 m/s. */
const WING_DRAG_PER_M = GRAVITY_MS2 / 40 ** 2;
const WING_SMOKE_S = 6;
const MAX_WINGS = 16;

interface Shard {
  position: Vector3;
  velocity: Vector3;
  axis: Vector3;
  spin: number;
  size: number;
  ageS: number;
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

/** Zgięty kawałek blachy, ok. 1 m. */
function shardGeometry(): BufferGeometry {
  const g = new BufferGeometry();
  const p = [-0.5, 0, -0.2, 0.1, 0.12, 0.45, 0.45, 0, -0.35, -0.5, 0, -0.2, -0.3, 0.05, 0.4, 0.1, 0.12, 0.45];
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}

const randomAxis = (out: Vector3): Vector3 =>
  out.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
const mat = new Matrix4();
const quat = new Quaternion();
const scale = new Vector3();

export class Debris {
  private readonly shards: Shard[] = [];
  private readonly wings: LooseWing[] = [];
  private readonly mesh: InstancedMesh;

  /** `floorHeightM` = wysokość lądu albo tafli; `isWater` rozstrzyga, czy coś tam zostaje, czy tonie. */
  constructor(
    private readonly scene: Scene,
    private readonly floorHeightM: (x: number, z: number) => number,
    private readonly isWater: (x: number, z: number) => boolean,
    private readonly onSplash: (at: Vector3) => void,
  ) {
    const material = new MeshStandardMaterial({ color: 0x4a4c4a, metalness: 0.4, roughness: 0.6, side: DoubleSide });
    this.mesh = new InstancedMesh(shardGeometry(), material, MAX_SHARDS);
    this.mesh.name = 'debris';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  get wingCount(): number {
    return this.wings.length;
  }

  burst(positionM: Vector3, carry: Vector3, count: number, speedMs: number): void {
    for (let i = 0; i < count; i++) {
      if (this.shards.length >= MAX_SHARDS) this.shards.shift();
      const velocity = randomAxis(new Vector3()).multiplyScalar(speedMs * (0.4 + Math.random()));
      velocity.y = Math.abs(velocity.y) + speedMs * 0.3;
      this.shards.push({
        position: positionM.clone(),
        velocity: velocity.addScaledVector(carry, 0.5),
        axis: randomAxis(new Vector3()),
        spin: 4 + Math.random() * 14,
        size: 0.25 + Math.random() ** 2 * 1.1,
        ageS: 0,
      });
    }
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
    this.shards.length = 0;
    this.mesh.visible = false;
    for (const w of this.wings) this.scene.remove(w.object);
    this.wings.length = 0;
  }

  update(dtS: number, sprites: EffectSprites, density: number): void {
    this.updateShards(dtS);
    for (let i = this.wings.length - 1; i >= 0; i--) {
      const w = this.wings[i]!;
      const p = w.object.position;
      w.ageS += dtS;
      const smoking = w.ageS < WING_SMOKE_S;
      if (w.landed) {
        w.smoke.update(sprites, smoking ? GROUND_FIRE_TIER : null, p, dtS, density);
        continue;
      }
      w.velocity.multiplyScalar(1 / (1 + WING_DRAG_PER_M * w.velocity.length() * dtS));
      w.velocity.y -= GRAVITY_MS2 * dtS;
      p.addScaledVector(w.velocity, dtS);
      w.object.rotateOnAxis(w.axis, w.spin * dtS);
      w.smoke.update(sprites, smoking ? zoneSmokeTier(2) : null, p, dtS, density);
      const floor = this.floorHeightM(p.x, p.z);
      if (p.y > floor) continue;
      p.y = floor;
      if (this.isWater(p.x, p.z)) {
        this.onSplash(p);
        this.scene.remove(w.object);
        this.wings.splice(i, 1);
      } else {
        w.landed = true; // leży płasko do końca meczu
        w.object.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.random() * Math.PI * 2);
        p.y += 0.12;
      }
    }
  }

  private updateShards(dtS: number): void {
    const drag = Math.exp(-SHARD_DRAG_PER_S * dtS);
    let n = 0;
    for (const s of this.shards) {
      s.ageS += dtS;
      s.velocity.multiplyScalar(drag).y -= GRAVITY_MS2 * dtS;
      s.position.addScaledVector(s.velocity, dtS);
      if (s.ageS > SHARD_LIFE_S || s.position.y < this.floorHeightM(s.position.x, s.position.z) - 1) continue;
      quat.setFromAxisAngle(s.axis, s.spin * s.ageS);
      this.mesh.setMatrixAt(n, mat.compose(s.position, quat, scale.setScalar(s.size)));
      this.shards[n++] = s;
    }
    this.shards.length = n;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
