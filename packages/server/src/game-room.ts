import {
  MATCH_LIVES,
  MAX_PLAYERS_PER_ROOM,
  ZONE_COUNT,
  createTerrain,
  zoneLevels,
  zoneRoleIndex,
  type ChatMessage,
  type ControlMessage,
  type DifficultyLevel,
  type InputFrame,
  type MatchEndReason,
  type MatchMode,
  type PlaneType,
  type RoomObserver,
  type RoomPlayer,
  type RoomState,
  type RoomSummary,
  type SnapshotEntitySource,
  type StandingRow,
  type Terrain,
  type ZoneRole,
} from '@air-combat/shared';
import { stepAirfieldService } from './airfield-service';
import { BotManager } from './bot-manager';
import { Gunnery } from './combat/gunnery';
import { Losses } from './combat/losses';
import { refreshDamageLevels, stepFireDamage, stepFlapRipDamage, stepFlutterDamage, stepOverheatDamage } from './combat/wear';
import { BotSituation } from './room/bot-situation';
import { Broadcast } from './room/broadcast';
import { Chat } from './room/chat';
import { Lineup } from './room/lineup';
import { MatchFlow, type Verdict } from './room/match-flow';
import { Pilots, queueInput } from './room/pilots';
import { Seats } from './room/seats';
import type { RoomMember, Seat } from './room/server-player';
import { Spawner, restorePlane } from './room/spawn';

export type { RoomMember } from './room/server-player';

// Autorytatywny pokój gry. Faza 8 wprowadziła symulację (niezmiennik nr 5: serwer jest
// autorytetem), faza 10 dokłada maszynę stanów lobby: waiting (poczekalnia, nikt nie lata)
// → playing (mecz, fizyka + snapshoty) → ended. Pokój zna swoich CZŁONKÓW (połączenia),
// żeby rozsyłać im wiadomości lobby (JSON) i snapshoty (binarnie). Faza 11 dokłada WALKĘ:
// pociski symulowane TU (balistyka z shared), hit detection z lag-compensation, HP/kill
// credit po stronie serwera (niezmiennik nr 5), eventy MUZZLE/HIT/KILL do klientów.
// Faza 13 dokłada PĘTLĘ MECZU FFA: zegar meczu i wynik liczone TU (niezmiennik: klient
// tylko wyświetla), koniec przy limicie zestrzeleń albo czasu (shared/world/ffa), tabela
// wyników (standings, JSON poza hot pathem), respawn z ochroną + wyborem miejsca z dala od
// wrogów (shared/world/spawn), rewanż (ended → playing) i auto-powrót ended → waiting.
//
// Tu są pola, kolejność kroków symulacji i publiczne metody; tematy mają własne pliki w room/ i combat/.

export class GameRoom {
  readonly terrain: Terrain;
  state: RoomState = 'waiting';
  /** Tryb meczu (faza 18): 'ffa' (deathmatch + respawn, faza 13) albo 'team' (drużynowy,
   *  eliminacja jak SP). Ustawiany przez lobby przy tworzeniu pokoju; stały przez życie pokoju. */
  mode: MatchMode = 'ffa';
  /** Poziom trudności botów. Ustawiany przy tworzeniu pokoju (lobby) i zmienialny przez HOSTA w
   *  poczekalni (applyRoomSettings). Stosowany przy przebudowie rosteru botów (setBots). */
  difficulty: DifficultyLevel = 'normalny';
  /** Prywatna walka z botami: lista pokoi jej nie pokazuje. */
  hidden = false;
  /** Licznik ticków fizyki (u32 w protokole) — monotoniczny, znacznik snapshotu. */
  tick = 0;
  /** Wynik ostatniego meczu (ekran wyników / diagnostyka). */
  winnerId: number | null = null;
  /** Zwycięska drużyna ostatniego meczu drużynowego (faza 18); null w FFA i przy remisie. */
  winningFaction: number | null = null;
  lastEndReason: MatchEndReason | null = null;

