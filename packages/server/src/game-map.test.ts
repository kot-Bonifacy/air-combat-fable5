import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import {
  EMPLACEMENT_RANGE_M,
  MSG_EVENT,
  SEABED_M,
  ZONE_CAPTURE_SECONDS,
  airfieldToWorld,
  createAirfield,
  createIsland,
  decodeEvents,
  isInZone,
  surfaceHeightM,
  type GameMap,
} from '@air-combat/shared';
import { GameRoom, type RoomMember } from './game-room';
import { RoomPilot, silentMember } from './landing-room';

// Mecz na mapie innej niż wyspa (docs/refaktoryzacja-v2.md, S8): gra bierze strefę, lotnisko, stanowiska, pierścień startowy i pułap
// krążenia z mapy, a nie z tego, co akurat jest prawdą na wyspie.

const GROUND_M = 12;
const HALF_M = 3000;

/** Płaska wysepka w rogu areny: strefa, lotnisko i działo leżą tam, gdzie na wyspie jest morze. */
function smallMap(): GameMap {
  const center = { x: -5000, z: 4500 };
  const heightAt = (xM: number, zM: number): number =>
    Math.max(Math.abs(xM - center.x), Math.abs(zM - center.z)) <= HALF_M ? GROUND_M : SEABED_M;
  const spacing = 500;
  const nodeCoordM = (i: number): number => i * spacing - 10_000;
  return {
    name: 'island',
    seed: 0,
    gridN: 41,
    gridSpacingM: spacing,
    nodeCoordM,
    nodeHeightM: (ix, iz) => heightAt(nodeCoordM(ix), nodeCoordM(iz)),
    heightAt,
    zone: { xM: -4000, zM: 5500, radiusM: 900 },
    airfield: createAirfield({
      xM: -6500,
      zM: 4000,
      turnRad: Math.PI / 2,
      runwayHalfLengthM: 500,
      runwayHalfWidthM: 15,
      serviceArea: { alongMin: -500, alongMax: 500, acrossMin: -40, acrossMax: 40 },
      landingArea: { alongMin: -700, alongMax: 900, acrossMin: -60, acrossMax: 60 },
    }),
    emplacements: [{ xM: -7500, zM: 7000 }],
    spawnRing: { radiusM: 3500, altitudeM: 1500, slotClimbM: 40 },
    botPatrolAltM: 1200,
  };
}

/** Przykleja samolot do nieba. */
function hold(pilot: RoomPilot, at: Vector3): void {
  const { state } = pilot;
  state.position.copy(at);
  state.orientation.identity();
  state.velocity.set(0, 0, 0);
  state.angularRates.pitch = state.angularRates.roll = state.angularRates.yaw = 0;
}

