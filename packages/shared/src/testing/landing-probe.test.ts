import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FIXED_DT_S } from '../constants';
import { Instructor, createPilotDemands } from '../instructor/instructor';
import { getForward } from '../math/frame';
import { wheelContactHeightM } from '../physics/gear';
import { createSimPlane } from '../physics/pilot-step';
import { A6M2_ZERO, BF109_E, SPITFIRE_MK2, type PlaneConfig } from '../planes/loader';
import { airfieldToWorld, worldToAirfield } from '../world/airfield';
import { createGameMap } from '../world/game-map';
import { stepPilotedPlane, type PilotCommand } from '../world/piloted-plane';
import { landingFault } from '../world/touchdown';
import {
  createPilotCommand,
  landingProbe,
  placeOnApproach,
  placeOnRunway,
  takeoffProbe,
} from './landing-probe';

// Kryteria etapu N1 (docs/lotnisko.md, §5) dla trzech samolotów.

const map = createGameMap();
const { runwayHalfLengthM: RUNWAY_HALF_LENGTH_M, runwayHalfWidthM: RUNWAY_HALF_WIDTH_M } = map.airfield;
const PLANES: [string, PlaneConfig][] = [
  ['Spitfire', SPITFIRE_MK2],
  ['Bf 109', BF109_E],
  ['Zero', A6M2_ZERO],
];

function pilot(plane: PlaneConfig) {
  const sim = createSimPlane();
  const instructor = new Instructor();
  const demands = createPilotDemands();
  const command = createPilotCommand();
  command.gear = true;
  const [from, to] = [airfieldToWorld(map, 0, 0), airfieldToWorld(map, 1, 0)];
  [command.aimX, command.aimZ] = [to.x - from.x, to.z - from.z]; // celownik wzdłuż pasa
  const step = (over: Partial<PilotCommand> = {}) =>
    stepPilotedPlane(sim, instructor, plane, demands, Object.assign(command, over), map, FIXED_DT_S, 'test');
  return { sim, state: sim.state, step };
}

/** Koła `wheelsM` nad pasem (ujemne = kontakt w pierwszym ticku), 200 km/h; reszta jak przy dobrym przyziemieniu. */
function overRunway(
  plane: PlaneConfig,
  { alongM = 0, acrossM = 0, sinkMs = 1, bankDeg = 0, noseDeg = 5, driftDeg = 0, wheelsM = -0.05 } = {},
) {
  const p = pilot(plane);
  placeOnApproach(p.state, map); // kurs wzdłuż pasa
  const dir = getForward(p.state.orientation, new Vector3());
  const rad = Math.PI / 180;
  p.state.orientation
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(-1, 0, 0), noseDeg * rad))
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), bankDeg * rad));
  const { x, z } = airfieldToWorld(map, alongM, acrossM);
  p.state.position.set(x, map.heightAt(x, z) + wheelContactHeightM(plane, noseDeg * rad) + wheelsM, z);
  p.state.velocity.copy(dir).applyAxisAngle(new Vector3(0, 1, 0), driftDeg * rad).multiplyScalar(55);
  p.state.velocity.y = -sinkMs;
  p.state.iasMs = 55;
  p.state.gearDown = true;
  p.state.gearFrac = 1;
  return p;
}