  private readonly seats = new Seats();
  private readonly botManager = new BotManager();
  private readonly broadcast = new Broadcast(this.seats);
  private readonly chat = new Chat(this.seats, this.broadcast);
  private readonly losses = new Losses(this.seats.players, this.broadcast);
  private readonly situation = new BotSituation(this.seats.players, this.botManager, this);
  private readonly spawner = new Spawner(this.seats.players, this.botManager, this, () => this.broadcast.rebuildSources());
  private readonly lineup = new Lineup(this.seats, this.botManager, this.spawner, this);
  private readonly flow = new MatchFlow(this.seats.players, this);
  private readonly gunnery: Gunnery;
  private readonly pilots: Pilots;

  constructor(
    readonly code: string,
    seed?: number,
    private readonly onError?: (msg: string) => void,
    /** Kanał logów informacyjnych (start/koniec meczu) — konsola serwera. */
    private readonly onInfo?: (msg: string) => void,
  ) {
    this.terrain = createTerrain(seed);
    this.gunnery = new Gunnery(this.seats.players, this.botManager, this.terrain, this.broadcast, this.losses);
    this.pilots = new Pilots(code, this.terrain, this.botManager, this.situation, {
      onGroundDeath: (player) => this.losses.onGroundDeath(player),
      respawn: (player) => this.spawner.spawn(player, true),
    });
  }

  /** Rejestrator walki (fight-recording.ts): dostaje to samo co gracze; null = wyłączony. */
  get recorder(): RoomMember | null {
    return this.broadcast.recorder;
  }

  set recorder(recorder: RoomMember | null) {
    this.broadcast.recorder = recorder;
  }

  get hostId(): number | null {
    return this.seats.hostId;
  }

  get playerCount(): number {
    return this.seats.players.size;
  }

  get connectedCount(): number {
    return this.seats.connectedCount;
  }

  get hasFreeSlot(): boolean {
    return this.seats.hasFreeSlot;
  }

  get hasFreeObserverSeat(): boolean {
    return this.seats.hasFreeObserverSeat;
  }

  get humanCount(): number {
    return this.seats.humanCount;
  }

  /** Liczba botów w pokoju — diagnostyka/testy. */
  get botCount(): number {
    return this.botManager.count;
  }

  summary(): RoomSummary {
    return {
      code: this.code,
      playerCount: this.playerCount,
      maxPlayers: MAX_PLAYERS_PER_ROOM,
      state: this.state,
      mode: this.mode,
      observersFull: !this.hasFreeObserverSeat,
    };
  }

  roomObservers(): RoomObserver[] {
    return this.seats.roomObservers();
  }

  roomPlayers(): RoomPlayer[] {
    return this.seats.roomPlayers();
  }

  // --- miejsca i role ---

  /**
   * Dołącza nowego gracza. W 'waiting' samolot dostaje pozycję spoczynkową; w 'playing'
   * (late join) spawnuje się po RESPAWN_DELAY_S (life='dead' z wyzerowanym timerem — pułapka:
   * MVP fazy 10 nie czeka na koniec meczu). Pierwszy gracz w pokoju zostaje hostem.
   */
  addPlayer(nick: string, sessionToken: string, member: RoomMember | null): number {
    const { id } = this.lineup.addHuman(nick, sessionToken, member);
    this.seats.claimHost(id);
    this.broadcast.rebuildSources();
    return id;
  }

  addObserver(nick: string, sessionToken: string, member: RoomMember | null): number {
    return this.seats.addObserver(nick, sessionToken, member);
  }

  /** Zmiana roli w poczekalni; numer, połączenie i rola gospodarza zostają. Bez wolnego miejsca nic się nie zmienia. */
  setObserver(id: number, observe: boolean): void {
    if (this.state !== 'waiting') return;
    const { players, observers } = this.seats;
    const seat = observe ? players.get(id) : observers.get(id);
    if (!seat || (observe ? !this.hasFreeObserverSeat : !this.hasFreeSlot)) return;
    const { nick, sessionToken, member, disconnectedAtMs } = seat;
    if (observe) {
      if (players.get(id)?.isBot) return;
      players.delete(id);
      observers.set(id, { id, nick, sessionToken, member, disconnectedAtMs });
    } else {
      observers.delete(id);
      this.lineup.addHuman(nick, sessionToken, member, id);
    }
    if (this.mode === 'team') this.lineup.assignFactions(); // boty wyrównują składy, jak przy każdej zmianie
    this.lineupChanged();
  }

