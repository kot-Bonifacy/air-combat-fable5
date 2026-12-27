import {
  PHYSICS_HZ,
  decodeSnapshot,
  type EntitySnapshot,
  type GameEvent,
  type KillEvent,
  type Recording,
  type RoomPlayer,
  type StandingsMessage,
} from '@air-combat/shared';
import { blendPoses, type InterpolatedState } from '../net/interpolation';

// Oś czasu powtórki: chwila odtwarzania, samoloty i zdarzenia z nagrania; bez DOM i bez sceny. Zdarzenia dzieją się razem ze
// snapshotem, po którym serwer je wysłał, więc iskry pojawiają się na samolocie dokładnie tam, gdzie wtedy był.

export interface KillMark {
  timeS: number;
  kill: KillEvent;
}

export class ReplayTimeline {
  readonly durationS: number;
  readonly kills: KillMark[] = [];
  private clockS = 0;
  /** Ostatni snapshot, który już był. */
  private index = -1;
  private nextEvent = 0;
  private nextControl = 0;
  private current: EntitySnapshot[] = [];
  private following: EntitySnapshot[] = [];
  private lastStandings: StandingsMessage | null = null;
  /** Wszyscy, którzy byli w walce, także ci, którzy z niej wyszli. */
  private readonly players = new Map<number, RoomPlayer>();

  constructor(private readonly recording: Recording) {
    if (recording.snapshots.length === 0) throw new Error('nagranie bez samolotów');
    this.durationS = this.timeOf(recording.snapshots.length - 1);
    for (const { at, value } of recording.events)
      for (const event of value) if (event.kind === 'kill') this.kills.push({ timeS: this.timeOf(at), kill: event });
    this.seek(0);
  }

  get timeS(): number {
    return this.clockS;
  }

  get ended(): boolean {
    return this.clockS >= this.durationS;
  }

  /** Samoloty z ostatniego snapshotu: stan zdrowia, amunicja, typ. */
  get entities(): readonly EntitySnapshot[] {
    return this.current;
  }

  get standings(): StandingsMessage | null {
    return this.lastStandings;
  }

  get roster(): RoomPlayer[] {
    return [...this.players.values()];
  }

  entity(id: number): EntitySnapshot | undefined {
    return this.current.find((e) => e.id === id);
  }

  /** Posuwa czas i oddaje zdarzenia, które właśnie się stały. */
  advance(dtS: number, onEvents: (events: GameEvent[]) => void): void {
    this.clockS = Math.min(this.durationS, this.clockS + dtS);
    const { snapshots, events } = this.recording;
    while (this.index + 1 < snapshots.length && this.timeOf(this.index + 1) <= this.clockS) {
      this.show(this.index + 1);
      for (let e = events[this.nextEvent]; e && e.at <= this.index; e = events[++this.nextEvent]) onEvents(e.value);
    }
  }

  /** Skok do chwili; to, co się wtedy właśnie stało, uznaje za minione. */
  seek(timeS: number): void {
    this.clockS = Math.min(this.durationS, Math.max(0, timeS));
    const { snapshots, events } = this.recording;
    let [lo, hi] = [0, snapshots.length - 1];
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (this.timeOf(mid) <= this.clockS) lo = mid;
      else hi = mid - 1;
    }
    this.index = -1;
    this.nextControl = 0;
    this.lastStandings = null;
    this.players.clear();
    this.show(lo);
    this.nextEvent = 0;
    while ((events[this.nextEvent]?.at ?? Infinity) <= lo) this.nextEvent++;
  }

  /** Stanowiska ogniowe zniszczone do tej chwili. */
  destroyedEmplacements(): Set<number> {
    const out = new Set<number>();
    for (const { value } of this.recording.events.slice(0, this.nextEvent))
      for (const event of value) if (event.kind === 'aaDestroyed') out.add(event.index);
    return out;
  }

  /** Położenie samolotu w bieżącej chwili; false, gdy go wtedy nie było. */
  sample(id: number, out: InterpolatedState): boolean {
    const a = this.entity(id);
    if (!a) return false;
    const b = this.following.find((e) => e.id === id) ?? a;
    const fromS = this.timeOf(this.index);
    const spanS = this.timeOf(Math.min(this.index + 1, this.recording.snapshots.length - 1)) - fromS;
    blendPoses(a, b, spanS > 0 ? Math.min(1, (this.clockS - fromS) / spanS) : 0, out);
    out.extrapolated = false;
    return true;
  }

  private show(index: number): void {
    const { snapshots, controls } = this.recording;
    this.current = index === this.index + 1 && this.following.length > 0 && this.index >= 0 ? this.following : this.decode(index);
    this.following = index + 1 < snapshots.length ? this.decode(index + 1) : [];
    this.index = index;
    for (let c = controls[this.nextControl]; c && c.at <= index; c = controls[++this.nextControl]) {
      if (c.value.t === 'standings') this.lastStandings = c.value;
      else if (c.value.t === 'roomUpdate') for (const p of c.value.players) this.players.set(p.id, p);
    }
  }

  private decode(index: number): EntitySnapshot[] {
    return decodeSnapshot(this.recording.snapshots[index]!.view).entities;
  }

  private timeOf(index: number): number {
    const { snapshots } = this.recording;
    return ((snapshots[index]?.tick ?? 0) - (snapshots[0]?.tick ?? 0)) / PHYSICS_HZ;
  }
}
