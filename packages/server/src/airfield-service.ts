import { inServiceArea, SERVICE_TIME_S, totalAmmo, type DamageState, type FireControl, type GameMap, type Health, type PlaneConfig, type PlaneState } from '@air-combat/shared';

// Obsługa na lotnisku (docs/lotnisko.md, §4.4): samolot stoi bez ruchu, po SERVICE_TIME_S wszystko wraca naraz.
// Klient odlicza sam według tej samej zasady (client/landing-hud.ts), więc zmieniać oba miejsca razem.

export interface AirfieldService {
  /** Trwa obsługa (bit w snapshocie). */
  servicing: boolean;
  timerS: number;
}

/** To, co obsługa uzupełnia i naprawia. */
export interface ServicedPlane {
  readonly plane: PlaneConfig;
  readonly health: Health;
  readonly fire: FireControl;
  readonly damage: DamageState;
}

/** Pełniejszego baku nie uzupełniamy. Bez progu odrobina gazu na postoju zaczynałaby obsługę od nowa. */
const FUEL_FULL_FRAC = 0.98;

function lacksAnything(state: PlaneState, { plane, health, fire, damage }: ServicedPlane): boolean {
  return (
    state.fuelFrac < FUEL_FULL_FRAC ||
    fire.ammoRemaining < totalAmmo(plane.armament) ||
    health.hp < health.maxHp ||
    plane.zones.some((zone, i) => (damage.zoneHp[i] ?? 0) < zone.maxHp)
  );
}

/** Jeden tick obsługi. Zwraca true, gdy właśnie się skończyła. Ruszenie zeruje licznik, pożar go zatrzymuje. */
export function stepAirfieldService(
  map: GameMap,
  service: AirfieldService,
  state: PlaneState,
  serviced: ServicedPlane,
  dtS: number,
): boolean {
  const standing = state.life === 'alive' && state.onGround && state.velocity.lengthSq() === 0;
  if (!standing || !inServiceArea(map, state.position.x, state.position.z) || !lacksAnything(state, serviced)) {
    service.servicing = false;
    service.timerS = 0;
    return false;
  }
  service.servicing = !serviced.damage.onFire;
  if (!service.servicing) return false;
  service.timerS += dtS;
  if (service.timerS < SERVICE_TIME_S) return false;
  service.servicing = false;
  service.timerS = 0;
  return true;
}