  /** Dokłada bota; `planeType` wymusza samolot, `team` stawia go w tej drużynie. */
  addBot(difficulty: DifficultyLevel, planeType?: PlaneType, team?: number): number {
    const id = this.lineup.addBot(difficulty, planeType, team);
    this.broadcast.rebuildSources();
    return id;
  }

  detachMember(id: number, nowMs: number, member?: RoomMember): void {
    if (this.seats.detach(id, nowMs, member)) this.broadcastRoomUpdate();
  }

  reconnectByToken(token: string, member: RoomMember): Seat | null {
    const seat = this.seats.reconnect(token, member);
    if (seat) this.broadcastRoomUpdate();
    return seat;
  }

  connectedPilots(): Generator<[pilotId: string, playerId: number | null]> {
    return this.seats.connectedPilots();
  }

  /** Trwałe usunięcie gracza (wyjście z pokoju albo wygaśnięcie okna reconnectu). */
  removePlayer(id: number): void {
    if (!this.seats.remove(id)) return;
    this.botManager.remove(id); // no-op dla człowieka
    this.seatsFreed();
  }

  /** Zwalnia miejsca po wygasłym oknie powrotu i zwraca ich tokeny. */
  pruneExpiredReconnects(nowMs: number, windowMs: number): string[] {
    const tokens = this.seats.pruneExpired(nowMs, windowMs);
    if (tokens.length > 0) this.seatsFreed();
    return tokens;
  }

  private seatsFreed(): void {
    this.broadcast.rebuildSources();
    // ostatni pilot wyszedł, a zostali obserwatorzy: mecz bez samolotów nigdy by się nie skończył
    if (this.playerCount === 0) this.abortMatch();
    this.broadcastRoomUpdate();
  }

  /** Czy gracz o tym id istnieje (np. po reconnect/leave). */
  hasPlayer(id: number): boolean {
    return this.seats.get(id) !== undefined;
  }

  nick(id: number): string | undefined {
    return this.seats.get(id)?.nick;
  }

  isNickTaken(nick: string): boolean {
    return this.seats.isNickTaken(nick);
  }

  // --- skład w poczekalni (room/lineup.ts); wartości są już sprawdzone w connection ---

  selectPlane(id: number, type: PlaneType): void {
    if (this.lineup.selectPlane(id, type)) this.broadcastRoomUpdate();
  }

  selectTeam(id: number, team: number): void {
    if (this.lineup.selectTeam(id, team)) this.broadcastRoomUpdate();
  }

  setReady(id: number, ready: boolean): void {
    if (this.lineup.setReady(id, ready)) this.broadcastRoomUpdate();
  }

  setOffscreenArrows(id: number, enabled: boolean): void {
    if (this.lineup.setOffscreenArrows(id, enabled)) this.broadcastRoomUpdate();
  }

  applyRoomSettings(opts: { mode?: MatchMode; bots?: number; difficulty?: DifficultyLevel }): void {
    if (!this.lineup.applySettings(opts)) return;
    this.lineupChanged();
    // komunikat systemowy na czacie — wszyscy widzą wynegocjowane ustawienia (wspólne ustalanie)
    const modeLabel = this.mode === 'team' ? 'Drużynowy' : 'FFA';
    this.chat.announce(`Ustawienia pokoju: ${modeLabel}, boty ${String(this.botCount)} (${this.difficulty}).`);
  }

  hostAddBot(team: number | null, difficulty: DifficultyLevel, planeType?: PlaneType): void {
    if (this.lineup.hostAddBot(team, difficulty, planeType)) this.lineupChanged();
  }

