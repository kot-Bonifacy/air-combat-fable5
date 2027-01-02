import { PLANE_TYPES } from '@air-combat/shared';
import type { MessageKey } from '../i18n';
import { PLANE_LOOKS } from '../planes';
import type { PlaneSource } from '../planes/plane-look';

// Ekran „Autorzy”. Licencje CC BY wymagają tych wpisów w każdym wydaniu gry; pełne formuły: assets/LICENSES.md.

const LICENSES = {
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'CC BY 3.0': 'https://creativecommons.org/licenses/by/3.0/',
  'CC BY-SA 4.0': 'https://creativecommons.org/licenses/by-sa/4.0/',
  'OFL 1.1': 'https://openfontlicense.org/',
  'Apache 2.0': 'https://www.apache.org/licenses/LICENSE-2.0',
} as const;
export type LicenseName = keyof typeof LICENSES;

export interface Credit extends PlaneSource {
  what: MessageKey;
}

export const CREDITS: readonly Credit[] = [
  ...PLANE_TYPES.map((type): Credit => ({ what: `credits.model.${type}`, ...PLANE_LOOKS[type].modelSource })),
  ...PLANE_TYPES.map((type): Credit => ({ what: `credits.engine.${type}`, ...PLANE_LOOKS[type].engineSource })),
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
