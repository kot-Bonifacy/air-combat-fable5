import { createHash } from 'node:crypto';
import { createIsland, BOT_CONFIG, FIXED_DT_S, PLANE_TYPES, type BotDifficulty } from '@air-combat/shared';
import { expect, it } from 'vitest';
import { frozenAce, withLevels } from './frozen-ace';
import { GameRoom } from './game-room';

// docs/bot-as-v3.md, §4: zmiany asa nie mogą ruszyć pozostałych poziomów ani zamrożonego asa, nawet o bit. Zmiana samej fizyki albo
// broni słusznie zmienia wszystkie cztery skróty: wtedy wpisać nowe i na nowo policzyć tabele z §3.
const FINGERPRINTS = {
  latwy: '675b88cdc0c2266e',
  normalny: '77bd552d2805b158',
  trudny: 'c4402ad14a4a59f0',
  zamrozony: '32c29382af4d9342',
};

const TICKS = Math.round(90 / FIXED_DT_S);

/** Skrót wszystkich położeń z walk 3 na 3 na tym samym poziomie. */
function fingerprint(level: BotDifficulty): string {
  const hash = createHash('sha256');
  withLevels({ as: level }, () => {
    for (const seed of [1, 2]) {
      const room = new GameRoom('SKRÓT', createIsland(seed));
      room.applyRoomSettings({ mode: 'team' });
      for (const team of [0, 1]) for (const type of PLANE_TYPES) room.addBot('as', type, team);
      room.start();
      const planes = room.snapshotEntities();
      for (let t = 0; t < TICKS && room.state === 'playing'; t++) {
        room.step(FIXED_DT_S);
        for (const { state, health } of planes) {
          hash.update(new Float64Array([...state.position.toArray(), ...state.orientation.toArray(), state.throttle, health.hp]));
        }
      }
    }
  });
  return hash.digest('hex').slice(0, 16);
}

const LEVELS: Record<keyof typeof FINGERPRINTS, BotDifficulty> = {
  latwy: BOT_CONFIG.levels.latwy,
  normalny: BOT_CONFIG.levels.normalny,
  trudny: BOT_CONFIG.levels.trudny,
  zamrozony: frozenAce(),
};

it.each(Object.entries(LEVELS))('poziom %s lata tak samo jak 2026-12-27', (name, level) => {
  expect(fingerprint(level)).toBe(FINGERPRINTS[name as keyof typeof FINGERPRINTS]);
}, 30_000);
