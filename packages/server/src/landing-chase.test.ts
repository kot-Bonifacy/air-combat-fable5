import { afterEach, describe, expect, it, vi } from 'vitest';
import { createIsland, DIFFICULTY_LEVELS } from '@air-combat/shared';
import { BotManager } from './bot-manager';
import { GameRoom } from './game-room';
import { CHASE_SEEDS, landingChaseProbe } from './landing-chase-probe';
import { RoomPilot } from './landing-room';

// Boty wobec lądującego (docs/lotnisko.md, D2): atakują w podejściu, a stojącego zostawiają ludziom.

afterEach(() => {
  vi.restoreAllMocks();
});

describe('bot goni lądującego', () => {
  // próby niżej przeszłyby i bez tego: tuż nad ziemią boty rzadko mają okazję do strzału
  it('stojący samolot nie jest celem, a po starcie znów nim jest', () => {
    const think = vi.spyOn(BotManager.prototype, 'think');
    const pilot = new RoomPilot(new GameRoom('LOTN'), 'spitfire');
    pilot.room.addBot('as');
    pilot.room.start();
    // lista celów jest buforem pokoju, więc sprawdzamy ją od razu po każdym kroku
    const targeted = (): boolean => think.mock.lastCall?.[3].includes(pilot.state) ?? false;
    pilot.fly(1, () => undefined);
    expect(targeted()).toBe(true);
    pilot.park(-580);
    pilot.fly(1, () => undefined);
    expect(targeted()).toBe(false);
    expect(pilot.fly(40, () => pilot.takeOff(), () => !pilot.state.onGround)).toBe(true);
    pilot.fly(0.2, () => pilot.takeOff());
    expect(targeted()).toBe(true);
  });

  it.each(DIFFICULTY_LEVELS)('%s: po przyziemieniu nie strzela i nie rozbija się o plażę', (level) => {
    const stats = landingChaseProbe(level, CHASE_SEEDS);
    expect(stats.landed).toBe(CHASE_SEEDS.length);
    expect(stats.shotsBefore).toBeGreaterThan(0); // naprawdę gonił
    expect(stats.shotsAfter).toBe(0);
    expect(stats.botCrashes).toBe(0);
  });

  it('kto stoi na lotnisku, przegrywa z botem strefą', () => {
    const pilot = new RoomPilot(new GameRoom('LOTN', createIsland(3)), 'spitfire');
    const { room } = pilot;
    const botId = room.addBot('as', 'bf109');
    room.start();
    pilot.park();
    expect(pilot.fly(300, () => undefined, () => room.state === 'ended')).toBe(true);
    expect(room.lastEndReason).toBe('zone');
    expect(room.winnerId).toBe(botId);
    expect(pilot.state.life).toBe('alive');
  });
});
