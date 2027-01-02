import { Group, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  createGameMap,
  planeConfigOf,
  type EntitySnapshot,
  type LifePhase,
  type MatchEndedMessage,
  type PilotCommand,
  type PlaneState,
  type StandingRow,
  type StandingsMessage,
} from '@air-combat/shared';
import type { PlaneModel } from '../plane-mesh';
import { LiveView } from '../replay/live-view';
import type { ReplaySession } from '../replay/replay-session';
import { KILL_FEED_TTL_S, Match, type Seat } from './match';
import { OwnDeath, RESULTS_AFTER_IMPACT_S, Spectator } from './own-death';
import { OwnPlane } from './own-plane';
import type { PlaneStage } from './plane-view';

const map = createGameMap();
const ME = 1;
const DT = 1 / 60;
const COMMAND: PilotCommand = { throttle: 1, pitchUp: 0, rollRight: 0, yawRight: 0, wep: false, flaps: 0, gear: false, aimX: 0, aimY: 0, aimZ: 1 };

function plane(id: number, change: Partial<EntitySnapshot> = {}): EntitySnapshot {
  return {
    id,
    life: 'alive',
    stalled: false,
    isLocal: id === ME,
    gearDown: false,
    onGround: false,
    servicing: false,
    position: new Vector3(8000 + id * 100, 1500, 0),
    orientation: new Quaternion(),
    velocity: new Vector3(0, 0, 140),
    throttle: 0.8,
    healthFrac: 1,
    ammoFrac: 1,
    ammoSecondaryFrac: 1,
    fuelFrac: 1,
    planeType: 'spitfire',
    damage: { levels: [0, 0, 0, 0, 0, 0], onFire: false },
    ...change,
  };
}

function row(id: number, faction = id, deaths = 0): StandingRow {
  return { id, faction, deaths, nick: `p${String(id)}` } as StandingRow;
}

const standings = (mode: 'ffa' | 'team', rows: StandingRow[]): StandingsMessage => ({ t: 'standings', mode, rows }) as unknown as StandingsMessage;
const ended = (rows: StandingRow[]): MatchEndedMessage => ({ t: 'matchEnded', rows }) as unknown as MatchEndedMessage;

/** Mecz na scenie z atrap; `playing` = grające pętle dźwięku. */
function setUp(seat: Seat = { kind: 'pilot', id: ME }) {
  const nop = (): void => {};
  const sounds = { playing: 0 };
  const voice = () => {
    sounds.playing++;
    return { update: nop, note: nop, dispose: () => void sounds.playing-- };
  };
  const scene = new Group();
  const stage = {
    scene,
    map,
    audio: { ready: true, createEngine: voice, createGun: voice, createLanding: voice, createWind: voice, playAt: nop },
    effects: { startTrail: () => ({ follow: nop, release: nop }) },
    explosions: { burst: nop, crash: nop, splash: nop },
    debris: { prepare: nop, addWing: nop },
    groundMarks: { put: nop, remove: nop },
    wingVapor: { track: nop },
  } as unknown as PlaneStage;
  const createModel = (): PlaneModel =>
    ({
      object: new Group(),
      ready: Promise.resolve(),
      wheels: null,
      wingTips: null,
      update: nop,
      setGear: nop,
      setControls: nop,
      setDamage: () => [],
      looseWing: () => null,
      showWreck: () => true,
      hideWreck: nop,
    }) as unknown as PlaneModel;
  const match = new Match(stage, seat, COMMAND, createModel);
  let tick = 0;
  /** Snapshot i jedna klatka. */
  const frame = (...entities: EntitySnapshot[]) => {
    match.ingest({ serverTick: (tick += 2), ackSeq: 0, entities });
    return match.advance(DT, 1);
  };
  return { match, scene, sounds, frame };
}

