import {
  createIsland,
  FIXED_DT_S,
  isInZone,
  createRng,
  getForward,
  planeConfigOf,
  type InputFrame,
  type PlaneState,
  type PlaneType,
} from '@air-combat/shared';
import { Vector3 } from 'three';
import { frozenAceT3, withLevels } from './frozen-ace';
import { GameRoom, type RoomMember } from './game-room';
import { placeFlying } from './gunnery-probe';
import { steerHuman } from './head-on-probe';

// Sonda pilnowania strefy (docs/bot-as-v3.md, T7): as od ponad minuty krąży sam w strefie, a wróg nadlatuje rozpędzony, nosem na
// niego. Tak zaczyna się walka, gdy gracz wraca po zestrzeleniu albo się nie spieszy; w `tactics-probe.ts` boty spotykają się od razu.

/** Po tylu sekundach as jest już dawno w strefie. */
const WATCH_S = 75;
/** Ostatnie sekundy czekania, z których liczy się prędkość asa. */
const SAMPLE_S = 30;
const START_RANGE_M = 4000;
const ENEMY_SPEED_MS = 135;
const FIGHT_S = 120;
const HUMAN_FIRE_RANGE_M = 550;
const HUMAN_AIM_ERROR_RAD = 0.012;
const HUMAN_AIM_TICKS = 30;
const FAR_M = 9000;

export const ZONE_ENEMIES = ['człowiek', 'trudny', 'po-t3'] as const;
export type ZoneEnemy = (typeof ZONE_ENEMIES)[number];

export interface ZoneWatchStats {
  fights: number;
  won: number;
  lost: number;
  bothLost: number;
  /** Prędkość IAS asa czekającego w strefie: średnia i najmniejsza [km/h]. */
  watchKmh: number;
  slowestKmh: number;
  /** Udział tego czasu w granicach strefy. */
  inZoneFrac: number;
}

const silentMember: RoomMember = { sendControl() {}, sendSnapshotBytes() {} };

export function zoneWatchProbe(aceType: PlaneType, enemyType: PlaneType, enemy: ZoneEnemy, seeds: readonly number[]): ZoneWatchStats {
  return withLevels({ normalny: frozenAceT3() }, () => {
    const stats: ZoneWatchStats = { fights: 0, won: 0, lost: 0, bothLost: 0, watchKmh: 0, slowestKmh: Infinity, inZoneFrac: 0 };
    for (const seed of seeds) runFight(aceType, enemyType, enemy, seed, stats);
    stats.watchKmh /= stats.fights;
    stats.inZoneFrac /= stats.fights;
    return stats;
  });
}

function runFight(aceType: PlaneType, enemyType: PlaneType, enemy: ZoneEnemy, seed: number, stats: ZoneWatchStats): void {
  const rng = createRng(seed * 7919);
  const room = new GameRoom('STREFA', createIsland(seed));
  const aceId = room.addBot('as', aceType);
  const human = enemy === 'człowiek';
  const foeId = human ? room.addPlayer('gracz', 'token', silentMember) : room.addBot(enemy === 'trudny' ? 'trudny' : 'normalny', enemyType);
  if (human) room.selectPlane(foeId, enemyType);
  room.start();
  const state = (id: number): PlaneState => {
    const entity = room.snapshotEntities().find((e) => e.id === id);
    if (!entity) throw new Error(`brak encji ${String(id)}`);
    return entity.state;
  };
  const ace = state(aceId);
  const foe = state(foeId);
  const input: InputFrame = {
    sequence: 0, ackServerTick: 0, throttle: 0.9, pitchUp: 0, rollRight: 0, yawRight: 0,
    fire: false, wep: false, flaps: 0, gear: false, aimX: 0, aimY: 0, aimZ: 1,
  };
  const step = (): void => {
    if (human) {
      input.sequence++;
      input.ackServerTick = room.tick;
      room.applyInput(foeId, { ...input });
    }
    room.step(FIXED_DT_S);
  };

  const watchTicks = Math.round(WATCH_S / FIXED_DT_S);
  const sampleTicks = Math.round(SAMPLE_S / FIXED_DT_S);
  for (let t = 0; t < watchTicks; t++) {
    placeFlying(foe, FAR_M, 2000, FAR_M, ENEMY_SPEED_MS);
    step();
    if (t < watchTicks - sampleTicks) continue;
    const kmh = ace.iasMs * 3.6;
    stats.watchKmh += kmh / sampleTicks;
    stats.slowestKmh = Math.min(stats.slowestKmh, kmh);
    if (isInZone(room.map.zone, ace.position.x, ace.position.z)) stats.inZoneFrac += 1 / sampleTicks;
  }

  const bearingRad = rng() * 2 * Math.PI;
  placeFlying(
    foe,
    ace.position.x + START_RANGE_M * Math.sin(bearingRad),
    Math.max(ace.position.y + (rng() * 2 - 1) * 300, 1300),
    ace.position.z + START_RANGE_M * Math.cos(bearingRad),
    ENEMY_SPEED_MS,
  );
  foe.orientation.set(0, Math.sin((bearingRad + Math.PI) / 2), 0, Math.cos((bearingRad + Math.PI) / 2));
  foe.velocity.copy(getForward(foe.orientation, new Vector3())).multiplyScalar(ENEMY_SPEED_MS);

  const aimError = new Vector3();
  const muzzleSpeedMs = Math.min(...planeConfigOf(enemyType).armament.groups.map((g) => g.muzzleVelocityMs));
  for (let t = 0; t * FIXED_DT_S < FIGHT_S && ace.life === 'alive' && foe.life === 'alive'; t++) {
    if (human) {
      if (t % HUMAN_AIM_TICKS === 0) aimError.set(rng() - 0.5, rng() - 0.5, 0).multiplyScalar(2 * HUMAN_AIM_ERROR_RAD);
      steerHuman(foe, ace, muzzleSpeedMs, HUMAN_FIRE_RANGE_M, aimError, input);
    }
    step();
  }
  // wrak człowieka strzela dalej, więc as musi jeszcze przeżyć jego upadek
  for (let t = 0; t * FIXED_DT_S < 8 && human && ace.life === 'alive' && foe.life === 'dying'; t++) step();
  stats.fights++;
  if (ace.life !== 'alive' && foe.life !== 'alive') stats.bothLost++;
  else if (ace.life !== 'alive') stats.lost++;
  else if (foe.life !== 'alive') stats.won++;
}
