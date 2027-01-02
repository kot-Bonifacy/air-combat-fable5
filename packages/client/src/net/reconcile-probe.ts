import { Quaternion, Vector3 } from 'three';
import {
  FIXED_DT_S,
  Instructor,
  PHYSICS_HZ,
  SPITFIRE_MK2,
  createPilotDemands,
  createRng,
  createSimPlane,
  decodeInput,
  decodeSnapshot,
  encodeInputToBytes,
  encodeSnapshot,
  snapshotByteLength,
  stepPilotedPlane,
  stepWreckPiloted,
  type EntitySnapshot,
  type PilotCommand,
  type PlaneConfig,
  type PlaneState,
  type Terrain,
} from '@air-combat/shared';
import { landingCommand, placeOnApproach, takeoffCommand } from '../../../shared/src/testing/landing-probe';
import { rollDelayMs, type NetConditionsConfig } from './net-conditions';
import { Predictor } from './prediction';

// Sonda zgodności klient–serwer (docs/fizyka-v3-poprawki.md, U1): prawdziwy `Predictor` i serwerowy
// krok w jednym procesie, z opóźnieniem w obie strony. Z `overWire` pakiety przechodzą przez prawdziwe
// kodowanie binarne; bez niego wynik pokazuje sam błąd odtwarzania, bez kwantyzacji. Kolejka inputów
// odwzorowuje GameRoom.nextInput (klient nie może importować serwera): jeden input na tick, nadmiar
// ponad cel przeskakiwany, pusta kolejka = powtórzenie ostatniego.

/** Jak INPUT_QUEUE_TARGET w server/room/pilots.ts. */
const INPUT_QUEUE_TARGET = 3;

/** `uszkodzony` = mysz z ciężko uszkodzonym skrzydłem i ogonem, `korkociąg` = wrak bez skrzydła. */
export type ProbeScenario = 'zakręt' | 'przeciągnięcie' | 'mysz' | 'wypchnięcie' | 'uszkodzony' | 'korkociąg';

/** Poziomy uszkodzeń stref (kolejność ZONE_ROLES); wszystkie zera = sprawny. */
const DAMAGE_LEVELS: Record<ProbeScenario, number[]> = {
  zakręt: [0, 0, 0, 0, 0, 0],
  przeciągnięcie: [0, 0, 0, 0, 0, 0],
  mysz: [0, 0, 0, 0, 0, 0],
  wypchnięcie: [0, 0, 0, 0, 0, 0],
  uszkodzony: [1, 0, 1, 2, 0, 2],
  korkociąg: [0, 0, 0, 0, 3, 0],
};

export interface ReconcileProbeResult {
  /** Korekta orientacji na snapshot [°]: rozjazd starej predykcji z odtworzoną, ten sam input. */
  meanOrientationDeg: number;
  maxOrientationDeg: number;
  meanPositionM: number;
  maxPositionM: number;
  /** Zaciemnienie obrazu po zadanym czasie u klienta i na serwerze DLA TEGO SAMEGO inputu. */
  clientBlackoutAt: (timeS: number) => number;
  serverBlackoutAt: (timeS: number) => number;
}

/** Jeden lot sondy: samolot, stan początkowy serwera i pilot, który widzi to, co klient (predykcję). */
interface ProbeFlight {
  plane: PlaneConfig;
  levels: number[];
  start: (state: PlaneState) => void;
  command: (timeS: number, client: PlaneState, out: PilotCommand) => PilotCommand;
  /** Podgląd stanu serwera po każdym ticku. */
  onServerTick?: (state: PlaneState) => void;
}

function commandAt(scenario: ProbeScenario, timeS: number, out: PilotCommand): PilotCommand {
  out.throttle = 1;
  out.pitchUp = 0;
  out.rollRight = 0;
  out.aimX = 0;
  out.aimY = 0;
  out.aimZ = 1;
  if (scenario === 'zakręt' || scenario === 'korkociąg') {
    // sekunda pełnych lotek, potem S do oporu
    if (timeS <= 1) out.rollRight = 1;
    else out.pitchUp = 1;
  } else if (scenario === 'przeciągnięcie') {
    // S trzymane 3 s, puszczone na 1 s: wiele wejść w zwał w jednym przebiegu
    out.pitchUp = timeS % 4 < 3 ? 1 : 0;
  } else if (scenario === 'wypchnięcie') {
    // W i S na zmianę: silnik przerywa i wraca, a obie rezerwy pilota pracują
    out.pitchUp = timeS % 3 < 1.4 ? -1 : 0.6;
  } else {
    // skok celu co 1,5 s: bok, góra, drugi bok, dół
    const step = Math.floor(timeS / 1.5) % 4;
    const yaw = step === 0 ? 0.35 : step === 2 ? -0.35 : 0;
    const pitch = step === 1 ? 0.25 : step === 3 ? -0.15 : 0;
    out.aimX = Math.sin(yaw) * Math.cos(pitch);
    out.aimY = Math.sin(pitch);
    out.aimZ = Math.cos(yaw) * Math.cos(pitch);
  }
  return out;
}

