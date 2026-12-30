import type { MessageKey } from '../i18n';

// Ekran „Autorzy”. Licencje CC BY wymagają tych wpisów w każdym wydaniu gry; pełne formuły: assets/LICENSES.md.

const LICENSES = {
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'CC BY 3.0': 'https://creativecommons.org/licenses/by/3.0/',
  'CC BY-SA 4.0': 'https://creativecommons.org/licenses/by-sa/4.0/',
  'OFL 1.1': 'https://openfontlicense.org/',
  'Apache 2.0': 'https://www.apache.org/licenses/LICENSE-2.0',
} as const;
export type LicenseName = keyof typeof LICENSES;

export interface Credit {
  what: MessageKey;
  /** Tytuł dzieła i autor w oryginalnym brzmieniu, bez tłumaczenia. */
  title: string;
  author: string;
  url: string;
  license: LicenseName;
}

export const CREDITS: readonly Credit[] = [
  {
    what: 'credits.model.spitfire',
    title: 'Supermarine Spitfire Mk.IIa',
    author: 'barking_dogo',
    url: 'https://sketchfab.com/3d-models/supermarine-spitfire-mkiia-a49be5ab6d624e75b55231948a31b1b3',
    license: 'CC BY 4.0',
  },
  {
    what: 'credits.model.bf109',
    title: 'Messerschmitt BF 109',
    author: 'Jankenstein',
    url: 'https://sketchfab.com/3d-models/messerschmitt-bf-109-5a14d8cc4ee14c9bbd5ba13a38f44f44',
    license: 'CC BY 4.0',
  },
  {
    what: 'credits.model.zero',
    title: 'Mitsubishi A6M2 ZERO - zeke',
    author: 'Savinien B.',
    url: 'https://sketchfab.com/3d-models/mitsubishi-a6m2-zero-zeke-d701787b75fa4c979792b0c0c14221e2',
    license: 'CC BY 4.0',
  },
  {
    what: 'credits.engine.spitfire',
    title: 'Airplane - Piper - Engine Test',
    author: 'stereostereo',
    url: 'https://freesound.org/people/stereostereo/sounds/614788/',
    license: 'CC BY 4.0',
  },
  {
    what: 'credits.engine.bf109',
    title: 'Bf-109 - Daimler-Benz Run-Up',
    author: 'Fight2FlyPhoto',
    url: 'https://freesound.org/people/Fight2FlyPhoto/sounds/142898/',
    license: 'CC BY 3.0',
  },
  {
    what: 'credits.engine.zero',
    title: 'P-47 Thunderbolt Startup',
    author: 'Fight2FlyPhoto',
    url: 'https://freesound.org/people/Fight2FlyPhoto/sounds/142900/',
    license: 'CC BY 3.0',
  },
  {
    what: 'credits.explosion',
    title: 'Nearby explosion with debris',
    author: 'juskiddink',
    url: 'https://freesound.org/people/juskiddink/sounds/108641/',
    license: 'CC BY 4.0',
  },
  {
    what: 'credits.horizon',
    title: 'Sperry F3 artificial horizon',
    author: 'Flappiefh',
    url: 'https://commons.wikimedia.org/wiki/File:Sperry_F3_artificial_horizon.svg',
    license: 'CC BY-SA 4.0',
  },
  {
    what: 'credits.font',
    title: 'League Gothic',
    author: 'The League of Moveable Type',
    url: 'https://github.com/theleagueof/league-gothic',
    license: 'OFL 1.1',
  },
  {
    what: 'credits.font',
    title: 'Barlow Semi Condensed',
    author: 'The Barlow Project Authors',
    url: 'https://github.com/jpt/barlow',
    license: 'OFL 1.1',
  },
  {
    what: 'credits.font',
    title: 'Stick No Bills',
    author: 'Mooniak',
    url: 'https://github.com/mooniak/stick-no-bills-font',
    license: 'OFL 1.1',
  },
  {
    what: 'credits.font',
    title: 'Special Elite',
    author: 'Astigmatic',
    url: 'https://fonts.google.com/specimen/Special+Elite',
    license: 'Apache 2.0',
  },
];

export function licenseUrl(name: LicenseName): string {
  return LICENSES[name];
}
