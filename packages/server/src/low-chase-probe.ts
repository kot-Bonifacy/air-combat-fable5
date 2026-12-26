import {
  FIXED_DT_S,
  PLANE_TYPES,
  createTerrain,
  surfaceHeightM,
  type DamageState,
  type DifficultyLevel,
  type PlaneState,
} from '@air-combat/shared';
import { Vector3 } from 'three';
import { GameRoom } from './game-room';

// Sonda pościgu tuż nad ziemią (docs/bot-as-v2.md, §15): pięć botów goni jeden niezniszczalny samolot, prowadzony po
// zadanym torze na stałej wysokości nad terenem, także przez zbocza góry. Teren jest z gry, ziarno zmienia tor i samoloty.

const HUNTERS = 5;
/** Krócej niż przejęcie strefy (180 s), które kończy mecz. */
const TRIAL_S = 150;
const TARGET_SPEED_MS = 105;
const TURN_PERIOD_S = 4;
const LEASH_M = 3000;
const FORWARD = new Vector3(0, 0, 1);

export interface LowChaseStats {
  /** Pociski wystrzelone przez goniących. */
  shots: number;
  /** Goniący rozbici o ziemię albo wodę. */
  crashed: number;
  /** Najmniejsza wysokość goniącego nad terenem [m]. */
  lowestM: number;
}

export function lowChaseProbe(level: DifficultyLevel, heightM: number, seeds: readonly number[]): LowChaseStats {
  const stats: LowChaseStats = { shots: 0, crashed: 0, lowestM: Infinity };
  const terrain = createTerrain();
  for (const seed of seeds) {
    const room = new GameRoom('NISKO');
    room.applyRoomSettings({ mode: 'team' });
    for (let i = 0; i < HUNTERS; i++) room.addBot(level, PLANE_TYPES[(i + seed) % PLANE_TYPES.length], 0);
    const targetId = room.addBot('latwy', 'spitfire', 1);
    room.start();
    const entities = room.snapshotEntities();
    const target = entities.find((e) => e.id === targetId);
    if (!target) throw new Error('brak celu');
    const hunters = entities.filter((e) => e !== target).map((e) => ({ entity: e, ammo: e.fire.ammoRemaining, alive: true }));
    const guide = new LowFlight(seed, heightM);
    for (let t = 0; t < TRIAL_S / FIXED_DT_S; t++) {
      guide.step(target.state, (x, z) => surfaceHeightM(terrain, x, z));
      target.health.hp = target.health.maxHp;
      const damage = target.damage.fire as DamageState;
      damage.zoneHp.fill(1000);
      damage.onFire = false;
      room.step(FIXED_DT_S);
      for (const h of hunters) {
        if (!h.alive) continue;
        const { state, fire } = h.entity;
        stats.shots += h.ammo - fire.ammoRemaining;
        h.ammo = fire.ammoRemaining;
        // zderzony albo zestrzelony przechodzi przez 'dying'; wprost do 'dead' idzie tylko rozbity o ziemię
        if (state.life === 'dead') stats.crashed++;
        if (state.life !== 'alive') h.alive = false;
        else {
          const aglM = state.position.y - surfaceHeightM(terrain, state.position.x, state.position.z);
          stats.lowestM = Math.min(stats.lowestM, aglM);
        }
      }
    }
  }
  return stats;
}

/** Lot na stałej wysokości nad terenem, z zakrętami do ok. 3 G; daleko od wyspy zawraca. */
class LowFlight {
  private readonly pos = new Vector3(1500, -1, 0);
  private headingRad: number;
  private turnRadS = 0;
  private tick = 0;

  constructor(private readonly seed: number, private readonly heightM: number) {
    this.headingRad = seed;
  }

  step(state: PlaneState, surface: (x: number, z: number) => number): void {
    const { pos } = this;
    if (this.tick % Math.round(TURN_PERIOD_S / FIXED_DT_S) === 0) {
      this.turnRadS = 0.3 * Math.sin(this.tick * 12.9898 + this.seed * 78.233);
    }
    if (Math.hypot(pos.x, pos.z) > LEASH_M) {
      this.turnRadS = Math.sin(Math.atan2(-pos.x, -pos.z) - this.headingRad) >= 0 ? 0.2 : -0.2;
    }
    this.headingRad += this.turnRadS * FIXED_DT_S;
    const vx = Math.sin(this.headingRad) * TARGET_SPEED_MS;
    const vz = Math.cos(this.headingRad) * TARGET_SPEED_MS;
    pos.x += vx * FIXED_DT_S;
    pos.z += vz * FIXED_DT_S;
    let wantedM = 0;
    for (let s = -2; s <= 4; s += 0.5) wantedM = Math.max(wantedM, surface(pos.x + vx * s, pos.z + vz * s) + this.heightM);
    const climbMs = this.tick === 0 ? 0 : Math.max(-25, Math.min(45, (wantedM - pos.y) * 1.5));
    pos.y = this.tick === 0 ? wantedM : Math.max(pos.y + climbMs * FIXED_DT_S, surface(pos.x, pos.z) + 25);
    this.tick++;
    if (state.life !== 'alive') return;
    state.position.copy(pos);
    state.velocity.set(vx, climbMs, vz);
    state.orientation.setFromUnitVectors(FORWARD, state.velocity.clone().normalize());
  }
}
