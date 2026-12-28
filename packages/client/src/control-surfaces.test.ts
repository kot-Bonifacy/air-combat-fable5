import { Group, Object3D, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  createPilotDemands,
  createSimPlane,
  type EntitySnapshot,
  FIXED_DT_S,
  Instructor,
  type PilotCommand,
  planeConfigOf,
  createTerrain,
  stepPilotedPlane,
} from '@air-combat/shared';
import { ControlRig, ControlSurfaces, neutralControls } from './control-surfaces';

const plane = planeConfigOf('spitfire');
const terrain = createTerrain();
const THROWS = { aileronUp: 26, aileronDown: 19, elevatorUp: 28, elevatorDown: 23, rudder: 28, flaps: 85, slats: 16 };
const HANDS_OFF: PilotCommand = {
  throttle: 0.8, pitchUp: 0, rollRight: 0, yawRight: 0, wep: false, flaps: 0, gear: false, aimX: 0, aimY: 0, aimZ: 1,
};

/** Lot z klawiatury: te same stery odczytane z żądań pilota i z samego ruchu, jak u obcego samolotu. */
function fly(command: Partial<PilotCommand>, seconds: number, speedMs = 100) {
  const sim = createSimPlane();
  sim.state.position.set(5000, 1500, 5000);
  sim.state.velocity.set(0, 0, speedMs);
  sim.state.throttle = 0.8;
  const [instructor, demands] = [new Instructor(), createPilotDemands()];
  const [own, foreign] = [new ControlSurfaces(), new ControlSurfaces()];
  const input = { ...HANDS_OFF, ...command };
  for (let t = 0; t < seconds; t += FIXED_DT_S) {
    stepPilotedPlane(sim, instructor, plane, demands, input, terrain, FIXED_DT_S, 'test');
    own.fromPilot(FIXED_DT_S, sim, plane, demands, input);
    const { orientation, velocity, position }: Pick<EntitySnapshot, 'orientation' | 'velocity' | 'position'> = sim.state;
    foreign.fromMotion(FIXED_DT_S, orientation, velocity, position.y, plane);
  }
  return { own: own.now, foreign: foreign.now };
}

describe('wychylenia sterów', () => {
  it.each([
    ['D: przechył w prawo', { rollRight: 1 }, 'aileron', 1],
    ['A: przechył w lewo', { rollRight: -1 }, 'aileron', -1],
    ['S: nos w górę', { pitchUp: 1 }, 'elevator', 1],
    ['W: nos w dół', { pitchUp: -1 }, 'elevator', -1],
    ['E: nos w prawo', { yawRight: 1 }, 'rudder', 1],
    ['Q: nos w lewo', { yawRight: -1 }, 'rudder', -1],
  ] as const)('%s; tak samo u siebie i u obcego samolotu', (_, command, surface, sign) => {
    const { own, foreign } = fly(command, 0.6);
    expect(own[surface] * sign).toBeGreaterThan(0.5);
    expect(foreign[surface] * sign).toBeGreaterThan(0.25);
  });

  it('w locie po prostej stery stoją prawie prosto', () => {
    const { own, foreign } = fly({}, 2);
    for (const d of [own, foreign])
      for (const v of [d.aileron, d.elevator, d.rudder]) expect(Math.abs(v)).toBeLessThan(0.08);
  });

  it('klapy widać tylko u siebie i wysuwają się stopniowo', () => {
    expect(fly({ flaps: 1 }, 0.3).own.flaps).toBeCloseTo(0.25, 1);
    const { own, foreign } = fly({ flaps: 1 }, 2);
    expect(own.flaps).toBe(1);
    expect(foreign.flaps).toBe(0);
  });

  it('sloty wysuwają się tylko przy dużym kącie natarcia; tak samo u siebie i u obcego samolotu', () => {
    for (const d of Object.values(fly({}, 1))) expect(d.slats).toBeLessThan(0.01);
    for (const d of Object.values(fly({ rollRight: 1 }, 0.6))) expect(d.slats).toBeLessThan(0.01);
    for (const d of Object.values(fly({ pitchUp: 1 }, 1, 85))) expect(d.slats).toBeGreaterThan(0.6);
  });

  it('przeskok obrazu nie szarpie sterami', () => {
    const c = new ControlSurfaces();
    const v = new Vector3(0, 0, 100);
    c.fromMotion(1 / 60, new Quaternion(), v, 1000, plane);
    const d = c.fromMotion(1 / 60, new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 2), v, 1000, plane);
    expect(d).toEqual(neutralControls());
  });
});

describe('ControlRig', () => {
  /** Kierunek, w który przesuwa się krawędź spływu (−Z od zawiasu); ster kierunku ma oś X w górę. */
  const pose = (name: string, d: Partial<ReturnType<typeof neutralControls>>) => {
    const node = new Object3D();
    node.name = `${name}_lod0`;
    if (name === 'rudder') node.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    new Group().add(node);
    const rig = new ControlRig(THROWS);
    rig.add(node);
    rig.pose({ ...neutralControls(), ...d });
    return new Vector3(0, 0, -1).applyQuaternion(node.quaternion);
  };

  it('każdy ster wychyla się we właściwą stronę', () => {
    // przechył w prawo: lewa lotka w dół, prawa w górę; prawa burta to −X
    expect(pose('aileron_L', { aileron: 1 }).y).toBeCloseTo(-Math.sin((19 * Math.PI) / 180));
    expect(pose('aileron_R', { aileron: 1 }).y).toBeCloseTo(Math.sin((26 * Math.PI) / 180));
    expect(pose('aileron_L', { aileron: -1 }).y).toBeGreaterThan(0.4);
    expect(pose('elevator', { elevator: 1 }).y).toBeGreaterThan(0.4);
    expect(pose('elevator', { elevator: -1 }).y).toBeLessThan(-0.3);
    expect(pose('rudder', { rudder: 1 }).x).toBeLessThan(-0.4);
    expect(pose('flap_R', { flaps: 1 }).y).toBeLessThan(-0.99);
    // slot kręci się wokół osi pod skrzydłem, więc nos w dół oznacza wysunięcie w przód
    expect(pose('slat_L', { slats: 1 }).y).toBeGreaterThan(0.25);
  });

  it('wraca dokładnie do spoczynku, a bez wychyleń dla typu nic nie rusza', () => {
    const node = new Object3D();
    node.name = 'elevator_lod0';
    const rig = new ControlRig(THROWS);
    rig.add(node);
    rig.pose({ ...neutralControls(), elevator: 1 });
    rig.pose(neutralControls());
    expect(node.quaternion.angleTo(new Quaternion())).toBeCloseTo(0);
    const still = new ControlRig(null);
    still.add(node);
    still.pose({ ...neutralControls(), elevator: 1 });
    expect(node.quaternion.angleTo(new Quaternion())).toBeCloseTo(0);
  });
});
