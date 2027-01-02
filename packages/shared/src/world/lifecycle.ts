import { Euler } from 'three';
import { CRASH_MARGIN_M, RESPAWN_DELAY_S, SEA_LEVEL_M } from '../constants';
import { wheelContactHeightM } from '../physics/gear';
import type { PlaneState } from '../physics/state';
import type { PlaneConfig } from '../planes/loader';
import { inLandingArea } from './airfield';
import type { GameMap } from './game-map';
import type { Terrain } from './terrain';
import { landingFault, touchDown } from './touchdown';

// Cykl życia samolotu (faza 4): alive → (kolizja) dead → (po RESPAWN_DELAY_S)
// respawning → właściciel stanu (teraz klient, od fazy 8 serwer) ustawia punkt
// startu i life='alive'. Maszyna tylko sygnalizuje — NIE teleportuje samolotu,
// bo o miejscu respawnu decyduje autorytet.

// 'wreckImpact' = spadający wrak (life 'dying', po zestrzeleniu w powietrzu) dotknął
// powierzchni → przechodzi w 'dead'. Inne niż 'crashed' (żywy samolot rozbija się
// o ziemię), bo zliczenie zabójstwa/meczu nastąpiło już w chwili zestrzelenia — przy
// uderzeniu wraku robimy TYLKO duży wybuch, bez ponownej buchalterii.
// 'touchdown' = udane przyziemienie: samolot żyje dalej na kołach (state.onGround).
export type LifeEvent = 'none' | 'touchdown' | 'crashed' | 'wreckImpact' | 'respawnReady';

/** Wysokość powierzchni pod punktem (x,z) [m]: teren albo poziom morza. */
export function surfaceHeightM(terrain: Terrain, xM: number, zM: number): number {
  return Math.max(terrain.heightAt(xM, zM), SEA_LEVEL_M);
}

/**
 * Najwyższa powierzchnia pod punktem i przed nim wzdłuż kierunku (dirX,dirZ)
 * na zadanych dystansach [m]. Używane przez unikanie ziemi botów (faza 6): pilot
 * omija GRAŃ z przodu, nie tylko ziemię pod sobą. `dir` nie musi być jednostkowy
 * (normalizowany tu); zerowy → tylko punkt pod spodem.
 */
export function lookaheadSurfaceM(
  terrain: Terrain,
  xM: number,
  zM: number,
  dirX: number,
  dirZ: number,
  distancesM: readonly number[],
): number {
  let maxH = surfaceHeightM(terrain, xM, zM);
  const len = Math.hypot(dirX, dirZ);
  if (len < 1e-6) return maxH;
  const ux = dirX / len;
  const uz = dirZ / len;
  for (const d of distancesM) {
    const h = surfaceHeightM(terrain, xM + ux * d, zM + uz * d);
    if (h > maxH) maxH = h;
  }
  return maxH;
}

/** Wysokość, poniżej której w ogóle sprawdzamy kontakt z ziemią [m]: nad marginesem i nad kołami każdego samolotu. */
const NEAR_GROUND_M = 5;

const scratchEuler = new Euler();

function crash(state: PlaneState): LifeEvent {
  state.life = 'dead';
  state.lifeTimerS = 0;
  state.onGround = false;
  return 'crashed';
}

/**
 * Jeden tick cyklu życia. Wołać po fizyce (alive: detekcja kolizji)
 * lub zamiast niej (dead/respawning: fizyka stoi, liczy się timer).
 */
export function updateLifecycle(
  state: PlaneState,
  map: GameMap,
  dtS: number,
  plane: PlaneConfig,
): LifeEvent {
  if (state.life === 'alive') {
    const { x, y, z } = state.position;
    if (state.onGround) return inLandingArea(map, x, z) ? 'none' : crash(state);
    const surfaceM = surfaceHeightM(map, x, z);
    if (y > surfaceM + NEAR_GROUND_M) return 'none';
    // z wysuniętym podwoziem nad lotniskiem ziemi dotykają koła, a nie umowny margines kadłuba
    const onWheels = state.gearFrac === 1 && inLandingArea(map, x, z);
    const contactY =
      surfaceM +
      (onWheels
        ? wheelContactHeightM(plane, -scratchEuler.setFromQuaternion(state.orientation, 'YXZ').x)
        : CRASH_MARGIN_M);
    if (y > contactY) return 'none';
    if (landingFault(state, plane, map) !== null) return crash(state);
    touchDown(state, contactY);
    return 'touchdown';
  }
  if (state.life === 'dying') {
    // Wrak spada z włączoną fizyką (caller liczy stepWreck), aż dotknie powierzchni.
    state.lifeTimerS += dtS; // czas spadania (diagnostyka/UI); resetowany przy uderzeniu
    const { x, y, z } = state.position;
    if (y <= surfaceHeightM(map, x, z) + CRASH_MARGIN_M) {
      state.life = 'dead';
      state.lifeTimerS = 0;
      return 'wreckImpact';
    }
    return 'none';
  }
  if (state.life === 'dead') {
    state.lifeTimerS += dtS;
    if (state.lifeTimerS >= RESPAWN_DELAY_S) {
      state.life = 'respawning';
      return 'respawnReady';
    }
  }
  return 'none';
}