  hostRemoveBot(botId: number): void {
    if (this.lineup.hostRemoveBot(botId)) this.lineupChanged();
  }

  hostEditBot(botId: number, team: number | null, difficulty: DifficultyLevel | null): void {
    if (this.lineup.hostEditBot(botId, team, difficulty)) this.broadcastRoomUpdate();
  }

  /** Przybył albo ubył samolot. */
  private lineupChanged(): void {
    this.broadcast.rebuildSources();
    this.broadcastRoomUpdate();
  }

  broadcastChat(senderId: number, text: string): void {
    this.chat.say(senderId, text);
  }

  recentChat(): readonly ChatMessage[] {
    return this.chat.recent();
  }

  // --- mecz ---

  /**
   * Host startuje mecz (waiting → playing) albo rewanż (ended → playing, faza 13). Zeruje
   * wynik, zegar meczu i licznik ekranu wyników; wszyscy gracze spawnują od nowa na swoich
   * slotach (rozrzut), z ochroną respawnu. Z innych stanów = no-op (idempotentne). Bez żadnego
   * samolotu (sami obserwatorzy) mecz nie rusza.
   */
  start(): void {
    if (this.state !== 'waiting' && this.state !== 'ended') return;
    if (this.playerCount === 0) return;
    this.state = 'playing';
    this.clearMatch();
    // przydział drużyn na nowy mecz (faza 18): zbalansowane frakcje przed rozliczaniem życia
    this.lineup.assignFactions();
    // świeży, kolizyjnie-bezpieczny rozrzut slotów: sticky player.slot churnuje się (nextSlot++
    // przy przebudowie botów w poczekalni) i dwie encje mogły dostać ten sam slot → spawn w tym
    // samym punkcie → zderzenie po wygaśnięciu ochrony. Przydzielamy odrębne sloty na każdy start.
    this.spawner.assignStartSlots();
    this.gunnery.rebuildEmplacements();
    for (const player of this.seats.players.values()) {
      player.kills = 0;
      player.assists = 0;
      player.deaths = 0;
      player.groundKills = 0;
      player.livesLeft = MATCH_LIVES; // pełna pula żyć na nowy mecz (drużynowy: 1/samolot jak SP)
      player.withdrawn = false; // wycofani z poprzedniego meczu wracają do gry przy starcie kolejnego
      player.ready = player.isBot; // gotowość „skonsumowana" — po powrocie do poczekalni człowiek potwierdza od nowa
      this.spawner.spawn(player);
    }
    this.broadcastControl({ t: 'matchStarted' });
    this.broadcastRoomUpdate();
    // P1: oba tryby eliminacyjne jak SP — last-man-standing (FFA) / ostatnia drużyna (team) + strefa
    const goal = this.mode === 'team' ? 'eliminacja drużyny / strefa' : 'last-man-standing / strefa';
    this.onInfo?.(`pokój ${this.code}: start meczu (${this.mode}, ${goal}, ${String(this.playerCount)} uczestników)`);
  }

  /**
   * Host PRZERYWA trwający mecz (gra z samymi botami — życzenie usera 2026-06-23): playing →
   * waiting BEZ ekranu wyników. Gracz wraca prosto do poczekalni (klient reaguje na roomUpdate
   * state='waiting'). Czyści walkę i strefę jak świeży reset. No-op poza 'playing'. Egzekwowanie
   * „tylko host + brak innych ludzi" jest w connection (klient i tak pokazuje tę opcję tylko z botami).
   */
  abortMatch(): void {
    if (this.state !== 'playing') return;
    this.state = 'waiting';
    this.clearMatch();
    this.broadcastRoomUpdate();
    this.onInfo?.(`pokój ${this.code}: mecz przerwany (powrót do poczekalni)`);
  }

  /** Ani śladu poprzedniego meczu: bez werdyktu, pocisków, zdarzeń i postępu w strefie. */
  private clearMatch(): void {
    this.winnerId = null;
    this.winningFaction = null;
    this.lastEndReason = null;
    this.flow.reset();
    this.stopFighting();
  }

