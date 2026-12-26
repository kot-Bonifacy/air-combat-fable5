import { PLANE_TYPES } from '@air-combat/shared';
import { describe, expect, it } from 'vitest';
import { PURSUIT_SEEDS, pursuitProbe } from './ace-probe';

// docs/bot-as-v2.md: dawny „trudny” zaczyna 350–600 m za ogonem asa i ma go w celowniku od pierwszej chwili.
describe.each(PLANE_TYPES)('as w %s z dawnym trudnym na ogonie', (type) => {
  it.each(PLANE_TYPES)('napastnik w %s: as ginie najwyżej 3 razy na 30 (A2)', (attacker) => {
    const stats = pursuitProbe(type, PURSUIT_SEEDS, attacker);
    expect(stats.engagements).toBe(PURSUIT_SEEDS.length);
    expect(stats.defenderShot + stats.defenderCrashed + stats.collisions).toBeLessThanOrEqual(3);
    // napastnik na Spitfirze to para odniesienia: as sam wychodzi mu na ogon w co najmniej połowie prób
    if (attacker === 'spitfire') expect(stats.reversals).toBeGreaterThanOrEqual(PURSUIT_SEEDS.length / 2);
  }, 60_000);
});
