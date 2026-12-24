import { Euler, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  createTerrain,
  EMPLACEMENT_HIT_RADIUS_M,
  EMPLACEMENT_MUZZLE_HEIGHT_M,
  emplacementBasePositions,
} from '@air-combat/shared';
import { aimAngles, emplacementPose, EmplacementView } from './emplacement-mesh';
import { plantForest } from './forest-layout';
import { drawnTerrainHeightM } from './wreck-pose';

const terrain = createTerrain();
const bases = emplacementBasePositions(terrain);

describe('stanowisko AA', () => {
  it.each([
    [0, 0, 1],
    [1, 0.3, 0],
    [-0.6, 0.9, -0.4],
    [0.2, -0.3, -0.9],
  ])('lufy (+Z modelu) patrzą dokładnie w kierunku ognia [%d, %d, %d]', (x, y, z) => {
    const dir = new Vector3(x, y, z).normalize();
    const { yaw, pitch } = aimAngles(dir);
    // jak w scenie: najpierw podniesienie luf, potem obrót lafety
    const barrel = new Vector3(0, 0, 1).applyEuler(new Euler(pitch, 0, 0)).applyEuler(new Euler(0, yaw, 0));
    expect(barrel.distanceTo(dir)).toBeLessThan(1e-6);
  });

  it('lufy dochodzą do celu krótszą drogą i po ułamku sekundy są na miejscu', () => {
    const view = new EmplacementView(terrain, bases[0]!);
    const turret = view.object.children[1]!;
    const settle = (dir: Vector3): number[] => {
      view.aim(dir.normalize());
      return Array.from({ length: 40 }, () => (view.update(1 / 60), turret.rotation.y));
    };
    settle(new Vector3(0.1, 0.2, -1));
    const path = settle(new Vector3(-0.1, 0.2, -1)); // przez ±180°
    for (const yaw of path) expect(Math.abs(Math.cos(yaw) + 1)).toBeLessThan(0.02);
    expect(Math.sin(path.at(-1)!)).toBeCloseTo(-0.1 / Math.hypot(0.1, 1), 2);
  });

  it('stoi na rysowanym terenie, a serwerowa sfera trafień nadal obejmuje działo', () => {
    for (const base of bases) {
      const { position } = emplacementPose(terrain, base);
      expect(position.y).toBeCloseTo(drawnTerrainHeightM(terrain, base.x, base.z), 6);
      expect(Math.abs(position.y - base.y)).toBeLessThan(EMPLACEMENT_HIT_RADIUS_M / 2);
      const view = new EmplacementView(terrain, base);
      expect(view.pivot.y - view.object.position.y).toBeCloseTo(EMPLACEMENT_MUZZLE_HEIGHT_M, 6);
    }
  });

  it('zniszczone pokazuje wrak zamiast działa i wraca do całego', () => {
    const scene = new Scene();
    const view = new EmplacementView(terrain, bases[0]!);
    scene.add(view.object);
    const visible = (): boolean[] => view.object.children.map((c) => c.visible);
    expect(visible()).toEqual([true, true, false]);
    view.setDestroyed(true);
    expect(visible()).toEqual([false, false, true]);
    view.setDestroyed(false);
    expect(visible()).toEqual([true, true, false]);
  });

  it('drzewa nie zarastają luf', () => {
    const trees = plantForest(terrain, 16_000);
    expect(trees).toHaveLength(16_000);
    for (const b of bases)
      expect(Math.min(...trees.map((t) => Math.hypot(t.x - b.x, t.z - b.z)))).toBeGreaterThan(12);
  });
});
