import { describe, expect, it } from 'vitest';
import { SERVICE_TIME_S, SPITFIRE_MK2, createPlaneState, type PlaneState } from '@air-combat/shared';
import { landingRows, ServiceCountdown } from './landing-hud';

const flying = (over: Partial<PlaneState> = {}): PlaneState => Object.assign(createPlaneState(), over);
const values = (state: PlaneState, wantDown: boolean, serviceLeftS: number | null = null, nAvail = 0): string[] =>
  landingRows(state, SPITFIRE_MK2, wantDown, serviceLeftS, nAvail).map((r) => r.value);

describe('landingRows', () => {
  it('w locie ze schowanym podwoziem nie pokazuje nic, także przy dużym zapasie nośności', () => {
    expect(values(flying({ throttle: 1 }), false, null, 9)).toEqual([]);
  });

  it('opisuje ruch podwozia', () => {
    expect(values(flying({ gearDown: true, gearFrac: 0.4 }), true)).toEqual(['wysuwa się']);
    expect(values(flying({ gearDown: true, gearFrac: 1 }), true)).toEqual(['WYSUNIĘTE']);
    expect(values(flying({ gearFrac: 0.4 }), false)).toEqual(['chowa się']);
  });

  it('mówi, czemu podwozie nie wychodzi', () => {
    expect(values(flying(), true)).toEqual(['za szybko — zwolnij poniżej 320 km/h']);
  });

  it('G wciśnięte na ziemi: schowa się po starcie', () => {
    expect(values(flying({ gearDown: true, gearFrac: 1, onGround: true }), false)).toEqual(['schowa się po starcie']);
  });

  it('w rozbiegu podpowiada, jak się oderwać, dopiero gdy samolot mógłby lecieć', () => {
    const rolling = flying({ gearDown: true, gearFrac: 1, onGround: true, throttle: 1 });
    expect(values(rolling, true, null, 1)).toEqual(['WYSUNIĘTE']);
    expect(values(rolling, true, null, 1.3)).toEqual(['WYSUNIĘTE', 'celownik wyżej albo S']);
    expect(values({ ...rolling, throttle: 0 }, true, null, 1.3)).toEqual(['WYSUNIĘTE']);
  });
});

describe('ServiceCountdown', () => {
  it('odlicza od 30 s i nie pokazuje zera przed końcem', () => {
    const c = new ServiceCountdown();
    expect(c.update(0.01, true, false, true)).toBe(SERVICE_TIME_S);
    expect(c.update(10, true, false, true)).toBe(20);
    expect(c.update(25, true, false, true)).toBe(1);
    expect(c.update(0.1, false, false, true)).toBeNull();
  });

  it('pożar na postoju zatrzymuje licznik, a ruszenie go zeruje', () => {
    const c = new ServiceCountdown();
    c.update(10, true, false, true);
    expect(c.update(5, false, true, true)).toBeNull();
    expect(c.update(0.01, true, false, true)).toBe(20);
    c.update(0.1, false, true, false);
    expect(c.update(0.01, true, false, true)).toBe(SERVICE_TIME_S);
  });
});
