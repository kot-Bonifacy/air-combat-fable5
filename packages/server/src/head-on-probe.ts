import { BOT_CONFIG, FIXED_DT_S, createRng, type PlaneState, type PlaneType } from '@air-combat/shared';
import { GameRoom } from './game-room';
import { START_ALTITUDE_M, placeFlying } from './gunnery-probe';
import { OLD_HARD_SLOT, withOldHard } from './old-hard-level';

// Sonda czołówek (docs/bot-as-v2.md, §13): as i dawny „trudny” startują nosami na siebie. Dawny „trudny” nigdy nie schodzi
// z drogi i strzela od 550 m, więc zastępuje gracza, który nie ustępuje.

const START_RANGE_M = 2100;
const SPEED_MS = 125;
const SPAWN_PROTECTION_TICKS = 200;
const LIMIT_TICKS = Math.round(14 / FIXED_DT_S);

export interface HeadOnStats {
  passes: number;
  /** Stracony tylko as, tylko wróg albo obaj od ognia. */
  aceLost: number;
  enemyLost: number;
  bothShot: number;
  collisions: number;
}

export function headOnProbe(aceType: PlaneType, enemyType: PlaneType, seeds: readonly number[]): HeadOnStats {
  // zawahanie odwracało asa ku strefie, zanim zaczęła się czołówka
  const original = BOT_CONFIG.levels.as;
  BOT_CONFIG.levels.as = { ...original, noticeDelayS: 0 };
  try {
    return withOldHard(() => runPasses(aceType, enemyType, seeds));
  } finally {
    BOT_CONFIG.levels.as = original;
  }
}

function runPasses(aceType: PlaneType, enemyType: PlaneType, seeds: readonly number[]): HeadOnStats {
  const stats: HeadOnStats = { passes: 0, aceLost: 0, enemyLost: 0, bothShot: 0, collisions: 0 };
  for (const seed of seeds) {
    const rng = createRng(seed * 7919);
    const room = new GameRoom('CZOŁO', seed);
    const aceId = room.addBot('as', aceType);
    const enemyId = room.addBot(OLD_HARD_SLOT, enemyType);
    room.start();
    const state = (id: number): PlaneState => {
      const entity = room.snapshotEntities().find((e) => e.id === id);
      if (!entity) throw new Error(`brak encji ${String(id)}`);
      return entity.state;
    };
    const ace = state(aceId);
    const enemy = state(enemyId);
    for (let t = 0; t < SPAWN_PROTECTION_TICKS; t++) {
      placeFlying(ace, 9000, START_ALTITUDE_M, 9000, SPEED_MS);
      placeFlying(enemy, 4000, START_ALTITUDE_M, 4000, SPEED_MS);
      room.step(FIXED_DT_S);
    }
    placeFlying(ace, 6000, START_ALTITUDE_M, 4000, SPEED_MS);
    const sideM = (rng() * 2 - 1) * 200;
    const upM = (rng() * 2 - 1) * 150;
    placeFlying(enemy, 6000 + sideM, START_ALTITUDE_M + upM, 4000 + START_RANGE_M, SPEED_MS);
    enemy.orientation.set(0, 1, 0, 0);
    enemy.velocity.set(0, 0, -SPEED_MS);

    let collided = false;
    for (let t = 0; t < LIMIT_TICKS && (ace.life === 'alive' || enemy.life === 'alive'); t++) {
      const bothFlying = ace.life === 'alive' && enemy.life === 'alive';
      room.step(FIXED_DT_S);
      // od ognia giną w różnych tickach, w zderzeniu zawsze w tym samym
      if (bothFlying && ace.life !== 'alive' && enemy.life !== 'alive') collided = true;
    }
    stats.passes++;
    if (collided) stats.collisions++;
    else if (ace.life !== 'alive' && enemy.life !== 'alive') stats.bothShot++;
    else if (ace.life !== 'alive') stats.aceLost++;
    else if (enemy.life !== 'alive') stats.enemyLost++;
  }
  return stats;
}