describe.each(PLANES)('lądowanie i start: %s', (_name, plane) => {
  it('prosty pilot z 350 km/h i 500 m zatrzymuje się na pasie', () => {
    const r = landingProbe(plane, map);
    expect(r.crash).toBeNull();
    expect(r.touchdownKmh).toBeLessThanOrEqual(220);
    expect(r.touchdownSinkMs).toBeLessThanOrEqual(2.5);
    expect(Math.abs(r.touchdownAlongM)).toBeLessThan(RUNWAY_HALF_LENGTH_M);
    expect(Math.abs(r.stopAlongM)).toBeLessThan(RUNWAY_HALF_LENGTH_M);
    expect(Math.abs(r.stopAcrossM)).toBeLessThan(RUNWAY_HALF_WIDTH_M);
  });

  it('start z miejsca najwyżej 500 m, bez powrotu kół na ziemię', () => {
    const r = takeoffProbe(plane, map);
    expect(r.runM).toBeLessThanOrEqual(500);
    expect(r.touchedAgain).toBe(false);
    expect(r.heightAfter10sM).toBeGreaterThan(15);
  });

  it('start samą klawiaturą: S trzymane w rozbiegu i jeszcze sekundę po oderwaniu', () => {
    let airborneS = 0;
    const nose = new Vector3();
    const r = takeoffProbe(plane, map, (state, out) => {
      if (!state.onGround) airborneS += FIXED_DT_S;
      out.throttle = 1;
      out.gear = true;
      out.pitchUp = state.iasMs > 20 && airborneS < 1 ? 1 : 0;
      getForward(state.orientation, nose); // bez myszy klient wysyła kierunek nosa
      [out.aimX, out.aimY, out.aimZ] = [nose.x, nose.y, nose.z];
      return out;
    });
    expect(r.runM).toBeLessThanOrEqual(500);
    expect(r.touchedAgain).toBe(false);
    expect(r.heightAfter10sM).toBeGreaterThan(15);
  });

  it('dobre przyziemienie zostawia samolot na kołach', () => {
    const p = overRunway(plane);
    expect(p.step()).toBe('touchdown');
    expect(p.state.onGround).toBe(true);
    expect(p.state.life).toBe('alive');
    expect(p.state.velocity.y).toBe(0);
    for (const dirty of [{ bankDeg: 12 }, { driftDeg: 12 }, { sinkMs: 3.5 }, { noseDeg: 18 }]) {
      expect(overRunway(plane, dirty).step(), JSON.stringify(dirty)).toBe('touchdown');
    }
  });

  it.each([
    ['opadanie 5 m/s', { sinkMs: 5 }, 'sink'],
    ['przechył 25°', { bankDeg: 25 }, 'bank'],
    ['nos −8°', { noseDeg: -8 }, 'pitch'],
    ['nos 24°', { noseDeg: 24 }, 'pitch'],
    ['lot bokiem 20°', { driftDeg: 20 }, 'drift'],
  ] as const)('rozbicie: %s', (_label, over, fault) => {
    const p = overRunway(plane, over);
    expect(landingFault(p.state, plane, map)).toBe(fault);
    expect(p.step()).toBe('crashed');
    expect(p.state.onGround).toBe(false);
  });

  it('rozbicie poza obszarem lądowania, już na dotychczasowym marginesie kadłuba', () => {
    const p = overRunway(plane, { alongM: -950 });
    p.state.position.y = map.heightAt(p.state.position.x, p.state.position.z) + 1.9;
    expect(landingFault(p.state, plane, map)).toBe('area');
    expect(p.step()).toBe('crashed');
  });

  it.each([
    ['schowane', 0],
    ['w połowie ruchu', 0.5],
  ])('rozbicie z podwoziem: %s', (_label, frac) => {
    const p = overRunway(plane);
    p.state.gearFrac = frac;
    p.state.position.y = map.heightAt(p.state.position.x, p.state.position.z) + 1.9;
    expect(landingFault(p.state, plane, map)).toBe('gear');
    expect(p.step()).toBe('crashed');
  });

  it('wznoszący się samolot z podwoziem nie rozbija się o margines, choć nos ma wysoko', () => {
    const p = overRunway(plane, { sinkMs: -1.5, noseDeg: 24, wheelsM: 0.3 });
    expect(p.step()).toBe('none');
    expect(p.state.life).toBe('alive');
  });

  it('wyrównanie z gazem na zerze nie odrywa samolotu po przyziemieniu', () => {
    const p = overRunway(plane);
    p.step();
    for (let i = 0; i < 10 * 60; i++) {
      p.step({ throttle: 0, pitchUp: 1 });
      expect(p.state.onGround).toBe(true);
    }
    expect(p.state.velocity.length()).toBeLessThan(55 * 0.5);
  });

  it('60 s postoju: ani NaN, ani pełzania; pozycja i orientacja te same co do bitu', () => {
    const p = overRunway(plane);
    for (let i = 0; i < 30 * 60; i++) p.step({ throttle: 0 }); // dobieg i opadnięcie ogona
    expect(p.state.velocity.lengthSq()).toBe(0);
    const position = p.state.position.toArray();
    const orientation = p.state.orientation.toArray();
    const cooling = p.state.engineHeatFrac;
    for (let i = 0; i < 60 * 60; i++) p.step({ rollRight: i % 120 < 60 ? 1 : 0 }); // stery w miejscu nic nie robią
    expect(p.state.position.toArray()).toEqual(position);
    expect(p.state.orientation.toArray()).toEqual(orientation);
    expect(p.state.velocity.lengthSq()).toBe(0);
    expect(p.state.onGround).toBe(true);
    expect(p.state.stalled).toBe(false);
    expect(p.state.engineHeatFrac).toBeLessThanOrEqual(cooling);
  });

  it('na postoju opiera się na ogonie, w rozbiegu unosi ogon, a koła cały czas dotykają ziemi', () => {
    const p = pilot(plane);
    placeOnRunway(p.state, plane, map, -580);
    const noseDeg = () => (Math.asin(getForward(p.state.orientation).y) * 180) / Math.PI;
    expect(noseDeg()).toBeCloseTo(plane.gear.standPitchDeg, 6);
    for (let i = 0; i < 20 * 60 && p.state.iasMs < 30; i++) {
      p.step({ throttle: 1 });
      const { x, y, z } = p.state.position;
      const contact = wheelContactHeightM(plane, (noseDeg() * Math.PI) / 180);
      expect(y - map.heightAt(x, z)).toBeCloseTo(contact, 6);
    }
    expect(p.state.iasMs).toBeGreaterThan(29);
    expect(noseDeg()).toBeLessThan(3);
  });

  it('skręca klawiaturą i myszą, przy dużej prędkości słabo', () => {
    const turnDegS = (speedMs: number, over: Partial<PilotCommand>) => {
      const p = pilot(plane);
      placeOnRunway(p.state, plane, map, 0);
      const nose = getForward(p.state.orientation, new Vector3()).setY(0).normalize();
      p.state.velocity.copy(nose).multiplyScalar(speedMs);
      p.step({ throttle: 0.3, ...over });
      const after = getForward(p.state.orientation, new Vector3()).setY(0).normalize();
      // kurs rośnie w lewo, więc skręt w prawo ma tu znak dodatni
      return ((nose.x * after.z - nose.z * after.x) / FIXED_DT_S) * (180 / Math.PI);
    };
    const right = airfieldToWorld(map, 0, -100);
    const centre = airfieldToWorld(map, 0, 0);
    const aimRight = { aimX: (right.x - centre.x) / 100, aimY: 0, aimZ: (right.z - centre.z) / 100 };
    expect(turnDegS(6, { rollRight: 1 })).toBeGreaterThan(15);
    expect(turnDegS(6, { yawRight: -1 })).toBeLessThan(-15);
    expect(turnDegS(6, aimRight)).toBeGreaterThan(15);
    expect(turnDegS(50, { rollRight: 1 })).toBeGreaterThan(0.5);
    expect(turnDegS(50, { rollRight: 1 })).toBeLessThan(5);
  });

  it('wyjazd poza obszar lądowania to rozbicie', () => {
    const p = pilot(plane);
    placeOnRunway(p.state, plane, map, 0);
    let event = 'none';
    for (let i = 0; i < 60 * 60 && event !== 'crashed'; i++) event = p.step({ throttle: 0.5, yawRight: i < 240 ? 1 : 0, aimY: 0 });
    expect(event).toBe('crashed');
    const { along, across } = worldToAirfield(map, p.state.position.x, p.state.position.z);
    expect(along < -900 || along > 1200 || Math.abs(across) > 60).toBe(true);
  });
});
