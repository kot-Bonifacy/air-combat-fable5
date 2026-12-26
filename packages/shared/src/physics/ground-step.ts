import { Euler } from 'three';
import {
  BRAKE_MAX_THROTTLE,
  GRAVITY_MS2,
  TAKEOFF_MIN_THROTTLE,
  TAKEOFF_STALL_SPEED_RATIO,
} from '../constants';
import { thrustForce } from '../aero/thrust';
import type { PlaneConfig } from '../planes/loader';
import type { PilotCommand } from '../world/piloted-plane';
import type { Terrain } from '../world/terrain';
import { airDensityKgM3, dynamicPressurePa, tasToIasMs } from './atmosphere';
import { effectiveThrottle, idlePropDragCd, stepFuelFeed } from './engine-feed';
import { stepEngineHeat } from './engine-heat';
import { nAvailG } from './envelope';
import { wheelContactHeightM } from './gear';
import { burnFuel, currentPlaneConfig, type SimPlane } from './pilot-step';

// Ruch po ziemi (docs/lotnisko.md, §4.3): siły działają tylko wzdłuż nosa, wysokość wynika z terenu, skrzydła są
// w poziomie. Osobny krok, bo przy zerowej prędkości `pilotStep` widziałby przeciągnięcie i liczył kierunki z zera.

const DEG_TO_RAD = Math.PI / 180;

/** Najmniejszy promień skrętu [m]: przy małej prędkości tempo skrętu to V/R, więc w miejscu nie ma go wcale. */
const TURN_RADIUS_M = 12;
/** Największe przyspieszenie boczne kół [m/s²]: przy dużej prędkości ster działa słabo. */
const TURN_ACCEL_MS2 = 0.25 * GRAVITY_MS2;
/** Mysz: w tym czasie nos dochodzi do kursu celownika [s]. */
const MOUSE_STEER_S = 0.5;
/** Celownik bliżej pionu niż ten rzut poziomy nie wskazuje kursu. */
const MIN_AIM_HORIZONTAL = 0.1;

/** Nos w rozbiegu z uniesionym ogonem [rad]. */
const TAIL_UP_PITCH_RAD = 2 * DEG_TO_RAD;
/** Ogon unosi się między tymi częściami prędkości przeciągnięcia. */
const TAIL_RISE_FROM = 0.35;
const TAIL_RISE_TO = 0.7;
const PITCH_RATE_RADS = 12 * DEG_TO_RAD;
/** Wyrównanie skrzydeł po przyziemieniu w przechyle [rad/s]. */
const LEVEL_RATE_RADS = 60 * DEG_TO_RAD;
/** Mysz: celownik o tyle nad nosem jeszcze nie ciągnie, a o tyle więcej ciągnie w pełni [rad]. */
const MOUSE_PULL_FROM_RAD = 1 * DEG_TO_RAD;
const MOUSE_PULL_SPAN_RAD = 8 * DEG_TO_RAD;
/** Klawiatura: część pełnego ciągnięcia, od której samolot odrywa się od ziemi. */
const TAKEOFF_MIN_PULL = 0.25;
/** Wznoszenie w chwili oderwania [m/s]: więcej niż wznosi się pas, więc koła nie wracają na ziemię. */
const LIFTOFF_CLIMB_MS = 1;
/** Kąty bliższe celowi niż to uznajemy za osiągnięte. Bez tego zaokrąglenia ruszałyby stojący samolot. */
const ANGLE_EPS_RAD = 1e-9;

const scratchEuler = new Euler();

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/** Przesuwa wartość ku celowi najwyżej o `maxStep`. */
function approach(value: number, target: number, maxStep: number): number {
  const delta = target - value;
  if (Math.abs(delta) < ANGLE_EPS_RAD) return value;
  return Math.abs(delta) <= maxStep ? target : value + Math.sign(delta) * maxStep;
}

function wrapPi(rad: number): number {
  return Math.atan2(Math.sin(rad), Math.cos(rad));
}

/**
 * Jeden tick samolotu stojącego na kołach. Zmienia `state.onGround` na false w chwili oderwania. `command` = null
 * (jeszcze bez inputu): samolot toczy się prosto.
 */
