import { createHash, type Hash } from 'node:crypto';
import {
  createIsland,
  FIXED_DT_S,
  MAX_PLAYERS_PER_ROOM,
  MSG_EVENT,
  PHYSICS_HZ,
  SNAPSHOT_HZ,
  STANDINGS_BROADCAST_HZ,
  createRng,
  decodeEvents,
  decodeSnapshot,
  planeConfigOf,
  snapshotByteLength,
  type ControlMessage,
  type DamageState,
  type InputFrame,
  type PlaneState,
  type RoomState,
  type SnapshotEntitySource,
} from '@air-combat/shared';
import { Vector3 } from 'three';
import { GameRoom, type RoomMember } from './game-room';

// Złoty mecz (docs/refaktoryzacja-v2.md, S2): pokój prowadzony z ziarna, a wszystko, co z niego wychodzi (bajty i JSON do graczy,
// obserwatora i rejestratora, logi), wpada do jednego skrótu razem z dokładnym stanem samolotów. Skrót po każdym etapie meczu mówi, gdzie zaczęła się różnica.

const NOSE = new Vector3(0, 0, 1);
const WINDOW_TICKS = { snapshot: PHYSICS_HZ / SNAPSHOT_HZ, standings: PHYSICS_HZ / STANDINGS_BROADCAST_HZ };

type Steering = Omit<InputFrame, 'sequence' | 'ackServerTick'>;

const NEUTRAL: Steering = {
  throttle: 0.9, pitchUp: 0, rollRight: 0, yawRight: 0, fire: false, wep: false, flaps: 0, gear: false, aimX: 0, aimY: 0, aimZ: 1,
};

interface Pilot {
  readonly id: number;
  readonly token: string;
  readonly rng: () => number;
  /** Stery na ten tick; null = lot z ziarna. */
  script: (() => Partial<Steering>) | null;
  sequence: number;
  steering: Steering;
  /** Tick, w którym lot z ziarna zmienia zdanie. */
  nextChange: number;
  /** Do tego ticku pilot nic nie wysyła: nie ma łącza albo dopiero wczytuje grę. */
  silentUntil: number;
}

export class GoldenMatch {
  readonly room: GameRoom;
  /** Co naprawdę wystąpiło, odczytane z tego, co pokój wysłał. */
  readonly seen = new Set<string>();
  /** Skrót wszystkiego od początku meczu do końca każdego etapu. */
  readonly fingerprints: string[] = [];
  readonly errors: string[] = [];
  private readonly hash: Hash = createHash('sha256');
  private readonly pilots = new Map<number, Pilot>();
  /** Samoloty, które nie mogą zginąć przed swoim etapem. */
  private readonly shielded = new Set<number>();
  private readonly held = new Map<number, () => void>();
  private readonly scratch = new Uint8Array(snapshotByteLength(MAX_PLAYERS_PER_ROOM));
  private readonly lateJoiners = new Set<number>();
  private roomState: RoomState = 'waiting';
  private ticks = 0;

  constructor(seed: number) {
    const log = (channel: string) => (text: string) => this.write(channel, text);
    this.room = new GameRoom('ZLOT', createIsland(seed), (msg) => (this.errors.push(msg), log('błąd')(msg)), log('log'));
    this.room.recorder = this.member('rejestrator');
  }

  get nowMs(): number {
    return (this.ticks * 1000) / PHYSICS_HZ;
  }

  stage(name: string, play: () => void): void {
    play();
    this.fingerprints.push(`${name} ${this.hash.copy().digest('hex').slice(0, 12)}`);
  }

  /** Odbiorca, którego wszystkie wiadomości liczą się do skrótu. */
  member(name: string): RoomMember {
    return {
      sendControl: (msg) => {
        this.write(name, JSON.stringify(msg));
        this.noteControl(msg);
      },
      sendSnapshotBytes: (bytes) => {
        this.write(name, bytes);
        // rejestrator dostaje wszystko, więc treść wystarczy czytać u niego
        if (name === 'rejestrator') this.noteBytes(bytes);
      },
      close: () => this.write(name, 'zamknięte'),
    };
  }

  join(nick: string): number {
    const late = this.room.state === 'playing';
    const id = this.room.addPlayer(nick, nick, this.member(nick));
    this.pilots.set(id, { id, token: nick, rng: createRng(id + 77), script: null, sequence: 0, steering: NEUTRAL, nextChange: 0, silentUntil: 0 });
    if (late) this.lateJoiners.add(id);
    return id;
  }

