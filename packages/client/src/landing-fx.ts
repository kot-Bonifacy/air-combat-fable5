import { Vector3 } from 'three';
import type { Terrain } from '@air-combat/shared';
import type { Effects } from './effects';
import { followGear } from './gear-rig';
import type { PlaneModel } from './plane-mesh';
import { emitPuff, type PuffLook, SmokeEmitter } from './smoke';
import type { Albedo, TrailLook } from './smoke-trail';
import { drawnTerrainHeightM } from './wreck-pose';

// Lądowanie i ruch po ziemi od strony obrazu (docs/lotnisko.md, N3), po jednym na samolot: tempo podwozia, koła na RYSOWANYM
// gruncie i kurz spod kół. Dźwięk bierze stąd zdarzenia. O niczym tu nie rozstrzygamy, robi to fizyka i snapshot.

const SAND: Albedo = [0.62, 0.5, 0.33];
const SAND_THIN: Albedo = [0.72, 0.62, 0.45];

/** Smuga spod koła: zostaje nad pasem i szybko rzednie, bo kamera leci tuż za samolotem. */
const ROLL_DUST: TrailLook = {
  lifetimeS: 2,
  radiusStartM: 0.3,
  radiusEndM: 1.7,
  density: 0.8,
  thinning: 1.2,
  albedoStart: SAND,
  albedoEnd: SAND_THIN,
  riseMs: 0.7,
  wanderMs: 0.4,
  carry: 0,
  stepS: 0.09,
  fire: 0,
  fireS: 1,
};
const TOUCHDOWN_DUST: PuffLook = {
  blast: {
    clip: 'smoke',
    lifetimeS: 2.2,
    sizeStartM: 1.6,
    sizeEndM: 6,
    opacity: 0.6,
    fade: 1,
    albedoStart: SAND,
    albedoEnd: SAND_THIN,
    fire: 0,
    dragPerS: 1.2,
  },
  spawnRadiusM: 0.35,
  riseMs: 1.5,
  spreadMs: 1.6,
  carry: 0.35,
};
const TOUCHDOWN_PUFFS = 9;

/** Wolniej niż tyle [m/s] koła nie kurzą. */
const DUST_FROM_MS = 4;
const DUST_FULL_MS = 35;
const DUST_LEVELS = 6;
const DUST_TIERS: readonly TrailLook[] = Array.from({ length: DUST_LEVELS }, (_, i) => {
  const k = (i + 1) / DUST_LEVELS;
  return { ...ROLL_DUST, density: ROLL_DUST.density * k, radiusEndM: 0.5 + (ROLL_DUST.radiusEndM - 0.5) * k };
});

/** Kurz przy tej prędkości toczenia; null = za wolno. */
export function rollDustTier(speedMs: number): TrailLook | null {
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

  /** Kurz spod kół; `density` = mnożnik liczby kłębów przy przyziemieniu. */
  emit(effects: Effects, model: PlaneModel, velocity: Vector3, dtS: number, density: number): void {
    const { wheels, object } = model;
    if (!wheels) return;
    const tier = rollDustTier(this.rollMs);
    wheels.forEach((w, i) => {
      wheel.copy(w).applyQuaternion(object.quaternion).add(object.position);
      wheel.y += 0.15;
      this.dust[i]?.update(effects, tier, wheel, dtS);
      for (let k = 0; k < Math.round(TOUCHDOWN_PUFFS * this.touchdown * density); k++)
        emitPuff(effects, wheel, TOUCHDOWN_DUST, velocity);
    });
  }
}
