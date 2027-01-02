import { Vector3 } from 'three';
import {
  createIsland,
  FIXED_DT_S,
  PLANE_TYPES,
  createRng,
  getForward,
  tasToIasMs,
  airDensityKgM3,
  type DamageState,
  type DifficultyLevel,
  type PlaneState,
} from '@air-combat/shared';
import { GameRoom } from './game-room';
import { RoomPilot } from './landing-room';

// Sonda pościgu za lądującym (docs/lotnisko.md, N2): bot zaczyna za ogonem samolotu w podejściu, na losowej wysokości,
// i goni go aż do ziemi. Do przyziemienia lądujący jest niezniszczalny, bo próba dotyczy bota, a nie szans gracza.

export const CHASE_SEEDS: readonly number[] = Array.from({ length: 20 }, (_, i) => i + 1);

/** Tyle po przyziemieniu bot może jeszcze strzelać: decyduje co 0,1 s, a pociski są w drodze. */
const REACTION_S = 0.2;
const AFTER_TOUCHDOWN_S = 20;
const TIME_LIMIT_S = 130;
/** Niżej boty już nie schodzą za celem: ok. 140 m nad gruntem włącza się im unikanie ziemi. */
const START_HEIGHT_M = { min: 200, max: 490 };
const FORWARD = new Vector3(0, 0, 1);

export interface LandingChaseStats {
  trials: number;
  /** Próby, w których człowiek przyziemił. */
  landed: number;
  /** Bot rozbity o ziemię albo wodę. */
  botCrashes: number;
  /** Zderzenia bota z lądującym. */
  collisions: number;
  /** Strzały bota przed przyziemieniem (czy w ogóle gonił) i po nim. */
  shotsBefore: number;
  shotsAfter: number;
}

export function landingChaseProbe(level: DifficultyLevel, seeds: readonly number[]): LandingChaseStats {
  const stats: LandingChaseStats = {
    trials: 0, landed: 0, botCrashes: 0, collisions: 0, shotsBefore: 0, shotsAfter: 0,
  };
  for (const seed of seeds) {
    const rng = createRng(seed * 6151);
    const room = new GameRoom('PODEJŚCIE', createIsland(seed));
    const pilot = new RoomPilot(room, PLANE_TYPES[seed % PLANE_TYPES.length] ?? 'spitfire');
    const botId = room.addBot(level, PLANE_TYPES[Math.floor(seed / 3) % PLANE_TYPES.length]);
    room.start();
    const bot = room.snapshotEntities().find((e) => e.id === botId);
    if (!bot) throw new Error('brak bota');
    const human = pilot.state;
    const keepWhole = (): void => {
      pilot.entity.health.hp = pilot.entity.health.maxHp;
      (pilot.entity.damage.fire as DamageState).zoneHp.fill(1000);
      pilot.entity.damage.fire.onFire = false;
    };
    const land = (): void => {
      if (!human.onGround) keepWhole();
      pilot.land();
    };

    pilot.placeOnApproach();
    const startM = START_HEIGHT_M.min + rng() * (START_HEIGHT_M.max - START_HEIGHT_M.min);
    pilot.fly(150, () => {
      land();
      bot.state.position.set(9000, 3000, 9000); // czeka poza zasięgiem
      bot.state.velocity.set(0, 0, 110);
      bot.state.orientation.identity();
    }, () => human.position.y < startM);
    placeBehind(bot.state, human, 300 + rng() * 300, 30 + rng() * 120);

    stats.trials++;
    let touchdownS = 0;
    let landed = false;
    let ammo = bot.fire.ammoRemaining;
    for (let t = 0; t < TIME_LIMIT_S / FIXED_DT_S && bot.state.life === 'alive'; t++) {
      pilot.fly(FIXED_DT_S, land);
      if (human.life !== 'alive') break;
      if (human.onGround) {
        landed = true;
        touchdownS += FIXED_DT_S;
      }
      const shots = ammo - bot.fire.ammoRemaining;
      ammo = bot.fire.ammoRemaining;
      if (!landed) stats.shotsBefore += shots;
      else if (touchdownS > REACTION_S) stats.shotsAfter += shots;
      if (touchdownS > AFTER_TOUCHDOWN_S) break;
    }
    if (landed) stats.landed++;
    if (bot.state.life === 'dead') stats.botCrashes++;
    else if (bot.state.life === 'dying') stats.collisions++;
  }
  return stats;
}

/** Bot za ogonem celu i nad nim, nosem na cel, z prędkością podejścia do strzału. */
function placeBehind(bot: PlaneState, target: PlaneState, behindM: number, aboveM: number): void {
  const flight = getForward(target.orientation, new Vector3()).setY(0).normalize();
  bot.position.copy(target.position).addScaledVector(flight, -behindM);
  bot.position.y += aboveM;
  const toTarget = target.position.clone().sub(bot.position).normalize();
  bot.orientation.setFromUnitVectors(FORWARD, toTarget);
  bot.velocity.copy(toTarget).multiplyScalar(100);
  bot.iasMs = tasToIasMs(100, airDensityKgM3(bot.position.y));
  bot.pullResponseG = 0;
  bot.rollResponseRadS = 0;
}
