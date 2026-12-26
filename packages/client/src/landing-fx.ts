import { Vector3 } from 'three';
import type { Terrain } from '@air-combat/shared';
import { type EffectSprites, screenColor } from './effect-sprites';
import { followGear } from './gear-rig';
import type { PlaneModel } from './plane-mesh';
import { emitPuff, SmokeEmitter, type SmokeProfile, type SmokeTier } from './smoke';
import { drawnTerrainHeightM } from './wreck-pose';

// Lądowanie i ruch po ziemi od strony obrazu (docs/lotnisko.md, N3), po jednym na samolot: tempo podwozia, koła na RYSOWANYM
// gruncie i kurz spod kół. Dźwięk bierze stąd zdarzenia. O niczym tu nie rozstrzygamy, robi to fizyka i snapshot.

const SAND = screenColor(0xd8c7a2);
const SAND_THIN = screenColor(0xeee4cd);

/** Kłąb spod koła: zostaje nad pasem i szybko rzednie, bo kamera leci tuż za samolotem. */
const ROLL_DUST: SmokeProfile = {
  clip: 'smoke',
  lifetimeS: 1.8,
  spawnRadiusM: 0.12,
  riseSpeedMs: 0.7,
  spreadSpeedMs: 0.5,
  sizeStartM: 0.9,
  sizeEndM: 4.2,
  opacity: 0.7,
  colorStart: SAND,
  colorEnd: SAND_THIN,
  carry: 0.25,
};
const TOUCHDOWN_DUST: SmokeProfile = {
  ...ROLL_DUST,
  lifetimeS: 2.2,
  spawnRadiusM: 0.35,
  riseSpeedMs: 1.5,
  spreadSpeedMs: 1.6,
  sizeStartM: 1.2,
  sizeEndM: 5.5,
  opacity: 0.85,
  carry: 0.35,
};
const TOUCHDOWN_PUFFS = 9;

/** Wolniej niż tyle [m/s] koła nie kurzą. */
const DUST_FROM_MS = 4;
const DUST_FULL_MS = 35;
const DUST_LEVELS = 6;
const DUST_TIERS: readonly SmokeTier[] = Array.from({ length: DUST_LEVELS }, (_, i) => {
  const k = (i + 1) / DUST_LEVELS;
  return {
    profile: { ...ROLL_DUST, opacity: ROLL_DUST.opacity * k, sizeEndM: 1.4 + (ROLL_DUST.sizeEndM - 1.4) * k },
    intervalS: 0.075 - 0.047 * k,
  };
});

/** Kurz przy tej prędkości toczenia; null = za wolno. */
export function rollDustTier(speedMs: number): SmokeTier | null {
  if (speedMs < DUST_FROM_MS) return null;
  const k = Math.min(1, (speedMs - DUST_FROM_MS) / (DUST_FULL_MS - DUST_FROM_MS));
  return DUST_TIERS[Math.min(DUST_LEVELS - 1, Math.floor(k * DUST_LEVELS))]!;
}

/** Krótszy lot to odbicie albo korekta predykcji, a nie lądowanie: bez kurzu i stuku. */
const MIN_FLIGHT_S = 0.5;
/** Dopasowanie do gruntu dochodzi w tym czasie [s], więc przyziemienie i oderwanie nie szarpią obrazem. */
const FIT_TAU_S = 0.12;

const wheel = new Vector3();

/** O ile przesunąć stojący samolot w pionie, żeby koła dotykały narysowanego gruntu, a nie tego z fizyki. */
export function groundFitM(
  terrain: Terrain,
  { object, wheels }: Pick<PlaneModel, 'object' | 'wheels'>,
): number {
  if (!wheels) return 0;
  const { position, quaternion } = object;
  let drawn = 0;
  for (const w of wheels) {
    wheel.copy(w).applyQuaternion(quaternion).add(position);
    drawn += drawnTerrainHeightM(terrain, wheel.x, wheel.z) / wheels.length;
  }
  return drawn - terrain.heightAt(position.x, position.z);
}

export interface LandingState {
  onGround: boolean;
  gearDown: boolean;
  /** Tylko dla własnego samolotu; obcym zostaje bit `gearDown`. */
  gearFrac?: number;
  velocity: Vector3;
}

export class LandingFx {
  /** Siła przyziemienia 0..1 w tej klatce; 0 = nic się nie stało. */
  touchdown = 0;
  /** Podwozie jest w ruchu. */
  gearMoving = false;
  /** Podwozie właśnie doszło do końca. */
  gearLocked = false;
  /** Prędkość toczenia [m/s]; w powietrzu 0. */
  rollMs = 0;
  private gearFrac: number | null = null;
  /** Czas od oderwania [s]; null = na ziemi albo samolot widziany pierwszy raz. */
  private flightS: number | null = null;
  private sinkMs = 0;
  private fitM = 0;
  private readonly dust = [new SmokeEmitter(), new SmokeEmitter()] as const;

  /** Wołać co klatkę po ustawieniu pozycji modelu. */
  update(model: PlaneModel, state: LandingState, terrain: Terrain, dtS: number, extendTimeS: number): void {
    const { onGround, velocity } = state;
    const frac = state.gearFrac ?? followGear(this.gearFrac, state.gearDown, dtS, extendTimeS);
    const moving = frac > 0 && frac < 1;
    this.gearLocked = this.gearFrac !== null && this.gearMoving && !moving;
    this.gearMoving = moving;
    this.gearFrac = frac;
    model.setGear(frac);

    this.touchdown =
      onGround && this.flightS !== null && this.flightS > MIN_FLIGHT_S ? Math.min(1, 0.35 + this.sinkMs / 4) : 0;
    this.flightS = onGround ? null : (this.flightS ?? 0) + dtS;
    this.sinkMs = Math.max(0, -velocity.y);
    this.rollMs = onGround ? Math.hypot(velocity.x, velocity.z) : 0;

    const target = onGround ? groundFitM(terrain, model) : 0;
    this.fitM += (target - this.fitM) * -Math.expm1(-dtS / FIT_TAU_S);
    model.object.position.y += this.fitM;
  }

  /** Kurz spod kół; `density` jak przy dymie. */
  emit(sprites: EffectSprites, model: PlaneModel, velocity: Vector3, dtS: number, density: number): void {
    const { wheels, object } = model;
    if (!wheels) return;
    const tier = rollDustTier(this.rollMs);
    wheels.forEach((w, i) => {
      wheel.copy(w).applyQuaternion(object.quaternion).add(object.position);
      wheel.y += 0.15;
      this.dust[i]?.update(sprites, tier, wheel, dtS, density);
      for (let k = 0; k < Math.round(TOUCHDOWN_PUFFS * this.touchdown * density); k++)
        emitPuff(sprites, wheel, TOUCHDOWN_DUST, velocity);
    });
  }
}
