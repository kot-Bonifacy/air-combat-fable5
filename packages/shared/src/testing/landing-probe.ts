import { Quaternion, Vector3 } from 'three';
import { FIXED_DT_S, GRAVITY_MS2, MS_TO_KMH, SEA_LEVEL_AIR_DENSITY_KGM3 } from '../constants';
import { Instructor, createPilotDemands } from '../instructor/instructor';
import { getForward } from '../math/frame';
import { airDensityKgM3, tasToIasMs } from '../physics/atmosphere';
import { wheelContactHeightM } from '../physics/gear';
import { createSimPlane, type SimPlane } from '../physics/pilot-step';
import type { PlaneState } from '../physics/state';
import type { PlaneConfig } from '../planes/loader';
import { airfieldToWorld, worldToAirfield } from '../world/airfield';
import type { GameMap } from '../world/game-map';
import { surfaceHeightM } from '../world/lifecycle';
import { stepPilotedPlane, type PilotCommand } from '../world/piloted-plane';
import { landingFault, type LandingFault } from '../world/touchdown';

// Sonda lądowania i startu (docs/lotnisko.md, N1): prosty pilot z myszą leci tą samą ścieżką co gracz
// (stepPilotedPlane) i widzi tylko stan samolotu, więc sonda predykcji klienta używa tego samego pilota.

const DEG_TO_RAD = Math.PI / 180;

/** Początek podejścia: przed progiem pasa, na wysokości i z prędkością z kryteriów N1. */
const START_BEFORE_THRESHOLD_M = 4500;
const START_ALTITUDE_M = 500;
const START_SPEED_MS = 350 / MS_TO_KMH;

const GLIDE_RAD = 4 * DEG_TO_RAD;
/** Stromiej pilot nie schodzi, gdy jest nad ścieżką. */
const STEEPEST_RAD = 8 * DEG_TO_RAD;
/** Punkt celowania ścieżki za progiem pasa [m]. */
const AIM_PAST_THRESHOLD_M = 100;
/** Wysokość kół, od której pilot wyrównuje [m]. */
const FLARE_M = 8;
/** Wysokość kół, od której zdejmuje gaz [m]. */
const THROTTLE_CUT_M = 3;
/** Prędkość podejścia jako krotność prędkości przeciągnięcia z pełnymi klapami. */
const APPROACH_STALL_RATIO = 1.45;
/** Wzniesienie celownika w rozbiegu i po oderwaniu. */
const TAKEOFF_AIM_RAD = 18 * DEG_TO_RAD;
/** Zapas do prędkości urwania klap [km/h]. */
const FLAP_MARGIN_KMH = 8;

export function createPilotCommand(): PilotCommand {
  return { throttle: 0, pitchUp: 0, rollRight: 0, yawRight: 0, wep: false, flaps: 0, gear: false, aimX: 0, aimY: 0, aimZ: 1 };
}

const scratchNose = new Vector3();

function heightOfWheelsM(state: PlaneState, plane: PlaneConfig, map: GameMap): number {
  const { x, y, z } = state.position;
  const pitch = Math.asin(Math.min(1, Math.max(-1, getForward(state.orientation, scratchNose).y)));
  return y - surfaceHeightM(map, x, z) - wheelContactHeightM(plane, pitch);
}

/** Celownik na osi pasa przed samolotem; `pitchRad` = wzniesienie celownika. */
function aimAlongRunway(state: PlaneState, map: GameMap, pitchRad: number, out: PilotCommand): void {
  const { along } = worldToAirfield(map, state.position.x, state.position.z);
  const target = airfieldToWorld(map, along + 400, 0);
  const dx = target.x - state.position.x;
  const dz = target.z - state.position.z;
  const len = Math.hypot(dx, dz);
  out.aimX = (dx / len) * Math.cos(pitchRad);
  out.aimY = Math.sin(pitchRad);
  out.aimZ = (dz / len) * Math.cos(pitchRad);
}

