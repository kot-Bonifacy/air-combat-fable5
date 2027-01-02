import { Group, Quaternion, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createTerrain, type EntitySnapshot, type LifePhase, type PlaneType, SEA_LEVEL_M } from '@air-combat/shared';
import type { InterpolatedState } from '../net/interpolation';
import type { Predictor } from '../net/prediction';
import type { PlaneModel } from '../plane-mesh';
import { wreckPose } from '../wreck-pose';
import { Fleet } from './fleet';
import type { OwnPilot, PlaneStage } from './plane-view';

const terrain = createTerrain();
const LAND = new Vector3(700, 0, -900);
const SEA = new Vector3(8000, 0, 8000);
const DT = 1 / 60;
const WING_L = 3;

/** Scena z atrapami: `log` zapisuje po kolei, co samolot z nią robi. */
function setUp() {
  const log: string[] = [];
  const note =
    (what: string) =>
    (): void =>
      void log.push(what);
  const models: PlaneModel[] = [];
  const pending: (() => void)[] = [];
  const createModel = (type: PlaneType): PlaneModel => {
    const object = new Group();
    const torn = { L: false, R: false };
    const model = {
      object,
      ready: new Promise<void>((resolve) => pending.push(resolve)),
      wheels: null,
      wingTips: null,
      update: () => {},
      setGear: () => {},
      setControls: () => {},
      setDamage: (levels: readonly number[]) => {
        const justTorn = (levels[WING_L] ?? 0) >= 3 && !torn.L;
        log.push('uszkodzenia');
        torn.L ||= justTorn;
        return justTorn ? ['L'] : [];
      },
      looseWing: () => ({ object: new Group(), offset: new Vector3(4, 0, 0) }),
      showWreck: () => (log.push('wrak'), true),
      hideWreck: note('koniec wraku'),
    } as unknown as PlaneModel;
    log.push(`model ${type}`);
    models.push(model);
    return model;
  };
  const sounds = { playing: 0 };
  const voice = () => {
    sounds.playing++;
    return { update: () => {}, note: note('strzał'), dispose: () => void sounds.playing-- };
  };
  const smokes: { live: boolean }[] = [];
  const scene = new Scene();
  const stage = {
    scene,
    terrain,
    audio: { ready: true, createEngine: voice, createGun: voice, createLanding: voice, playAt: note('huk') },
    effects: {
      startTrail: () => {
        const trail = { live: true, follow: () => {}, release: () => void (trail.live = false) };
        smokes.push(trail);
        return trail;
      },
    },
    explosions: { burst: note('błysk'), crash: note('wybuch'), splash: note('plusk') },
    debris: { prepare: () => {}, addWing: note('skrzydło odpada') },
    groundMarks: { put: note('krater'), remove: note('bez krateru') },
    wingVapor: { track: () => {} },
  } as unknown as PlaneStage;

  const fleet = new Fleet(stage, createModel);
  let shown: EntitySnapshot[] = [];
  const source = {
    sample: (id: number, out: InterpolatedState): boolean => {
      const entity = shown.find((e) => e.id === id);
      if (entity) Object.assign(out, entity, { extrapolated: false });
      return entity !== undefined;
    },
  };
  /** Snapshot i jedna klatka; oddaje, co się w niej stało. */
  const frame = (entities: EntitySnapshot[], { quiet = false, dtS = DT, own = null as OwnPilot | null } = {}): string[] => {
    log.length = 0;
    shown = entities;
    fleet.sync(entities);
    fleet.update(dtS, source, own, quiet);
    fleet.emit(dtS, 1);
    return [...log];
  };
  const smoking = (): number => smokes.filter((s) => s.live).length;
  return { fleet, scene, models, pending, sounds, frame, smoking, log };
}

function plane(life: LifePhase, at = LAND, change: Partial<EntitySnapshot> = {}): EntitySnapshot {
  return {
    id: 1,
    life,
    position: at.clone().setY(terrain.heightAt(at.x, at.z) + 2),
    orientation: new Quaternion(),
    velocity: new Vector3(0, -20, 100),
    throttle: 1,
    gearDown: false,
    onGround: false,
    healthFrac: 1,
    planeType: 'spitfire',
    damage: { levels: [0, 0, 0, 0, 0, 0], onFire: false },
    ...change,
  } as EntitySnapshot;
}

