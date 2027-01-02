import type { Vector3 } from 'three';
import {
  MATCH_LIVES,
  type EntitySnapshot,
  type MatchEndedMessage,
  type MatchMode,
  type PilotCommand,
  type PlaneType,
  type Snapshot,
  type StandingRow,
  type StandingsMessage,
} from '@air-combat/shared';
import type { WindVoice } from '../audio/voices';
import { SnapshotInterpolator } from '../net/interpolation';
import type { PlaneModel } from '../plane-mesh';
import type { LiveView } from '../replay/live-view';
import type { ReplaySession } from '../replay/replay-session';
import { Fleet, type MotionSource } from './fleet';
import { OwnDeath, Spectator } from './own-death';
import { OwnPlane } from './own-plane';
import type { PlaneStage, PlaneView } from './plane-view';

// Wszystko, co żyje jeden mecz albo jedną powtórkę. Wejście tworzy nowy obiekt, a wyjście go zamyka, więc nic nie przechodzi
// dalej i nie ma listy pól do zerowania.

/** Jak gracz bierze udział: leci, ogląda na żywo albo ogląda powtórkę. */
export type Seat = { kind: 'pilot'; id: number } | { kind: 'live'; view: LiveView } | { kind: 'replay'; session: ReplaySession };

/** Koniec meczu, zanim gracz zamknie tabelę. */
export interface MatchEnd {
  msg: MatchEndedMessage;
  localId: number | null;
  localFaction: number | null;
}

interface KillFeedLine {
  text: string;
  ageS: number;
}

/** Tyle [s] wisi wiersz na liście strat i tyle wierszy naraz. */
export const KILL_FEED_TTL_S = 6;
const KILL_FEED_MAX = 5;

export class Match {
  readonly fleet: Fleet;
  readonly interpolator = new SnapshotInterpolator();
  /** null = gracz tylko ogląda. */
  readonly own: OwnPlane | null;
  readonly death = new OwnDeath();
  readonly spectator: Spectator;
  /** Kto jest „mną” na listach i w kolorach: w powtórce ten, kim gracz wtedy leciał, a widz nie ma nikogo. */
  readonly meId: number | null;

  standings: StandingsMessage | null = null;
  mode: MatchMode = 'ffa';
  /** Własna strona; w walce każdy z każdym własny numer, null = widz albo jeszcze nie wiadomo. */
  faction: number | null = null;
  readonly killFeed: KillFeedLine[] = [];

  end: MatchEnd | null = null;
  /** Ekran wyników już się pokazał; odtąd Tab go chowa i przywraca. */
  resultsShown = false;

  cameraMode: 'pościgowa' | 'orbitalna' = 'pościgowa';
  /** Za czym kamera leciała w poprzedniej klatce; skok znaczy zawinięcie mapy albo innego pilota. */
  followed: Vector3 | null = null;

  private readonly others: MotionSource;
  private readonly factions = new Map<number, number>();
  private readonly remotes: EntitySnapshot[] = [];
  private wind: WindVoice | null = null;

  constructor(
    private readonly stage: PlaneStage,
    private readonly seat: Seat,
    command: PilotCommand,
    createModel?: (type: PlaneType) => PlaneModel,
  ) {
    this.fleet = new Fleet(stage, createModel);
    this.own = seat.kind === 'pilot' ? new OwnPlane(seat.id, command, stage.map) : null;
    this.meId = seat.kind === 'pilot' ? seat.id : seat.kind === 'replay' ? seat.session.summary.youId : null;
    this.others = seat.kind === 'replay' ? seat.session.line : this.interpolator;
    this.spectator = new Spectator(this.fleet, (id) => this.canSpectate(id));
  }

  get live(): LiveView | null {
    return this.seat.kind === 'live' ? this.seat.view : null;
  }

  get replay(): ReplaySession | null {
    return this.seat.kind === 'replay' ? this.seat.session : null;
  }

  /** Własny samolot na scenie; do pierwszego snapshotu go nie ma. */
  get ownView(): PlaneView | undefined {
    return this.fleet.get(this.own?.id ?? null);
  }

  get spectating(): boolean {
    return this.death.state === 'spectating';
  }

  /** Na który samolot gracz patrzy. */
  get viewedId(): number | null {
    return this.replay?.viewedId ?? this.live?.viewedId ?? (this.spectating ? this.spectator.targetId : null) ?? this.own?.id ?? null;
  }

  /** Ułamek [0..1] samolotów z wczytanym modelem 3D; bez niego widać bryłę zastępczą. */
  get planesLoaded(): number {
    const { loadedFrac } = this.fleet;
    return this.own && !this.own.predictor.ready ? Math.min(loadedFrac, 0.99) : loadedFrac; // nie wiadomo jeszcze, gdzie lecimy
  }

