import { Vector3 } from 'three';
import type { Debris } from './debris';
import { type EffectSprites, screenColor, type SpriteLook } from './effect-sprites';

// Wybuch i plusk: kilka sprite'ów z atlasu (kula ognia, kłęby dymu, słup wody) i odłamki.

const WHITE = screenColor(0xffffff);

const FIREBALL: SpriteLook = {
  clip: 'explosion',
  lifetimeS: 1.9,
  sizeStartM: 17,
  sizeEndM: 30,
  opacity: 1,
  colorStart: WHITE,
  colorEnd: WHITE,
  fadePower: 0.25, // klatki gasną same
};
const FLASH: SpriteLook = {
  clip: 'fire',
  lifetimeS: 0.16,
  sizeStartM: 26,
  sizeEndM: 44,
  opacity: 0.9,
  colorStart: WHITE,
  colorEnd: screenColor(0xffb060),
  glow: 1,
};
const AFTER_SMOKE: SpriteLook = {
  clip: 'smoke',
  lifetimeS: 5.5,
  sizeStartM: 9,
  sizeEndM: 27,
  opacity: 0.8,
  colorStart: screenColor(0x2b2826),
  colorEnd: screenColor(0x7c7a78),
};
const WATER_COLUMN: SpriteLook = {
  clip: 'splash',
  lifetimeS: 2.4,
  sizeStartM: 20,
  sizeEndM: 27,
  opacity: 1,
  colorStart: WHITE,
  colorEnd: screenColor(0xe4eef4),
  upright: true,
  fadePower: 0.35,
};
const WATER_MIST: SpriteLook = {
  clip: 'smoke',
  lifetimeS: 2.8,
  sizeStartM: 6,
  sizeEndM: 19,
  opacity: 0.6,
  colorStart: WHITE,
  colorEnd: screenColor(0xe8f0f5),
};

/** Kopia wyglądu w skali; mały wybuch trwa też krócej. */
function scaled(look: SpriteLook, scale: number): SpriteLook {
  return {
    ...look,
    sizeStartM: look.sizeStartM * scale,
    sizeEndM: look.sizeEndM * scale,
    lifetimeS: look.lifetimeS * (0.45 + 0.55 * scale),
  };
}

const jitter = (k: number): number => (Math.random() * 2 - 1) * k;
const at = new Vector3();
const vel = new Vector3();

export class Explosions {
  /** Mnożnik liczby kłębów i odłamków (preset jakości). */
  density = 1;

  constructor(
    private readonly sprites: EffectSprites,
    private readonly debris: Debris,
  ) {}

  /**
   * Wybuch w punkcie; `scale` 1 = rozbicie o ziemię, ok. 0,4 = zestrzelenie w powietrzu.
   * `carryVelocity` = prędkość rozbitej maszyny; odłamki i ogień lecą częściowo za nią.
   */
  spawn(positionM: Vector3, scale = 1, carryVelocity?: Vector3): void {
    const carry = carryVelocity ?? vel.set(0, 0, 0).clone();
    this.sprites.spawn(scaled(FLASH, scale), positionM, vel.set(0, 0, 0));
    for (let i = 0; i < 3; i++) {
      at.set(jitter(4), i * 2.5 + 1, jitter(4)).multiplyScalar(scale).add(positionM);
      vel.set(jitter(3), 4 + i * 2, jitter(3)).multiplyScalar(scale).addScaledVector(carry, 0.12);
      this.sprites.spawn(scaled(FIREBALL, scale * (1 - 0.2 * i)), at, vel, i * 0.07, jitter(0.5));
    }
    for (let i = 0; i < Math.round(7 * this.density); i++) {
      at.set(jitter(5), 3 + Math.random() * 5, jitter(5)).multiplyScalar(scale).add(positionM);
      vel.set(jitter(4), 3 + Math.random() * 5, jitter(4)).multiplyScalar(scale).addScaledVector(carry, 0.08);
      this.sprites.spawn(scaled(AFTER_SMOKE, scale * (0.7 + 0.5 * Math.random())), at, vel, 0.25 + Math.random() * 0.5);
    }
    this.debris.burst(positionM, carry, Math.round((8 + 10 * scale) * this.density), 14 + 22 * scale);
  }

  /** Plusk: słup wody i mgiełka przy tafli zamiast ognia. */
  splash(positionM: Vector3, scale = 1): void {
    const still = vel.set(0, 0, 0);
    for (let i = 0; i < 3; i++) {
      at.set(jitter(3.5), 0, jitter(3.5)).multiplyScalar(scale).add(positionM);
      this.sprites.spawn(scaled(WATER_COLUMN, scale * (1 - 0.22 * i)), at, still, i * 0.09);
    }
    for (let i = 0; i < Math.round(7 * this.density); i++) {
      const a = Math.random() * Math.PI * 2;
      vel.set(Math.cos(a) * 9, 0.8, Math.sin(a) * 9).multiplyScalar(scale);
      at.copy(positionM).addScaledVector(vel, 0.25);
      at.y += 1.2 * scale;
      this.sprites.spawn(scaled(WATER_MIST, scale), at, vel, Math.random() * 0.25);
    }
  }
}
