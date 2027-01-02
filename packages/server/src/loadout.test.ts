import { expect, it, vi } from 'vitest';
import { FIXED_DT_S, type InputFrame, type PlaneConfig, totalAmmo } from '@air-combat/shared';
import { spitfireVariants } from '../../shared/src/testing/fixtures';
import { GameRoom } from './game-room';

// Wariant uzbrojenia (docs/refaktoryzacja-v2.md, S7): serwer rozstrzyga go raz, przy tworzeniu i odrodzeniu samolotu, a ogień, amunicję
// i snapshot liczy z konfiguracji. Gracz nie ma jeszcze wyboru, więc wariant podsuwa pokojowi atrapa `planeConfigOf`.

const variant = spitfireVariants()[1]!;
vi.mock('@air-combat/shared', async (original) => ({
  ...(await original<object>()),
  planeConfigOf: (): PlaneConfig => variant,
}));

it('samolot z innym uzbrojeniem strzela obiema grupami, a snapshot liczy amunicję każdej', () => {
  const room = new GameRoom('WARIANT');
  const id = room.addPlayer('pilot', 'token', { sendControl() {}, sendSnapshotBytes() {} });
  room.start();
  const source = room.snapshotEntities().find((e) => e.id === id)!;
  const cannon = variant.armament.groups[1]!;
  expect([source.ammoMax, source.ammoSecondaryMax]).toEqual([totalAmmo(variant.armament), cannon.ammoPerGun * 2]);

  const input: InputFrame = {
    sequence: 1, ackServerTick: 0, throttle: 0.9, pitchUp: 0, rollRight: 0, yawRight: 0, fire: true, wep: false, flaps: 0, gear: false,
    aimX: 0, aimY: 0, aimZ: 1,
  };
  for (let tick = 1; tick <= 60; tick++) {
    room.applyInput(id, { ...input, sequence: tick });
    room.step(FIXED_DT_S);
  }
  const rifles = variant.armament.groups[0]!;
  const fired = (rpm: number, guns: number) => Math.ceil(rpm / 60) * guns;
  const usedCannon = cannon.ammoPerGun * 2 - source.fireSecondary!.ammoRemaining;
  const usedRifles = source.ammoMax - source.fire.ammoRemaining - usedCannon;
  expect(Math.abs(usedCannon - fired(cannon.fireRateRpmPerGun, 2))).toBeLessThanOrEqual(2);
  expect(Math.abs(usedRifles - fired(rifles.fireRateRpmPerGun, 4))).toBeLessThanOrEqual(4);
});
