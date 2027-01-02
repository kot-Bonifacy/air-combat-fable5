import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InputFrame } from '@air-combat/shared';
import type { Match } from '../game/match';
import { PilotInput, type InputSink } from './pilot-input';
import { BASE_FOV, ViewControl } from './view-control';

const LEFT = 1;
const RIGHT = 2;
const STEP_S = 1 / 60;

afterEach(() => vi.unstubAllGlobals());

/** Przeglądarka z atrap i gracz w locie; przejęcie myszy przychodzi dopiero po `grant`, jak w prawdziwej. */
function setUp() {
  const page = new EventTarget();
  const doc = Object.assign(new EventTarget(), { pointerLockElement: null as unknown, activeElement: null, exitPointerLock: () => lock(null) });
  const canvas = Object.assign(new EventTarget(), { style: { cursor: '' }, clientHeight: 720, requestPointerLock: () => void (asked = true) });
  let asked = false;
  const lock = (owner: unknown): void => {
    doc.pointerLockElement = owner;
    doc.dispatchEvent(new Event('pointerlockchange'));
  };
  page.addEventListener('keydown', (e) => {
    if (panel.open) e.preventDefault();
  });
  vi.stubGlobal('window', page);
  vi.stubGlobal('document', doc);

  const own = {
    flapIndex: 0,
    gearDown: false,
    nextFlaps: () => void own.flapIndex++,
    predictor: { ready: true, sim: { state: { orientation: new Quaternion() } }, predict: () => {} },
  };
  const match = {
    own,
    death: { state: 'none' },
    cameraMode: 'pościgowa',
    followed: null,
    spectator: { next: vi.fn() },
    get spectating() {
      return match.death.state === 'spectating';
    },
  };
  const play = { match: match as unknown as Match | null, screenOpen: false };
  const camera = new PerspectiveCamera(BASE_FOV);
  const view = new ViewControl(camera, canvas as unknown as HTMLElement, play, () => 0);
  const input = new PilotInput(view, camera, play);
  view.leaveMenu();
  view.refresh();

  const sent: InputFrame[] = [];
  const sink: InputSink = { sendInput: (frame) => void sent.push({ ...frame }), latestSnapshot: { serverTick: 9 } };
  const fire = (target: EventTarget, type: string, props: object): Event => {
    const event = Object.assign(new Event(type, { cancelable: true }), props);
    target.dispatchEvent(event);
    return event;
  };
  /** Panel nad grą, który zużywa klawisze; słucha wcześniej niż sterowanie, jak `menu/panel.ts`. */
  const panel = { open: false };
  return {
    view,
    input,
    play,
    match,
    camera,
    canvas,
    doc,
    panel,
    sink,
    sent,
    key: (type: 'keydown' | 'keyup', code: string, props = {}) => fire(page, type, { code, repeat: false, ...props }),
    /** Zdarzenie myszy nad obrazem gry; `buttons` = wszystkie wciśnięte po nim. */
    mouse: (type: string, buttons: number, button = -1) => {
      fire(canvas, type, { buttons, button });
      fire(page, type, { buttons, button });
    },
    /** Przeglądarka spełnia prośbę o mysz. */
    grant: () => {
      if (asked) lock(canvas);
      asked = false;
    },
    blur: () => fire(page, 'blur', {}),
    /** Jeden krok sterowania; oddaje wysłany input. */
    step: () => {
      input.advance(play.match!.own, sink, STEP_S * 1.001);
      return sent[sent.length - 1]!;
    },
  };
}

/** Gracz, który kliknął i ma już celownik. */
function aiming() {
  const game = setUp();
  game.mouse('pointerdown', LEFT, 0);
  game.grant();
  game.mouse('pointerup', 0, 0);
  return game;
}