  observe(nick: string): number {
    return this.room.addObserver(nick, nick, this.member(nick));
  }

  drop(id: number): void {
    this.room.detachMember(id, this.nowMs);
    this.pilot(id).silentUntil = Infinity;
  }

  comeBack(id: number): void {
    const pilot = this.pilot(id);
    if (!this.room.reconnectByToken(pilot.token, this.member(`${pilot.token} po powrocie`))) throw new Error('powrót nieudany');
    pilot.sequence = 0; // klient po odświeżeniu strony liczy od nowa
    pilot.silentUntil = this.room.tick + 20;
    if (this.room.state === 'playing') this.seen.add('powrót do meczu');
  }

  steer(id: number, script: (() => Partial<Steering>) | null): void {
    this.pilot(id).script = script;
  }

  shield(...ids: number[]): void {
    for (const id of ids) this.shielded.add(id);
  }

  unshield(id: number): void {
    this.shielded.delete(id);
  }

  /** Trzyma samolot w miejscu, aż `free` go puści. */
  hold(id: number, at: Vector3, toward: Vector3, speedMs = 120): void {
    this.held.set(id, () => this.place(id, at, toward, speedMs));
  }

  free(id: number): void {
    this.held.delete(id);
  }

  place(id: number, at: Vector3, toward: Vector3, speedMs = 120): void {
    const s = this.state(id);
    if (s.life !== 'alive') return;
    const nose = toward.clone().sub(at).normalize();
    s.position.copy(at);
    s.orientation.setFromUnitVectors(NOSE, nose);
    s.velocity.copy(nose).multiplyScalar(speedMs);
    s.angularRates.pitch = s.angularRates.roll = s.angularRates.yaw = 0;
  }

  entity(id: number): SnapshotEntitySource {
    const entity = this.room.snapshotEntities().find((e) => e.id === id);
    if (!entity) throw new Error(`brak samolotu ${String(id)}`);
    return entity;
  }

  state(id: number): PlaneState {
    return this.entity(id).state;
  }

  damage(id: number): DamageState {
    return this.entity(id).damage.fire as DamageState; // źródło snapshotu trzyma cały stan uszkodzeń, typ zawęża go do pożaru
  }

  /** Gra do `until`, najwyżej tyle sekund. Bez warunku gra tyle, ile podano. */
  play(seconds: number, until?: () => boolean): void {
    for (let t = 0; t < seconds * PHYSICS_HZ; t++) {
      this.tick();
      if (until?.()) return;
    }
    if (until) throw new Error(`po ${String(seconds)} s warunek nadal niespełniony: ${until.toString()}`);
  }

  private tick(): void {
    const { room } = this;
    this.ticks++;
    if (room.state === 'playing') {
      for (const id of this.shielded) this.repair(id);
      for (const hold of this.held.values()) hold();
      for (const pilot of this.pilots.values()) this.sendInput(pilot);
    }
    room.step(FIXED_DT_S);
    for (const token of room.pruneExpiredReconnects(this.nowMs, 60_000)) {
      this.write('wygasł', token);
      this.seen.add('wygaśnięcie miejsca');
      for (const { id, token: own } of this.pilots.values()) if (own === token) this.forget(id);
    }
    if (this.ticks % WINDOW_TICKS.snapshot === 0) {
      room.sendSnapshots(this.scratch);
      this.writeExactState();
    }
    if (this.ticks % WINDOW_TICKS.standings === 0) room.broadcastStandings();
  }

  private forget(id: number): void {
    this.pilots.delete(id);
    this.held.delete(id);
    this.shielded.delete(id);
  }

  private pilot(id: number): Pilot {
    const pilot = this.pilots.get(id);
    if (!pilot) throw new Error(`brak pilota ${String(id)}`);
    return pilot;
  }

  private repair(id: number): void {
    const { health, planeType } = this.entity(id);
    const damage = this.damage(id);
    health.hp = health.maxHp;
    planeConfigOf(planeType).zones.forEach((zone, i) => (damage.zoneHp[i] = zone.maxHp));
    damage.onFire = false;
  }

