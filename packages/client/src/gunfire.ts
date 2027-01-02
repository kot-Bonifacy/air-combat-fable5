import { Object3D, type PerspectiveCamera, Quaternion, type Scene, type Texture, Vector3 } from 'three';
import {
  AA_BALLISTICS,
  aimDirectionBody,
  applyDispersion,
  type Armament,
  type Bullet,
  BulletPool,
  CANNON_DAMAGE_THRESHOLD,
  createRng,
  EMPLACEMENT_DISPERSION_MRAD,
  type HitZone,
  MRAD_TO_RAD,
  type PlaneType,
  planeConfigOf,
} from '@air-combat/shared';
import { BulletTracers } from './bullet-tracers';
import { EffectSprites, screenColor, type SpriteLook } from './effect-sprites';
import { BARREL_LENGTH_M } from './emplacement-mesh';
import { GunFlashes } from './gun-flash';

// Obraz strzelania (docs/grafika-v2-blender.md, etap G7): płomień i dym z luf, smugacze, trafienia w samoloty, kurz i
// bryzgi po pudłach. Wszystko odtwarza zdarzenia serwera; tu niczego się nie rozstrzyga. Pociski w puli są więc
// kosmetyczne, ale lecą tak jak na serwerze: z prędkością samolotu, balistyką swojej broni i co trzecim smugaczem.

/** Pociski naraz w powietrzu: osiem samolotów strzelających seriami. Pełna pula oddaje miejsce najstarszych. */
const MAX_BULLETS = 2048;
const MAX_FLASHES = 96;
const MAX_SPRITES = 700;
const EVERY_NTH_TRACER = 3;
/** Klucz stanowiska naziemnego: poza zakresem id samolotów. */
const EMPLACEMENT_KEY_BASE = 1000;
/** Dalej od kamery [m] dymu z luf i śladów pojedynczych pocisków karabinowych już nie widać. */
const SMOKE_RANGE_M = 700;
const IMPACT_RANGE_M = 2600;
/** Tylko część strzałów karabinu zostawia kłąb dymu; działko każdy. */
const GUN_SMOKE_CHANCE = 0.3;
/** W tej odległości [m] od trafionego samolotu szukamy pocisku, który trafił, żeby nie leciał dalej na wylot. */
const HIT_BULLET_REACH_M = 70;
/** Rozstaw luf stanowiska od osi [m]. */
const EMPLACEMENT_BARREL_X_M = 0.13;

const WHITE = screenColor(0xffffff);

const GUN_SMOKE: SpriteLook = {
  clip: 'puff',
  lifetimeS: 0.55,
  sizeStartM: 0.4,
  sizeEndM: 1.5,
  opacity: 0.26,
  colorStart: screenColor(0xd9d6d0),
  colorEnd: screenColor(0xe8e8e8),
  dragPerS: 3,
};
const CANNON_SMOKE: SpriteLook = { ...GUN_SMOKE, lifetimeS: 0.8, sizeStartM: 0.7, sizeEndM: 2.6, opacity: 0.42 };

/** Trafienie karabinowe: snop iskier na poszyciu i strzępek dymu, który zostaje w tyle. */
const SPARKS: SpriteLook = {
  clip: 'spark',
  lifetimeS: 0.26,
  sizeStartM: 1.3,
  sizeEndM: 2.5,
  opacity: 1,
  colorStart: WHITE,
  colorEnd: WHITE,
  dragPerS: 0,
  fadePower: 0.3,
};
const HIT_SMOKE: SpriteLook = {
  clip: 'puff',
  lifetimeS: 0.7,
  sizeStartM: 0.6,
  sizeEndM: 2.4,
  opacity: 0.45,
  colorStart: screenColor(0x8d8a86),
  colorEnd: screenColor(0xb8b8b8),
  dragPerS: 2.5,
};
/** Pocisk 20 mm wybucha: błysk, iskry i ciemny kłąb. */
const SHELL_SPARKS: SpriteLook = { ...SPARKS, lifetimeS: 0.34, sizeStartM: 3.4, sizeEndM: 6.5 };
const SHELL_BURST: SpriteLook = {
  clip: 'burst',
  lifetimeS: 0.95,
  sizeStartM: 5,
  sizeEndM: 8.5,
  opacity: 1,
  colorStart: WHITE,
  colorEnd: WHITE,
  dragPerS: 1.6,
  fadePower: 0.2, // klatki gasną same
};