describe('spust i luneta', () => {
  it('klik, który przejmuje mysz, nie strzela, choć przejęcie przychodzi jeszcze przed puszczeniem przycisku', () => {
    const game = setUp();
    game.mouse('pointerdown', LEFT, 0);
    expect(game.step().fire).toBe(false);
    game.grant();
    game.mouse('pointermove', LEFT);
    expect(game.step().fire).toBe(false);
    game.mouse('pointerup', 0, 0);
    game.mouse('pointerdown', LEFT, 0);
    expect(game.step().fire).toBe(true);
  });

  it('przy trzymanej lunecie strzela także bez osobnego `pointerdown`', () => {
    const game = aiming();
    game.mouse('pointerdown', RIGHT, 2);
    expect(game.step().fire).toBe(false);
    game.mouse('mousemove', LEFT | RIGHT);
    expect(game.step().fire).toBe(true);
    game.mouse('mousemove', RIGHT);
    expect(game.step().fire).toBe(false);
  });

  it('Spacja strzela bez myszy, ale nie pod ekranem ani po wciśnięciu, które zużył panel', () => {
    const game = setUp();
    game.panel.open = true;
    game.key('keydown', 'Space');
    expect(game.step().fire).toBe(false);
    game.panel.open = false;
    game.key('keydown', 'Space');
    expect(game.step().fire).toBe(true);
    game.play.screenOpen = true;
    expect(game.step().fire).toBe(false);
  });

  it('okno bez fokusu puszcza wszystko', () => {
    const game = aiming();
    game.key('keydown', 'Space');
    game.mouse('pointerdown', LEFT | RIGHT, 0);
    game.blur();
    expect(game.step().fire).toBe(false);
    expect(game.view.buttons.zoom).toBe(false);
  });

  it('luneta zwęża widok i zwalnia celownik, a po śmierci i w kamerze orbitalnej nie działa', () => {
    const game = aiming();
    const zoomFor = (s: number): number => {
      for (let t = 0; t < s; t += STEP_S) game.view.updateZoom(STEP_S);
      return game.camera.fov;
    };
    game.mouse('pointerdown', RIGHT, 2);
    expect(zoomFor(1)).toBe(BASE_FOV / 2);
    expect(game.view.mouseAim.aimSensitivityScale).toBe(0.5);
    game.match.cameraMode = 'orbitalna';
    expect(zoomFor(1)).toBe(BASE_FOV);
    game.match.cameraMode = 'pościgowa';
    game.match.death.state = 'wreck';
    expect(zoomFor(1)).toBe(BASE_FOV);
  });
});

describe('kursor i celownik', () => {
  it('w locie kursor jest ukryty, a pod pauzą i po śmierci wraca i mysz jest wolna', () => {
    const game = aiming();
    expect(game.canvas.style.cursor).toBe('none');
    game.play.screenOpen = true;
    game.view.refresh();
    expect([game.canvas.style.cursor, game.doc.pointerLockElement, game.view.mouseAim.enabled]).toEqual(['', null, false]);
    game.play.screenOpen = false;
    game.view.takeMouse();
    game.grant();
    expect(game.view.mouseAim.steering).toBe(true);
    game.match.death.state = 'wreck';
    game.view.refresh();
    expect(game.doc.pointerLockElement).toBeNull();
  });

  it('lewy Alt: mysz rozgląda się i nie prowadzi samolotu, a puszczenie wraca do celowania', () => {
    const game = aiming();
    expect(game.key('keydown', 'AltLeft').defaultPrevented).toBe(true);
    expect([game.match.cameraMode, game.view.mouseAim.steering]).toEqual(['orbitalna', false]);
    expect(game.doc.pointerLockElement).toBe(game.canvas); // kursor nie wyjeżdża na karty przeglądarki
    game.key('keyup', 'AltLeft');
    expect([game.match.cameraMode, game.view.mouseAim.steering]).toEqual(['pościgowa', true]);
  });

  it('Alt puszczony pod pauzą albo poza oknem nie zostawia kamery orbitalnej', () => {
    const game = aiming();
    game.key('keydown', 'AltLeft');
    game.play.screenOpen = true;
    game.view.refresh();
    game.key('keyup', 'AltLeft');
    expect(game.match.cameraMode).toBe('pościgowa');
    expect(game.doc.pointerLockElement).toBeNull();
    game.play.screenOpen = false;
    game.key('keydown', 'AltLeft');
    game.blur();
    expect(game.match.cameraMode).toBe('pościgowa');
    game.key('keydown', 'AltLeft', { repeat: true }); // klawisz trzymany od przed utraty fokusu
    expect(game.match.cameraMode).toBe('pościgowa');
  });

  it('klik obserwatora zmienia oglądany samolot', () => {
    const game = setUp();
    game.mouse('pointerdown', LEFT, 0);
    expect(game.match.spectator.next).not.toHaveBeenCalled();
    game.match.death.state = 'spectating';
    game.mouse('pointerdown', LEFT, 0);
    expect(game.match.spectator.next).toHaveBeenCalledOnce();
  });
});