  private stopFighting(): void {
    this.gunnery.clearBullets();
    this.broadcast.clearEvents();
  }

  /**
   * Gracz WYCOFUJE się z trwającego meczu, ale ZOSTAJE w pokoju (życzenie usera 2026-06-23: gdy
   * grają jeszcze inni ludzie, powrót do poczekalni bez kończenia im gry). Samolot natychmiast
   * wypada z walki: martwy, 0 żyć (nie trzyma frakcji „w grze" → eliminacja może rozstrzygnąć w
   * step()), bez respawnu (withdrawn). Wraca do gry przy następnym starcie meczu (start() zeruje
   * withdrawn + życia i spawnuje od nowa). No-op poza 'playing' / dla nieznanego gracza.
   */
  withdrawToLobby(id: number): void {
    if (this.state !== 'playing') return;
    const player = this.seats.players.get(id);
    if (!player) return;
    player.withdrawn = true;
    player.livesLeft = 0;
    player.sim.state.life = 'dead';
    player.sim.state.lifeTimerS = 0;
    player.protectionTimerS = 0;
    player.inputQueue.length = 0;
    player.lastInput = null;
    player.damagedBy.clear();
  }

  applyInput(id: number, frame: InputFrame): void {
    const player = this.seats.players.get(id);
    if (player) queueInput(player, frame);
  }

  /** Jeden krok fizyki świata (stały dt). No-op poza stanem 'playing'. W 'ended' świat jest zamrożony
   *  (tabela wyników nie znika sama — pokój czeka na returnToWaiting od gracza, 2026-06-27). */
  step(dtS: number): void {
    if (this.state !== 'playing') return;
    this.tick = (this.tick + 1) >>> 0;
    const { tick, losses } = this;
    const { players } = this.seats;

    // 0) odśwież poziomy uszkodzeń → sim.damageLevels (faza 22): skutki z poprzednich ticków
    // (mniejsza moc/clMax, bias roll, słabszy ogon, wyciek) wpływają na RUCH tego ticku. Sprawny
    // płatowiec → null = tożsamość fizyki (złote testy nietknięte).
    for (const player of players.values()) refreshDamageLevels(player);

    // 0b) arbitraż ról lider/skrzydłowy botów-asów (koordynacja 2026-07-19) — PRZED ruchem, żeby
    // decyzje botów w tym ticku czytały świeże role. Tania pętla O(asy²), asy ≤ 7.
    this.situation.assignWingRoles();

    // 1) ruch wszystkich uczestników (alive: fizyka+cykl-życia; dead: timer respawnu).
    for (const player of players.values()) {
      try {
        this.pilots.step(player, tick, dtS);
      } catch (err) {
        // Niezmiennik nr 7: NaN/Infinity wykryty i zrzucony (validatePlaneState),
        // ale spreparowany input jednego gracza (lub pech bota) NIE kładzie serwera dla
        // pozostałych (niezmiennik nr 11). Logujemy zrzut i respawnujemy winowajcę.
        this.onError?.(`pokój ${this.code} gracz ${String(player.id)}: ${err instanceof Error ? err.message : String(err)}`);
        this.spawner.spawn(player, true);
      }
    }

    // 1a2) przegrzanie silnika (autorytatywnie): engineHeatFrac policzony w pilotStep tej pętli ruchu;
    // ponad czerwoną linią silnik bierze obrażenia strefy 'silnik' (utrata mocy → poziom w snapshocie).
    stepOverheatDamage(players, dtS);

    // 1a3) flutter / przekroczenie Vne (autorytatywnie, tylko ludzie): powyżej prędkości
    // nieprzekraczalnej drżenie strukturalne niszczy strefy skrzydeł; oba w 0 HP → rozpad
    // konstrukcji (wrak, cause 'structure'). Skutek jak przegrzanie jedzie w snapshocie v8 (poziomy).
    stepFlutterDamage(players, losses, dtS);

    // 1a4) urwanie klap (autorytatywnie, tylko ludzie): wysunięte klapy powyżej ich ripIas biorą
    // obrażenia skrzydeł (flapRipWingDamageHp); po urwaniu (poziom skrzydła) efekt sam ustaje. R3 §6.4.
    stepFlapRipDamage(players, losses, dtS);

    // 1b) kolizje samolot↔samolot (faza 15): zamiatany test prevPos→pozycja; zderzeni → wrak
    // 'dying'. PRZED historią/ogniem, by encja zderzona w tym ticku nie była celem ani nie strzelała.
    this.gunnery.resolvePlaneCollisions();

    // 1c) kontrola strefy KotH (faza 17): po ruchu i kolizjach (pozycje ostateczne, świeże wraki
    // już 'dying' i strefy nie kontestują). Akumuluje czas; przejęcie rozstrzyga checkMatchEnd.
    this.flow.updateZone(dtS);

    // 2) historia pozycji TEGO ticku (tylko żywi mogą oberwać) — baza rewindu lag-comp
    this.gunnery.recordPositions(tick);

    // 3) ogień autorytatywny (kadencja + amunicja serwerowo) → pociski na puli + event MUZZLE
    this.gunnery.fireGuns(tick, dtS);

    // 3b) ogień naziemnych stanowisk (AA, v6): pociski do tej samej puli + event AA_FIRE
    this.gunnery.stepEmplacements(tick, dtS);

    // 4) ruch pocisków + 5) hit detection z cofnięciem celów (lag compensation)
    this.gunnery.moveBullets(tick, dtS);

    // 5b) maszyna stanów pożaru (faza 22): DoT do integralności; pożar może dobić (→ wrak)
    stepFireDamage(players, losses, dtS);

    // 5c) obsługa stojących na lotnisku, po obrażeniach tego ticku
    this.stepAirfieldServices(dtS);

    // 6) rozstrzygnięcie końca meczu (po rozliczeniu trafień tego ticku) — strefa albo eliminacja
    this.flow.checkMatchEnd();

    // 7) zwłoka przed tabelą wyników: gdy mecz rozstrzygnięty, matchEnded wstrzymujemy co najmniej o
    // MATCH_END_VIEW_DELAY_S i dłużej, póki wraki spadają (pokój wciąż 'playing' → fizyka i snapshoty
    // lecą, widać CAŁY upadek wroga aż do uderzenia, nie zawisłe w powietrzu po zamrożeniu świata).
    const verdict = this.flow.advancePendingEnd(dtS);
    if (verdict) this.endMatch(verdict);
  }

