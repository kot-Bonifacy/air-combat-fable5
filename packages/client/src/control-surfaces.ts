import { type Object3D, Quaternion, Vector3 } from 'three';
import {
  aileronStiffnessFrac,
  airDensityKgM3,
  dynamicPressurePa,
  effectiveFlapIndex,
  getRight,
  getUp,
  GRAVITY_MS2,
  maxRollRateRadS,
  maxYawRateRadS,
  nAvailG,
  nDemandForPitchRate,
  pitchAuthorityFrac,
  type PilotCommand,
  type PilotDemands,
  type PlaneConfig,
  type SimPlane,
  tasToIasMs,
} from '@air-combat/shared';

// Ruchome lotki, stery, klapy i sloty (docs/grafika-v3-rtx.md, W14 i W15). Tylko obraz: na lot nie mają wpływu. Własny samolot bierze wychylenia
// ze sterowania, obcy z ruchu odtworzonego ze snapshotów. Węzły steru mają początek na zawiasie i lokalną oś X wzdłuż niego;
// dodatni obrót podnosi krawędź spływu, a w sterze kierunku przesuwa ją w prawo (tools/blender/planekit.py, `hinge_frame`).

/** Wychylenia −1..1; dodatnie = przechył w prawo, nos w górę, nos w prawo. Klapy i sloty 0..1. */
export interface Deflections {
  aileron: number;
  elevator: number;
  rudder: number;
  flaps: number;
  slats: number;
}

/** Pełne wychylenia [°]. */
export interface ControlThrows {
  aileronUp: number;
  aileronDown: number;
  elevatorUp: number;
  elevatorDown: number;
  rudder: number;
  flaps: number;
  /** Sloty na krawędzi natarcia (tylko Bf 109): obrót wokół osi pod skrzydłem, czyli wysunięcie w przód i w dół. */
  slats?: number;
}

export const neutralControls = (): Deflections => ({ aileron: 0, elevator: 0, rudder: 0, flaps: 0, slats: 0 });

const DEG = Math.PI / 180;
const AXIS_X = new Vector3(1, 0, 0);
const turn = new Quaternion();

const clamp1 = (x: number): number => Math.min(1, Math.max(-1, x));

/** Obrót każdego węzła [°] przy wychyleniach `d`. */
const ANGLES: readonly (readonly [prefix: string, angle: (d: Deflections, t: ControlThrows) => number])[] = [
  ['aileron_L', (d, t) => -d.aileron * (d.aileron > 0 ? t.aileronDown : t.aileronUp)],
  ['aileron_R', (d, t) => d.aileron * (d.aileron > 0 ? t.aileronUp : t.aileronDown)],
  ['elevator', (d, t) => d.elevator * (d.elevator > 0 ? t.elevatorUp : t.elevatorDown)],
  ['rudder', (d, t) => d.rudder * t.rudder],
  ['flap_', (d, t) => -d.flaps * t.flaps],
  ['slat_', (d, t) => d.slats * (t.slats ?? 0)],
];
/** Nazwy węzłów sterów w pliku modelu. */
export const CONTROL_NODE = /^(aileron_[LR]|elevator|rudder|flap_[LR](_outer)?|slat_[LR])_lod/;

/** Węzły sterów jednego samolotu ze wszystkich poziomów szczegółów. */
export class ControlRig {
  private readonly parts: { node: Object3D; rest: Quaternion; angle: (d: Deflections, t: ControlThrows) => number; lastDeg: number }[] = [];

  constructor(private readonly throws: ControlThrows | null) {}

  add(node: Object3D): void {
    const angle = ANGLES.find(([prefix]) => node.name.startsWith(prefix))?.[1];
    if (angle && this.throws) this.parts.push({ node, rest: node.quaternion.clone(), angle, lastDeg: 0 });
  }

  /** Tanie, wołać co klatkę. */
  pose(d: Deflections): void {
    if (!this.throws) return;
    for (const part of this.parts) {
      const deg = part.angle(d, this.throws);
      if (Math.abs(deg - part.lastDeg) < 0.02) continue;
      part.lastDeg = deg;
      part.node.quaternion.copy(part.rest).multiply(turn.setFromAxisAngle(AXIS_X, deg * DEG));
    }
  }
}

/** Dochodzenie do wychylenia [s]: własne stery idą za ręką, obce wygładzają skoki między snapshotami. */
const PILOT_TAU_S = 0.05;
const MOTION_TAU_S = 0.12;
/** Cały ruch klap. */
const FLAP_TIME_S = 1.2;
/** Szybszy obrót [rad/s] to przeskok obrazu (nowe życie, zawinięcie świata), a nie lot. */
const MAX_TURN_RADS = 9;
/** Wolniej niż tyle [m/s] z ruchu nie da się odczytać sterów. */
const MIN_SPEED_MS = 25;