describe('OwnDeath', () => {
  const config = planeConfigOf('spitfire');
  const at = (life: LifePhase, change: Partial<PlaneState> = {}): PlaneState =>
    ({ life, onGround: false, position: new Vector3(8000, 0, 8000), velocity: new Vector3(0, -60, 100), iasMs: 117, gearDown: false, ...change }) as PlaneState;

  it('zestrzelony steruje wrakiem, a wyniki czekają na uderzenie i 5 s po nim', () => {
    const death = new OwnDeath();
    expect(death.update(1, at('alive'), config, map)).toBeNull();
    expect(death.settled).toBe(true);
    death.noteKill('air', 'SILNIK');
    expect(death.update(1, at('dying'), config, map)).toBe('lost');
    expect(death).toMatchObject({ state: 'wreck', flyableWreck: true, cause: 'air', module: 'SILNIK', settled: false });
    expect(death.update(1, at('dead'), config, map)).toBeNull();
    for (let s = 1; s < RESULTS_AFTER_IMPACT_S; s++) {
      expect(death.settled).toBe(false);
      death.update(1, at('dead'), config, map);
    }
    expect(death.settled).toBe(true);
  });

  it('rozbity prosto o ziemię nie ma wraku, a przyczynę zna, zanim poda ją serwer', () => {
    const death = new OwnDeath();
    expect(death.update(DT, at('dead'), config, map)).toBe('lost');
    expect(death).toMatchObject({ state: 'wreck', flyableWreck: false, cause: 'ground', landingCrash: null });
  });

  it('kto zjechał z lotniska po ziemi, dowiaduje się o tym, choć rozbicie kasuje postój na kołach', () => {
    const death = new OwnDeath();
    death.update(DT, at('alive', { onGround: true }), config, map);
    death.update(DT, at('dead'), config, map);
    expect(death.landingCrash).not.toBeNull();
  });

  it('nowe życie zapomina poprzednią śmierć', () => {
    const death = new OwnDeath();
    death.noteKill('air', 'SILNIK');
    death.update(DT, at('dying'), config, map);
    death.state = 'spectating';
    expect(death.update(DT, at('alive'), config, map)).toBe('respawned');
    expect(death).toMatchObject({ state: 'none', cause: null, module: null, landingCrash: null, settled: true });
  });
});

describe('Spectator', () => {
  it('przełącza po numerach w kółko, a gdy oglądany spadł, bierze pierwszego z brzegu', () => {
    const flying = new Set([5, 2, 9]);
    const spectator = new Spectator([{ id: 5 }, { id: 2 }, { id: 9 }], (id) => flying.has(id));
    expect([spectator.targetId, spectator.count]).toEqual([5, 3]);
    const seen = [1, 2, 3].map(() => (spectator.next(), spectator.targetId));
    expect(seen).toEqual([9, 2, 5]);
    flying.delete(5);
    expect(spectator.targetId).toBe(2);
    flying.clear();
    spectator.next();
    expect([spectator.targetId, spectator.count]).toEqual([null, 0]);
  });
});

describe('OwnPlane', () => {
  it('typ przychodzi ze snapshotem: nowa predykcja, zapas amunicji i schowane klapy', () => {
    const own = new OwnPlane(ME, COMMAND, map);
    own.nextFlaps();
    const { predictor } = own;
    expect(own.reconcile(plane(ME, { planeType: 'bf109', gearDown: true }), 0)).toBe(true);
    expect(own.predictor).not.toBe(predictor);
    expect(own).toMatchObject({ type: 'bf109', flapIndex: 0, gearDown: true });
    expect(own.secondaryAmmoMax).toBeGreaterThan(0);
  });

  it('podwozie przejmuje z serwera tylko na początku, potem rządzi klawisz', () => {
    const own = new OwnPlane(ME, COMMAND, map);
    own.reconcile(plane(ME, { gearDown: true }), 0);
    own.gearDown = false;
    expect(own.reconcile(plane(ME, { gearDown: true, ammoFrac: 0.5 }), 0)).toBe(false);
    expect(own).toMatchObject({ gearDown: false, ammoFrac: 0.5 });
  });

  it('klapy chodzą w kółko', () => {
    const own = new OwnPlane(ME, COMMAND, map);
    const count = own.config.flaps.positions.length;
    for (let i = 0; i < count; i++) own.nextFlaps();
    expect(own.flapIndex).toBe(0);
  });
});

