import type { Vector3 } from 'three';
import { EMPLACEMENT_POINTS, type GameEvent, type StandingsMessage } from '@air-combat/shared';
import { criticalZoneLabel } from '../damage-hud';
import { lossLine, type Loss } from '../hud/kill-feed';
import type { Pilots } from '../hud/standings-view';
import { t } from '../i18n';
import type { Battlefield } from './battlefield';
import type { Match } from './match';

// Zdarzenia walki od serwera albo z nagrania: strzały, trafienia, straty, stanowiska AA. Klient tylko je pokazuje. Strzelec nie
// dostaje znacznika ani dźwięku trafienia: widzi je na samolocie wroga (iskry, wybuch, dziury, dym).

export class BattleEvents {
  constructor(
    private readonly field: Battlefield,
    private readonly pilots: Pilots,
    private readonly cameraPos: Vector3,
  ) {}

  /** `quiet` = bez dźwięku, przy przewijaniu powtórki. */
  play(match: Match, events: readonly GameEvent[], quiet = false): void {
    const { field, cameraPos } = this;
    const { gunfire, gunSites } = field;
    const { fleet, own } = match;
    for (const ev of events) {
      switch (ev.kind) {
        case 'muzzle': {
          const from = fleet.get(ev.ownerId);
          if (!from) break;
          gunfire.volley(ev.ownerId, from.type, from, ev.seed, ev.groupShots, cameraPos);
          from.noteShot();
          break;
        }
        case 'hit': {
          if (ev.victimId === own?.id) field.audio.hitTaken(ev.cannon); // słyszy tylko trafiony
          const victim = fleet.get(ev.victimId);
          const shooterPos = fleet.get(ev.shooterId)?.object.position ?? null;
          if (victim) gunfire.hit(ev.shooterId, victim, victim.type, ev.zone, ev.cannon, shooterPos);
          break;
        }
        case 'kill':
          this.lose(match, ev);
          break;
        case 'aaFire':
          gunSites.volley(ev.index, ev.seed, ev.shots, ev.dir, cameraPos);
          if (!quiet) gunSites.rattle(ev.index);
          break;
        case 'aaDestroyed':
          gunSites.setDestroyed(ev.index, true);
          if (ev.killerId === own?.id) match.note(t('feed.emplacement', { points: EMPLACEMENT_POINTS }));
          break;
      }
    }
  }

  /** Stanowiska z tabeli wyników: dla dołączających w trakcie i na wypadek zgubionego zdarzenia. */
  syncGunSites({ aaDestroyed }: StandingsMessage): void {
    aaDestroyed.forEach((destroyed, i) => this.field.gunSites.setDestroyed(i, destroyed));
  }

  private lose(match: Match, loss: Loss): void {
    const { victimId, cause } = loss;
    if (victimId === match.own?.id) match.death.noteKill(cause, match.ownView ? criticalZoneLabel(match.ownView.damage) : null);
    match.note(lossLine(loss, (id) => this.pilots.nameOf(id), match));
    // rozbity o ziemię wybucha dopiero przy uderzeniu (`PlaneView`)
    if (cause !== 'ground') match.fleet.get(victimId)?.burst();
  }
}
