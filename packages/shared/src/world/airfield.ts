// Lotnisko polowe na plaży (docs/lotnisko.md, N1): jedno, wspólne dla wszystkich. Położenie i wymiary jak w
// tools/blender/ground.py (`field`, `RUNWAY`); zgodność z narysowanym pasem pilnuje scripts/ground-models.test.ts.

/** Punkt na lotnisku w jego własnym układzie [m]: `along` wzdłuż pasa, `across` w poprzek, dodatnie ku morzu. */
export interface AirfieldPoint {
  along: number;
  across: number;
}

const ORIGIN_X_M = 60;
const ORIGIN_Z_M = -3470;
/** Odchylenie pasa od osi X świata [rad]. */
const TURN_RAD = (4 * Math.PI) / 180;
const COS_TURN = Math.cos(TURN_RAD);
const SIN_TURN = Math.sin(TURN_RAD);

export const RUNWAY_HALF_LENGTH_M = 600;
export const RUNWAY_HALF_WIDTH_M = 21;

/** Prostokąt w układzie lotniska [m]. */
interface AirfieldArea {
  alongMin: number;
  alongMax: number;
  acrossMin: number;
  acrossMax: number;
}

/** Pas, drogi kołowania i plac: tu samolot jest obsługiwany. */
const SERVICE_AREA: AirfieldArea = { alongMin: -600, alongMax: 600, acrossMin: -60, acrossMax: 24 };
/** Obsługa i płaska plaża wokół: tylko tu da się wylądować. Dalej zaczynają się skarpy (6–17 %). */
const LANDING_AREA: AirfieldArea = { alongMin: -900, alongMax: 1200, acrossMin: -60, acrossMax: 60 };

export function worldToAirfield(xM: number, zM: number, out: AirfieldPoint = { along: 0, across: 0 }): AirfieldPoint {
  const dx = xM - ORIGIN_X_M;
  const dz = zM - ORIGIN_Z_M;
  out.along = dx * COS_TURN + dz * SIN_TURN;
  out.across = dx * SIN_TURN - dz * COS_TURN;
  return out;
}

export function airfieldToWorld(alongM: number, acrossM: number): { x: number; z: number } {
  return {
    x: ORIGIN_X_M + alongM * COS_TURN + acrossM * SIN_TURN,
    z: ORIGIN_Z_M + alongM * SIN_TURN - acrossM * COS_TURN,
  };
}

const scratchPoint: AirfieldPoint = { along: 0, across: 0 };

function contains(area: AirfieldArea, xM: number, zM: number): boolean {
  const { along, across } = worldToAirfield(xM, zM, scratchPoint);
  return along >= area.alongMin && along <= area.alongMax && across >= area.acrossMin && across <= area.acrossMax;
}

export function inLandingArea(xM: number, zM: number): boolean {
  return contains(LANDING_AREA, xM, zM);
}

export function inServiceArea(xM: number, zM: number): boolean {
  return contains(SERVICE_AREA, xM, zM);
}
