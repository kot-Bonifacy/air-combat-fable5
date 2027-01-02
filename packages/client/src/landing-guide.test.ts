import { afterEach, describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import {
  A6M2_ZERO,
  airfieldToWorld,
  airDensityKgM3,
  BF109_E,
  createPilotDemands,
  createSimPlane,
  createGameMap,
  dynamicPressurePa,
  FIXED_DT_S,
  getForward,
  Instructor,
  MS_TO_KMH,
  nAvailG,
  SPITFIRE_MK2,
  stepPilotedPlane,
  surfaceHeightM,
  type PilotCommand,
  type PlaneConfig,
  type PlaneState,
} from '@air-combat/shared';
import {
  createPilotCommand,
  landingCommand,
  placeOnApproach,
  placeOnRunway,
  takeoffCommand,
} from '../../shared/src/testing/landing-probe';
import { setLang, type MessageKey } from './i18n';
import { airfieldCaption, landingCrashReason, landingHint, landingReasons, type PlaneCondition } from './landing-guide';

const map = createGameMap();
const PLANES: [string, PlaneConfig][] = [
  ['Spitfire', SPITFIRE_MK2],
  ['Bf 109', BF109_E],
  ['Zero', A6M2_ZERO],
];
const FIT: PlaneCondition = { fuelFrac: 1, ammoFrac: 1, secondaryAmmoFrac: 1, healthFrac: 1, zoneLevels: [0, 0, 0, 0, 0, 0] };
const EMPTY: PlaneCondition = { ...FIT, ammoFrac: 0 };
const DEG = Math.PI / 180;

afterEach(() => setLang('pl'));

interface Moment {
  wantDown?: boolean;
  condition?: PlaneCondition;
  servicing?: boolean;
  onFire?: boolean;
  standingS?: number;
}

function hint(state: PlaneState, plane: PlaneConfig, m: Moment = {}): MessageKey | null {
  const { x, y, z } = state.position;
  return landingHint({
    map,
    state,
    plane,
    condition: m.condition ?? FIT,
    surfaceM: surfaceHeightM(map, x, z),
    wantDown: m.wantDown ?? true,
    servicing: m.servicing ?? false,
    onFire: m.onFire ?? false,
    standingS: m.standingS ?? 0,
    nAvailG: nAvailG(dynamicPressurePa(airDensityKgM3(y), state.velocity.length()), plane),
  });
}

/** Samolot w podejściu wzdłuż pasa; `turnDeg` obraca tor, `offNoseDeg` sam nos względem toru. */
function approaching({
  along = -1200,
  across = 0,
  aglM = 40,
  kmh = 170,
  sinkMs = 2,
  noseDeg = 3,
  bankDeg = 0,
  turnDeg = 0,
  offNoseDeg = 0,
  gearFrac = 1,
} = {}): PlaneState {
  const { state } = createSimPlane();
  placeOnApproach(state, map);
  const { x, z } = airfieldToWorld(map, along, across);
  state.position.set(x, surfaceHeightM(map, x, z) + aglM, z);
  const up = new Vector3(0, 1, 0);
  state.orientation.premultiply(new Quaternion().setFromAxisAngle(up, turnDeg * DEG));
  getForward(state.orientation, state.velocity).multiplyScalar(kmh / MS_TO_KMH);
  state.velocity.y = -sinkMs;
  state.iasMs = kmh / MS_TO_KMH;
  state.orientation
    .premultiply(new Quaternion().setFromAxisAngle(up, offNoseDeg * DEG))
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(-1, 0, 0), noseDeg * DEG))
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), bankDeg * DEG));
  state.throttle = 0.2;
  state.gearDown = gearFrac > 0;
  state.gearFrac = gearFrac;
  return state;
}

describe('po co lądować', () => {
  it('sprawny samolot nie ma powodu, drobne ubytki też nim nie są', () => {
    expect(landingReasons(FIT)).toEqual([]);
    expect(landingReasons({ fuelFrac: 0.4, ammoFrac: 0.5, secondaryAmmoFrac: 0.2, healthFrac: 0.7, zoneLevels: [1, 0, 1] })).toEqual([]);
  });

  it('brak amunicji, paliwa i ciężkie uszkodzenia', () => {
    expect(landingReasons({ ...FIT, ammoFrac: 0.1 })).toEqual(['airfield.ammo']);
    expect(landingReasons({ ...FIT, secondaryAmmoFrac: 0 })).toEqual(['airfield.ammo']);
    expect(landingReasons({ ...FIT, fuelFrac: 0.1 })).toEqual(['airfield.fuel']);
    expect(landingReasons({ ...FIT, healthFrac: 0.3 })).toEqual(['airfield.repair']);
    expect(landingReasons({ ...FIT, zoneLevels: [0, 2] })).toEqual(['airfield.repair']);
  });

  it('podpis znacznika wymienia powody w wybranym języku', () => {
    expect(airfieldCaption([])).toBe('lotnisko');
    expect(airfieldCaption(['airfield.ammo', 'airfield.repair'])).toBe('lotnisko: amunicja, naprawa');
    setLang('en');
    expect(airfieldCaption(['airfield.fuel'])).toBe('airfield: fuel');
  });
});

