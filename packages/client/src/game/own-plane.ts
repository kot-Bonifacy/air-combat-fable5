import {
  DEFAULT_PLANE_TYPE,
  planeConfigOf,
  totalAmmo,
  type EntitySnapshot,
  type PilotCommand,
  type PlaneConfig,
  type PlaneType,
  type Terrain,
} from '@air-combat/shared';
import type { PlaneCondition } from '../landing-guide';
import { ServiceCountdown } from '../landing-hud';
import { Predictor } from '../net/prediction';
import type { OwnPilot } from './plane-view';

// Samolot, którym leci gracz: predykcja, stan ze snapshotu i to, czego gracz żąda klawiszami. Lot liczy `Predictor`, a amunicję,
// uszkodzenia i obsługę serwer.

/** Wskazówka wariometru ma zwłokę [s], inaczej liczba migotałaby co klatkę. */
const VARIO_SMOOTH_TAU_S = 0.4;

/** Pełny zapas drugiej grupy broni (działka 20 mm); 0, gdy samolot ma jedną. */
export function secondaryAmmoMaxOf(plane: PlaneConfig): number {
  const group = plane.armament.groups[1];
  return group ? group.ammoPerGun * group.muzzles.length : 0;
}

export class OwnPlane implements OwnPilot {
  /** Prawdziwy typ przychodzi z pierwszym snapshotem. */
  type: PlaneType = DEFAULT_PLANE_TYPE;
  config!: PlaneConfig;
  predictor!: Predictor;
  ammoMax = 0;
  /** 0 = nie ma drugiej grupy broni. */
  secondaryAmmoMax = 0;

  healthFrac = 1;
  ammoFrac = 1;
  secondaryAmmoFrac = 1;
  /** Trwa obsługa na lotnisku. */
  servicing = false;

  /** Żądana pozycja klap (klawisz F) i podwozie (klawisz G). */
  flapIndex = 0;
  gearDown = false;

  /** Przyrządy: wygładzone wznoszenie [m/s], postój bez ruchu [s] i pozostały czas obsługi [s]. */
  climbMs = 0;
  standingS = 0;
  serviceLeftS: number | null = null;
  private readonly countdown = new ServiceCountdown();

  constructor(
    readonly id: number,
    readonly command: PilotCommand,
    private readonly terrain: Terrain,
  ) {
    this.setType(DEFAULT_PLANE_TYPE);
  }

  /** Stan z serwera; `ackSeq` = ostatni input, który już uwzględnił. Zwraca true za pierwszym razem. */
  reconcile(entity: EntitySnapshot, ackSeq: number): boolean {
    if (entity.planeType !== this.type) this.setType(entity.planeType); // przed predykcją, bo od typu zależą osiągi
    const first = !this.predictor.ready;
    if (first) this.gearDown = entity.gearDown;
    this.predictor.reconcile(entity, ackSeq);
    this.servicing = entity.servicing;
    this.healthFrac = entity.healthFrac;
    this.ammoFrac = entity.ammoFrac;
    this.secondaryAmmoFrac = entity.ammoSecondaryFrac;
    return first;
  }

  nextFlaps(): void {
    const count = this.config.flaps.positions.length;
    this.flapIndex = count > 0 ? (this.flapIndex + 1) % count : 0;
  }

  updateInstruments(dtS: number, onFire: boolean): void {
    const { life, velocity, onGround } = this.predictor.sim.state;
    this.climbMs += (velocity.y - this.climbMs) * (1 - Math.exp(-dtS / VARIO_SMOOTH_TAU_S));
    const standing = onGround && velocity.lengthSq() === 0;
    this.standingS = standing ? this.standingS + dtS : 0;
    this.serviceLeftS = this.countdown.update(dtS, life === 'alive' && this.servicing, onFire, standing);
  }

  /** Czego brakuje samolotowi, żeby warto było lądować. */
  condition(zoneLevels: readonly number[]): PlaneCondition {
    return {
      fuelFrac: this.predictor.sim.state.fuelFrac,
      ammoFrac: this.ammoFrac,
      secondaryAmmoFrac: this.secondaryAmmoMax > 0 ? this.secondaryAmmoFrac : 1,
      healthFrac: this.healthFrac,
      zoneLevels,
    };
  }

  private setType(type: PlaneType): void {
    this.type = type;
    this.config = planeConfigOf(type);
    this.ammoMax = totalAmmo(this.config.armament);
    this.secondaryAmmoMax = secondaryAmmoMaxOf(this.config);
    this.flapIndex = 0; // inny samolot ma inne pozycje klap
    this.predictor = new Predictor(this.config, this.terrain);
  }
}
