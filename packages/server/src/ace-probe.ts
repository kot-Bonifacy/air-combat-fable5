import {
  createIsland,
  FIXED_DT_S,
  computeGeometry,
  createGeometry,
  createRng,
  getForward,
  type DifficultyLevel,
  type PlaneState,
  type PlaneType,
} from '@air-combat/shared';
import { Vector3 } from 'three';
import { GameRoom } from './game-room';
import { START_ALTITUDE_M, placeFlying } from './gunnery-probe';
import { OLD_HARD_SLOT, withOldHard } from './old-hard-level';

// Sonda obrony (docs/bot-as-v2.md): obrońca zaczyna z dawnym „trudnym” za ogonem, w pełnym GameRoom. Ten napastnik się nie
// zmienia, więc wyniki kolejnych etapów da się porównywać.

export const PURSUIT_SEEDS: readonly number[] = Array.from({ length: 30 }, (_, i) => i + 1);

const DEFENDER_SPEED_MS = 115;
const ATTACKER_SPEED_MS = 125;
const SPAWN_PROTECTION_TICKS = 200;
/** Pozycja na ogonie napastnika: tak blisko i z takim odchyleniem nosa od celu. */
const REVERSAL_RANGE_M = 500;
const REVERSAL_CONE_RAD = (30 * Math.PI) / 180;

export interface PursuitStats {
  engagements: number;
  /** Obrońca zestrzelony. */
  defenderShot: number;
  /** Obrońca rozbity o ziemię. */
  defenderCrashed: number;
  /** Napastnik stracony (zestrzelony albo rozbity). */
  attackerLost: number;
  collisions: number;
  /** Próby, w których obrońca choć raz znalazł się na ogonie napastnika. */
  reversals: number;
  /** Łączny czas życia obrońcy [s]. */
  survivalS: number;
}

/** Seria pościgów: napastnik startuje 350–600 m za ogonem, z odchyłką do 10°; `timeLimitS` na próbę. */
export function pursuitProbe(
  defenderType: PlaneType,
  seeds: readonly number[],
  attackerType: PlaneType = 'spitfire',
  defenderLevel: Exclude<DifficultyLevel, typeof OLD_HARD_SLOT> = 'as',
  timeLimitS = 60,
): PursuitStats {
  return withOldHard(() => runPursuits(defenderType, seeds, attackerType, defenderLevel, timeLimitS));
}

function runPursuits(
  defenderType: PlaneType,
  seeds: readonly number[],
  attackerType: PlaneType,
  defenderLevel: DifficultyLevel,
  timeLimitS: number,
): PursuitStats {
  const stats: PursuitStats = {
    engagements: 0, defenderShot: 0, defenderCrashed: 0, attackerLost: 0, collisions: 0, reversals: 0, survivalS: 0,
  };
  const geom = createGeometry();
  const defenderFwd = new Vector3();
  const attackerFwd = new Vector3();
  for (const seed of seeds) {
    const rng = createRng(seed * 7919);
    const room = new GameRoom('OGON', createIsland(seed));
    const defenderId = room.addBot(defenderLevel, defenderType);
    const attackerId = room.addBot(OLD_HARD_SLOT, attackerType);
    room.start();
    const state = (id: number): PlaneState => {
      const entity = room.snapshotEntities().find((e) => e.id === id);
      if (!entity) throw new Error(`brak encji ${String(id)}`);
      return entity.state;
    };
    const defender = state(defenderId);
    const attacker = state(attackerId);
    for (let t = 0; t < SPAWN_PROTECTION_TICKS; t++) {
      placeFlying(defender, 9000, START_ALTITUDE_M, 9000, DEFENDER_SPEED_MS);
      placeFlying(attacker, 4000, START_ALTITUDE_M, 4000, ATTACKER_SPEED_MS);
      room.step(FIXED_DT_S);
    }
    const rangeM = 350 + rng() * 250;
    const sideRad = ((rng() * 2 - 1) * 10 * Math.PI) / 180;
    const upRad = ((rng() * 2 - 1) * 10 * Math.PI) / 180;
    placeFlying(defender, 6000, START_ALTITUDE_M, 5000, DEFENDER_SPEED_MS);
    placeFlying(
      attacker,
      6000 + rangeM * Math.sin(sideRad),
      START_ALTITUDE_M + rangeM * Math.sin(upRad),
      5000 - rangeM * Math.cos(sideRad) * Math.cos(upRad),
      ATTACKER_SPEED_MS,
    );
    const maxTicks = Math.round(timeLimitS / FIXED_DT_S);
    let ticks = 0;
    let reversed = false;
    while (ticks < maxTicks && defender.life === 'alive' && attacker.life === 'alive') {
      room.step(FIXED_DT_S);
      ticks++;
      if (reversed) continue;
      getForward(defender.orientation, defenderFwd);
      getForward(attacker.orientation, attackerFwd);
      computeGeometry(
        defender.position, defenderFwd, defender.velocity,
        attacker.position, attackerFwd, attacker.velocity, geom,
      );
      reversed =
        geom.rangeM < REVERSAL_RANGE_M &&
        geom.attackerOffBoresightRad < REVERSAL_CONE_RAD &&
        geom.aspectRad < Math.PI / 3;
    }
    stats.engagements++;
    stats.survivalS += ticks * FIXED_DT_S;
    if (reversed) stats.reversals++;
    if (defender.life !== 'alive' && attacker.life !== 'alive') stats.collisions++;
    else if (attacker.life !== 'alive') stats.attackerLost++;
    // zestrzelony przechodzi przez 'dying'; wprost do 'dead' idzie tylko rozbity o ziemię
    else if (defender.life === 'dying') stats.defenderShot++;
    else if (defender.life !== 'alive') stats.defenderCrashed++;
  }
  return stats;
}
