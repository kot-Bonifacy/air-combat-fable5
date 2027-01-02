import { Vector3 } from 'three';
import type { AudioManager } from '../audio/audio-manager';
import type { GunVoice } from '../audio/voices';
import type { Effects } from '../effects';
import type { EmplacementView } from '../emplacement-mesh';
import type { Gunfire } from '../gunfire';
import { PLANE_LOOKS } from '../planes';
import { GROUND_FIRE_TIER, SmokeEmitter } from '../smoke';

// Stanowiska przeciwlotnicze w meczu i w powtórce: model, smugacze, dźwięk serii i dym zniszczonych. Kto strzela i co jest
// zniszczone, mówi serwer.

/** Dym wychodzi znad szczątków [m]. */
const SMOKE_ABOVE_M = 1.2;
const smokeAt = new Vector3();
/** Ten sam karabin .303 co w Spitfirze. */
const GUN_SOUND = { rate: PLANE_LOOKS.spitfire.gunRate, cannon: false };

interface GunSite {
  readonly view: EmplacementView;
  readonly smoke: SmokeEmitter;
  destroyed: boolean;
  /** Powstaje przy pierwszej serii. */
  gun: GunVoice | null;
}

export class GunSites {
  private readonly sites: readonly GunSite[];

  constructor(
    readonly views: readonly EmplacementView[],
    private readonly gunfire: Gunfire,
    private readonly effects: Effects,
    private readonly audio: AudioManager,
  ) {
    this.sites = views.map((view) => ({ view, smoke: new SmokeEmitter(), destroyed: false, gun: null }));
  }

  /** Lufy obracają się w kierunku ognia, a smugacze ostrzegają pilota. */
  volley(index: number, seed: number, shots: number, dir: Vector3, camera: Vector3): void {
    const view = this.views[index];
    if (!view) return;
    view.aim(dir);
    this.gunfire.emplacementVolley(index, view.pivot, dir, seed, shots, camera);
  }

  /** Grzechot serii słyszany z miejsca stanowiska. */
  rattle(index: number): void {
    const site = this.sites[index];
    if (!site || !this.audio.ready) return;
    site.gun ??= this.audio.createGun(GUN_SOUND, false, site.view.object);
    site.gun.note();
  }

  /** Wrak i cisza albo odbudowa; idempotentne. */
  setDestroyed(index: number, destroyed: boolean): void {
    const site = this.sites[index];
    if (!site || site.destroyed === destroyed) return;
    site.destroyed = destroyed;
    site.view.setDestroyed(destroyed);
    if (destroyed) hush(site);
  }

  /** Nowy mecz: wszystkie całe, tak jak na serwerze. */
  rebuild(): void {
    for (const site of this.sites) {
      site.destroyed = false;
      site.view.setDestroyed(false);
    }
  }

  /** Zatrzymuje dźwięki: pętle nie kończą się same. */
  silence(): void {
    for (const site of this.sites) hush(site);
  }

  /** Wołać co klatkę. */
  update(dtS: number): void {
    for (const { view, smoke, destroyed, gun } of this.sites) {
      view.update(dtS);
      gun?.update(dtS, view.pivot);
      smokeAt.copy(view.object.position).y += SMOKE_ABOVE_M;
      smoke.update(this.effects, destroyed ? GROUND_FIRE_TIER : null, smokeAt, dtS);
    }
  }
}

function hush(site: GunSite): void {
  site.gun?.dispose();
  site.gun = null;
}
