import { Vector3 } from 'three';
import {
  createIsland,
  FIXED_DT_S,
  createRng,
  MSG_EVENT,
  decodeEvents,
  getRight,
  getUp,
  type DifficultyLevel,
  type InputFrame,
  type PlaneState,
  type PlaneType,
} from '@air-combat/shared';
import { GameRoom, type RoomMember } from './game-room';

// Sonda celności botów (docs/fizyka-v3-poprawki.md, L3): bot zaczyna za ogonem człowieka i strzela przez pełny
// GameRoom. Cel leci z KLAWIATURY, a więc z pominięciem instruktora: jego tor nie zależy od zmian w instruktorze
// ani w AI, dzięki czemu różnica wyniku należy w całości do strzelca.

export type TargetManeuver = 'prosto' | 'esy' | 'wiraż' | 'ostry wiraż' | 'nożyce' | 'beczka' | 'nurkowanie';

export interface GunneryStats {
  engagements: number;
  shots: number;
  hits: number;
  kills: number;
  /** Łączny czas, w którym cel żył [s]. */
  exposureS: number;
  /** Czas każdego zestrzelenia od początku starcia [s]. */
  killTimesS: number[];
  /** Starcia, w których strzelec stracił samolot (cel nie strzela, więc to rozbicie albo zderzenie). */
  shooterLost: number;
}

/** Trafienia na minutę życia celu: miara zagrożenia, jakie bot stwarza graczowi. */
export function hitsPerMinute(s: GunneryStats): number {
  return (60 * s.hits) / s.exposureS;
}

const TIME_LIMIT_S = 40;
const TARGET_SPEED_MS = 110;
export const START_ALTITUDE_M = 3000;
/** Nurkujący cel wyrównuje na tej wysokości, żeby starcia nie kończyła ziemia. */
const DIVE_FLOOR_M = 1300;

const scratchAxis = new Vector3();
const packet = new Uint8Array(4096);

/** Ustawia samolot w locie poziomym nosem na +Z, z wyzerowaną bezwładnością. */
export function placeFlying(s: PlaneState, x: number, y: number, z: number, speedMs: number): void {
  s.position.set(x, y, z);
  s.velocity.set(0, 0, speedMs);
  s.orientation.identity();
  s.angularRates.pitch = 0;
  s.angularRates.roll = 0;
  s.angularRates.yaw = 0;
  s.pullResponseG = 0;
  s.rollResponseRadS = 0;
}

function targetBankRad(maneuver: TargetManeuver, timeS: number): number {
  switch (maneuver) {
    case 'wiraż':
      return 1.05;
    case 'ostry wiraż':
      return 1.31;
    case 'esy':
      return Math.floor(timeS / 4) % 2 === 0 ? 0.9 : -0.9;
    case 'nożyce':
      return Math.floor(timeS / 2.5) % 2 === 0 ? 1.26 : -1.26;
    default:
      return 0;
  }
}

/** Klawisze celu: przechył wg manewru, wysokość trzymana sterem wysokości. */
function steerTarget(s: PlaneState, maneuver: TargetManeuver, timeS: number, out: InputFrame): void {
  // nigdy same zera: zerowe klawisze oddałyby cel instruktorowi
  out.yawRight = 0.001;
  if (maneuver === 'beczka') {
    // beczka sterowana: stałe lotki i lekko ściągnięty drążek, tor kręci się wokół kierunku lotu
    out.rollRight = 0.6;
    // mocniej, gdy brzuch jest na dole: beczka nie traci wysokości
    out.pitchUp = 0.5 + 0.1 * getUp(s.orientation, scratchAxis).y - 0.01 * s.velocity.y;
    return;
  }
  const bankRad = Math.asin(Math.min(1, Math.max(-1, -getRight(s.orientation, scratchAxis).y)));
  const wanted = targetBankRad(maneuver, timeS);
  out.rollRight = Math.min(1, Math.max(-1, 2 * (wanted - bankRad)));
  if (maneuver === 'ostry wiraż' || maneuver === 'nożyce') {
    // stałe wychylenie, w nożycach także przy przekładaniu
    out.pitchUp = maneuver === 'nożyce' ? 0.45 : 0.55;
    return;
  }
  if (maneuver === 'nurkowanie') {
    const pathRad = Math.asin(Math.min(1, Math.max(-1, s.velocity.y / Math.max(1, s.velocity.length()))));
    const wantedPathRad = s.position.y > DIVE_FLOOR_M ? -0.84 : 0;
    out.pitchUp = Math.min(0.6, Math.max(-0.3, 0.8 * (wantedPathRad - pathRad)));
    return;
  }
  // 1/cos(φ) utrzymuje wysokość w przechyle; wychylenie 1 = pełne ciągnięcie, więc dawka jest mała
  const levelG = 1 / Math.max(0.3, Math.cos(bankRad));
  out.pitchUp = Math.min(1, Math.max(-1, 0.12 * (levelG - 1) - 0.01 * s.velocity.y));
}

