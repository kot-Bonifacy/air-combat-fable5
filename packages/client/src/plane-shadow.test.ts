import { DirectionalLight, Vector3, WebGLRenderTarget } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createPlaneShadow, SHADOW_HALF_M } from './plane-shadow';

const SUN = new Vector3(0.45, 0.42, 0.79).normalize();

describe('cień oglądanego samolotu', () => {
  it('rozmiar 0 wyłącza cienie i zwalnia mapę, a powrót do presetu z cieniami je przywraca', () => {
    const light = new DirectionalLight();
    const shadow = createPlaneShadow(light, SUN, 1024);
    expect(light.castShadow).toBe(true);
    expect(light.shadow.mapSize.toArray()).toEqual([1024, 1024]);

    const map = new WebGLRenderTarget(1, 1);
    const dispose = vi.spyOn(map, 'dispose');
    light.shadow.map = map;
    shadow.setMapSize(1024);
    expect(light.shadow.map).toBe(map); // bez zmiany rozmiaru mapa zostaje
    shadow.setMapSize(0);
    expect(light.castShadow).toBe(false);
    expect(light.shadow.map).toBeNull();
    expect(dispose).toHaveBeenCalledOnce();

    shadow.setMapSize(2048);
    expect(light.castShadow).toBe(true);
    expect(light.shadow.mapSize.toArray()).toEqual([2048, 2048]);
  });

  it('idzie za samolotem bez zmiany kierunku słońca i obejmuje go całego', () => {
    const light = new DirectionalLight();
    const shadow = createPlaneShadow(light, SUN, 1024);
    const plane = new Vector3(-7_300, 850, 6_100);
    shadow.follow(plane);
    shadow.follow(null); // brak samolotu: zostaje, gdzie był
    light.updateMatrixWorld();
    light.target.updateMatrixWorld();

    const dir = light.position.clone().sub(light.target.position).normalize();
    expect(dir.distanceTo(SUN)).toBeLessThan(1e-6);

    light.shadow.updateMatrices(light);
    const inMap = (offset: Vector3) => plane.clone().add(offset).applyMatrix4(light.shadow.matrix);
    const center = inMap(new Vector3());
    expect(center.x).toBeCloseTo(0.5, 5);
    expect(center.y).toBeCloseTo(0.5, 5);
    const r = SHADOW_HALF_M * 0.99;
    for (const axis of [new Vector3(r, 0, 0), new Vector3(0, r, 0), new Vector3(0, 0, r)])
      for (const p of [inMap(axis), inMap(axis.clone().negate())])
        for (const v of p.toArray()) {
          expect(v).toBeGreaterThan(0);
          expect(v).toBeLessThan(1);
        }
  });
});