describe('podpowiedzi w podejściu', () => {
  it('sprawny samolot ze schowanym podwoziem nie dostaje żadnej, gdziekolwiek i jakkolwiek leci', () => {
    for (const along of [-3000, -1200, -300, 0, 500, 900])
      for (const kmh of [130, 250, 500])
        for (const sinkMs of [-10, 0, 3, 30])
          for (const aglM of [3, 40, 150]) {
            const state = approaching({ along, kmh, sinkMs, aglM, gearFrac: 0 });
            expect(hint(state, SPITFIRE_MK2, { wantDown: false })).toBeNull();
          }
  });

  it('bez amunicji i ze schowanym podwoziem: „wysuń podwozie”, ale nie w szybkim przelocie ani po starcie', () => {
    const m = { wantDown: false, condition: EMPTY };
    expect(hint(approaching({ gearFrac: 0, kmh: 280 }), SPITFIRE_MK2, m)).toBe('landing.hint.gear');
    expect(hint(approaching({ gearFrac: 0, kmh: 450 }), SPITFIRE_MK2, m)).toBeNull();
    expect(hint(approaching({ gearFrac: 0, sinkMs: -5 }), SPITFIRE_MK2, m)).toBeNull();
    expect(hint(approaching({ gearFrac: 0, along: -4000 }), SPITFIRE_MK2, m)).toBeNull();
    expect(hint(approaching({ gearFrac: 0, turnDeg: 180 }), SPITFIRE_MK2, m)).toBeNull();
  });

  it('nazywa każdy błąd, który kończy się rozbiciem albo wyjazdem poza pas', () => {
    const over = { along: 0, aglM: 6, kmh: 140, sinkMs: 1 };
    const cases: [Parameters<typeof approaching>[0], MessageKey][] = [
      [{ sinkMs: 9 }, 'landing.hint.sink'],
      [{ along: -550, kmh: 300 }, 'landing.hint.tooFast'],
      [{ along: 550, kmh: 150 }, 'landing.hint.tooFar'],
      [{ along: 0, across: 400, turnDeg: -90 }, 'landing.hint.align'],
      [{ ...over, noseDeg: 23 }, 'landing.hint.noseHigh'],
      [{ ...over, noseDeg: -8 }, 'landing.hint.noseLow'],
      [{ ...over, bankDeg: 25 }, 'landing.hint.bank'],
      [{ ...over, offNoseDeg: 20 }, 'landing.hint.drift'],
      [{ ...over, gearFrac: 0.5 }, 'landing.hint.gearNotDown'],
    ];
    for (const [flight, expected] of cases) expect(hint(approaching(flight), SPITFIRE_MK2)).toBe(expected);
    expect(hint(approaching(over), SPITFIRE_MK2)).toBeNull();
  });

  it('podejście z drugiej strony pasa liczy się tak samo', () => {
    expect(hint(approaching({ along: 1200, turnDeg: 180 }), SPITFIRE_MK2)).toBeNull();
    expect(hint(approaching({ along: 550, turnDeg: 180, kmh: 300 }), SPITFIRE_MK2)).toBe('landing.hint.tooFast');
  });
});

/** Cały przelot prostym pilotem; zwraca podpowiedzi, które się pojawiły. */
function hintsDuring(plane: PlaneConfig, place: (s: PlaneState) => void, fly: (s: PlaneState, out: PilotCommand) => void, seconds: number) {
  const sim = createSimPlane();
  place(sim.state);
  const instructor = new Instructor();
  const demands = createPilotDemands();
  const command = createPilotCommand();
  const seen = new Set<MessageKey>();
  for (let t = 0; t < seconds; t += FIXED_DT_S) {
    fly(sim.state, command);
    stepPilotedPlane(sim, instructor, plane, demands, command, map, FIXED_DT_S, 'test');
    const h = hint(sim.state, plane, { wantDown: command.gear });
    if (h) seen.add(h);
  }
  expect(sim.state.life).toBe('alive');
  return [...seen];
}