  /** Obsługa samolotów stojących na lotnisku; boty nie lądują (docs/lotnisko.md, D1). */
  private stepAirfieldServices(dtS: number): void {
    for (const player of this.seats.players.values()) {
      if (!player.isBot && stepAirfieldService(player.service, player.sim.state, player, dtS)) restorePlane(player);
    }
  }

  /** Kończy mecz: playing → ended, gasi walkę, rozsyła finalną tabelę i loguje wynik. */
  private endMatch({ winnerId, winningFaction, reason }: Verdict): void {
    this.state = 'ended';
    this.winnerId = winnerId;
    this.winningFaction = winningFaction;
    this.lastEndReason = reason;
    this.stopFighting();
    const rows = this.buildStandings();
    this.broadcastControl({ t: 'matchEnded', mode: this.mode, winnerId, winningFaction, reason, rows });
    this.broadcastRoomUpdate();
    const winnerLabel =
      this.mode === 'team'
        ? winningFaction !== null
          ? `drużyna ${String(winningFaction)}`
          : 'remis'
        : winnerId !== null
          ? (this.seats.players.get(winnerId)?.nick ?? `#${String(winnerId)}`)
          : 'brak';
    this.onInfo?.(
      `pokój ${this.code}: koniec meczu (${this.mode}/${reason}), zwycięzca ${winnerLabel}; ` +
        rows.map((r) => `${r.nick} ${String(r.kills)}/${String(r.deaths)}`).join(', '),
    );
  }

