import { Euler, Vector3 } from 'three';
import {
  LANDING_MAX_BANK_DEG,
  LANDING_MAX_DRIFT_DEG,
  LANDING_MAX_PITCH_DEG,
  LANDING_MIN_PITCH_DEG,
} from '../constants';
import { getForward } from '../math/frame';
import type { PlaneState } from '../physics/state';
import type { PlaneConfig } from '../planes/loader';
import { inLandingArea } from './airfield';
import type { GameMap } from './game-map';

// Jeden punkt decyzji „co znaczy dotknąć ziemi”, wspólny dla serwera i predykcji klienta (docs/lotnisko.md, §4.2).

/** Co nie pozwala wylądować: podwozie, miejsce, opadanie, przechył, pochylenie nosa, lot bokiem. */
export type LandingFault = 'gear' | 'area' | 'sink' | 'bank' | 'pitch' | 'drift';

const DEG_TO_RAD = Math.PI / 180;
const scratchEuler = new Euler();
const scratchNose = new Vector3();

/** Powód, dla którego kontakt z ziemią w tym stanie jest rozbiciem; `null` = samolot może przyziemić. */
export function landingFault(state: PlaneState, plane: PlaneConfig, map: GameMap): LandingFault | null {
  if (state.gearFrac < 1) return 'gear';
  if (!inLandingArea(map, state.position.x, state.position.z)) return 'area';
  const v = state.velocity;
  if (-v.y > plane.gear.maxSinkMs) return 'sink';
  // YXZ = kurs, pochylenie (ujemne X to nos w górę), przechył
  const { x, z: bankRad } = scratchEuler.setFromQuaternion(state.orientation, 'YXZ');
  if (Math.abs(bankRad) > LANDING_MAX_BANK_DEG * DEG_TO_RAD) return 'bank';
  if (-x < LANDING_MIN_PITCH_DEG * DEG_TO_RAD || -x > LANDING_MAX_PITCH_DEG * DEG_TO_RAD) return 'pitch';
  const nose = getForward(state.orientation, scratchNose);
  const driftRad = Math.atan2(Math.abs(nose.x * v.z - nose.z * v.x), nose.x * v.x + nose.z * v.z);
  return driftRad > LANDING_MAX_DRIFT_DEG * DEG_TO_RAD ? 'drift' : null;
}

/** Przyziemienie: samolot staje na kołach i toczy się tam, gdzie wskazuje nos. */
export function touchDown(state: PlaneState, contactY: number): void {
  const nose = getForward(state.orientation, scratchNose).setY(0).normalize();
  state.velocity.copy(nose.multiplyScalar(Math.max(0, state.velocity.dot(nose))));
  state.position.y = contactY;
  state.onGround = true;
}