  /** Oddaje stan własnego samolotu, gdy serwer przysłał go pierwszy raz. */
  ingest(snap: Snapshot): EntitySnapshot | null {
    let first: EntitySnapshot | null = null;
    this.remotes.length = 0;
    for (const entity of snap.entities) {
      if (!entity.isLocal) this.remotes.push(entity);
      else if (this.own?.reconcile(entity, snap.ackSeq)) first = entity;
    }
    if (this.live) this.live.entities = snap.entities;
    this.interpolator.ingest(snap.serverTick, this.remotes);
    this.fleet.sync(snap.entities);
    return first;
  }

  /** Klatka meczu na żywo; `alpha` = ułamek kroku, którego predykcja jeszcze nie policzyła. Oddaje zmianę losu gracza. */
  advance(dtS: number, alpha: number): 'lost' | 'respawned' | null {
    const { own, death, spectator } = this;
    own?.predictor.updateRender(dtS, alpha);
    this.interpolator.update(dtS);
    this.movePlanes(dtS, false);
    if (!own?.predictor.ready) return null;
    const change = death.update(dtS, own.predictor.sim.state, own.config, this.stage.map);
    if (change) spectator.forget();
    return change;
  }

  /** Samoloty na scenie: położenie, uszkodzenia, wraki i dźwięk. W meczu i w powtórce to samo. */
  movePlanes(dtS: number, quiet: boolean): void {
    const { spectator } = this;
    const watchedId = this.spectating ? spectator.targetId : null; // przed ruchem: kto spada w tej klatce, tego jeszcze widać
    this.fleet.update(dtS, this.others, this.own, quiet);
    spectator.valid = watchedId !== null && this.others.sample(watchedId, spectator.pose);
  }

  /** Świst powietrza i drgania własnego samolotu; cichną, gdy gracz nie leci. */
  updateWind(): void {
    const { own, stage } = this;
    if (!own || !stage.audio.ready) return;
    this.wind ??= stage.audio.createWind();
    const { state, stallEffects } = own.predictor.sim;
    this.wind.update(state.iasMs, stallEffects.buffetIntensity, !this.spectating && state.life === 'alive');
  }

  applyStandings(msg: StandingsMessage): void {
    this.standings = msg;
    this.mode = msg.mode;
    this.faction = null;
    this.factions.clear();
    for (const { id, faction } of msg.rows) {
      this.factions.set(id, faction);
      if (id === this.meId) this.faction = faction;
    }
  }

  factionOf(id: number): number | undefined {
    return this.factions.get(id);
  }

  /**
   * Samolot stracony na dobre. Spadający wrak jeszcze walczy, ale po końcu meczu (`atEnd`) serwer nie wysyła już snapshotów i ostatni
   * zestrzelony zostałby w tej fazie na zawsze, więc liczą się same straty.
   */
  isLost({ id, deaths }: StandingRow, atEnd = false): boolean {
    const life = this.fleet.get(id)?.life;
    return deaths >= MATCH_LIVES && (atEnd || (life !== 'alive' && life !== 'dying'));
  }

  note(text: string): void {
    this.killFeed.push({ text, ageS: 0 });
    if (this.killFeed.length > KILL_FEED_MAX) this.killFeed.shift();
  }

  ageKillFeed(dtS: number): void {
    for (const line of this.killFeed) line.ageS += dtS;
    while (this.killFeed[0] && this.killFeed[0].ageS >= KILL_FEED_TTL_S) this.killFeed.shift();
  }

  /** Wyniki pokażą się dopiero, gdy `resultsDue`. */
  finish(msg: MatchEndedMessage): void {
    // tabela w tej wiadomości jest nowsza niż ostatnia rozesłana
    const localFaction = msg.rows.find((r) => r.id === this.meId)?.faction ?? this.faction;
    this.end = { msg, localId: this.meId, localFaction };
  }

  get resultsDue(): boolean {
    return this.end !== null && !this.resultsShown && this.death.settled;
  }

  /** Usuwa samoloty i zatrzymuje pętle dźwięku: żadna nie kończy się sama. */
  dispose(): void {
    this.fleet.clear();
    this.wind?.dispose();
    this.wind = null;
  }

  /** Obcy i żywy, a w drużynie tylko swój, dopóki gracz ma kogoś ze swoich w składzie. */
  private canSpectate(id: number): boolean {
    if (id === this.own?.id || !this.fleet.get(id)?.alive) return false;
    return !this.hasTeammates() || this.factions.get(id) === this.faction;
  }

  private hasTeammates(): boolean {
    if (this.mode !== 'team') return false;
    for (const [id, faction] of this.factions) if (id !== this.own?.id && faction === this.faction) return true;
    return false;
  }
}