const DIRT: SpriteLook = {
  clip: 'dirt',
  lifetimeS: 0.9,
  sizeStartM: 1.8,
  sizeEndM: 3.4,
  opacity: 0.95,
  colorStart: screenColor(0x9c8762),
  colorEnd: screenColor(0xd6cbb0),
  upright: true,
  fadePower: 0.4,
};
const SPOUT: SpriteLook = {
  clip: 'spout',
  lifetimeS: 0.85,
  sizeStartM: 2.6,
  sizeEndM: 3,
  opacity: 0.95,
  colorStart: WHITE,
  colorEnd: screenColor(0xe8f1f5),
  upright: true,
  fadePower: 0.3,
};
const larger = (look: SpriteLook, size: number, time: number): SpriteLook => ({
  ...look,
  sizeStartM: look.sizeStartM * size,
  sizeEndM: look.sizeEndM * size,
  lifetimeS: look.lifetimeS * time,
});
const SHELL_DIRT = larger(DIRT, 2.2, 1.5);
const SHELL_GROUND_FLASH = larger(SPARKS, 1.4, 0.5);
const SHELL_SPOUT = larger(SPOUT, 2, 1.4);

/** Kształt powierzchni pod pociskiem: wysokość rysowanego gruntu albo tafli. */
export type SurfaceAt = (x: number, z: number) => { heightM: number; water: boolean };

/** Położenie samolotu na ekranie i jego prędkość. */
export interface Shooter {
  object: Object3D;
  velocity: Vector3;
}

/** Strzelający samolot. Broń jest z jego konfiguracji, a nie z typu, bo jeden typ może mieć kilka wariantów uzbrojenia. */
export interface Gunner extends Shooter {
  readonly armament: Armament;
  /** Wyloty luf dla oka w układzie samolotu [m], po kolei grupami. */
  readonly muzzlesM: readonly (readonly [number, number, number])[];
}

const muzzle = new Vector3();
const dir = new Vector3();
const spread = new Vector3();
const at = new Vector3();
const vel = new Vector3();
const inverse = new Quaternion();
const FORWARD = new Vector3(0, 0, 1);

/**
 * Punkt na poszyciu trafionej strefy w układzie samolotu: losowo wzdłuż bryły, od strony strzelca
 * (`towardBody` = jednostkowy kierunek do niego).
 */
export function hitPointBody(zone: HitZone | undefined, towardBody: Vector3, random: () => number, out: Vector3): Vector3 {
  if (!zone) return out.set(0, 0, 0);
  const { shape } = zone;
  if (shape.kind === 'sphere') out.fromArray(shape.center);
  else out.fromArray(shape.a).lerp(at.fromArray(shape.b), random());
  return out.addScaledVector(towardBody, shape.radius);
}

export class Gunfire {
  /** Mnożnik liczby kłębów (preset jakości). */
  density = 1;
  private readonly pool = new BulletPool(MAX_BULLETS);
  private readonly tracers: BulletTracers;
  private readonly flashes: GunFlashes;
  private readonly sprites: EffectSprites;
  /** Licznik strzałów każdej grupy broni: ciągłość co trzeciego smugacza, jak na serwerze. */
  private readonly shotCounters = new Map<string, number>();
  private readonly mounts = new Map<number, Object3D>();

