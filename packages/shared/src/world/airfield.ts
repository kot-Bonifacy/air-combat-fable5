import type { GameMap } from './game-map';

// Lotnisko polowe (docs/lotnisko.md, N1): jedno na mapę, wspólne dla wszystkich. Położenie i wymiary podaje mapa.

/** Punkt na lotnisku w jego własnym układzie [m]: `along` wzdłuż pasa, `across` w poprzek, dodatnie ku morzu. */
export interface AirfieldPoint {
  along: number;
  across: number;
}

/** Prostokąt w układzie lotniska [m]. */
export interface AirfieldArea {
  readonly alongMin: number;
  readonly alongMax: number;
  readonly acrossMin: number;
  readonly acrossMax: number;
}

export interface AirfieldLayout {
  /** Środek pasa w świecie [m]. */
  readonly xM: number;
  readonly zM: number;
  /** Odchylenie pasa od osi X świata [rad]. */
  readonly turnRad: number;
  readonly runwayHalfLengthM: number;
  readonly runwayHalfWidthM: number;
  /** Pas, drogi kołowania i plac: tu samolot jest obsługiwany. */
  readonly serviceArea: AirfieldArea;
  /** Obsługa i płaski grunt wokół: tylko tu da się wylądować. */
  readonly landingArea: AirfieldArea;
}

export interface Airfield extends AirfieldLayout {
  readonly cosTurn: number;
  readonly sinTurn: number;
}

export function createAirfield(layout: AirfieldLayout): Airfield {
  return { ...layout, cosTurn: Math.cos(layout.turnRad), sinTurn: Math.sin(layout.turnRad) };
}

export function worldToAirfield(
  { airfield }: GameMap,
  xM: number,
  zM: number,
  out: AirfieldPoint = { along: 0, across: 0 },
): AirfieldPoint {
  const dx = xM - airfield.xM;
  const dz = zM - airfield.zM;
  out.along = dx * airfield.cosTurn + dz * airfield.sinTurn;
  out.across = dx * airfield.sinTurn - dz * airfield.cosTurn;
  return out;
}

export function airfieldToWorld({ airfield }: GameMap, alongM: number, acrossM: number): { x: number; z: number } {
  return {
    x: airfield.xM + alongM * airfield.cosTurn + acrossM * airfield.sinTurn,
    z: airfield.zM + alongM * airfield.sinTurn - acrossM * airfield.cosTurn,
  };
}

const scratchPoint: AirfieldPoint = { along: 0, across: 0 };

function contains(map: GameMap, area: AirfieldArea, xM: number, zM: number): boolean {
  const { along, across } = worldToAirfield(map, xM, zM, scratchPoint);
  return along >= area.alongMin && along <= area.alongMax && across >= area.acrossMin && across <= area.acrossMax;
}

export function inLandingArea(map: GameMap, xM: number, zM: number): boolean {
  return contains(map, map.airfield.landingArea, xM, zM);
}

export function inServiceArea(map: GameMap, xM: number, zM: number): boolean {
  return contains(map, map.airfield.serviceArea, xM, zM);
}
