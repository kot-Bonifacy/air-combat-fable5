import type { PlaneLook } from './plane-look';

/** A6M2 Zero: tools/blender/zero.py z assets-src/zero. */
export const ZERO_LOOK: PlaneLook = {
  url: '/models/zero/zero-v3.glb',
  damageUrl: '/models/zero/zero-damage-v2',
  debrisUrl: '/models/zero/zero-debris-v2.glb',
  gearUrl: '/models/zero/zero-gear',
  fineUrl: '/models/zero/zero-v3',
  throws: { aileronUp: 25, aileronDown: 18, elevatorUp: 30, elevatorDown: 22, rudder: 30, flaps: 60 },
  muzzlesM: [
    [0.2, 0.33, 4.02],
    [-0.2, 0.33, 4.02],
    [2.401, -0.505, 2.879],
    [-2.401, -0.505, 2.879],
  ],
  // Gwiazdowiec R-2800 na biegu jałowym (142900; rodzina jak Sakae), RMS wyrównany do Bf 109. Przez niskie obroty nagrania 100 % gazu
  // brzmiało jak 70 % (user 2026-07-12), stąd wyższy ton.
  engine: { file: 'engine-zero.ogg', gain: 1, rate: 1.12 },
  gunRate: 1.05, // Typ 97: kaliber jak .303, ale tylko dwie lufy
  menuDistance: 1.12, // końcówka skrzydła wychodziłaby za kadr
  facts: { speedKmh: 499, turnS: 15.0, climbMs: 14.8 },
  modelSource: {
    title: 'Mitsubishi A6M2 ZERO - zeke',
    author: 'Savinien B.',
    url: 'https://sketchfab.com/3d-models/mitsubishi-a6m2-zero-zeke-d701787b75fa4c979792b0c0c14221e2',
    license: 'CC BY 4.0',
  },
  engineSource: {
    title: 'P-47 Thunderbolt Startup',
    author: 'Fight2FlyPhoto',
    url: 'https://freesound.org/people/Fight2FlyPhoto/sounds/142900/',
    license: 'CC BY 3.0',
  },
};
