import { describe, expect, it } from 'vitest';
import {
  FIXED_DT_S,
  PLANE_TYPES,
  SERVICE_TIME_S,
  ZONE_ROLES,
  airfieldToWorld,
  planeConfigOf,
  type DamageState,
  type FireControl,
  type PlaneState,
} from '@air-combat/shared';
import { GameRoom } from './game-room';
import { RoomPilot, silentMember } from './landing-room';

// Obsługa na lotnisku (docs/lotnisko.md, N2): pełny GameRoom, człowiek steruje przez inputy.

const idle = (): void => undefined;
const stopped = (s: PlaneState): boolean => s.onGround && s.velocity.lengthSq() === 0;

/** Pokój z jednym pilotem w locie, zaraz po starcie meczu. */
function pilotIn(type: (typeof PLANE_TYPES)[number] = 'spitfire'): RoomPilot {
  const pilot = new RoomPilot(new GameRoom('LOTN'), type);
  pilot.room.start();
  return pilot;
}

/** Zostawia dziesiątą część nabojów, ćwierć baku, połowę wytrzymałości i lekko uszkodzone wszystko poza silnikiem. */
function wearOut({ entity }: RoomPilot): void {
  const fire = entity.fire as FireControl;
  fire.ammoRemaining = 0;
  for (const g of fire.groups) {
    g.ammoRemaining = Math.floor(g.ammoRemaining / 10);
    fire.ammoRemaining += g.ammoRemaining;
  }
  entity.state.fuelFrac = 0.25;
  entity.health.hp = entity.health.maxHp / 2;
  const damage = entity.damage.fire as DamageState;
  planeConfigOf(entity.planeType).zones.forEach((zone, i) => {
    if (zone.role !== 'engine') damage.zoneHp[i] = zone.maxHp * 0.6;
  });
}

function expectLikeNew({ entity, room, id }: RoomPilot): void {
  expect(entity.fire.ammoRemaining).toBe(entity.ammoMax);
  if (entity.fireSecondary) expect(entity.fireSecondary.ammoRemaining).toBe(entity.ammoSecondaryMax);
  expect(entity.health.hp).toBe(entity.health.maxHp);
  for (const role of ZONE_ROLES) expect(room.zoneLevelOf(id, role), role).toBe(0);
}