export function groundStep(
  sim: SimPlane,
  plane: PlaneConfig,
  command: PilotCommand | null,
  terrain: Terrain,
  dtS: number,
): void {
  const { state } = sim;
  const { effPlane, mods } = currentPlaneConfig(sim, plane);
  burnFuel(state, plane, mods?.fuelDrainFactor ?? 1, dtS);
  stepEngineHeat(state, plane, dtS);
  stepFuelFeed(state, plane, 1, dtS);
  sim.stallMachine.reset();
  sim.stallMachine.update(0, 1, plane, dtS, sim.stallEffects);
  sim.gLoadMachine.update(1, plane, dtS, sim.gLoadEffects);

  // YXZ = kurs (rośnie w lewo), pochylenie (ujemne X to nos w górę), przechył
  scratchEuler.setFromQuaternion(state.orientation, 'YXZ');
  const heading = scratchEuler.y;
  const pitch = -scratchEuler.x;
  const bank = scratchEuler.z;

  // siły wzdłuż nosa
  const rhoKgM3 = airDensityKgM3(state.position.y);
  let speedMs = Math.max(0, state.velocity.x * Math.sin(heading) + state.velocity.z * Math.cos(heading));
  const qPa = dynamicPressurePa(rhoKgM3, speedMs);
  const dragN =
    qPa * effPlane.wingAreaM2 * (effPlane.cd0 + idlePropDragCd(state, plane, mods?.enginePowerFactor ?? 1));
  speedMs += ((thrustForce(state, effPlane).force.length() - dragN) / plane.massKg) * dtS;
  // tarcie tylko hamuje, więc zatrzymuje samolot dokładnie na zerze
  const braking = state.throttle <= BRAKE_MAX_THROTTLE;
  const frictionG = plane.gear.rollingDrag + (braking ? plane.gear.brakeDecelG : 0);
  speedMs = Math.max(0, speedMs - frictionG * GRAVITY_MS2 * dtS);

  // ster: klawiatura albo celownik
  let turnRightRadS = 0;
  let pull = 0;
  let wantsLiftoff = false;
  const nAvail = nAvailG(qPa, effPlane); // = (V / prędkość przeciągnięcia)²
  if (command) {
    const maxTurn = speedMs > 0 ? Math.min(speedMs / TURN_RADIUS_M, TURN_ACCEL_MS2 / speedMs) : 0;
    if (command.pitchUp !== 0 || command.rollRight !== 0 || command.yawRight !== 0) {
      turnRightRadS = clamp(command.rollRight + command.yawRight, -1, 1) * maxTurn;
      pull = Math.max(0, command.pitchUp);
      wantsLiftoff = pull >= TAKEOFF_MIN_PULL;
    } else {
      const aimHorizontal = Math.hypot(command.aimX, command.aimZ);
      if (aimHorizontal > MIN_AIM_HORIZONTAL) {
        const errorRight = wrapPi(heading - Math.atan2(command.aimX, command.aimZ));
        turnRightRadS = clamp(errorRight / MOUSE_STEER_S, -maxTurn, maxTurn);
      }
      const aimPitch = Math.atan2(command.aimY, aimHorizontal);
      pull = clamp((aimPitch - pitch - MOUSE_PULL_FROM_RAD) / MOUSE_PULL_SPAN_RAD, 0, 1);
      // celownik prowadzi nos, więc w powietrzu samolot utrzyma się dopiero z nosem na kącie natarcia dla 1 G;
      // przy niższym celowniku wróciłby na koła
      wantsLiftoff = pull > 0 && aimPitch * effPlane.clAlphaPerRad * nAvail >= effPlane.clMax;
    }
  }

  // stojący samolot opiera się na ogonie; w rozbiegu ogon się unosi, a ciągnięcie znów go opuszcza
  const standRad = plane.gear.standPitchDeg * DEG_TO_RAD;
  const tailUp =
    clamp((Math.sqrt(nAvail) - TAIL_RISE_FROM) / (TAIL_RISE_TO - TAIL_RISE_FROM), 0, 1) * (1 - pull);
  const newPitch = approach(pitch, standRad + (TAIL_UP_PITCH_RAD - standRad) * tailUp, PITCH_RATE_RADS * dtS);
  const newBank = approach(bank, 0, LEVEL_RATE_RADS * dtS);
  const newHeading = heading - turnRightRadS * dtS;
  // bez zmiany kątów nie przepisujemy orientacji: stojący samolot ma być nieruchomy co do bitu
  if (newPitch !== pitch || newBank !== bank || newHeading !== heading) {
    state.orientation.setFromEuler(scratchEuler.set(-newPitch, newHeading, newBank, 'YXZ'));
  }

  state.velocity.set(Math.sin(newHeading) * speedMs, 0, Math.cos(newHeading) * speedMs);
  state.position.addScaledVector(state.velocity, dtS);
  state.position.y =
    terrain.heightAt(state.position.x, state.position.z) + wheelContactHeightM(plane, newPitch);

  state.angularRates.pitch = 0;
  state.angularRates.roll = 0;
  state.angularRates.yaw = turnRightRadS;
  state.pullResponseG = 0;
  state.rollResponseRadS = 0;
  state.iasMs = tasToIasMs(speedMs, rhoKgM3);
  state.loadFactor = 1;
  state.stalled = false;

  if (
    wantsLiftoff &&
    nAvail >= TAKEOFF_STALL_SPEED_RATIO * TAKEOFF_STALL_SPEED_RATIO &&
    effectiveThrottle(state) >= TAKEOFF_MIN_THROTTLE
  ) {
    state.onGround = false;
    state.velocity.y = LIFTOFF_CLIMB_MS;
    state.position.y += LIFTOFF_CLIMB_MS * dtS;
  }
}
