import type { PlaneLook } from './plane-look';

/** Bf 109 E-3: tools/blender/bf109.py z assets-src/bf109. */
export const BF109_LOOK: PlaneLook = {
  url: '/models/bf109/bf109-v3.glb',
  damageUrl: '/models/bf109/bf109-damage-v2',
  debrisUrl: '/models/bf109/bf109-debris-v2.glb',
  gearUrl: '/models/bf109/bf109-gear',
  fineUrl: '/models/bf109/bf109-v3',
  throws: { aileronUp: 23, aileronDown: 11, elevatorUp: 30, elevatorDown: 28, rudder: 28, flaps: 42, slats: 16 },
  muzzlesM: [
    [0.205, 0.638, 2.85],
    [-0.205, 0.638, 2.85],
    [2.0, -0.027, 2.622],
    [-2.0, -0.027, 2.622],
  ],
  // Autentyczny DB 601 ma więcej energii w niskich i średnich tonach, więc przy równym RMS brzmiał głośniej od innych („na start
  // głośniejszy niż inne”, user 2026-07-12).
  engine: { file: 'engine-bf109.ogg', gain: 0.8, rate: 1 },
  gunRate: 0.94, // MG 17: cięższy ton
  menuDistance: 1,
  facts: { speedKmh: 539, turnS: 23.4, climbMs: 13.9 },
  modelSource: {
    title: 'Messerschmitt BF 109',
    author: 'Jankenstein',
    url: 'https://sketchfab.com/3d-models/messerschmitt-bf-109-5a14d8cc4ee14c9bbd5ba13a38f44f44',
    license: 'CC BY 4.0',
  },
  engineSource: {
    title: 'Bf-109 - Daimler-Benz Run-Up',
    author: 'Fight2FlyPhoto',
    url: 'https://freesound.org/people/Fight2FlyPhoto/sounds/142898/',
    license: 'CC BY 3.0',
  },
};
