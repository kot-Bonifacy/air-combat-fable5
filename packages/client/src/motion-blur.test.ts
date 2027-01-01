import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { shutterTurn } from './motion-blur';

const AXIS = new Vector3(0, 0, 1);
const REST = new Quaternion();
const turned = (rad: number): Quaternion => new Quaternion().setFromAxisAngle(AXIS, rad);
const blurRad = (stepRad: number, dtS: number): number =>
  shutterTurn(turned(0.4), turned(0.4 + stepRad), dtS, new Quaternion()).angleTo(REST);

describe('rozmycie ruchu', () => {
  it('ta sama prędkość obrotu daje tę samą smugę przy 30, 60 i 160 klatkach na sekundę', () => {
    const [slow, normal, fast] = [30, 60, 160].map((fps) => blurRad(2 / fps, 1 / fps)) as [number, number, number];
    expect(normal).toBeGreaterThan(0.01);
    expect(slow).toBeCloseTo(normal, 4);
    expect(fast).toBeCloseTo(normal, 4);
  });

  it('obrót jest w stronę ruchu kamery', () => {
    const turn = shutterTurn(turned(0), turned(0.05), 1 / 60, new Quaternion());
    expect(turn.z).toBeGreaterThan(0);
  });

  it('stojąca kamera, skok kamery i długa przerwa między klatkami niczego nie rozmywają', () => {
    expect(blurRad(0, 1 / 60)).toBe(0);
    expect(blurRad(1.2, 1 / 60)).toBe(0);
    expect(blurRad(0.1, 0.5)).toBe(0);
    expect(blurRad(0.1, 0)).toBe(0);
  });
});