/** Część największej nośności, przy której sloty zaczynają się wysuwać i przy której są wysunięte: same, siłą opływu. */
const SLATS_FROM = 0.7;
const SLATS_FULL = 0.85;

function slatOpening(loadG: number, availableG: number, tasMs: number): number {
  if (tasMs < MIN_SPEED_MS) return 0;
  return Math.min(1, Math.max(0, (loadG / availableG - SLATS_FROM) / (SLATS_FULL - SLATS_FROM)));
}

const target = neutralControls();
const delta = new Quaternion();
const right = new Vector3();
const up = new Vector3();

/** Wychylenia sterów jednego samolotu, wygładzone w czasie. */
export class ControlSurfaces {
  readonly now = neutralControls();
  private readonly last = new Quaternion();
  private seen = false;

  /** Własny samolot: z tego, czego żądają drążek, pedały albo instruktor myszy; na ziemi wprost z klawiszy. */
  fromPilot(dtS: number, sim: SimPlane, plane: PlaneConfig, demands: PilotDemands, command: PilotCommand): Deflections {
    const { state } = sim;
    const tasMs = state.velocity.length();
    const availableG = nAvailG(dynamicPressurePa(airDensityKgM3(state.position.y), tasMs), plane);
    target.slats = slatOpening(state.loadFactor, availableG, tasMs);
    if (state.onGround) {
      target.aileron = command.rollRight;
      target.elevator = command.pitchUp;
      target.rudder = clamp1(command.yawRight + command.rollRight);
    } else {
      const maxRoll = maxRollRateRadS(state.iasMs, plane);
      const maxYaw = maxYawRateRadS(state, plane);
      target.aileron = maxRoll > 0 ? clamp1(demands.rollRateRadS / maxRoll) * aileronStiffnessFrac(state.iasMs, plane) : 0;
      target.elevator = clamp1((demands.nDemandG - nDemandForPitchRate(state, 0)) / Math.max(1, availableG));
      target.rudder = maxYaw > 0 ? clamp1(demands.yawRateRadS / maxYaw) * pitchAuthorityFrac(state.iasMs, plane) : 0;
    }
    const steps = plane.flaps.positions.length - 1;
    target.flaps = steps > 0 ? effectiveFlapIndex(state.flapIndex, sim.damageLevels, plane) / steps : 0;
    return this.approach(dtS, PILOT_TAU_S);
  }

  /** Obcy samolot i powtórka: takie wychylenia, jakich wymaga ruch na ekranie. Klap snapshot nie niesie. */
  fromMotion(dtS: number, orientation: Quaternion, velocity: Vector3, altitudeM: number, plane: PlaneConfig): Deflections {
    target.aileron = target.elevator = target.rudder = target.flaps = target.slats = 0;
    const tasMs = velocity.length();
    if (this.seen && dtS > 0) {
      delta.copy(this.last).invert().multiply(orientation);
      const perS = (2 * Math.sign(delta.w || 1)) / dtS;
      const [pitchUp, yawRight, rollRight] = [-delta.x * perS, -delta.y * perS, delta.z * perS]; // znaki jak w physics/loop.ts
      if (Math.hypot(pitchUp, yawRight, rollRight) < MAX_TURN_RADS && tasMs > MIN_SPEED_MS) {
        const rhoKgM3 = airDensityKgM3(altitudeM);
        const iasMs = tasToIasMs(tasMs, rhoKgM3);
        const maxRoll = maxRollRateRadS(iasMs, plane);
        const pullG = (pitchUp * tasMs) / GRAVITY_MS2;
        const availableG = nAvailG(dynamicPressurePa(rhoKgM3, tasMs), plane);
        // w skoordynowanym zakręcie nos idzie w bok bez steru kierunku
        const pedalRadS = yawRight + (GRAVITY_MS2 * getRight(orientation, right).y) / tasMs;
        target.aileron = maxRoll > 0 ? clamp1(rollRight / maxRoll) * aileronStiffnessFrac(iasMs, plane) : 0;
        target.elevator = clamp1(pullG / Math.max(1, availableG));
        target.slats = slatOpening(pullG + getUp(orientation, up).y, availableG, tasMs);
        target.rudder = clamp1(pedalRadS / (plane.instructor.maxYawRateDegS * DEG));
      }
    }
    this.last.copy(orientation);
    this.seen = true;
    return this.approach(dtS, MOTION_TAU_S);
  }

  private approach(dtS: number, tauS: number): Deflections {
    const { now } = this;
    const k = -Math.expm1(-dtS / tauS);
    now.aileron += (target.aileron - now.aileron) * k;
    now.elevator += (target.elevator - now.elevator) * k;
    now.rudder += (target.rudder - now.rudder) * k;
    now.slats += (target.slats - now.slats) * -Math.expm1(-dtS / MOTION_TAU_S);
    const step = dtS / FLAP_TIME_S;
    now.flaps += Math.min(step, Math.max(-step, target.flaps - now.flaps));
    return now;
  }
}
