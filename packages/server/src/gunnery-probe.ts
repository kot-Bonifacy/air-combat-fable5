import { Vector3 } from 'three';
import {
  FIXED_DT_S,
  createRng,
  MSG_EVENT,
  decodeEvents,
  getRight,
  type DifficultyLevel,
  type InputFrame,
  type PlaneState,
  type PlaneType,
} from '@air-combat/shared';
import { GameRoom, type RoomMember } from './game-room';

// Sonda celności botów (docs/fizyka-v3-poprawki.md, L3): bot zaczyna za ogonem człowieka i strzela przez pełny
// GameRoom. Cel leci z KLAWIATURY, a więc z pominięciem instruktora: jego tor nie zależy od zmian w instruktorze
// ani w AI, dzięki czemu różnica wyniku należy w całości do strzelca.

export type TargetManeuver = 'prosto' | 'esy' | 'wiraż';

export interface GunneryStats {
  engagements: number;
  shots: number;
  hits: number;
  kills: number;
  /** Łączny czas, w którym cel żył [s]. */
  exposureS: number;
}

/** Trafienia na minutę życia celu: miara zagrożenia, jakie bot stwarza graczowi. */
export function hitsPerMinute(s: GunneryStats): number {
  return (60 * s.hits) / s.exposureS;
}

const MAX_TICKS = Math.round(40 / FIXED_DT_S);
const TARGET_SPEED_MS = 110;
const START_ALTITUDE_M = 3000;

const scratchRight = new Vector3();
const packet = new Uint8Array(4096);

function placeFlying(s: PlaneState, x: number, y: number, z: number, speedMs: number): void {
  s.position.set(x, y, z);
  s.velocity.set(0, 0, speedMs);
  s.orientation.identity();
  s.angularRates.pitch = 0;
  s.angularRates.roll = 0;
  s.angularRates.yaw = 0;
  s.pullResponseG = 0;
  s.rollResponseRadS = 0;
}

/** Klawisze celu: przechył wg manewru, wysokość trzymana sterem wysokości. */
function steerTarget(s: PlaneState, maneuver: TargetManeuver, timeS: number, out: InputFrame): void {
  const bankRad = Math.asin(Math.min(1, Math.max(-1, -getRight(s.orientation, scratchRight).y)));
  const wanted =
    maneuver === 'prosto' ? 0 : maneuver === 'wiraż' ? 1.05 : Math.floor(timeS / 4) % 2 === 0 ? 0.9 : -0.9;
  out.rollRight = Math.min(1, Math.max(-1, 2 * (wanted - bankRad)));
  // 1/cos(φ) utrzymuje wysokość w przechyle; wychylenie 1 = pełne ciągnięcie, więc dawka jest mała
  const levelG = 1 / Math.max(0.3, Math.cos(bankRad));
  out.pitchUp = Math.min(1, Math.max(-1, 0.12 * (levelG - 1) - 0.01 * s.velocity.y));
  // nigdy same zera: zerowe klawisze oddałyby cel instruktorowi
  out.yawRight = 0.001;
}

/** Seria starć: strzelec na poziomie `level` startuje 350–700 m za celem, z odchyłką w bok i w pionie. */
export function gunneryProbe(
  level: DifficultyLevel,
  shooterType: PlaneType,
  maneuver: TargetManeuver,
  seeds: readonly number[],
): GunneryStats {
  const stats: GunneryStats = { engagements: 0, shots: 0, hits: 0, kills: 0, exposureS: 0 };
  for (const seed of seeds) {
    const rng = createRng(seed * 7919);
    const room = new GameRoom('CEL', 1);
    let shooterId = -1;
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
            stats.hits++; // trafienie dobijające przychodzi jako 'kill', nie jako 'hit'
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
      fire: false, wep: false, flaps: 0, aimX: 0, aimY: 0, aimZ: 1,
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
    let ticks = 0;
    while (ticks < MAX_TICKS && target.life === 'alive' && room.state === 'playing') {
      steerTarget(target, maneuver, ticks * FIXED_DT_S, input);
      input.sequence++;
      room.applyInput(targetId, input);
      room.step(FIXED_DT_S);
      room.sendSnapshots(packet);
      ticks++;
    }
    stats.engagements++;
    stats.exposureS += ticks * FIXED_DT_S;
  }
  return stats;
}
