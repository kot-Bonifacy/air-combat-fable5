import { PLANE_TYPES } from '@air-combat/shared';
import { expect, it } from 'vitest';
import { PURSUIT_SEEDS, pursuitProbe } from './ace-probe';

// docs/bot-as-v2.md, A1: „trudny” w Spitfirze zaczyna 350–600 m za ogonem asa. Przed A1 as ginął 30 razy na 30.
it.each(PLANE_TYPES)('as w %s z trudnym na ogonie ginie najwyżej 6 razy na 30', (type) => {
  const stats = pursuitProbe(type, PURSUIT_SEEDS);
  expect(stats.engagements).toBe(PURSUIT_SEEDS.length);
  expect(stats.defenderShot + stats.defenderCrashed + stats.collisions).toBeLessThanOrEqual(6);
}, 60_000);
