import { MS_TO_KMH } from '../constants';
import type { PlaneConfig } from '../planes/loader';
import type { PlaneState } from './state';

// Podwozie (docs/lotnisko.md, N1): `gearFrac` od 0 (schowane) do 1 (wysunięte) przechodzi z ticku na tick, więc
// jest częścią HiddenPilotState. Opór dokłada `pilotStep`, tak jak opór klap.

const DEG_TO_RAD = Math.PI / 180;

/**
 * Jeden tick ruchu podwozia. Powyżej `maxExtendKmh` schowane nie ruszy, ale rozpoczęty ruch trwa. `weightOnWheels`:
 * samolot stoi albo leci tuż nad gruntem, więc wysunięte podwozie zostaje mimo żądania schowania.
 */
export function stepGear(
  state: PlaneState,
  plane: PlaneConfig,
  wantDown: boolean,
  weightOnWheels: boolean,
  dtS: number,
): void {
  const { maxExtendKmh, extendTimeS } = plane.gear;
  if (state.gearFrac === 1 && weightOnWheels) state.gearDown = true;
  else state.gearDown = wantDown && (state.gearFrac > 0 || state.iasMs * MS_TO_KMH <= maxExtendKmh);
  const step = dtS / extendTimeS;
  state.gearFrac = Math.min(1, Math.max(0, state.gearFrac + (state.gearDown ? step : -step)));
}

/**
 * Wysokość środka samolotu nad gruntem, gdy koła go dotykają [m]. Koła są przed środkiem, więc z uniesionym
 * ogonem samolot stoi wyżej niż na postoju; bardziej zadarty niż na postoju już się nie obniży, bo opiera się ogonem.
 */
export function wheelContactHeightM(plane: PlaneConfig, pitchRad: number): number {
  const { standHeightM, standPitchDeg, wheelForwardM } = plane.gear;
  const standRad = standPitchDeg * DEG_TO_RAD;
  const wheelBelowM = (standHeightM + wheelForwardM * Math.sin(standRad)) / Math.cos(standRad);
  const pitch = Math.min(pitchRad, standRad);
  return wheelBelowM * Math.cos(pitch) - wheelForwardM * Math.sin(pitch);
}
