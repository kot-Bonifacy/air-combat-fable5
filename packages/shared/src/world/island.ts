import { TERRAIN_SEED } from '../constants';
import { createAirfield } from './airfield';
import type { GameMap } from './game-map';
import { createTerrain } from './terrain';

// Wyspa: góra pośrodku, plaża z lotniskiem od strony −Z i zatoka od strony +Z (rzeźbę liczy terrain.ts).

/** Miejsce o zadanym kącie w płaszczyźnie XZ i odległości od środka wyspy. */
function onSlope(angleDeg: number, radiusM: number): { xM: number; zM: number } {
  const angleRad = angleDeg * (Math.PI / 180);
  return { xM: Math.cos(angleRad) * radiusM, zM: Math.sin(angleRad) * radiusM };
}

export function createIsland(seed: number = TERRAIN_SEED): GameMap {
  return {
    ...createTerrain(seed),
    name: 'island',
    seed,
    // teren ma radialną maskę wokół (0,0), więc strefa leży dokładnie nad szczytem
    zone: { xM: 0, zM: 0, radiusM: 3_000 },
    // położenie i wymiary jak w tools/blender/ground.py (`field`, `RUNWAY`); zgodność z narysowanym pasem pilnuje
    // scripts/ground-models.test.ts
    airfield: createAirfield({
      xM: 60,
      zM: -3470,
      turnRad: (4 * Math.PI) / 180,
      runwayHalfLengthM: 600,
      runwayHalfWidthM: 21,
      serviceArea: { alongMin: -600, alongMax: 600, acrossMin: -60, acrossMax: 24 },
      // dalej zaczynają się skarpy (6–17 %)
      landingArea: { alongMin: -900, alongMax: 1200, acrossMin: -60, acrossMax: 60 },
    }),
    // na różnych bokach góry, poza sektorem plaży i zatoki: zbocze wschodnie, północno-zachodnie i południowo-zachodnie
    emplacements: [onSlope(0, 1900), onSlope(150, 1700), onSlope(210, 1800)],
    spawnRing: { radiusM: 8000, altitudeM: 800, slotClimbM: 60 },
    // nad szczytem (ok. 1010 m i do 400 m szumu) z zapasem ponad margines unikania ziemi
    botPatrolAltM: 2_000,
  };
}
