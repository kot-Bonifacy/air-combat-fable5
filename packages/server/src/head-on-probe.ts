import {
  createIsland,
  BOT_CONFIG,
  FIXED_DT_S,
  GRAVITY_MS2,
  angleBetweenRad,
  createLeadSolution,
  createRng,
  getForward,
  nearestToroidalImage,
  planeConfigOf,
  solveLead,
  type InputFrame,
  type PlaneState,
  type PlaneType,
} from '@air-combat/shared';
import { Vector3 } from 'three';
import { GameRoom, type RoomMember } from './game-room';
import { START_ALTITUDE_M, placeFlying } from './gunnery-probe';
import { OLD_HARD_SLOT, withOldHard } from './old-hard-level';

// Sonda czołówek (docs/bot-as-v2.md, §13): as i dawny „trudny” startują nosami na siebie. Dawny „trudny” nigdy nie schodzi
// z drogi i strzela od 550 m, więc zastępuje gracza, który nie ustępuje. Osobna sonda (§14) sadza na jego miejscu człowieka,
// bo na człowieka as idzie czołowo według innej reguły.

const START_RANGE_M = 2100;
const SPEED_MS = 125;
const SPAWN_PROTECTION_TICKS = 200;
/** Tyle trwa sama czołówka [s]. */
const PASS_S = 14;
/** Człowiek w sondzie: celuje z wyprzedzeniem, z błędem do tylu [rad] losowanym co pół sekundy, i strzela w takim stożku [rad]. */
const HUMAN_AIM_ERROR_RAD = 0.012;
const HUMAN_AIM_TICKS = 30;
const HUMAN_FIRE_CONE_RAD = 0.05;
/** Gracz widzi samolot asa z takim opóźnieniem [s] (bufor interpolacji); serwer cofa o tyle cel jego pocisków. */
const HUMAN_VIEW_DELAY_S = 0.1;

export interface HeadOnStats {
  passes: number;
  /** Stracony tylko as, tylko wróg albo obaj od ognia. */
  aceLost: number;
  enemyLost: number;
  bothShot: number;
  collisions: number;
  /** Przeloty, w których as oddał choć jeden strzał. */
  aceFired: number;
}

export function headOnProbe(aceType: PlaneType, enemyType: PlaneType, seeds: readonly number[]): HeadOnStats {
  return withoutHesitation(() => withOldHard(() => runPasses(aceType, enemyType, seeds)));
}

/** Jak `headOnProbe`, ale z naprzeciwka leci człowiek, który nie ustępuje i strzela od `humanFireRangeM` (0 = wcale).
 *  `belowM` = o tyle niżej od asa startuje, `limitS` = jak długo trwa walka (domyślnie sama czołówka). */
export function humanHeadOnProbe(
  aceType: PlaneType,
  humanType: PlaneType,
  seeds: readonly number[],
  humanFireRangeM: number,
  belowM = 0,
  limitS = PASS_S,
): HeadOnStats {
  return withoutHesitation(() => runPasses(aceType, humanType, seeds, humanFireRangeM, belowM, limitS));
}

function withoutHesitation<T>(run: () => T): T {
  // zawahanie odwracało asa ku strefie, zanim zaczęła się czołówka
  const original = BOT_CONFIG.levels.as;
  BOT_CONFIG.levels.as = { ...original, noticeDelayS: 0 };
  try {
    return run();
  } finally {
    BOT_CONFIG.levels.as = original;
  }
}

const scratchSeen = new Vector3();
const scratchFwd = new Vector3();

/** Mysz i spust człowieka: nos na punkt wyprzedzenia dla najcięższej broni (jej pocisk leci najwolniej). */
export function steerHuman(
  self: PlaneState,
  ace: PlaneState,
  muzzleSpeedMs: number,
  fireRangeM: number,
  aimError: Vector3,
  out: InputFrame,
): void {
  nearestToroidalImage(ace.position, self.position, scratchSeen).addScaledVector(ace.velocity, -HUMAN_VIEW_DELAY_S);
  solveLead(self.position, self.velocity, scratchSeen, ace.velocity, muzzleSpeedMs, humanLead, GRAVITY_MS2);
  const aligned = angleBetweenRad(getForward(self.orientation, scratchFwd), humanLead.aimDir) < HUMAN_FIRE_CONE_RAD;
  out.fire = ace.life === 'alive' && aligned && scratchSeen.distanceTo(self.position) < fireRangeM;
  const aim = humanLead.aimDir.add(aimError).normalize();
  out.aimX = aim.x;
  out.aimY = aim.y;
  out.aimZ = aim.z;
}

