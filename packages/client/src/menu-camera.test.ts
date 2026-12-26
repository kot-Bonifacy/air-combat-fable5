import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  MENU_FOV_DEG,
  MenuCamera,
  MIN_CLEARANCE_M,
  PIVOT_HEIGHT_M,
  SWAY_DEG,
  YAW_LIMITS_DEG,
} from './menu-camera';

const STAND = new Vector3(100, 9, -50);
const flat = () => 9;

function poseOf(orbit: MenuCamera, aspect = 16 / 9, ground = flat) {
  const camera = new PerspectiveCamera(60, aspect, 1, 1000);
  orbit.apply(camera, STAND, ground);
  camera.updateMatrixWorld();
  const from = camera.position.clone().sub(STAND);
  const yawDeg = ((Math.atan2(from.x, from.z) * 180) / Math.PI + 360) % 360;
  return { camera, yawDeg, flatM: Math.hypot(from.x, from.z) };
}

describe('MenuCamera', () => {
  it('samolot stoi w prawej części kadru, na każdym obrocie w tym samym miejscu', () => {
    const orbit = new MenuCamera(0);
    for (const yaw of [YAW_LIMITS_DEG[0], 160, YAW_LIMITS_DEG[1]]) {
      orbit.turnTo(yaw, 2);
      orbit.snap();
      const { camera } = poseOf(orbit);
      const onScreen = STAND.clone().setY(STAND.y + PIVOT_HEIGHT_M).project(camera);
      expect(onScreen.x).toBeCloseTo(0.28, 1);
      expect(onScreen.y).toBeCloseTo(0, 1);
    }
  });

  it('przeciąganie i wolny ruch nie wychodzą poza zakres', () => {
    const orbit = new MenuCamera();
    const [min, max] = YAW_LIMITS_DEG;
    for (const dx of [1e5, -2e5]) {
      orbit.drag(dx, 0);
      const seen: number[] = [];
      for (let t = 0; t < 80; t += 0.5) {
        orbit.update(0.5);
        seen.push(poseOf(orbit).yawDeg);
      }
      expect(Math.min(...seen)).toBeGreaterThanOrEqual(min - 1e-6);
      expect(Math.max(...seen)).toBeLessThanOrEqual(max + 1e-6);
      expect(Math.max(...seen.slice(20)) - Math.min(...seen.slice(20))).toBeCloseTo(2 * SWAY_DEG, 0);
    }
  });

  it('wolny ruch czeka, gdy gracz trzyma kadr', () => {
    const orbit = new MenuCamera();
    for (let i = 0; i < 100; i++) orbit.update(0.1);
    const before = poseOf(orbit).yawDeg;
    for (let i = 0; i < 100; i++) orbit.update(0.1, true);
    expect(poseOf(orbit).yawDeg).toBeCloseTo(before, 3);
  });

  it('nowe ujęcie dojeżdża płynnie i zeruje obrót gracza', () => {
    const orbit = new MenuCamera(0);
    const start = poseOf(orbit).yawDeg;
    orbit.drag(-300, 0);
    orbit.zoomBy(-3);
    orbit.snap();
    orbit.setView('main');
    orbit.update(1 / 60);
    expect(poseOf(orbit).yawDeg).toBeGreaterThan(start + 40);
    for (let i = 0; i < 300; i++) orbit.update(1 / 60);
    expect(poseOf(orbit).yawDeg).toBeCloseTo(start, 1);
  });

  it('Zero i węższy ekran odsuwają kamerę', () => {
    const orbit = new MenuCamera(0);
    const { flatM } = poseOf(orbit);
    expect(poseOf(orbit, 4 / 3).flatM).toBeCloseTo((flatM * 4) / 3, 3);
    expect(poseOf(orbit, 21 / 9).flatM).toBeCloseTo(flatM, 3);
    orbit.setPlane('zero');
    orbit.snap();
    expect(poseOf(orbit).flatM).toBeGreaterThan(flatM * 1.1);
  });

  it('nie schodzi pod grunt, prostuje „górę” kamery i ustawia kąt widzenia', () => {
    const { camera } = poseOf(new MenuCamera(0), 16 / 9, () => 14);
    expect(camera.position.y).toBeCloseTo(14 + MIN_CLEARANCE_M);
    expect(camera.up.toArray()).toEqual([0, 1, 0]);
    expect(camera.fov).toBe(MENU_FOV_DEG);
  });
});