  /** Zwykle jeden input na tick, czasem żaden albo dwa, jak przy dwóch niezgranych zegarach. */
  private sendInput(pilot: Pilot): void {
    const { rng, script } = pilot;
    const late = rng();
    if (this.room.tick < pilot.silentUntil) return;
    const ackServerTick = Math.max(0, this.room.tick - 4 - Math.floor(rng() * 9));
    if (script) pilot.steering = { ...NEUTRAL, ...script() };
    else if (this.room.tick >= pilot.nextChange) this.changeMind(pilot);
    const count = late < 0.04 ? 0 : late < 0.08 ? 2 : 1;
    for (let i = 0; i < count; i++) this.room.applyInput(pilot.id, { ...pilot.steering, sequence: ++pilot.sequence, ackServerTick });
  }

  /** Lot z ziarna: goni najbliższy samolot i strzela albo kręci bez celu, trochę myszą, trochę klawiaturą. */
  private changeMind(pilot: Pilot): void {
    const { rng } = pilot;
    pilot.nextChange = this.room.tick + 6 + Math.floor(rng() * 40);
    const own = this.state(pilot.id).position;
    const aim = new Vector3(rng() - 0.5, (rng() - 0.5) * 0.6, rng() - 0.5);
    const chase = rng() < 0.75;
    if (chase) {
      let best = Infinity;
      for (const { id, state } of this.room.snapshotEntities()) {
        const d = state.position.distanceTo(own);
        if (id === pilot.id || state.life !== 'alive' || d >= best) continue;
        best = d;
        aim.copy(state.position).sub(own).addScaledVector(state.velocity, d / 800);
      }
    }
    aim.normalize();
    if (own.y < 600) aim.setY(0.4).normalize();
    const keyboard = own.y > 900 && rng() < 0.15;
    pilot.steering = {
      throttle: 0.6 + rng() * 0.4,
      pitchUp: keyboard ? rng() * 2 - 1 : 0,
      rollRight: keyboard ? rng() * 2 - 1 : 0,
      yawRight: keyboard ? rng() - 0.5 : 0,
      fire: chase && rng() < 0.6,
      wep: rng() < 0.2,
      flaps: rng() < 0.1 ? 1 : 0,
      gear: rng() < 0.05,
      aimX: aim.x,
      aimY: aim.y,
      aimZ: aim.z,
    };
  }

  private write(channel: string, data: string | Uint8Array): void {
    this.hash.update(`\n${channel} ${String(data.length)}:`);
    this.hash.update(data);
  }

  /** Snapshot zaokrągla wytrzymałość do kilku poziomów, więc drobna różnica wyszłaby dopiero po minucie albo wcale. */
  private writeExactState(): void {
    for (const { id, state, health } of this.room.snapshotEntities()) {
      const { zoneHp, fireTimerS } = this.damage(id);
      const exact = [...state.position.toArray(), state.engineHeatFrac, health.hp, ...zoneHp, fireTimerS, this.room.overheatAccumOf(id)];
      this.hash.update(new Float64Array(exact));
    }
  }

  private noteControl(msg: ControlMessage): void {
    const { seen } = this;
    if (msg.t === 'matchStarted') seen.add(`tryb ${this.room.mode}`);
    if (msg.t === 'matchEnded') seen.add(`koniec ${msg.reason}`);
    if (msg.t !== 'roomUpdate') return;
    if (this.roomState === 'ended' && msg.state === 'playing') seen.add('rewanż');
    if (this.roomState === 'playing' && msg.state === 'waiting') seen.add('przerwanie');
    this.roomState = msg.state;
    if (msg.state === 'playing') {
      for (const p of msg.players) if (p.isBot) seen.add(`bot ${String(p.botDifficulty)}`);
      if (msg.observers.length > 0) seen.add('obserwator');
    }
  }

  private noteBytes(bytes: Uint8Array): void {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const { seen } = this;
    if (bytes[0] === MSG_EVENT) {
      for (const event of decodeEvents(view)) seen.add(event.kind === 'kill' ? `strata ${event.cause}` : event.kind);
      return;
    }
    for (const e of decodeSnapshot(view).entities) {
      if (e.damage.onFire) seen.add('pożar');
      if (e.servicing) seen.add('obsługa na lotnisku');
      if (e.life === 'alive' && this.lateJoiners.has(e.id)) seen.add('dołączenie w trakcie');
    }
  }
}