describe('rozbicie samolotu', () => {
  it('uszkodzenia wyprzedzają uderzenie, a krater kładzie się przed wrakiem', () => {
    const { frame } = setUp();
    frame([plane('dying')]);
    expect(frame([plane('dead')])).toEqual(['uszkodzenia', 'wybuch', 'krater', 'huk', 'wrak']);
    expect(frame([plane('dead')])).toEqual(['uszkodzenia']);
  });

  it('wrak na lądzie zostaje widoczny na rysowanym gruncie i dymi, także w fazie `respawning`', () => {
    const { fleet, frame, smoking } = setUp();
    frame([plane('alive')]);
    frame([plane('dead')]);
    for (const life of ['dead', 'respawning'] as const) {
      frame([plane(life)]);
      const { object } = fleet.get(1)!;
      expect(object.visible).toBe(true);
      expect(object.position.y).toBe(wreckPose(terrain, LAND, new Quaternion()).position.y);
      expect(smoking()).toBe(2); // dym i płomienie
    }
    for (let s = 0; s < 42; s++) frame([plane('dead')], { dtS: 1 });
    expect(smoking()).toBe(1); // ogień gaśnie, dym zostaje
  });

  it('na wodzie pluska, tonie i znika', () => {
    const { fleet, frame } = setUp();
    const at = SEA.clone();
    expect(terrain.heightAt(at.x, at.z)).toBeLessThan(SEA_LEVEL_M);
    frame([plane('dying', at)]);
    expect(frame([plane('dead', at)])).toEqual(['uszkodzenia', 'plusk', 'huk']);
    const { object } = fleet.get(1)!;
    const floatingM = object.position.y;
    for (let i = 0; i < 60; i++) frame([plane('dead', at)]);
    expect(object.visible).toBe(true);
    expect(object.position.y).toBeLessThan(floatingM - 1);
    for (let i = 0; i < 60; i++) frame([plane('dead', at)]);
    expect(object.visible).toBe(false);
  });

  it('samolot widziany pierwszy raz jako rozbity nie wybucha i go nie widać', () => {
    const { fleet, frame } = setUp();
    expect(frame([plane('dead')])).toEqual(['model spitfire', 'uszkodzenia']);
    expect(fleet.get(1)!.object.visible).toBe(false);
  });

  it('nowe życie zdejmuje wrak i krater', () => {
    const { fleet, frame } = setUp();
    frame([plane('alive')]);
    frame([plane('dead')]);
    expect(frame([plane('alive')])).toEqual(['uszkodzenia', 'koniec wraku', 'bez krateru']);
    expect(fleet.get(1)!.object.position.y).toBe(plane('alive').position.y);
  });

  it('skrzydło odpada tylko na oczach gracza', () => {
    const damage = { levels: [0, 0, 0, 3, 0, 0], onFire: false };
    const seen = setUp();
    seen.frame([plane('alive')]);
    expect(seen.frame([plane('alive', LAND, { damage })])).toContain('skrzydło odpada');
    expect(seen.fleet.get(1)!.wingLost).toBe(true);
    expect(setUp().frame([plane('alive', LAND, { damage })])).not.toContain('skrzydło odpada');
  });
});

describe('skład', () => {
  it('kto zniknął ze snapshotu, znika ze sceny i milknie, a wraca bez przeszłości', () => {
    const { fleet, scene, sounds, frame } = setUp();
    frame([plane('alive'), plane('alive', LAND, { id: 2 })]);
    expect([scene.children.length, sounds.playing]).toEqual([2, 6]);
    frame([plane('dead'), plane('alive', LAND, { id: 2 })]);
    frame([plane('alive', LAND, { id: 2 })]);
    expect([scene.children.length, sounds.playing]).toEqual([1, 3]);
    expect(fleet.get(1)).toBeUndefined();
    expect(frame([plane('dead'), plane('alive', LAND, { id: 2 })])).not.toContain('wybuch');
    fleet.clear();
    expect([scene.children.length, sounds.playing, [...fleet].length]).toEqual([0, 0, 0]);
  });

  it('inny typ to nowy samolot', () => {
    const { fleet, scene, sounds, frame } = setUp();
    frame([plane('alive')]);
    const before = fleet.get(1);
    expect(frame([plane('alive', LAND, { planeType: 'zero' })])).toContain('model zero');
    expect(fleet.get(1)).not.toBe(before);
    expect([fleet.typeOf(1), scene.children.length, sounds.playing]).toEqual(['zero', 1, 3]);
  });

  it('wczytywanie liczy modele gotowe wśród tych, które są na scenie', async () => {
    const { fleet, pending, frame } = setUp();
    expect(fleet.loadedFrac).toBe(0);
    frame([plane('alive'), plane('alive', LAND, { id: 2 })]);
    pending[0]!();
    await Promise.resolve();
    expect(fleet.loadedFrac).toBe(0.5);
    fleet.forgetHistory();
    expect(fleet.loadedFrac).toBe(0.5);
    frame([plane('alive')]);
    expect(fleet.loadedFrac).toBe(1);
  });
});

describe('własny samolot', () => {
  it('leci z predykcji i czeka na jej pierwszy stan', () => {
    const { fleet, frame } = setUp();
    const state = { ...plane('dead'), iasMs: 100, fuelFrac: 1, gearFrac: 0 };
    const predictor = { ready: false, sim: { state }, renderPosition: new Vector3(1, 900, 3), renderOrientation: new Quaternion() };
    const own = { id: 1, predictor: predictor as unknown as Predictor, command: {} } as OwnPilot;
    frame([plane('alive')], { own });
    expect(fleet.get(1)!.life).toBeNull();
    predictor.ready = true;
    frame([plane('alive')], { own });
    expect(fleet.get(1)!.life).toBe('dead');
    expect(fleet.get(1)!.object.position.toArray()).toEqual([1, 900, 3]);
    expect(fleet.othersShown).toBe(0);
  });
});

describe('powtórka', () => {
  it('skok zapomina historię, a modele zostają; rozbity wcześniej leży bez wybuchu', () => {
    const { fleet, models, frame, log } = setUp();
    frame([plane('alive')]);
    log.length = 0;
    fleet.forgetHistory();
    fleet.sync([plane('dead')]);
    fleet.get(1)!.layDead(plane('dead'));
    expect(log).toEqual(['koniec wraku', 'uszkodzenia', 'wrak']);
    expect(frame([plane('dead')])).toEqual(['uszkodzenia']);
    expect(fleet.get(1)!.object.visible).toBe(true);
    expect([models.length, fleet.get(1)!.model]).toEqual([1, models[0]]);
  });

  it('w cichym kroku efekty działają, a dźwięki milczą', () => {
    const { sounds, frame } = setUp();
    frame([plane('alive')], { quiet: true });
    expect(frame([plane('dead')], { quiet: true })).toEqual(['uszkodzenia', 'wybuch', 'krater', 'wrak']);
    expect(sounds.playing).toBe(0);
  });
});