describe('mecz na małej sztucznej mapie', () => {
  it('wszyscy zaczynają na pierścieniu wokół przesuniętej strefy, nosem do niej', () => {
    const map = smallMap();
    const { zone, spawnRing } = map;
    const room = new GameRoom('MAPA', map);
    for (let i = 0; i < 4; i++) room.addBot('normalny');
    room.start();
    for (const { state } of room.snapshotEntities()) {
      const toZone = new Vector3(zone.xM - state.position.x, 0, zone.zM - state.position.z);
      expect(toZone.length()).toBeCloseTo(spawnRing.radiusM, 6);
      expect(state.position.y).toBeGreaterThanOrEqual(spawnRing.altitudeM);
      expect(state.velocity.clone().normalize().dot(toZone.normalize())).toBeCloseTo(1, 6);
    }
  });

  it('lądowanie i obsługa działają na lotnisku tej mapy, a na miejscu lotniska wyspy samolot się rozbija', () => {
    const map = smallMap();
    const pilot = new RoomPilot(new GameRoom('MAPA', map), 'spitfire');
    pilot.room.start();
    pilot.placeOnApproach();
    pilot.state.fuelFrac = 0.3;
    const stopped = (): boolean => pilot.state.onGround && pilot.state.velocity.lengthSq() === 0;
    expect(pilot.fly(150, () => pilot.land(), stopped)).toBe(true);
    expect(Math.abs(pilot.state.position.x - map.airfield.xM)).toBeLessThan(map.airfield.runwayHalfWidthM);
    expect(pilot.fly(31, () => undefined, () => pilot.state.fuelFrac === 1)).toBe(true);

    const beach = airfieldToWorld(createIsland(), 0, 0);
    pilot.state.position.set(beach.x, surfaceHeightM(map, beach.x, beach.z) + 2, beach.z);
    pilot.fly(0.1, () => undefined);
    expect(pilot.state.life).toBe('dead');
  });

  it('strefa liczy się w swoim miejscu i do swojej granicy, a środek areny już nie', () => {
    const map = smallMap();
    const { zone } = map;
    const inZone = new RoomPilot(new GameRoom('MAPA', map), 'spitfire');
    const { room } = inZone;
    const inCentre = new RoomPilot(room, 'zero', 'drugi');
    const justOutside = new RoomPilot(room, 'bf109', 'trzeci');
    room.start();
    const until = (): boolean => room.state === 'ended';
    const holdAll = (): void => {
      hold(inZone, new Vector3(zone.xM + 800, 4000, zone.zM));
      hold(inCentre, new Vector3(0, 4000, 0));
      hold(justOutside, new Vector3(zone.xM, 4000, zone.zM - zone.radiusM - 100));
      inCentre.send();
      justOutside.send();
    };
    expect(inZone.fly(ZONE_CAPTURE_SECONDS - 1, holdAll, until)).toBe(false);
    expect(inZone.fly(10, holdAll, until)).toBe(true);
    expect(room.lastEndReason).toBe('zone');
    expect(room.winnerId).toBe(inZone.id);
  });

  it('bot bez celu leci krążyć nad strefą na pułapie tej mapy', () => {
    const map = smallMap();
    const room = new GameRoom('MAPA', map);
    const id = room.addBot('normalny', 'spitfire');
    room.start();
    const bot = room.snapshotEntities().find((e) => e.id === id)!.state;
    for (let t = 0; t < 90 * 60; t++) room.step(1 / 60);
    let inside = 0;
    for (let t = 0; t < 60 * 60; t++) {
      room.step(1 / 60);
      if (isInZone({ ...map.zone, radiusM: 1500 }, bot.position.x, bot.position.z)) inside++;
    }
    expect(bot.life).toBe('alive');
    expect(inside / 3600).toBeGreaterThan(0.9);
    expect(Math.abs(bot.position.y - map.botPatrolAltM)).toBeLessThan(300);
  });

  it('stoi jedno działo, tam gdzie każe mapa, i strzela do samolotu w zasięgu', () => {
    const map = smallMap();
    const [gun] = map.emplacements;
    const aimed: number[] = [];
    const listener: RoomMember = {
      ...silentMember,
      sendSnapshotBytes: (bytes) => {
        if (bytes[0] !== MSG_EVENT) return;
        const events = decodeEvents(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
        for (const e of events) if (e.kind === 'aaFire') aimed.push(e.index);
      },
    };
    const pilot = new RoomPilot(new GameRoom('MAPA', map), 'spitfire');
    pilot.room.addObserver('widz', 'widz', listener);
    pilot.room.start();
    const { room } = pilot;
    const scratch = new Uint8Array(room.snapshotCapacityBytes);
    const hover = (at: Vector3): void => {
      pilot.fly(5, () => hold(pilot, at));
      room.sendSnapshots(scratch); // zdarzenia wychodzą razem ze snapshotem
    };
    hover(new Vector3(gun!.xM, GROUND_M + EMPLACEMENT_RANGE_M + 50, gun!.zM));
    expect(aimed).toEqual([]);
    hover(new Vector3(gun!.xM + 300, GROUND_M + 400, gun!.zM));
    expect(new Set(aimed)).toEqual(new Set([0]));
  });

  it('boty wszystkich poziomów dogrywają walkę do końca', () => {
    const errors: string[] = [];
    const room = new GameRoom('MAPA', smallMap(), (msg) => errors.push(msg));
    for (const level of ['latwy', 'normalny', 'trudny', 'as', 'as', 'normalny'] as const) room.addBot(level);
    room.start();
    for (let t = 0; t < 15 * 60 * 60 && room.state === 'playing'; t++) room.step(1 / 60);
    expect(room.state).toBe('ended');
    expect(errors).toEqual([]);
  });
});
