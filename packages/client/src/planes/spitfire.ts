import type { PlaneLook } from './plane-look';

/** Spitfire Mk IIa: tools/blender/spitfire.py z assets-src/spitfire. */
export const SPITFIRE_LOOK: PlaneLook = {
  url: '/models/spitfire/spitfire-v3.glb',
  damageUrl: '/models/spitfire/spitfire-damage-v2',
  debrisUrl: '/models/spitfire/spitfire-debris-v2.glb',
  gearUrl: '/models/spitfire/spitfire-gear',
  fineUrl: '/models/spitfire/spitfire-v3',
  throws: { aileronUp: 26, aileronDown: 19, elevatorUp: 28, elevatorDown: 23, rudder: 28, flaps: 85 },
  muzzlesM: [
    [2.15, -0.34, 2.636],
    [2.77, -0.27, 2.614],
    [3.06, -0.23, 2.598],
    [3.97, -0.14, 2.504],
    [-2.15, -0.34, 2.636],
    [-2.77, -0.27, 2.614],
    [-3.06, -0.23, 2.598],
    [-3.97, -0.14, 2.504],
  ],
  // Stały run silnika tłokowego (Piper, 614788), wybrany za płaską obwiednię i nagranie z bliska. Odrzucone przez usera 2026-06-24:
  // „P51 supercharger” 110736 to przelot („przelatujący samolot z ziemi”), a w Merlinie 276597 operator co 2–4 s dodawał gazu.
  // Mnożnik 1,65 trzyma zaakceptowaną głośność. Szczegóły i alternatywy: assets/LICENSES.md.
  engine: { file: 'engine-spitfire.ogg', gain: 1.65, rate: 1 },
  gunRate: 1.12, // 8× .303: lekki, szybki grzechot
  menuDistance: 1,
  facts: { speedKmh: 528, turnS: 18.4, climbMs: 15.6 },
  modelSource: {
    title: 'Supermarine Spitfire Mk.IIa',
    author: 'barking_dogo',
    url: 'https://sketchfab.com/3d-models/supermarine-spitfire-mkiia-a49be5ab6d624e75b55231948a31b1b3',
    license: 'CC BY 4.0',
  },
  engineSource: {
    title: 'Airplane - Piper - Engine Test',
    author: 'stereostereo',
    url: 'https://freesound.org/people/stereostereo/sounds/614788/',
    license: 'CC BY 4.0',
  },
};