function snapshotOf(s: PlaneState, levels: number[]): EntitySnapshot {
  return {
    id: 0,
    life: s.life,
    stalled: s.stalled,
    isLocal: true,
    gearDown: s.gearDown,
    onGround: s.onGround,
    servicing: false,
    position: s.position.clone(),
    orientation: s.orientation.clone(),
    velocity: s.velocity.clone(),
    throttle: s.throttle,
    healthFrac: 1,
    ammoFrac: 1,
    ammoSecondaryFrac: 1,
    fuelFrac: s.fuelFrac,
    planeType: 'spitfire',
    damage: { levels, onFire: false },
  };
}

function inputOverWire(command: PilotCommand): PilotCommand {
  const bytes = encodeInputToBytes({ ...command, sequence: 0, ackServerTick: 0, fire: false });
  return decodeInput(new DataView(bytes.buffer));
}

/** Snapshot po prawdziwym kodowaniu: orientacja i prędkość w i16, gaz i paliwo w u8. */
function snapshotOverWire(s: PlaneState, levels: number[]): EntitySnapshot {
  const view = new DataView(new ArrayBuffer(snapshotByteLength(1)));
  encodeSnapshot(view, 0, 0, 0, [
    {
      id: 0,
      state: s,
      health: { hp: 1, maxHp: 1 },
      fire: { ammoRemaining: 1 },
      ammoMax: 1,
      fireSecondary: null,
      ammoSecondaryMax: 0,
      planeType: 'spitfire',
      damage: { levels, fire: { onFire: false } },
      service: { servicing: false },
    },
  ]);
  return decodeSnapshot(view).entities[0]!;
}

interface InFlight<T> {
  atTick: number;
  payload: T;
}

/** Zdejmuje z łącza to, co dotarło do ticku `tick` (porządek nadania = porządek dostarczenia, jak WS). */
function takeArrived<T>(link: InFlight<T>[], tick: number): T[] {
  const out: T[] = [];
  while (link.length > 0 && link[0]!.atTick <= tick) out.push(link.shift()!.payload);
  return out;
}

export function reconcileProbe(
  scenario: ProbeScenario,
  net: NetConditionsConfig,
  terrain: Terrain,
  durationS = 12,
  netSeed = 0x51ab,
  overWire = false,
): ReconcileProbeResult {
  const flight: ProbeFlight = {
    plane: SPITFIRE_MK2,
    levels: DAMAGE_LEVELS[scenario],
    start: (s) => {
      s.position.set(8000, 3000, 0);
      // przeciągnięcie: wolny lot, z którego pełne S od razu wpada w zwał
      const speedMs = (scenario === 'przeciągnięcie' ? 230 : 450) / 3.6 / 0.861; // IAS → TAS na 3000 m
      s.velocity.set(0, 0, speedMs);
      s.iasMs = speedMs * 0.861;
      s.throttle = 1;
      if (scenario === 'korkociąg') s.life = 'dying';
    },
    command: (timeS, _client, out) => commandAt(scenario, timeS, out),
  };
  return runProbe(flight, net, terrain, durationS, netSeed, overWire);
}

export interface AirfieldProbeResult extends ReconcileProbeResult {
  /** Ile razy samolot na serwerze przyziemił i ile razy się oderwał. */
  touchdowns: number;
  liftoffs: number;
  /** Czas bez ruchu na ziemi [s]. */
  standingS: number;
}

/** Pełny cykl na lotnisku (docs/lotnisko.md, N1): podejście, dobieg, 5 s postoju, start i 10 s lotu. */
export function airfieldReconcileProbe(
  plane: PlaneConfig,
  net: NetConditionsConfig,
  terrain: Terrain,
  overWire: boolean,
): AirfieldProbeResult {
  const seen = { touchdowns: 0, liftoffs: 0, standingS: 0 };
  let onGround = false;
  let clientStandingS = 0;
  const flight: ProbeFlight = {
    plane,
    levels: [0, 0, 0, 0, 0, 0],
    start: placeOnApproach,
    command: (_timeS, client, out) => {
      if (client.onGround && client.velocity.lengthSq() === 0) clientStandingS += FIXED_DT_S;
      return clientStandingS < 5 ? landingCommand(client, plane, terrain, out) : takeoffCommand(client, out);
    },
    onServerTick: (s) => {
      if (s.onGround && !onGround) seen.touchdowns++;
      if (!s.onGround && onGround) seen.liftoffs++;
      onGround = s.onGround;
      if (onGround && s.velocity.lengthSq() === 0) seen.standingS += FIXED_DT_S;
    },
  };
  return { ...runProbe(flight, net, terrain, AIRFIELD_CYCLE_S, 1, overWire), ...seen };
}

