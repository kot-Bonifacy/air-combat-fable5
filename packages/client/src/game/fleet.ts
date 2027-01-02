import type { Vector3 } from 'three';
import { DEFAULT_PLANE_TYPE, type EntitySnapshot, type PlaneType } from '@air-combat/shared';
import { createInterpolatedState, type InterpolatedState } from '../net/interpolation';
import type { Predictor } from '../net/prediction';
import { createPlaneMesh, type PlaneModel } from '../plane-mesh';
import { type OwnPilot, type PlaneMotion, type PlaneStage, PlaneView } from './plane-view';

// Wszystkie samoloty meczu albo powtórki. Kto lata, mówi snapshot; co z samolotem było, pamięta jego `PlaneView`.

/** Położenia obcych: z interpolacji albo z nagrania. */
export interface MotionSource {
  /** false = w tej chwili nic o nim nie wiadomo, zostaje, jak był. */
  sample(id: number, out: InterpolatedState): boolean;
}

const sampled = createInterpolatedState();
const ownMotion: PlaneMotion = createInterpolatedState();

/** Ruch własnego samolotu: pozycja wygładzona do obrazu, reszta wprost z predykcji. */
function predictedMotion({ sim: { state }, renderPosition, renderOrientation }: Predictor): PlaneMotion {
  ownMotion.position = renderPosition;
  ownMotion.orientation = renderOrientation;
  ownMotion.velocity = state.velocity;
  ownMotion.life = state.life;
  ownMotion.throttle = state.throttle;
  ownMotion.gearDown = state.gearDown;
  ownMotion.gearFrac = state.gearFrac;
  ownMotion.onGround = state.onGround;
  return ownMotion;
}

export class Fleet implements Iterable<PlaneView> {
  /** Obce samoloty w ostatniej klatce i ile z nich leciało bez świeżego snapshotu. */
  othersShown = 0;
  othersExtrapolated = 0;
  private readonly views = new Map<number, PlaneView>();
  private readonly present = new Set<number>();
  /** Modele, których wczytywanie się skończyło, także błędem. */
  private readonly loaded = new WeakSet<PlaneModel>();

  constructor(
    private readonly stage: PlaneStage,
    private readonly createModel: (type: PlaneType) => PlaneModel = createPlaneMesh,
  ) {}

  [Symbol.iterator](): Iterator<PlaneView> {
    return this.views.values();
  }

  get(id: number | null): PlaneView | undefined {
    return id === null ? undefined : this.views.get(id);
  }

  typeOf(id: number): PlaneType {
    return this.views.get(id)?.type ?? DEFAULT_PLANE_TYPE;
  }

  /** Część samolotów z wczytanym modelem 3D; 0, dopóki nie ma żadnego samolotu. */
  get loadedFrac(): number {
    if (this.views.size === 0) return 0;
    let n = 0;
    for (const { model } of this) if (this.loaded.has(model)) n++;
    return n / this.views.size;
  }

  /** Skład i stan z najnowszego snapshotu; kogo w nim nie ma, ten znika. */
  sync(entities: readonly EntitySnapshot[]): void {
    this.present.clear();
    for (const entity of entities) {
      this.present.add(entity.id);
      let view = this.views.get(entity.id);
      if (view?.type !== entity.planeType) {
        view?.dispose();
        view = this.add(entity.id, entity.planeType);
      }
      view.sync(entity);
    }
    for (const view of this) if (!this.present.has(view.id)) this.remove(view);
  }

  /** Wołać co klatkę. `own` = samolot gracza, gdy jakiś prowadzi; `quiet` = bez dźwięku. */
  update(dtS: number, others: MotionSource, own: OwnPilot | null, quiet: boolean): void {
    this.othersShown = 0;
    this.othersExtrapolated = 0;
    for (const view of this) {
      if (own !== null && view.id === own.id) {
        if (own.predictor.ready) view.update(dtS, predictedMotion(own.predictor), own, quiet);
      } else if (others.sample(view.id, sampled)) {
        this.othersShown++;
        if (sampled.extrapolated) this.othersExtrapolated++;
        view.update(dtS, sampled, null, quiet);
      }
    }
  }

  /** Dym, ogień, kurz i para; wołać co klatkę po `update`. */
  emit(dtS: number, density: number): void {
    for (const view of this) view.emit(dtS, density);
  }

  castGroundShadows(): void {
    for (const view of this) view.castGroundShadow();
  }

  heatExhausts(camera: Vector3): void {
    for (const view of this) view.heatExhaust(camera);
  }

  /** Zmienił się kształt gruntu. */
  settle(): void {
    for (const view of this) view.settle();
  }

  silence(): void {
    for (const view of this) view.silence();
  }

  /** Skok w powtórce: samoloty tracą całą historię, a modele zostają, bo inaczej wczytywałyby się od nowa. */
  forgetHistory(): void {
    for (const view of this) {
      const { id, type, model } = view;
      view.silence();
      model.hideWreck();
      this.views.set(id, new PlaneView(id, type, model, this.stage));
    }
  }

  clear(): void {
    for (const view of this) this.remove(view);
  }

  private add(id: number, type: PlaneType): PlaneView {
    const model = this.createModel(type);
    const view = new PlaneView(id, type, model, this.stage);
    this.stage.scene.add(model.object);
    this.views.set(id, view);
    void this.stage.debris.prepare(type);
    void model.ready.then(() => this.loaded.add(model));
    return view;
  }

  private remove(view: PlaneView): void {
    view.dispose();
    this.views.delete(view.id);
  }
}