  /**
   * Gracz zamknął tabelę wyników → pokój wraca do poczekalni (2026-06-27: „każdy zamyka SAM").
   * Idempotentne: pierwszy członek budzi pokój (ended → waiting, znów dołączalny), reszta = no-op.
   * Tabela NIE znika sama — bez tego wywołania pokój wisi w 'ended', aż wszyscy się rozłączą
   * (sprzątanie po humanCount). Dowolny członek może zawołać (bez wymogu hosta).
   */
  returnToWaiting(): void {
    if (this.state !== 'ended') return;
    this.state = 'waiting';
    this.broadcastRoomUpdate();
  }

  // --- wyniki i rozsyłka ---

  /** Tabela wyników, najlepszy pierwszy. */
  buildStandings(): StandingRow[] {
    return this.flow.buildStandings();
  }

  /**
   * Rozsyła tabelę wyników do podłączonych członków (JSON, poza hot pathem). Wołane przez
   * pętlę serwera z częstotliwością STANDINGS_BROADCAST_HZ. No-op poza 'playing'.
   */
  broadcastStandings(): void {
    if (this.state !== 'playing') return;
    this.flow.updatePings(this.tick);
    this.broadcastControl({
      t: 'standings',
      mode: this.mode, // klient przełącza render FFA↔drużynowy (kolory markerów, scoreboard) — faza 18
      rows: this.buildStandings(),
      zone: this.flow.zoneStatus,
      // stan stanowisk AA (v6) — dla późno dołączających: które są już zniszczone (czarne, dymiące)
      aaDestroyed: this.gunnery.destroyedEmplacements,
    });
  }

  broadcastControl(msg: ControlMessage): void {
    this.broadcast.sendControl(msg);
  }

  broadcastRoomUpdate(): void {
    if (this.hostId === null) return;
    this.broadcastControl({
      t: 'roomUpdate',
      hostId: this.hostId,
      state: this.state,
      mode: this.mode, // faza 19b: poczekalnia wie, czy pokazać wybór samolotu (FFA)
      difficulty: this.difficulty, // poczekalnia: selektor poziomu botów po stronie hosta
      players: this.roomPlayers(),
      observers: this.roomObservers(),
    });
  }

  sendSnapshots(scratch: Uint8Array): void {
    if (this.state === 'playing') this.broadcast.sendSnapshots(this.tick, scratch);
  }

  snapshotEntities(): readonly SnapshotEntitySource[] {
    return this.broadcast.entities();
  }

  get snapshotCapacityBytes(): number {
    return this.broadcast.snapshotCapacityBytes;
  }

  // --- podgląd dla testów, sond i diagnostyki ---

  /** Liczba zestrzeleń gracza (kredyt) — diagnostyka/testy; tabela wyników w fazie 13. */
  killsOf(id: number): number {
    return this.seats.players.get(id)?.kills ?? 0;
  }

  /** Liczba asyst gracza — diagnostyka/testy. */
  assistsOf(id: number): number {
    return this.seats.players.get(id)?.assists ?? 0;
  }

  /** Bieżące HP gracza — diagnostyka/testy (HP jest autorytetem serwera). */
  healthOf(id: number): number {
    return this.seats.players.get(id)?.health.hp ?? 0;
  }

  /** HP strefy o danej roli (faza 22) — diagnostyka/testy; 0 dla nieznanego gracza/strefy. */
  zoneHpOf(id: number, role: ZoneRole): number {
    const p = this.seats.players.get(id);
    if (!p) return 0;
    const idx = p.plane.zones.findIndex((z) => z.role === role);
    return idx >= 0 ? (p.damage.zoneHp[idx] ?? 0) : 0;
  }

  /** Poziom uszkodzenia strefy o danej roli (0=ok..3=zniszczona, faza 22) — diagnostyka/testy. */
  zoneLevelOf(id: number, role: ZoneRole): number {
    const p = this.seats.players.get(id);
    if (!p) return 0;
    const out = new Array<number>(ZONE_COUNT).fill(0); // diagnostyka (poza hot pathem) — alokacja OK
    zoneLevels(p.plane.zones, p.damage, p.plane.damage, out);
    return out[zoneRoleIndex(role)] ?? 0;
  }