describe('obsługa na lotnisku', () => {
  it.each(PLANE_TYPES)('%s: uszkodzony i bez amunicji ląduje, stoi 30 s i startuje sprawny', (type) => {
    const pilot = pilotIn(type);
    const { state, entity } = pilot;
    pilot.placeOnApproach();
    wearOut(pilot);
    const ammo = entity.fire.ammoRemaining;
    expect(pilot.fly(150, () => pilot.land(), () => stopped(state))).toBe(true);
    expect(entity.fire.ammoRemaining).toBe(ammo);

    // w ticku zatrzymania licznik już ruszył
    expect(pilot.fly(SERVICE_TIME_S - 0.1, idle, () => !entity.service.servicing)).toBe(false);
    expect(pilot.fly(0.1, idle, () => !entity.service.servicing)).toBe(true);
    expectLikeNew(pilot);
    expect(state.fuelFrac).toBe(1);
    // sprawnemu nic już nie brakuje, więc obsługa nie zaczyna się od nowa
    expect(pilot.fly(2, idle, () => entity.service.servicing)).toBe(false);

    expect(pilot.fly(40, () => pilot.takeOff(), () => state.position.y > 60)).toBe(true);
    expect(state.gearDown).toBe(false);
    expect(pilot.room.damageActiveOf(pilot.id)).toBe(false);
    expect(pilot.room.livesOf(pilot.id)).toBe(1);
  });

  it('ruszenie w 29. sekundzie zeruje licznik', () => {
    const pilot = pilotIn();
    pilot.park();
    wearOut(pilot);
    pilot.fly(29, idle);
    pilot.command.throttle = 0.5;
    expect(pilot.fly(2, idle, () => pilot.state.velocity.lengthSq() > 0)).toBe(true);
    pilot.command.throttle = 0;
    expect(pilot.fly(5, idle, () => stopped(pilot.state))).toBe(true);
    pilot.fly(29, idle);
    expect(pilot.entity.health.hp).toBe(pilot.entity.health.maxHp / 2);
    pilot.fly(1.1, idle);
    expectLikeNew(pilot);
  });

  it('na plaży poza obszarem obsługi nic nie dostaje', () => {
    const pilot = pilotIn();
    pilot.park(800);
    wearOut(pilot);
    expect(pilot.fly(40, idle, () => pilot.entity.service.servicing)).toBe(false);
    expect(stopped(pilot.state)).toBe(true);
    expect(pilot.entity.health.hp).toBe(pilot.entity.health.maxHp / 2);
  });

  it('sprawny samolot z pełnym bakiem nie jest obsługiwany', () => {
    const pilot = pilotIn();
    pilot.park();
    expect(pilot.fly(1, idle, () => pilot.entity.service.servicing)).toBe(false);
  });

  it('trafienie nie zeruje licznika, a pożar go zatrzymuje', () => {
    const pilot = pilotIn();
    const { entity, room } = pilot;
    pilot.park();
    wearOut(pilot);
    pilot.fly(10, idle);
    entity.health.hp -= 5;
    room.igniteForTest(pilot.id, -1);
    expect(pilot.fly(60, idle, () => entity.service.servicing)).toBe(true); // ogień zgasł
    expect(entity.health.hp).toBeGreaterThan(0);
    expect(pilot.fly(19.5, idle, () => !entity.service.servicing)).toBe(false);
    expect(pilot.fly(1, idle, () => !entity.service.servicing)).toBe(true);
    expectLikeNew(pilot);
  });

  it('na ziemi broń milczy, po starcie znów strzela', () => {
    const pilot = pilotIn();
    const { entity } = pilot;
    pilot.park(-580);
    pilot.fire = true;
    pilot.fly(2, idle);
    expect(entity.fire.ammoRemaining).toBe(entity.ammoMax);
    pilot.fly(40, () => pilot.takeOff(), () => entity.fire.ammoRemaining < entity.ammoMax);
    expect(entity.state.onGround).toBe(false);
  });
});

describe('stojący samolot jako cel', () => {
  it('człowiek może go zniszczyć: wrak zostaje na miejscu, a życie przepada', () => {
    const room = new GameRoom('LOTN');
    const parked = new RoomPilot(room, 'spitfire', 'stoi');
    const attacker = new RoomPilot(room, 'bf109', 'atakuje');
    room.start();
    const at = airfieldToWorld(room.map, 0, 0);
    const nose = airfieldToWorld(room.map, 1, 0);
    // napastnika co tick stawiamy 200 m przed celem i 15 m nad nim, żeby test nie zależał od pilotażu
    const pinAttacker = (): void => {
      const s = attacker.state;
      s.position.set(at.x + (nose.x - at.x) * 200, parked.state.position.y + 15, at.z + (nose.z - at.z) * 200);
      const toTarget = parked.state.position.clone().sub(s.position).normalize();
      s.orientation.setFromUnitVectors(s.velocity.clone().set(0, 0, 1), toTarget);
      s.iasMs = 120;
      s.velocity.copy(toTarget).multiplyScalar(s.iasMs);
    };
    parked.park();
    attacker.fire = true;
    const before = parked.state.position.clone();
    for (let t = 0; t < 30 / FIXED_DT_S && parked.state.life === 'alive'; t++) {
      pinAttacker();
      attacker.send();
      parked.send();
      room.step(FIXED_DT_S);
    }
    expect(parked.state.life).toBe('dying');
    expect(room.killsOf(attacker.id)).toBe(1);
    expect(room.livesOf(parked.id)).toBe(0);
    room.step(FIXED_DT_S);
    expect(parked.state.life).toBe('dead');
    expect(parked.state.position.distanceTo(before)).toBeLessThan(0.5);
  });
});