describe.each(PLANES)('dobry pilot: %s', (_, plane) => {
  it('ląduje bez ani jednej uwagi', () => {
    expect(hintsDuring(plane, (s) => placeOnApproach(s, map), (s, out) => landingCommand(s, plane, map, out), 110)).toEqual([]);
  });

  it('startuje bez ani jednej uwagi poza „nos w górę”', () => {
    const place = (s: PlaneState): void => placeOnRunway(s, plane, map, -map.airfield.runwayHalfLengthM + 20);
    const seen = hintsDuring(plane, place, (s, out) => takeoffCommand(s, map, out), 40);
    expect(seen.filter((h) => h !== 'landing.hint.pullUp')).toEqual([]);
  });
});

describe('podpowiedzi na ziemi', () => {
  const parked = (alongM = 0, over: Partial<PlaneState> = {}): PlaneState => {
    const { state } = createSimPlane();
    placeOnRunway(state, SPITFIRE_MK2, map, alongM);
    return Object.assign(state, { throttle: 0 }, over);
  };
  const on = (state: PlaneState, m: Moment): MessageKey | null => hint(state, SPITFIRE_MK2, m);

  it('z brakami prowadzi do postoju w obszarze obsługi', () => {
    expect(on(parked(800), { condition: EMPTY })).toBe('landing.hint.taxi');
    expect(on(parked(0, { throttle: 0.2 }), { condition: EMPTY })).toBe('landing.hint.stop');
    expect(on(parked(), { condition: EMPTY, servicing: true, standingS: 5 })).toBeNull();
    expect(on(parked(), { condition: EMPTY, onFire: true, standingS: 5 })).toBe('landing.hint.fire');
  });

  it('po obsłudze „gotowy do startu”, ale nie wcześniej, niż serwer zdąży się odezwać', () => {
    expect(on(parked(), { standingS: 0.1 })).toBeNull();
    expect(on(parked(), { standingS: 5, servicing: true })).toBeNull();
    expect(on(parked(), { standingS: 1 })).toBe('landing.hint.ready');
  });

  it('w rozbiegu podpowiada, jak się oderwać, dopiero gdy samolot mógłby lecieć', () => {
    const rolling = (kmh: number, throttle = 1): PlaneState => {
      const s = parked(0, { throttle });
      getForward(s.orientation, s.velocity).setY(0).setLength(kmh / MS_TO_KMH);
      return s;
    };
    expect(on(rolling(80), { condition: EMPTY })).toBeNull();
    expect(on(rolling(160), { condition: EMPTY })).toBe('landing.hint.pullUp');
    expect(on(rolling(160, 0), {})).toBeNull();
  });
});

describe('przyczyna nieudanego lądowania', () => {
  const crash = (flight: Parameters<typeof approaching>[0], wasOnGround = false): string | null =>
    landingCrashReason(approaching({ along: 0, aglM: 1, kmh: 140, ...flight }), SPITFIRE_MK2, map, wasOnGround);

  it('nazywa złamany warunek', () => {
    expect(crash({ gearFrac: 0 })).toBe('PODWOZIE SCHOWANE');
    expect(crash({ gearFrac: 0.6 })).toBe('PODWOZIE NIE WYSZŁO DO KOŃCA');
    const retracting = Object.assign(approaching({ along: 0, aglM: 1, kmh: 140, gearFrac: 0.6 }), { gearDown: false });
    expect(landingCrashReason(retracting, SPITFIRE_MK2, map, false)).toBe('PODWOZIE SCHOWANE');
    expect(crash({ sinkMs: 6.24 })).toBe('ZA DUŻE OPADANIE: 6,2 m/s, LIMIT 4,0');
    expect(crash({ noseDeg: 24 })).toBe('NOS ZA WYSOKO');
    expect(crash({ noseDeg: -9 })).toBe('NOS ZA NISKO');
    expect(crash({ bankDeg: 30 })).toBe('ZA DUŻY PRZECHYŁ');
    expect(crash({ offNoseDeg: 25 })).toBe('LĄDOWANIE BOKIEM');
    expect(crash({ along: -2000 })).toBe('POZA LOTNISKIEM');
    expect(crash({ along: 1300 }, true)).toBe('WYJAZD POZA LOTNISKO');
  });

  it('zwykłe rozbicie nie udaje lądowania', () => {
    expect(crash({ gearFrac: 0, along: -2000 })).toBeNull();
    expect(crash({ gearFrac: 0, kmh: 480 })).toBeNull();
    expect(crash({ gearFrac: 0, sinkMs: 30 })).toBeNull();
    expect(crash({})).toBeNull();
  });

  it('po angielsku ma kropkę dziesiętną', () => {
    setLang('en');
    expect(crash({ sinkMs: 6.24 })).toBe('SINKING TOO FAST: 6.2 m/s, LIMIT 4.0');
  });
});