  /** Czy płatowiec gracza się pali (faza 22) — diagnostyka/testy. */
  isOnFire(id: number): boolean {
    return this.seats.players.get(id)?.damage.onFire ?? false;
  }

  /** Temperatura silnika (0=zimny, 1=czerwona linia, >1=przegrzany) — diagnostyka/testy. */
  engineHeatOf(id: number): number {
    return this.seats.players.get(id)?.sim.state.engineHeatFrac ?? 0;
  }

  /** Łączny czas [s] lotu z przegrzanym silnikiem na bieżącym życiu — diagnostyka/testy. */
  overheatAccumOf(id: number): number {
    return this.seats.players.get(id)?.overheatAccumS ?? 0;
  }

  /** Czy modyfikatory uszkodzeń są aktywne (sim.damageLevels≠null), tj. fizyka leci uszkodzona —
   *  diagnostyka/testy zasilenia damageLevels. null = sprawny (tożsamość, złote testy). */
  damageActiveOf(id: number): boolean {
    return (this.seats.players.get(id)?.sim.damageLevels ?? null) !== null;
  }

  /** TEST-ONLY: wymusza pożar encji (zapłon jest probabilistyczny — testy pomijają losowanie, by
   *  deterministycznie sprawdzić tor dobicia ogniem: DoT→integralność→kredyt). `starterId` = przyszły
   *  sprawca dobicia (kredyt), `fromAa` → bez sprawcy-gracza (cause 'flak'). No-op dla nieznanego gracza. */
  igniteForTest(id: number, starterId: number, fromAa = false): void {
    const p = this.seats.players.get(id);
    if (!p) return;
    p.damage.onFire = true;
    p.damage.fireTimerS = 0;
    p.fireStarterId = fromAa ? -1 : starterId;
    p.fireFromAa = fromAa;
    p.fireSelfInflicted = false;
  }

  /** Pozostała amunicja gracza — diagnostyka/testy (kadencja i zapas liczone serwerowo). */
  ammoOf(id: number): number {
    return this.seats.players.get(id)?.fire.ammoRemaining ?? 0;
  }

  /** Rola koordynacji asów (diagnostyka/testy): 'none'|'leader'|'wingman'. */
  wingRoleOf(id: number): 'none' | 'leader' | 'wingman' {
    return this.seats.players.get(id)?.wingRole ?? 'none';
  }

  /** Id lidera przypisanego skrzydłowemu (diagnostyka/testy); −1 gdy brak. */
  wingLeaderOf(id: number): number {
    return this.seats.players.get(id)?.wingLeaderId ?? -1;
  }

  /** Liczba aktywnych pocisków w pokoju — diagnostyka/testy. */
  get activeBulletCount(): number {
    return this.gunnery.activeBulletCount;
  }

  lastProcessedSeq(id: number): number {
    return this.seats.players.get(id)?.lastProcessedSeq ?? 0;
  }

  /** Liczba śmierci gracza w meczu — diagnostyka/testy. */
  deathsOf(id: number): number {
    return this.seats.players.get(id)?.deaths ?? 0;
  }

  /** Frakcja/drużyna gracza (faza 18) — diagnostyka/testy (FFA: = id; drużynowy: 0..TEAM_COUNT−1). */
  factionOf(id: number): number {
    return this.seats.players.get(id)?.faction ?? -1;
  }

  /** Poziom trudności bota (lobby slotowe RTS 2026-06-26) — diagnostyka/testy; undefined dla nie-bota. */
  botDifficultyOf(id: number): DifficultyLevel | undefined {
    const p = this.seats.players.get(id);
    return p?.isBot ? p.botDifficulty : undefined;
  }

  /** Pozostałe życia gracza w trybie eliminacyjnym (faza 18) — diagnostyka/testy. */
  livesOf(id: number): number {
    return this.seats.players.get(id)?.livesLeft ?? 0;
  }
}