const humanLead = createLeadSolution();
const silentMember: RoomMember = { sendControl() {}, sendSnapshotBytes() {} };

function runPasses(
  aceType: PlaneType,
  enemyType: PlaneType,
  seeds: readonly number[],
  humanFireRangeM?: number,
  belowM = 0,
  limitS = PASS_S,
): HeadOnStats {
  const stats: HeadOnStats = { passes: 0, aceLost: 0, enemyLost: 0, bothShot: 0, collisions: 0, aceFired: 0 };
  const human = humanFireRangeM !== undefined;
  const muzzleSpeedMs = Math.min(...planeConfigOf(enemyType).armament.groups.map((g) => g.muzzleVelocityMs));
  for (const seed of seeds) {
    const rng = createRng(seed * 7919);
    const room = new GameRoom('CZOŁO', createIsland(seed));
    const aceId = room.addBot('as', aceType);
    const enemyId = human ? room.addPlayer('gracz', 'token', silentMember) : room.addBot(OLD_HARD_SLOT, enemyType);
    if (human) room.selectPlane(enemyId, enemyType);
    room.start();
    const state = (id: number): PlaneState => {
      const entity = room.snapshotEntities().find((e) => e.id === id);
      if (!entity) throw new Error(`brak encji ${String(id)}`);
      return entity.state;
    };
    const ace = state(aceId);
    const enemy = state(enemyId);
    const input: InputFrame = {
      sequence: 1, ackServerTick: 0, throttle: 0.9, pitchUp: 0, rollRight: 0, yawRight: 0,
      fire: false, wep: false, flaps: 0, gear: false, aimX: 0, aimY: 0, aimZ: 1,
    };
    const stepRoom = (): void => {
      if (human) {
        input.sequence++;
        input.ackServerTick = room.tick;
        room.applyInput(enemyId, { ...input });
      }
      room.step(FIXED_DT_S);
    };
    const aceRounds = (): number =>
      room.snapshotEntities().find((e) => e.id === aceId)?.fire.ammoRemaining ?? 0;
    for (let t = 0; t < SPAWN_PROTECTION_TICKS; t++) {
      placeFlying(ace, 9000, START_ALTITUDE_M, 9000, SPEED_MS);
      placeFlying(enemy, 4000, START_ALTITUDE_M, 4000, SPEED_MS);
      stepRoom();
    }
    placeFlying(ace, 6000, START_ALTITUDE_M, 4000, SPEED_MS);
    const sideM = (rng() * 2 - 1) * 200;
    const upM = (rng() * 2 - 1) * 150;
    placeFlying(enemy, 6000 + sideM, START_ALTITUDE_M + upM - belowM, 4000 + START_RANGE_M, SPEED_MS);
    enemy.orientation.set(0, 1, 0, 0);
    enemy.velocity.set(0, 0, -SPEED_MS);

    let collided = false;
    const fullLoad = aceRounds();
    const aimError = new Vector3();
    for (let t = 0; t * FIXED_DT_S < limitS && (ace.life === 'alive' || enemy.life === 'alive'); t++) {
      const bothFlying = ace.life === 'alive' && enemy.life === 'alive';
      if (human) {
        if (t % HUMAN_AIM_TICKS === 0) {
          aimError.set(rng() - 0.5, rng() - 0.5, 0).multiplyScalar(2 * HUMAN_AIM_ERROR_RAD);
        }
        steerHuman(enemy, ace, muzzleSpeedMs, humanFireRangeM, aimError, input);
      }
      stepRoom();
      // od ognia giną w różnych tickach, w zderzeniu zawsze w tym samym
      if (bothFlying && ace.life !== 'alive' && enemy.life !== 'alive') collided = true;
    }
    stats.passes++;
    if (aceRounds() < fullLoad) stats.aceFired++;
    if (collided) stats.collisions++;
    else if (ace.life !== 'alive' && enemy.life !== 'alive') stats.bothShot++;
    else if (ace.life !== 'alive') stats.aceLost++;
    else if (enemy.life !== 'alive') stats.enemyLost++;
  }
  return stats;
}