/** Seria starć: strzelec na poziomie `level` startuje 350–700 m za celem, z odchyłką w bok i w pionie. */
export function gunneryProbe(
  level: DifficultyLevel,
  shooterType: PlaneType,
  maneuver: TargetManeuver,
  seeds: readonly number[],
  timeLimitS = TIME_LIMIT_S,
): GunneryStats {
  const stats: GunneryStats = { engagements: 0, shots: 0, hits: 0, kills: 0, exposureS: 0, killTimesS: [], shooterLost: 0 };
  const maxTicks = Math.round(timeLimitS / FIXED_DT_S);
  for (const seed of seeds) {
    const rng = createRng(seed * 7919);
    const room = new GameRoom('CEL', createIsland(1));
    let shooterId = -1;
    let ticks = 0;
    const member: RoomMember = {
      sendControl() {},
      sendSnapshotBytes(bytes) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        if (view.getUint8(0) !== MSG_EVENT) return;
        for (const ev of decodeEvents(view)) {
          if (ev.kind === 'hit' && ev.shooterId === shooterId) stats.hits++;
          else if (ev.kind === 'muzzle' && ev.ownerId === shooterId) stats.shots += ev.groupShots[0] + ev.groupShots[1];
          else if (ev.kind === 'kill' && ev.killerId === shooterId) {
            stats.kills++;
            stats.killTimesS.push(ticks * FIXED_DT_S);
          }
        }
      },
    };
    const targetId = room.addPlayer('cel', 'token', member);
    shooterId = room.addBot(level, shooterType);
    room.start();
    const state = (id: number): PlaneState => {
      const entity = room.snapshotEntities().find((e) => e.id === id);
      if (!entity) throw new Error(`brak encji ${String(id)}`);
      return entity.state;
    };
    const target = state(targetId);
    const shooter = state(shooterId);
    const input: InputFrame = {
      sequence: 1, ackServerTick: 0, throttle: 0.75, pitchUp: 0, rollRight: 0, yawRight: 0.001,
      fire: false, wep: false, flaps: 0, gear: false, aimX: 0, aimY: 0, aimZ: 1,
    };
    // ochrona spawnu (3 s) mija z dala od celu, potem dopiero ustawienie do starcia
    for (let t = 0; t < 200; t++) {
      placeFlying(target, 9000, START_ALTITUDE_M, 9000, TARGET_SPEED_MS);
      placeFlying(shooter, 4000, START_ALTITUDE_M, 9000, TARGET_SPEED_MS);
      room.applyInput(targetId, input);
      room.step(FIXED_DT_S);
    }
    placeFlying(target, 6000, START_ALTITUDE_M, 5000, TARGET_SPEED_MS);
    placeFlying(
      shooter,
      6000 + (rng() * 2 - 1) * 200,
      START_ALTITUDE_M + (rng() * 2 - 1) * 120,
      5000 - 350 - rng() * 350,
      TARGET_SPEED_MS + 10,
    );
    while (ticks < maxTicks && target.life === 'alive' && room.state === 'playing') {
      steerTarget(target, maneuver, ticks * FIXED_DT_S, input);
      input.sequence++;
      room.applyInput(targetId, input);
      room.step(FIXED_DT_S);
      room.sendSnapshots(packet);
      ticks++;
    }
    stats.engagements++;
    if (shooter.life !== 'alive') stats.shooterLost++;
    stats.exposureS += ticks * FIXED_DT_S;
  }
  return stats;
}
