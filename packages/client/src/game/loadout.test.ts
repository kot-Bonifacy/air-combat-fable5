import { PerspectiveCamera, Scene, Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { allMuzzles, createTerrain, type PlaneConfig, totalAmmo } from '@air-combat/shared';
import { spitfireVariants } from '../../../shared/src/testing/fixtures';
import { createPilotCommand } from '../../../shared/src/testing/landing-probe';
import { Gunfire } from '../gunfire';
import type { PlaneModel } from '../plane-mesh';
import { OwnPlane } from './own-plane';
import { PlaneView, type PlaneStage } from './plane-view';

// Wariant uzbrojenia (docs/refaktoryzacja-v2.md, S7): klient rozstrzyga go raz, a błysk, smugacze, dźwięk i liczniki biorą broń
// z konfiguracji. Gracz nie ma jeszcze wyboru, więc wariant podsuwa samolotom atrapa `planeConfigOf`.

const variants = spitfireVariants();
const armament = variants[1]!.armament;
let flown = 1;
vi.mock('@air-combat/shared', async (original) => ({
  ...(await original<object>()),
  planeConfigOf: (_type: string, loadout = flown): PlaneConfig | undefined => variants[loadout],
}));

const createGun = vi.fn<(sound: unknown) => unknown>(() => ({ update: () => {}, dispose: () => {} }));
const voice = () => ({ update: () => {}, dispose: () => {} });
const stage = { audio: { ready: true, createEngine: voice, createGun, createLanding: voice } } as unknown as PlaneStage;
const fly = (loadout: number): PlaneView => {
  flown = loadout;
  return new PlaneView(1, 'spitfire', { object: new Scene() } as unknown as PlaneModel, stage);
};

describe('samolot z innym uzbrojeniem', () => {
  it('strzela z luf swojego wariantu, obiema broniami', () => {
    const camera = new PerspectiveCamera();
    const gunfire = new Gunfire(new Scene(), new Texture(), () => ({ heightM: 0, water: true }), 100);
    gunfire.volley(1, fly(1), 7, [4, 2], camera.position);
    const shots = gunfire.bullets.filter((b) => b.active);
    expect(shots.map((b) => b.origin.x)).toEqual(allMuzzles(armament).map((m) => m[0]));
    expect(shots.map((b) => b.damage)).toEqual(armament.groups.flatMap((g) => g.muzzles.map(() => g.damagePerHit)));
  });

  it('dudni działkiem, a z uzbrojeniem podstawowym nie', () => {
    for (const loadout of [0, 1]) fly(loadout)['createVoices'](true);
    expect(createGun.mock.calls.map(([sound]) => sound)).toEqual([
      { rate: 1.12, cannon: false },
      { rate: 1.12, cannon: true },
    ]);
  });

  it('gracz ma osobny licznik działka', () => {
    const ammo = (loadout: number) => {
      flown = loadout;
      const own = new OwnPlane(1, createPilotCommand(), createTerrain());
      return [own.ammoMax, own.secondaryAmmoMax];
    };
    expect(ammo(0)).toEqual([totalAmmo(variants[0]!.armament), 0]);
    expect(ammo(1)).toEqual([totalAmmo(armament), 120]);
  });
});