  constructor(
    scene: Scene,
    atlas: Texture,
    private readonly surfaceAt: SurfaceAt,
    /** Powyżej tej wysokości [m] nie ma gruntu, więc pocisków nie trzeba sprawdzać. */
    private readonly highestGroundM: number,
  ) {
    // smugacz działka to dwie kreski (pocisk i dym)
    this.tracers = new BulletTracers(scene, Math.ceil((MAX_BULLETS / EVERY_NTH_TRACER) * 1.5));
    this.flashes = new GunFlashes(scene, atlas, MAX_FLASHES);
    this.sprites = new EffectSprites(scene, atlas, MAX_SPRITES);
  }

  get bullets(): readonly Bullet[] {
    return this.pool.bullets;
  }

  /** Salwa samolotu (zdarzenie MUZZLE): `groupShots` = pociski grupy głównej i wtórnej. */
  volley(id: number, from: Gunner, seed: number, groupShots: readonly [number, number], camera: Vector3): void {
    const rng = createRng(seed);
    let first = 0;
    from.armament.groups.forEach((group, g) => {
      const barrels = group.muzzles.length;
      for (let i = 0; i < (groupShots[g] ?? 0); i++) {
        const m = from.muzzlesM[first + (i % barrels)];
        if (!m) continue;
        muzzle.fromArray(m);
        aimDirectionBody(muzzle, group.convergenceM, group.convergenceRiseM, dir);
        this.shoot(from, `${String(id)}:${String(g)}`, id, group, group.dispersionMrad, rng, camera);
      }
      first += barrels;
    });
  }

  /** Salwa stanowiska naziemnego (zdarzenie AA_FIRE); `pivot` = oś podniesienia luf, `aim` jednostkowy. */
  emplacementVolley(index: number, pivot: Vector3, aim: Vector3, seed: number, shots: number, camera: Vector3): void {
    let mount = this.mounts.get(index);
    if (!mount) this.mounts.set(index, (mount = new Object3D()));
    mount.position.copy(pivot);
    mount.quaternion.setFromUnitVectors(FORWARD, aim);
    const rng = createRng(seed);
    const key = EMPLACEMENT_KEY_BASE + index;
    const from: Shooter = { object: mount, velocity: vel.set(0, 0, 0).clone() };
    for (let i = 0; i < shots; i++) {
      muzzle.set(i % 2 ? EMPLACEMENT_BARREL_X_M : -EMPLACEMENT_BARREL_X_M, 0, BARREL_LENGTH_M);
      dir.copy(FORWARD);
      this.shoot(from, String(key), key, AA_BALLISTICS, EMPLACEMENT_DISPERSION_MRAD, rng, camera);
    }
  }

  /** Jeden strzał z lufy `muzzle` w kierunku `dir` (oba w układzie strzelca). */
  private shoot(
    from: Shooter,
    counterKey: string,
    ownerId: number,
    gun: { muzzleVelocityMs: number; bulletDragK: number; bulletLifetimeS: number; damagePerHit: number },
    dispersionMrad: number,
    rng: () => number,
    camera: Vector3,
  ): void {
    const { object, velocity } = from;
    const cannon = gun.damagePerHit >= CANNON_DAMAGE_THRESHOLD;
    this.flashes.spawn(object, muzzle, dir, cannon);
    applyDispersion(spread.copy(dir), dispersionMrad * MRAD_TO_RAD, rng).applyQuaternion(object.quaternion);
    at.copy(muzzle).applyQuaternion(object.quaternion).add(object.position);
    // pocisk dziedziczy prędkość samolotu, tak jak na serwerze: w zakręcie leci wyraźnie obok kierunku nosa
    vel.copy(velocity).addScaledVector(spread, gun.muzzleVelocityMs);
    const shot = this.shotCounters.get(counterKey) ?? 0;
    this.shotCounters.set(counterKey, shot + 1);
    const tracer = shot % EVERY_NTH_TRACER === 0;
    this.pool.spawn(at, vel, gun.damagePerHit, ownerId, tracer, gun.bulletDragK, gun.bulletLifetimeS);

    if (at.distanceToSquared(camera) > SMOKE_RANGE_M ** 2) return;
    if (Math.random() > this.density * (cannon ? 1 : GUN_SMOKE_CHANCE)) return;
    at.addScaledVector(spread, 0.5);
    vel.copy(velocity).multiplyScalar(0.45).addScaledVector(spread, 14);
    this.sprites.spawn(cannon ? CANNON_SMOKE : GUN_SMOKE, at, vel);
  }

