import type { EntitySnapshot } from '@air-combat/shared';
import { cycleValue } from '../menu/menu-nav';

// Mecz oglądany na żywo: który samolot widać i kiedy przejść na następny; bez DOM i bez sceny.

/** Tyle [s] kamera zostaje przy straconym samolocie, zanim sama przejdzie do następnego. */
export const LINGER_S = 5;

export class LiveView {
  /** Samoloty z ostatniego snapshotu. */
  entities: readonly EntitySnapshot[] = [];
  private id = -1;
  private lostForS = 0;

  /** -1 = nie ma jeszcze ani jednego samolotu. */
  get viewedId(): number {
    return this.id;
  }

  set viewedId(id: number) {
    this.id = id;
    this.lostForS = 0;
  }

  get viewed(): EntitySnapshot | null {
    return this.entities.find((e) => e.id === this.id) ?? null;
  }

  /** Następny samolot, który jeszcze lata; gdy nie lata żaden, następny w ogóle. */
  changePilot(step: -1 | 1): void {
    const flying = this.entities.filter((e) => e.life === 'alive');
    const ids = (flying.length > 0 ? flying : this.entities).map((e) => e.id);
    // oglądany mógł już spaść: bez niego na liście każdy krok zaczynałby od początku
    this.viewedId = cycleValue([...new Set([...ids, this.id])].sort((a, b) => a - b), this.id, step);
  }

  /** Co klatkę; `flies` = czy samolot lata na ekranie, bo snapshot wyprzedza obraz. */
  update(dtS: number, flies: (id: number) => boolean): void {
    if (this.entities.length === 0) return;
    if (!this.viewed) this.changePilot(1); // na początku i gdy pilot wyszedł z pokoju
    this.lostForS = flies(this.id) ? 0 : this.lostForS + dtS;
    if (this.lostForS >= LINGER_S && this.entities.some((e) => e.id !== this.id && e.life === 'alive')) this.changePilot(1);
  }
}