describe('Match', () => {
  it('pierwszy stan własnego samolotu oddaje raz', () => {
    const { match } = setUp();
    const mine = plane(ME);
    expect(match.ingest({ serverTick: 2, ackSeq: 0, entities: [plane(2)] })).toBeNull();
    expect(match.ingest({ serverTick: 4, ackSeq: 0, entities: [plane(2), mine] })).toBe(mine);
    expect(match.ingest({ serverTick: 6, ackSeq: 0, entities: [plane(2), mine] })).toBeNull();
    expect([...match.fleet].map((p) => p.id)).toEqual([2, ME]);
  });

  it('zamknięcie usuwa samoloty ze sceny i wycisza wszystkie pętle', () => {
    const { match, scene, sounds, frame } = setUp();
    frame(plane(ME), plane(2));
    match.updateWind();
    expect([scene.children.length, sounds.playing > 0]).toEqual([2, true]);
    match.dispose();
    expect([scene.children.length, sounds.playing]).toEqual([0, 0]);
  });

  it('w drużynie ogląda się swoich, a gdy w składzie nie ma nikogo, każdego', () => {
    const { match, frame } = setUp();
    frame(plane(ME), plane(2), plane(3), plane(4));
    match.applyStandings(standings('team', [row(ME, 0), row(2, 1), row(3, 0), row(4, 1)]));
    expect([match.spectator.targetId, match.spectator.count]).toEqual([3, 1]);
    frame(plane(ME), plane(2), plane(3, { life: 'dying' }), plane(4));
    frame(plane(ME), plane(2), plane(3, { life: 'dying' }), plane(4));
    for (let i = 0; i < 30; i++) frame(plane(ME), plane(2), plane(3, { life: 'dying' }), plane(4));
    expect(match.spectator.targetId).toBeNull();
    match.applyStandings(standings('team', [row(ME, 0), row(2, 1), row(4, 1)]));
    expect(match.spectator.count).toBe(2);
  });

  it('po stracie gracz ogląda innego, a kamera dostaje jego położenie', () => {
    const { match, frame } = setUp();
    frame(plane(ME), plane(2));
    expect(frame(plane(ME, { life: 'dying' }), plane(2))).toBe('lost');
    expect(match.spectating).toBe(false);
    match.death.state = 'spectating';
    frame(plane(ME, { life: 'dying' }), plane(2));
    expect(match.spectator.valid).toBe(true);
    expect(match.spectator.pose.position.x).toBeCloseTo(8200, 0);
  });

  it('spadający jeszcze walczy, ale po końcu meczu liczą się same straty', () => {
    const { match, frame } = setUp();
    for (let i = 0; i < 30; i++) frame(plane(ME), plane(2, { life: 'dying' }));
    expect(match.isLost(row(2, 2, 1))).toBe(false);
    expect(match.isLost(row(2, 2, 1), true)).toBe(true);
    expect(match.isLost(row(ME, ME, 0), true)).toBe(false);
    expect(match.isLost(row(7, 7, 1))).toBe(true); // wyszedł z meczu
  });

  it('wyniki czekają, aż gracz przestanie spadać, i pokazują się raz', () => {
    const { match, frame } = setUp();
    frame(plane(ME));
    frame(plane(ME, { life: 'dying' }));
    match.finish(ended([row(ME, 1)]));
    expect(match.end).toMatchObject({ localId: ME, localFaction: 1 }); // z końcowej tabeli, innej jeszcze nie było
    expect(match.resultsDue).toBe(false);
    frame(plane(ME, { life: 'dead' }));
    for (let t = 0; t < RESULTS_AFTER_IMPACT_S; t += DT) match.advance(DT, 1);
    expect(match.resultsDue).toBe(true);
    match.resultsShown = true;
    expect(match.resultsDue).toBe(false);
  });

  it('zwycięzca w locie i widz dostają wyniki od razu', () => {
    for (const { match, frame } of [setUp(), setUp({ kind: 'live', view: new LiveView() })]) {
      frame(plane(ME), plane(2));
      match.finish(ended([row(ME), row(2)]));
      expect(match.resultsDue).toBe(true);
    }
  });

  it('lista strat trzyma najwyżej pięć wierszy i każdy znika po swoim czasie', () => {
    const { match } = setUp();
    for (let i = 1; i <= 6; i++) match.note(String(i));
    expect(match.killFeed.map((l) => l.text)).toEqual(['2', '3', '4', '5', '6']);
    match.ageKillFeed(KILL_FEED_TTL_S - 1);
    match.note('7');
    match.ageKillFeed(1);
    expect(match.killFeed.map((l) => l.text)).toEqual(['7']);
  });

  it('widz nie ma samolotu ani strony, a w powtórce „mną” jest dawny pilot', () => {
    const view = new LiveView();
    const live = setUp({ kind: 'live', view }).match;
    live.ingest({ serverTick: 2, ackSeq: 0, entities: [plane(2), plane(3)] });
    live.applyStandings(standings('ffa', [row(2), row(3)]));
    expect(live).toMatchObject({ own: null, meId: null, faction: null, live: view });
    expect(view.entities).toHaveLength(2);

    const session = { summary: { youId: 2 }, line: { sample: () => false } } as unknown as ReplaySession;
    const replay = setUp({ kind: 'replay', session }).match;
    replay.applyStandings(standings('team', [row(2, 1), row(3, 0)]));
    expect(replay).toMatchObject({ own: null, meId: 2, faction: 1, replay: session });
  });
});