/** Najdłuższy cykl (Bf 109): podejście i dobieg ok. 90 s, postój, rozbieg 21 s i kilka sekund lotu. */
const AIRFIELD_CYCLE_S = 135;

function runProbe(
  { plane, levels, start, command: fly, onServerTick }: ProbeFlight,
  net: NetConditionsConfig,
  terrain: Terrain,
  durationS: number,
  netSeed: number,
  overWire: boolean,
): ReconcileProbeResult {
  const server = createSimPlane();
  const s = server.state;
  start(s);
  if (levels.some((l) => l > 0)) server.damageLevels = levels;
  const instructor = new Instructor();
  const demands = createPilotDemands();
  const predictor = new Predictor(plane, terrain);
  predictor.reconcile(snapshotOf(s, levels), 0);

  const rng = createRng(netSeed);
  const uplink: InFlight<{ seq: number; command: PilotCommand }>[] = [];
  const downlink: InFlight<{ ack: number; entity: EntitySnapshot }>[] = [];
  const send = <T>(link: InFlight<T>[], tick: number, payload: T): void => {
    const delayMs = rollDelayMs(net, rng);
    if (delayMs !== null) {
      const atTick = tick + Math.round((delayMs * PHYSICS_HZ) / 1000);
      // WS nie zamienia kolejności: pakiet nie wyprzedzi wcześniejszego
      link.push({ atTick: Math.max(atTick, link.at(-1)?.atTick ?? 0), payload });
    }
  };

  const queue: { seq: number; command: PilotCommand }[] = [];
  let last: PilotCommand | null = null;
  let ack = 0;
  const clientBlackout: number[] = [0];
  const serverBlackout: number[] = [0];
  const beforeQ = new Quaternion();
  const beforeP = new Vector3();
  let sumDeg = 0;
  let maxDeg = 0;
  let sumM = 0;
  let maxM = 0;
  let count = 0;

  const scratch: PilotCommand = {
    throttle: 1, pitchUp: 0, rollRight: 0, yawRight: 0, wep: false, flaps: 0, gear: false, aimX: 0, aimY: 0, aimZ: 1,
  };
  for (let tick = 1; tick <= durationS * PHYSICS_HZ; tick++) {
    const command = { ...fly(tick * FIXED_DT_S, predictor.sim.state, scratch) };
    predictor.predict(command, tick);
    send(uplink, tick, { seq: tick, command: overWire ? inputOverWire(command) : command });

    queue.push(...takeArrived(uplink, tick));
    while (queue.length > INPUT_QUEUE_TARGET) queue.shift();
    const next = queue.shift();
    if (next) {
      last = next.command;
      ack = next.seq;
    }
    // przed pierwszym inputem serwer czeka: sonda porównuje ten sam przebieg, nie różne starty
    if (last) {
      if (s.life === 'dying') stepWreckPiloted(server, plane, demands, last, terrain, FIXED_DT_S, 'sonda-wrak');
      else stepPilotedPlane(server, instructor, plane, demands, last, terrain, FIXED_DT_S, 'sonda-serwer');
      serverBlackout[ack] = server.gLoadEffects.blackoutFactor;
      onServerTick?.(s);
    }
    if (tick % 2 === 0) {
      send(downlink, tick, { ack, entity: overWire ? snapshotOverWire(s, levels) : snapshotOf(s, levels) });
    }

    for (const snap of takeArrived(downlink, tick)) {
      beforeQ.copy(predictor.sim.state.orientation);
      beforeP.copy(predictor.sim.state.position);
      predictor.reconcile(snap.entity, snap.ack);
      const deg = (beforeQ.angleTo(predictor.sim.state.orientation) * 180) / Math.PI;
      const m = beforeP.distanceTo(predictor.sim.state.position);
      sumDeg += deg;
      sumM += m;
      maxDeg = Math.max(maxDeg, deg);
      maxM = Math.max(maxM, m);
      count++;
    }
    clientBlackout[tick] = predictor.sim.gLoadEffects.blackoutFactor;
  }
  const at = (log: number[], timeS: number): number => log[Math.round(timeS * PHYSICS_HZ)] ?? NaN;
  return {
    meanOrientationDeg: sumDeg / count,
    maxOrientationDeg: maxDeg,
    meanPositionM: sumM / count,
    maxPositionM: maxM,
    clientBlackoutAt: (t) => at(clientBlackout, t),
    serverBlackoutAt: (t) => at(serverBlackout, t),
  };
}
