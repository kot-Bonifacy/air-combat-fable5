import type { PlaneState } from '../physics/state';
import { toroidalDistanceSqM } from '../world/arena';
import type { BotDifficulty } from './difficulty';

// Zawahanie bota po dostrzeżeniu wroga: przez `noticeDelayS` od pojawienia się w zasięgu wzroku wróg nie jest dla niego
// celem, więc bot robi dalej to, co robił. Wróg w promieniu oceny zagrożeń jest zauważony od razu (docs/bot-as-v2.md, D1).

/** Wróg niewidziany tak długo [s] zaskakuje bota od nowa; krótsze wyjście poza zasięg nie powtarza zawahania. */
const FORGET_S = 10;

interface Contact {
  seenS: number;
  unseenS: number;
}

export class Sighting {
  private readonly contacts = new Map<PlaneState, Contact>();

  constructor(private readonly difficulty: BotDifficulty) {}

  reset(): void {
    this.contacts.clear();
  }

  /** Wołać raz na decyzję, przed wyborem celu. `sightRangeM` = zasięg wzroku. */
  update(self: PlaneState, enemies: readonly PlaneState[], sightRangeM: number, dtS: number): void {
    if (this.difficulty.noticeDelayS <= 0) return;
    for (const contact of this.contacts.values()) contact.unseenS += dtS;
    for (const enemy of enemies) {
      if (enemy.life !== 'alive') continue;
      const distSqM = toroidalDistanceSqM(self.position, enemy.position);
      if (distSqM > sightRangeM * sightRangeM) continue;
      let contact = this.contacts.get(enemy);
      if (contact) {
        contact.seenS += dtS;
        contact.unseenS = 0;
      } else {
        contact = { seenS: 0, unseenS: 0 };
        this.contacts.set(enemy, contact);
      }
      if (distSqM < this.difficulty.awarenessRangeM ** 2) contact.seenS = Math.max(contact.seenS, this.difficulty.noticeDelayS);
    }
    for (const [enemy, contact] of this.contacts) if (contact.unseenS > FORGET_S) this.contacts.delete(enemy);
  }

  hasNoticed(enemy: PlaneState): boolean {
    const delayS = this.difficulty.noticeDelayS;
    // margines na sumowanie kroków: 20 × 0,1 s ma dać 2 s, a nie odrobinę mniej
    return delayS <= 0 || (this.contacts.get(enemy)?.seenS ?? -1) >= delayS - 1e-6;
  }
}
