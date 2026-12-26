import { SEA_LEVEL_AIR_DENSITY_KGM3, THRUST_V_EPS_MS } from '../constants';
import { sampleCurve } from '../math/curve';
import { getForward } from '../math/frame';
import { airDensityKgM3 } from '../physics/atmosphere';
import { effectiveThrottle } from '../physics/engine-feed';
import type { ForceContribution } from '../physics/forces';
import type { PlaneState } from '../physics/state';
import type { PlaneConfig } from '../planes/loader';

/**
 * Ułamek dopalacza [0..1] zależny od wysokości (fizyka v3 L2): pełny do `wepFullHeightM`, zero od
 * `wepZeroHeightM`. Sprężarka wysoko nie daje już ciśnienia ponad moc bojową, więc nie ma czego dodać.
 */
function wepAltitudeFrac(plane: PlaneConfig, altitudeM: number): number {
  const span = plane.wepZeroHeightM - plane.wepFullHeightM;
  return Math.min(1, Math.max(0, (plane.wepZeroHeightM - altitudeM) / span));
}

/**
 * Ułamek mocy `enginePowerW` na danej wysokości, z opcjonalnym WEP. Moc bojowa ma dwa opisy do
 * wysokości krytycznej, a powyżej niej zawsze spada proporcjonalnie do gęstości (fizyka v3 L2):
 * 1. `powerCurve` w JSON: charakterystyka sprężarki per silnik; OSTATNI punkt = wysokość krytyczna,
 * 2. brak pola: pełna moc do `fullThrottleHeightM`.
 */
function powerFrac(plane: PlaneConfig, altitudeM: number, wepActive: boolean): number {
  const curve = plane.powerCurve;
  const criticalM = curve?.[curve.length - 1]?.[0] ?? plane.fullThrottleHeightM;
  let frac = curve ? sampleCurve(curve, altitudeM) : 1;
  if (altitudeM > criticalM) frac *= airDensityKgM3(altitudeM) / airDensityKgM3(criticalM);
  if (wepActive) frac *= 1 + plane.wepBoostFrac * wepAltitudeFrac(plane, altitudeM);
  return frac;
}

/** Moc silnika na pełnym gazie [W]: bojowa (`enginePowerW` z JSON × ułamek z wysokości) albo z WEP. */
export function enginePowerW(plane: PlaneConfig, altitudeM: number, wepActive = false): number {
  return plane.enginePowerW * powerFrac(plane, altitudeM, wepActive);
}

/**
 * Skala ciągu śmigła W MIEJSCU z teorii strumienia: T ∝ P^(2/3)·ρ^(1/3). Argumenty są względne
 * (moc do bojowej na poziomie morza, gęstość do ρ0), więc w punkcie odniesienia wynik to dokładnie 1.
 */
export function staticThrustFactor(powerRatio: number, densityRatio: number): number {
  return Math.cbrt(powerRatio * powerRatio * densityRatio);
}

/**
 * Ciąg: T = min(T_static · skala(P, ρ), η·P/max(V, V_eps)) wzdłuż osi nosa, gdzie P zawiera gaz i WEP.
 * Limit usuwa osobliwość T→∞ przy V→0. Skaluje się z mocą, więc gaz i WEP działają przy każdej
 * prędkości (przed L2 był stały i poniżej ok. 215 km/h górna część zakresu gazu nic nie zmieniała).
 * Uszkodzenia silnika wchodzą do obu członów przez `effectivePlaneConfig` (pilot-step.ts).
 * Pusty bak albo gaźnik opróżniony ujemnym G → efektywny gaz 0, więc T=0 (samolot szybuje).
 */
export function thrustForce(state: PlaneState, plane: PlaneConfig): ForceContribution {
  const speed = Math.max(state.velocity.length(), THRUST_V_EPS_MS);
  const altitudeM = state.position.y;
  const frac = powerFrac(plane, altitudeM, state.wepActive) * effectiveThrottle(state);
  const limitN =
    plane.staticThrustN *
    staticThrustFactor(
      frac / powerFrac(plane, 0, false),
      airDensityKgM3(altitudeM) / SEA_LEVEL_AIR_DENSITY_KGM3,
    );
  const thrustN = Math.min(limitN, (plane.propEfficiency * plane.enginePowerW * frac) / speed);
  const force = getForward(state.orientation).multiplyScalar(thrustN);
  return { name: 'ciąg', force };
}
