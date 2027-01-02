import {
  MAX_EVENTS_PER_FRAME,
  encodeEvents,
  encodeSnapshot,
  eventsByteLength,
  snapshotByteLength,
  totalAmmo,
  type ControlMessage,
  type GameEvent,
  type SnapshotEntitySource,
} from '@air-combat/shared';
import type { Seats } from './seats';
import type { RoomMember } from './server-player';

// Rozsyłka z pokoju: wiadomości JSON, snapshoty i zdarzenia walki do graczy, obserwatorów i rejestratora.

/** Snapshot rejestratora i obserwatorów nie oznacza żadnego samolotu jako własnego. */
const NO_LOCAL_PLANE = -1;

export class Broadcast {
  /** Rejestrator walki (fight-recording.ts): dostaje to samo co gracze; null = wyłączony. */
  recorder: RoomMember | null = null;
  /** Bufor źródeł snapshotu — przebudowywany przy zmianie składu (zero alokacji per tick). */
  private snapshotSources: SnapshotEntitySource[] = [];
  /** Zdarzenia walki uzbierane w tej klatce, rozsyłane razem ze snapshotem (binarnie). */
  private pendingEvents: GameEvent[] = [];
  /** Bufor wyjściowy ramki EVENT (alokowany leniwie pod największą paczkę). */
  private eventScratch = new Uint8Array(0);

  constructor(private readonly seats: Seats) {}

  queueEvent(ev: GameEvent): void {
    // cap obronny: przy realnych kadencjach nieosiągalny, ale chroni ramkę EVENT (count u8)
    if (this.pendingEvents.length < MAX_EVENTS_PER_FRAME) this.pendingEvents.push(ev);
  }

  clearEvents(): void {
    this.pendingEvents.length = 0;
  }

  /** Wołać po każdej zmianie składu albo samolotu: źródła trzymają żywe referencje do stanu encji. */
  rebuildSources(): void {
    this.snapshotSources = [...this.seats.players.values()].map((p) => {
      // grupa wtórna (np. działko 20 mm MG FF w Bf 109) — osobny licznik w HUD (protokół v5).
      // Spitfire ma jedną grupę → fireSecondary=null, ammoSecondaryMax=0 (klient pomija licznik).
      const secGroup = p.plane.armament.groups[1];
      const secFire = p.fire.groups[1];
      return {
        id: p.id,
        state: p.sim.state,
        health: p.health,
        // żywe referencje (state/health/fire) — pole `ammoRemaining` mutuje się co tick, więc snapshot
        // zawsze koduje aktualny stan bez przebudowy źródeł. ammoMax/planeType per gracz (faza 19b);
        // przy zmianie typu applyPlaneSelection przebudowuje źródła (świeże ref fire/health + ammoMax).
        fire: p.fire,
        ammoMax: totalAmmo(p.plane.armament),
        fireSecondary: secGroup && secFire ? secFire : null,
        ammoSecondaryMax: secGroup ? secGroup.ammoPerGun * secGroup.muzzles.length : 0,
        planeType: p.planeType,
        // uszkodzenia (v8): żywe referencje — `damageLevelsBuf` mutuje refreshDamageLevels co tick
        // (krok 0 step()), `p.damage` niesie bieżący onFire. Snapshot koduje aktualne poziomy bez
        // przebudowy źródeł; przy zmianie typu applyPlaneSelection przebudowuje (świeże ref damage).
        damage: { levels: p.damageLevelsBuf, fire: p.damage },
        service: p.service,
      };
    });
  }

  /** Źródła do zakodowania snapshotu (referencje do żywych stanów — bez kopii). */
  entities(): readonly SnapshotEntitySource[] {
    return this.snapshotSources;
  }

  /** Rozsyła wiadomość lobby (JSON) do wszystkich podłączonych członków. */
  sendControl(msg: ControlMessage): void {
    for (const seat of this.seats.all()) seat.member?.sendControl(msg);
    this.recorder?.sendControl(msg);
  }

  /**
   * Koduje i rozsyła snapshot do podłączonych członków (ack i flaga „własny" są per-gracz).
   * `scratch` to współdzielony bufor serwera — wysyłamy świeżą kopię (ws może buforować).
   */
  sendSnapshots(tick: number, scratch: Uint8Array): void {
    const view = new DataView(scratch.buffer);
    const entities = this.snapshotSources;
    for (const player of this.seats.players.values()) {
      if (!player.member) continue;
      const len = encodeSnapshot(view, tick, player.lastProcessedSeq, player.id, entities);
      player.member.sendSnapshotBytes(scratch.slice(0, len));
    }
    if (this.recorder || this.seats.observers.size > 0) {
      const len = encodeSnapshot(view, tick, 0, NO_LOCAL_PLANE, entities);
      for (const { member } of this.seats.observers.values()) member?.sendSnapshotBytes(scratch.slice(0, len));
      this.recorder?.sendSnapshotBytes(scratch.slice(0, len));
    }
    this.flushEvents();
  }

  /**
   * Rozsyła zdarzenia walki uzbierane od ostatniej wysyłki jako jedną ramkę EVENT
   * (binarnie, ten sam kanał co snapshot — klient rozróżnia po pierwszym bajcie). Paczka
   * jest BROADCASTOWA (jeden bufor dla wszystkich); klient filtruje po id. Czyści kolejkę.
   */
  private flushEvents(): void {
    const events = this.pendingEvents;
    if (events.length === 0) return;
    const need = eventsByteLength(events);
    if (this.eventScratch.byteLength < need) this.eventScratch = new Uint8Array(need);
    const len = encodeEvents(new DataView(this.eventScratch.buffer), events);
    for (const { member } of this.seats.all()) member?.sendSnapshotBytes(this.eventScratch.slice(0, len));
    this.recorder?.sendSnapshotBytes(this.eventScratch.slice(0, len));
    events.length = 0;
  }

  /** Rozmiar bufora snapshotu potrzebny dla bieżącego składu. */
  get snapshotCapacityBytes(): number {
    return snapshotByteLength(this.seats.players.size);
  }
}
