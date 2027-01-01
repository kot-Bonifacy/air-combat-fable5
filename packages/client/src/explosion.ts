import { Vector3 } from 'three';
import type { PlaneType } from '@air-combat/shared';
import type { Debris } from './debris';
import type { BlastLook, Effects } from './effects';
import type { Albedo } from './smoke-trail';

// Wybuch, rozbicie o ziemię i plusk (docs/grafika-v3-rtx.md, etap W13): kilka obrazków z atlasu z W12 i odłamki poszycia. Dym i
// ogień są na każdym poziomie grafiki takie same, bo zasłaniają samoloty. Rozmiary są dobrane do walki na kilkuset metrach: prawdziwe
// byłyby stamtąd punktem na ekranie.

const SOOT: Albedo = [0.3, 0.27, 0.25];
const DIRT: Albedo = [0.55, 0.44, 0.34];
const FOAM: Albedo = [0.95, 0.98, 1];

/** Kula płonącej benzyny. */
const FIREBALL: BlastLook = {
  clip: 'fireball',
  lifetimeS: 3.8,
  sizeStartM: 30,
  sizeEndM: 33,
  opacity: 1,
  fade: 0.15, // klatki gasną same
  albedoStart: SOOT,
  albedoEnd: SOOT,
  fire: 6,
  glow: { radius: 0.3, until: 0.36 },
  dragPerS: 1.2,
};
/** Uderzenie w ziemię: fontanna ziemi nad rozlanym ogniem. */
const GROUND_HIT: BlastLook = {
  ...FIREBALL,
  clip: 'ground',
  fire: 4.5,
  lifetimeS: 4.6,
  sizeStartM: 56,
  sizeEndM: 56,
  albedoStart: DIRT,
  albedoEnd: DIRT,
  glow: { radius: 0.32, until: 0.34 },
};
/** Rozpad w powietrzu: krótszy ogień i smugi za kawałkami. */
const AIRBURST: BlastLook = {
  ...FIREBALL,
  clip: 'airburst',
  lifetimeS: 3,
  sizeStartM: 34,
  sizeEndM: 36,
  glow: { radius: 0.24, until: 0.4 },
  dragPerS: 0.9,
};
const AFTER_SMOKE: BlastLook = {
  clip: 'smoke',
  lifetimeS: 9,
  sizeStartM: 20,
  sizeEndM: 52,
  opacity: 0.8,
  fade: 1.3,
  albedoStart: [0.09, 0.085, 0.08],
  albedoEnd: [0.3, 0.29, 0.28],
  fire: 0,
  dragPerS: 0.8,
};
const GROUND_DUST: BlastLook = { ...AFTER_SMOKE, lifetimeS: 5, sizeStartM: 14, sizeEndM: 38, opacity: 0.65, fade: 1.4, albedoStart: DIRT, albedoEnd: DIRT };
const WATER_COLUMN: BlastLook = {
  clip: 'water',
  lifetimeS: 5,
  sizeStartM: 58,
  sizeEndM: 60,
  opacity: 1,
  fade: 0.2,
  albedoStart: FOAM,
  albedoEnd: FOAM,
  fire: 0,
  dragPerS: 0,
};
const WATER_MIST: BlastLook = { ...WATER_COLUMN, clip: 'smoke', lifetimeS: 6, sizeStartM: 12, sizeEndM: 42, opacity: 0.6, fade: 1.2, dragPerS: 1.4 };

/** Kopia wyglądu w skali; mały wybuch trwa też krócej. */
function scaled(look: BlastLook, scale: number): BlastLook {
  return { ...look, sizeStartM: look.sizeStartM * scale, sizeEndM: look.sizeEndM * scale, lifetimeS: look.lifetimeS * (0.45 + 0.55 * scale) };
}

const jitter = (k: number): number => (Math.random() * 2 - 1) * k;
const at = new Vector3();
const vel = new Vector3();
const STILL = new Vector3();

export class Explosions {
  /** Mnożnik liczby odłamków i kurzu przy ziemi (preset jakości). */
  density = 1;

  constructor(
    private readonly effects: Effects,
    private readonly debris: Debris,
  ) {}

  /** Rozbicie o ziemię; `carry` = prędkość maszyny, `type` = z czyjego poszycia są odłamki. */
  crash(positionM: Vector3, type: PlaneType, carry: Vector3 = STILL): void {
    const { effects } = this;
    effects.spawn(GROUND_HIT, positionM, STILL);
    // benzyna wylatuje dalej w stronę lotu
    at.copy(positionM).addScaledVector(carry, 0.05);
    at.y = positionM.y + 14;
    vel.set(jitter(2), 6, jitter(2)).addScaledVector(carry, 0.1);
    vel.y = 6;
    effects.spawn(scaled(FIREBALL, 1.25), at, vel, 0.06);
    const dust = Math.round(4 * this.density);
    for (let i = 0; i < dust; i++) {
      const a = (i / dust) * Math.PI * 2 + jitter(0.4);
      vel.set(Math.cos(a) * 9, 1.2, Math.sin(a) * 9);
      at.copy(positionM).addScaledVector(vel, 0.35);
      at.y = positionM.y + 2;
      effects.spawn(GROUND_DUST, at, vel, 0.1 + Math.random() * 0.15);
    }
    for (let i = 0; i < 3; i++) {
      at.set(jitter(7), 12 + i * 7, jitter(7)).add(positionM);
      vel.set(jitter(2) + 2, 4 + i * 0.8, jitter(2) + 1);
      effects.spawn(AFTER_SMOKE, at, vel, 0.9 + i * 0.25);
    }
    this.debris.burst(type, positionM, carry, Math.round(26 * this.density), 34);
  }

  /** Zestrzelenie albo zderzenie w powietrzu; ogień i odłamki lecą częściowo za maszyną. */
  burst(positionM: Vector3, type: PlaneType, carry: Vector3 = STILL): void {
    const { effects } = this;
    vel.copy(carry).multiplyScalar(0.55);
    effects.spawn(scaled(AIRBURST, 0.9), positionM, vel);
    // druga, nierówna kula: sam rozpad z daleka wygląda jak gwiazda
    at.set(jitter(4), jitter(4), jitter(4)).add(positionM);
    effects.spawn(scaled(FIREBALL, 0.75), at, vel, 0.05);
    for (let i = 0; i < 2; i++) {
      at.set(jitter(2), jitter(2), jitter(2)).add(positionM);
      vel.set(jitter(2), 2, jitter(2)).addScaledVector(carry, 0.35);
      effects.spawn(scaled(AFTER_SMOKE, 0.5), at, vel, 0.5 + i * 0.3);
    }
    this.debris.burst(type, positionM, carry, Math.round(14 * this.density), 20);
  }

  /** Plusk: słup wody i mgiełka przy tafli. */
  splash(positionM: Vector3, scale = 1): void {
    const { effects } = this;
    effects.spawn(scaled(WATER_COLUMN, scale), positionM, STILL);
    if (scale < 0.2) return; // odłamek
    at.set(jitter(4), 0, jitter(4)).multiplyScalar(scale).add(positionM);
    effects.spawn(scaled(WATER_COLUMN, scale * 0.65), at, STILL, 0.12);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + jitter(0.4);
      vel.set(Math.cos(a) * 10, 0.8, Math.sin(a) * 10).multiplyScalar(scale);
      at.copy(positionM).addScaledVector(vel, 0.3);
      at.y += 1.5 * scale;
      effects.spawn(scaled(WATER_MIST, scale), at, vel, 0.1 + Math.random() * 0.3);
    }
  }
}