/** Podejście, przyziemienie i dobieg. Steruje myszą, gaz i klapy według prędkości, podwozie od `maxExtendKmh`. */
export function landingCommand(
  state: PlaneState,
  plane: PlaneConfig,
  map: GameMap,
  out: PilotCommand,
): PilotCommand {
  const iasKmh = state.iasMs * MS_TO_KMH;
  out.gear = true;
  if (state.onGround) {
    out.throttle = 0;
    aimAlongRunway(state, map, 0, out);
    return out;
  }
  const { positions } = plane.flaps;
  while (out.flaps + 1 < positions.length && iasKmh < positions[out.flaps + 1]!.ripIasKmh - FLAP_MARGIN_KMH) {
    out.flaps++;
  }

  const wheelsM = heightOfWheelsM(state, plane, map);
  const speedMs = state.velocity.length();
  let pathRad: number;
  if (wheelsM < FLARE_M) {
    // opadanie maleje z wysokością: 2,6 m/s na 8 m, 0,6 m/s przy ziemi
    pathRad = -(0.6 + wheelsM * 0.25) / speedMs;
    if (wheelsM < THROTTLE_CUT_M) out.throttle = 0;
  } else {
    const { along } = worldToAirfield(map, state.position.x, state.position.z);
    const toAimM = AIM_PAST_THRESHOLD_M - map.airfield.runwayHalfLengthM - along;
    const aboveGlideM = wheelsM - toAimM * Math.tan(GLIDE_RAD);
    pathRad = -Math.min(STEEPEST_RAD, Math.max(0, GLIDE_RAD + aboveGlideM / 400));
    const clMax = plane.clMax + positions.at(-1)!.clMaxAdd;
    const stallMs = Math.sqrt(
      (2 * plane.massKg * GRAVITY_MS2) / (SEA_LEVEL_AIR_DENSITY_KGM3 * plane.wingAreaM2 * clMax),
    );
    out.throttle = Math.min(1, Math.max(0, (APPROACH_STALL_RATIO * stallMs - state.iasMs) / 5));
  }
  // celownik prowadzi nos, a nos leci nad torem o kąt natarcia
  const noseRad = Math.asin(getForward(state.orientation, scratchNose).y);
  const pathNowRad = Math.asin(state.velocity.y / speedMs);
  aimAlongRunway(state, map, pathRad + noseRad - pathNowRad, out);
  return out;
}

/** Start z miejsca wzdłuż pasa: pełny gaz, celownik nad horyzontem. Klapy schowane, podwozie w górę po oderwaniu. */
export function takeoffCommand(state: PlaneState, map: GameMap, out: PilotCommand): PilotCommand {
  out.throttle = 1;
  out.flaps = 0;
  out.gear = state.onGround;
  aimAlongRunway(state, map, TAKEOFF_AIM_RAD, out);
  return out;
}

/** Samolot na początku podejścia, w osi pasa. */
export function placeOnApproach(state: PlaneState, map: GameMap): void {
  const start = airfieldToWorld(map, -map.airfield.runwayHalfLengthM - START_BEFORE_THRESHOLD_M, 0);
  state.position.set(start.x, START_ALTITUDE_M, start.z);
  headAlongRunway(state, map);
  getForward(state.orientation, state.velocity).multiplyScalar(START_SPEED_MS);
  state.iasMs = tasToIasMs(START_SPEED_MS, airDensityKgM3(START_ALTITUDE_M));
  state.throttle = 0.8;
}

/** Samolot stojący na pasie w odległości `alongM` od jego środka. */
export function placeOnRunway(state: PlaneState, plane: PlaneConfig, map: GameMap, alongM: number): void {
  const { x, z } = airfieldToWorld(map, alongM, 0);
  headAlongRunway(state, map);
  const pitch = plane.gear.standPitchDeg * DEG_TO_RAD;
  state.orientation.multiply(new Quaternion().setFromAxisAngle(new Vector3(-1, 0, 0), pitch));
  state.position.set(x, map.heightAt(x, z) + wheelContactHeightM(plane, pitch), z);
  state.velocity.set(0, 0, 0);
  state.gearDown = true;
  state.gearFrac = 1;
  state.onGround = true;
}

function headAlongRunway(state: PlaneState, map: GameMap): void {
  const a = airfieldToWorld(map, 0, 0);
  const b = airfieldToWorld(map, 1, 0);
  state.orientation.setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(b.x - a.x, 0, b.z - a.z).normalize());
}