  /**
   * Trafienie w samolot (zdarzenie HIT): błysk na poszyciu strefy, od strony strzelca (`shooterPos` null = nieznany).
   * Najbliższy pocisk strzelca znika, żeby smugacz nie przelatywał na wylot.
   */
  hit(
    shooterId: number,
    victim: Shooter,
    victimType: PlaneType,
    zone: number,
    cannon: boolean,
    shooterPos: Vector3 | null,
  ): void {
    const { object, velocity } = victim;
    let spent: Bullet | null = null;
    let best = HIT_BULLET_REACH_M ** 2;
    for (const b of this.pool.bullets) {
      if (!b.active || b.ownerId !== shooterId || b.damage >= CANNON_DAMAGE_THRESHOLD !== cannon) continue;
      const d = b.position.distanceToSquared(object.position);
      if (d < best) [spent, best] = [b, d];
    }
    if (shooterPos) dir.subVectors(shooterPos, object.position).normalize();
    else if (spent) dir.copy(spent.velocity).normalize().negate();
    else dir.set(0, -1, 0); // ogień z ziemi
    if (spent) spent.active = false;
    dir.applyQuaternion(inverse.copy(object.quaternion).invert());
    hitPointBody(planeConfigOf(victimType).zones[zone], dir, Math.random, muzzle);
    muzzle.applyQuaternion(object.quaternion).add(object.position);
    this.sprites.spawn(cannon ? SHELL_SPARKS : SPARKS, muzzle, velocity); // trzyma się samolotu
    vel.copy(velocity).multiplyScalar(0.7);
    this.sprites.spawn(cannon ? SHELL_BURST : HIT_SMOKE, muzzle, vel);
  }

  /** Lot pocisków i uderzenia w grunt albo wodę. */
  step(dtS: number, camera: Vector3): void {
    this.pool.update(dtS);
    for (const b of this.pool.bullets) {
      if (!b.active || b.position.y > this.highestGroundM) continue;
      const { heightM, water } = this.surfaceAt(b.position.x, b.position.z);
      if (b.position.y > heightM) continue;
      b.active = false;
      const cannon = b.damage >= CANNON_DAMAGE_THRESHOLD;
      if (b.position.distanceToSquared(camera) > IMPACT_RANGE_M ** 2) continue;
      if (!cannon && Math.random() > this.density) continue;
      // między klatkami pocisk przelatuje kilkanaście metrów: cofamy go do powierzchni
      const drop = b.prevPosition.y - b.position.y;
      at.lerpVectors(b.position, b.prevPosition, drop > 0 ? Math.min(1, (heightM - b.position.y) / drop) : 0);
      at.y = this.surfaceAt(at.x, at.z).heightM;
      const look = water ? (cannon ? SHELL_SPOUT : SPOUT) : cannon ? SHELL_DIRT : DIRT;
      this.sprites.spawn(larger(look, 0.65 + 0.6 * Math.random(), 1), at, vel.set(0, 0, 0));
      if (cannon && !water) this.sprites.spawn(SHELL_GROUND_FLASH, at, vel);
    }
  }

  /** Rysowanie; wołać po ustawieniu kamery. `dtS` 0 = czas stoi. */
  update(dtS: number, camera: PerspectiveCamera, viewportHeightPx: number): void {
    this.tracers.update(this.pool.bullets, camera, viewportHeightPx);
    this.flashes.update(dtS, camera, viewportHeightPx);
    this.sprites.update(dtS, camera);
  }

  clear(): void {
    for (const b of this.pool.bullets) b.active = false;
    this.shotCounters.clear();
    this.flashes.clear();
    this.sprites.clear();
  }
}
