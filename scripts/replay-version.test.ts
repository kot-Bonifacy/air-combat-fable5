import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import {
  PLANE_TYPES,
  REPLAY_VERSION,
  ZONE_ROLES,
  airfieldToWorld,
  createTerrain,
  emplacementBasePositions,
  planeConfigOf,
} from '../packages/shared/src';

/** Skrót mechaniki dla każdej wersji powtórek; stare wpisy zostają, żeby numer nie wrócił do użycia. */
const FINGERPRINTS: Record<number, string> = {
  1: 'c4636882401c2581',
};

/** Wszystko, co powtórka bierze z bieżącej gry, a nie z nagrania. */
function mechanics(): string {
  const terrain = createTerrain();
  const hash = createHash('sha256');
  for (let iz = 0; iz < terrain.gridN; iz++)
    for (let ix = 0; ix < terrain.gridN; ix++) hash.update(terrain.nodeHeightM(ix, iz).toFixed(1));
  const planes = PLANE_TYPES.map((type) => {
    const { zones, armament, gear } = planeConfigOf(type);
    const guns = armament.groups.map((g) => [g.muzzles, g.muzzleVelocityMs]);
    return { type, zones, guns, gear };
  });
  const sites = emplacementBasePositions(terrain).map((p) => p.toArray().map(Math.round));
  hash.update(JSON.stringify([ZONE_ROLES, planes, sites, airfieldToWorld(0, 0), airfieldToWorld(1000, 0)]));
  return hash.digest('hex').slice(0, 16);
}

it('mechanika, na której opierają się powtórki, nie zmieniła się bez nowego numeru', () => {
  expect(
    mechanics(),
    'zmienił się teren, lufy, strefy, podwozie albo stanowiska: podbij REPLAY_VERSION (shared/net/recording.ts) i dopisz tu nowy skrót',
  ).toBe(FINGERPRINTS[REPLAY_VERSION]);
});