export interface LandingResult {
  /** Powód rozbicia; `null` = samolot przyziemił. */
  crash: LandingFault | 'left-area' | null;
  touchdownKmh: number;
  touchdownSinkMs: number;
  touchdownNoseDeg: number;
  /** Miejsce przyziemienia i zatrzymania w układzie lotniska [m]. */
  touchdownAlongM: number;
  stopAlongM: number;
  stopAcrossM: number;
  approachS: number;
  rolloutS: number;
}

/** Lądowanie od początku podejścia do zatrzymania. */
export function landingProbe(plane: PlaneConfig, map: GameMap): LandingResult {
  const sim = createSimPlane();
  const { state } = sim;
  placeOnApproach(state, map);
  const instructor = new Instructor();
  const demands = createPilotDemands();
  const command = createPilotCommand();
  const r: LandingResult = {
    crash: null, touchdownKmh: NaN, touchdownSinkMs: NaN, touchdownNoseDeg: NaN, touchdownAlongM: NaN,
    stopAlongM: NaN, stopAcrossM: NaN, approachS: NaN, rolloutS: NaN,
  };
  for (let t = 0; t < 240; t += FIXED_DT_S) {
    landingCommand(state, plane, map, command);
    const sinkMs = -state.velocity.y;
    const wasOnGround = state.onGround;
    const event = stepPilotedPlane(sim, instructor, plane, demands, command, map, FIXED_DT_S, 'sonda lądowania');
    const { along, across } = worldToAirfield(map, state.position.x, state.position.z);
    if (event === 'crashed') {
      r.crash = wasOnGround ? 'left-area' : landingFault(state, plane, map);
      return r;
    }
    if (event === 'touchdown' && Number.isNaN(r.approachS)) {
      r.approachS = t;
      r.touchdownKmh = state.velocity.length() * MS_TO_KMH;
      r.touchdownSinkMs = sinkMs;
      r.touchdownNoseDeg = Math.asin(getForward(state.orientation, scratchNose).y) / DEG_TO_RAD;
      r.touchdownAlongM = along;
    }
    if (state.onGround && state.velocity.lengthSq() === 0) {
      r.rolloutS = t - r.approachS;
      r.stopAlongM = along;
      r.stopAcrossM = across;
      return r;
    }
  }
  return r;
}

export interface TakeoffResult {
  /** Droga i czas od ruszenia do oderwania. */
  runM: number;
  runS: number;
  liftoffKmh: number;
  /** Czy po oderwaniu koła jeszcze wróciły na ziemię. */
  touchedAgain: boolean;
  /** Wysokość kół 10 s po oderwaniu [m]. */
  heightAfter10sM: number;
}

/** Start z miejsca i 10 s lotu. `fly` zastępuje pilota, np. samą klawiaturą. */
export function takeoffProbe(
  plane: PlaneConfig,
  map: GameMap,
  fly: (state: PlaneState, out: PilotCommand) => PilotCommand = (state, out) => takeoffCommand(state, map, out),
): TakeoffResult {
  const sim: SimPlane = createSimPlane();
  const { state } = sim;
  placeOnRunway(state, plane, map, -map.airfield.runwayHalfLengthM + 20);
  const start = state.position.clone();
  const instructor = new Instructor();
  const demands = createPilotDemands();
  const command = createPilotCommand();
  const r: TakeoffResult = { runM: NaN, runS: NaN, liftoffKmh: NaN, touchedAgain: false, heightAfter10sM: NaN };
  for (let t = FIXED_DT_S; t < 120; t += FIXED_DT_S) {
    fly(state, command);
    const event = stepPilotedPlane(sim, instructor, plane, demands, command, map, FIXED_DT_S, 'sonda startu');
    if (event === 'crashed') return r;
    if (event === 'touchdown') r.touchedAgain = true;
    if (Number.isNaN(r.runS)) {
      if (state.onGround) continue;
      r.runS = t;
      r.runM = Math.hypot(state.position.x - start.x, state.position.z - start.z);
      r.liftoffKmh = state.iasMs * MS_TO_KMH;
    } else if (t >= r.runS + 10) {
      r.heightAfter10sM = heightOfWheelsM(state, plane, map);
      return r;
    }
  }
  return r;
}