describe('rozłączony gracz na lotnisku', () => {
  it('na postoju: samolot stoi, obsługa się kończy, a po powrocie nadal stoi', () => {
    const pilot = pilotIn();
    const { room, state } = pilot;
    pilot.park();
    wearOut(pilot);
    pilot.fly(5, idle);
    const parkedAt = state.position.clone();
    room.detachMember(pilot.id, 0);
    for (let t = 0; t < 26 / FIXED_DT_S; t++) room.step(FIXED_DT_S);
    expect(state.position.equals(parkedAt)).toBe(true);
    expectLikeNew(pilot);

    room.reconnectByToken(pilot.token, silentMember);
    for (let t = 0; t < 1 / FIXED_DT_S; t++) room.step(FIXED_DT_S); // zanim dojdzie pierwszy input
    expect(state.position.equals(parkedAt)).toBe(true);
    pilot.fly(1, idle);
    expect(state.position.equals(parkedAt)).toBe(true);
  });

  it('w rozbiegu: hamuje na pasie, a stary gaz po powrocie go nie rusza', () => {
    const pilot = pilotIn();
    const { room, state } = pilot;
    pilot.park(-580);
    pilot.fly(8, () => pilot.takeOff());
    expect(state.velocity.length()).toBeGreaterThan(15);
    room.detachMember(pilot.id, 0);
    for (let t = 0; t < 15 / FIXED_DT_S; t++) room.step(FIXED_DT_S);
    expect(stopped(state)).toBe(true);
    room.reconnectByToken(pilot.token, silentMember);
    for (let t = 0; t < 1 / FIXED_DT_S; t++) room.step(FIXED_DT_S);
    expect(stopped(state)).toBe(true);
  });

  it.each(PLANE_TYPES)('%s w podejściu: leci dalej poziomo z wysuniętym podwoziem', (type) => {
    // wysoko, w połowie zniżania i tuż przed progiem pasa
    for (const heightM of [300, 100, 30]) {
      const pilot = pilotIn(type);
      const { room, state } = pilot;
      pilot.placeOnApproach();
      expect(pilot.fly(150, () => pilot.land(), () => state.gearFrac === 1 && state.position.y < heightM)).toBe(true);
      room.detachMember(pilot.id, 0);
      const startM = state.position.y;
      let lowestM = startM;
      for (let t = 0; t < 12 / FIXED_DT_S; t++) {
        room.step(FIXED_DT_S);
        lowestM = Math.min(lowestM, state.position.y);
      }
      expect(state.life, `z ${String(heightM)} m`).toBe('alive');
      expect(state.gearDown).toBe(true);
      expect(startM - lowestM, `strata wysokości z ${String(heightM)} m`).toBeLessThan(20);
    }
  });

  it('numeracja inputów po powrocie zaczyna się od zera (odświeżona strona liczy od nowa)', () => {
    const pilot = pilotIn();
    pilot.fly(2, idle);
    expect(pilot.room.lastProcessedSeq(pilot.id)).toBe(120);
    pilot.room.detachMember(pilot.id, 0);
    pilot.room.reconnectByToken(pilot.token, silentMember);
    expect(pilot.room.lastProcessedSeq(pilot.id)).toBe(0);
  });

  it('zniszczony silnik po obsłudze znów ciągnie', () => {
    const pilot = pilotIn();
    pilot.park(-580);
    const damage = pilot.entity.damage.fire as DamageState;
    const engine = planeConfigOf('spitfire').zones.findIndex((z) => z.role === 'engine');
    damage.zoneHp[engine] = 0;
    pilot.fly(SERVICE_TIME_S + 0.1, idle);
    expect(pilot.fly(40, () => pilot.takeOff(), () => pilot.state.position.y > 40)).toBe(true);
  });
});
