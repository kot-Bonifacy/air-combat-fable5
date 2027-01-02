import { Group, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { AudioManager } from '../audio/audio-manager';
import type { Effects } from '../effects';
import type { EmplacementView } from '../emplacement-mesh';
import type { Gunfire } from '../gunfire';
import { GunSites } from './gun-sites';

function setUp() {
  const views = [0, 1].map(() => ({ object: new Group(), pivot: new Vector3(), aim: vi.fn(), update: vi.fn(), setDestroyed: vi.fn() }));
  const gun = { note: vi.fn(), update: vi.fn(), dispose: vi.fn() };
  const audio = { ready: true, createGun: vi.fn(() => gun) };
  const effects = { startTrail: vi.fn(() => ({ live: true, follow: () => {}, release: () => {} })) };
  const gunfire = { emplacementVolley: vi.fn() };
  const sites = new GunSites(
    views as unknown as EmplacementView[],
    gunfire as unknown as Gunfire,
    effects as unknown as Effects,
    audio as unknown as AudioManager,
  );
  return { sites, views, gun, audio, effects, gunfire };
}

describe('stanowiska AA', () => {
  it('zniszczone milknie i dymi, a na nowy mecz jest całe', () => {
    const { sites, views, gun, effects } = setUp();
    sites.rattle(1);
    sites.setDestroyed(1, true);
    sites.setDestroyed(1, true); // zdarzenie i tabela wyników mówią to samo
    expect(views[1]!.setDestroyed.mock.calls).toEqual([[true]]);
    expect(gun.dispose).toHaveBeenCalledOnce();
    sites.update(1 / 60);
    expect(effects.startTrail).toHaveBeenCalledOnce();
    sites.rebuild();
    expect(views[1]!.setDestroyed).toHaveBeenLastCalledWith(false);
    sites.setDestroyed(1, true);
    expect(views[1]!.setDestroyed).toHaveBeenLastCalledWith(true);
  });

  it('dźwięk powstaje raz, a po uciszeniu od nowa', () => {
    const { sites, gun, audio } = setUp();
    sites.rattle(0);
    sites.rattle(0);
    expect([audio.createGun.mock.calls.length, gun.note.mock.calls.length]).toEqual([1, 2]);
    sites.silence();
    sites.silence();
    expect(gun.dispose).toHaveBeenCalledOnce();
    sites.rattle(0);
    expect(audio.createGun).toHaveBeenCalledTimes(2);
  });

  it('numer spoza listy nic nie robi', () => {
    const { sites, gunfire, audio } = setUp();
    sites.volley(7, 1, 6, new Vector3(0, 1, 0), new Vector3());
    sites.rattle(7);
    sites.setDestroyed(7, true);
    expect(gunfire.emplacementVolley).not.toHaveBeenCalled();
    expect(audio.createGun).not.toHaveBeenCalled();
  });
});
