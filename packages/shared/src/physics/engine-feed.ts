import type { PlaneConfig } from '../planes/loader';
import type { PlaneState } from './state';

// Zasilanie silnika przy ujemnym przeciążeniu (fizyka v3 L6, decyzja D4). Gaźnik pływakowy (Merlin XII, Sakae 12)
// przy ujemnym G traci paliwo z komory i silnik przerywa; DB 601 ma wtrysk i leci dalej. Zapas `fuelFeedFrac`
// opróżnia się przy ujemnym G i napełnia po powrocie do dodatniego. Moc trzyma się do połowy zapasu, więc krótkie
// pchnięcie nic nie kosztuje, a powrót mocy trwa dłużej niż jej utrata.

/** Zapas w komorze, poniżej którego moc maleje liniowo do zera. */
const FULL_POWER_FEED = 0.5;

/** Jeden tick zapasu w komorze gaźnika. `nG` to przeciążenie tego ticku. Silnik z wtryskiem ma zawsze pełny. */
export function stepFuelFeed(state: PlaneState, plane: PlaneConfig, nG: number, dtS: number): void {
  const carb = plane.carburettor;
  if (!carb) {
    state.fuelFeedFrac = 1;
    return;
  }
  const delta = nG < carb.cutBelowG ? -dtS / carb.cutoutS : dtS / carb.recoveryS;
  state.fuelFeedFrac = Math.min(1, Math.max(0, state.fuelFeedFrac + delta));
}

/** Część mocy, na którą wystarcza paliwa w gaźniku: 1 = silnik pracuje równo, 0 = zgasł. */
export function feedPowerFrac(state: PlaneState): number {
  return Math.min(1, state.fuelFeedFrac / FULL_POWER_FEED);
}

/** Gaz, na jaki silnik naprawdę pracuje: zero przy pustym baku, mniej przy przerwach w zasilaniu. */
export function effectiveThrottle(state: PlaneState): number {
  return state.fuelFrac > 0 ? state.throttle * feedPowerFrac(state) : 0;
}

/**
 * Opór śmigła obracanego przez opływ (fizyka v3 L6): pełny `idlePropCd` bez mocy, zanika liniowo do zera przy
 * `idlePropThrottle`. `enginePowerFrac` to moc pozostała po uszkodzeniach, więc hamuje też silnik zniszczony.
 */
export function idlePropDragCd(state: PlaneState, plane: PlaneConfig, enginePowerFrac = 1): number {
  const running = (effectiveThrottle(state) * enginePowerFrac) / plane.idlePropThrottle;
  return plane.idlePropCd * Math.max(0, 1 - running);
}