describe('input', () => {
  it('60 kroków na sekundę niezależnie od liczby klatek, a po przerwie nie nadrabia całej', () => {
    const game = setUp();
    const { own } = game.play.match!;
    for (let i = 0; i < 144; i++) game.input.advance(own, game.sink, 1 / 144);
    expect(game.sent.length).toBeGreaterThanOrEqual(59);
    expect(game.sent.length).toBeLessThanOrEqual(60);
    expect(game.sent.map((f) => f.sequence)).toEqual(game.sent.map((_, i) => i + 1));
    expect(game.sent[0]!.ackServerTick).toBe(9);
    game.sent.length = 0;
    game.input.advance(own, game.sink, 5);
    expect(game.sent.length).toBeLessThanOrEqual(15);
  });

  it('przed pierwszym snapshotem milczy, a potem zaczyna od gazu z serwera bez klawiszy wciśniętych w menu', () => {
    const game = setUp();
    game.match.own.predictor.ready = false;
    game.key('keydown', 'KeyG');
    game.key('keydown', 'KeyF');
    expect(game.step()).toBeUndefined();
    game.match.own.predictor.ready = true;
    game.input.takeOver({ throttle: 0.3 } as Parameters<PilotInput['takeOver']>[0]);
    expect(game.step()).toMatchObject({ throttle: 0.3, gear: false, flaps: 0 });
  });

  it('klawisz steru odbiera samolot myszy, a celem jest wtedy nos', () => {
    const game = aiming();
    game.step();
    game.view.mouseAim.nudge(200, 0);
    game.step();
    expect(Math.abs(game.step().aimX)).toBeGreaterThan(0.05);
    game.key('keydown', 'KeyD');
    expect(game.step()).toMatchObject({ rollRight: 1, aimX: 0, aimY: 0, aimZ: 1 });
  });

  it('skrypt testowy zastępuje gracza w jednym miejscu, a zgubione zbocze klawisza klap czeka', () => {
    const game = setUp();
    const record = vi.fn();
    let scripted = true;
    game.input.probe = { steer: (input) => ((input.rollRight = -1), scripted), adjust: (input) => void (input.yawRight = 0.5), record };
    game.key('keydown', 'KeyF');
    expect(game.step()).toMatchObject({ rollRight: -1, yawRight: 0.5, flaps: 0 });
    expect(record).toHaveBeenCalledOnce();
    scripted = false;
    expect(game.step().flaps).toBe(1);
  });
});

describe('kamera za samolotem', () => {
  const north = new Vector3(0, 0, 140);

  it('przy zawinięciu mapy przeskakuje razem z samolotem i nigdy nie schodzi pod grunt', () => {
    const game = setUp();
    const { view, camera } = game;
    const follow = (pos: Vector3, vel = north): void => view.follow(game.play.match!, STEP_S, pos, new Quaternion(), vel, 0, false);
    follow(new Vector3(0, 500, 0));
    expect(camera.position.y).toBeGreaterThan(500);
    const offset = camera.position.clone().sub(new Vector3(0, 500, 0));
    const turned = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);
    view.follow(game.play.match!, STEP_S, new Vector3(5000, 500, 0), turned, north, 0, false);
    expect(camera.position.z).toBeCloseTo(-offset.z, 5); // od razu za ogonem, bez dojazdu
    follow(new Vector3(0, -50, 0));
    expect(camera.position.y).toBe(3);
  });
});
