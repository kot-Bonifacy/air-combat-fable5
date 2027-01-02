import { allMuzzles, planeConfigOf, type Armament, type PlaneType } from '@air-combat/shared';
import { BF109_LOOK } from './bf109';
import type { PlaneLook } from './plane-look';
import { SPITFIRE_LOOK } from './spitfire';
import { ZERO_LOOK } from './zero';

export const PLANE_LOOKS: Record<PlaneType, PlaneLook> = {
  spitfire: SPITFIRE_LOOK,
  bf109: BF109_LOOK,
  zero: ZERO_LOOK,
};

/** Wyloty luf dla oka. W modelu zmierzone są tylko lufy uzbrojenia podstawowego; inny wariant błyska z punktów fizyki. */
export function visualMuzzles(type: PlaneType, armament: Armament): PlaneLook['muzzlesM'] {
  return armament === planeConfigOf(type, 0).armament ? PLANE_LOOKS[type].muzzlesM : allMuzzles(armament);
}
