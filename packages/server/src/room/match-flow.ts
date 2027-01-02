import {
  MATCH_END_VIEW_DELAY_S,
  MATCH_END_WRECK_SETTLE_MAX_S,
  MAX_PLAYERS_PER_ROOM,
  PHYSICS_HZ,
  TEAM_COUNT,
  ZoneControl,
  compareFfa,
  factionsInPlay,
  type GameMap,
  type MatchEndReason,
  type MatchMember,
  type StandingRow,
  type ZoneOccupant,
} from '@air-combat/shared';
import type { Players, RoomRules, ServerPlayer } from './server-player';

// Przebieg meczu: strefa kontroli, rozstrzygnięcie, zwłoka przed tabelą wyników i sama tabela.

export interface Verdict {
  winnerId: number | null;
  /** Zwycięska drużyna; null w FFA i przy remisie. */
  winningFaction: number | null;
  reason: MatchEndReason;
}

export class MatchFlow {
  /**
   * Mecz rozstrzygnięty, ale matchEnded WSTRZYMANE (≥ MATCH_END_VIEW_DELAY_S, dłużej póki wraki
   * spadają): pokój zostaje 'playing' (fizyka + snapshoty lecą), więc klienci widzą, jak ostatni
   * pokonany wróg dymi i spada AŻ DO UDERZENIA, zanim dostaną tabelę. null = brak oczekującego końca;
   * werdykt zamrożony przy rozstrzygnięciu. Parytet z SP (matchEndPending w main.ts).
   */
  private pendingEnd: Verdict | null = null;
  private pendingEndTimerS = 0;
  /** Scratch uczestników do oceny eliminacji (faza 18 / P1; factionsInPlay, zero alokacji). */
  private readonly teamMembersScratch: MatchMember[] = [];
  /** Autorytatywny stan przejmowania strefy (KotH bez cofania); reset przy starcie meczu. */
  private readonly zone: ZoneControl;
  /** Bufor okupantów strefy wielokrotnego użytku (zero alokacji per tick). */
  private readonly zoneOccupantScratch: ZoneOccupant[] = Array.from(
    { length: MAX_PLAYERS_PER_ROOM },
    () => ({ faction: 0, alive: false, xM: 0, zM: 0 }),
  );
  /** Frakcja kontrolująca strefę teraz albo null (pusta/sporna) — do statusu paska klienta. */
  private zoneControlling: number | null = null;
  /** Czy w strefie jest żywy samolot (pauza spornej ≠ pusta) — do statusu paska klienta. */
  private zoneOccupied = false;

  constructor(
    private readonly players: Players,
    private readonly rules: RoomRules,
    map: GameMap,
  ) {
    this.zone = new ZoneControl(map.zone);
  }

  /** Zero rozstrzygnięć i pusta strefa: przed nowym meczem i po przerwaniu. */
  reset(): void {
    this.pendingEnd = null;
    this.pendingEndTimerS = 0;
    this.zone.reset();
    this.zoneControlling = null;
    this.zoneOccupied = false;
  }

  /** Bieżąca okupacja strefy do statusu paska ZoneBar (faza 17). */
  get zoneStatus(): { controlling: number | null; occupied: boolean } {
    return { controlling: this.zoneControlling, occupied: this.zoneOccupied };
  }

  /**
   * Kontrola strefy KotH w jednym ticku (faza 17, parytet z SP/updateZone). Zbiera ŻYWYCH
   * okupantów (FFA: każdy gracz osobną frakcją = jego id; faza 18 wprowadzi drużyny),
   * akumuluje czas WYŁĄCZNEJ kontroli (sporna/pusta pauzuje, bez cofania) i zapisuje bieżącą
   * okupację do statusu paska. Przejęcie (ZONE_CAPTURE_SECONDS) rozstrzyga checkMatchEnd.
   * Spadający wrak ('dying') strefy NIE kontestuje. Bufor okupantów wielokrotnego użytku.
   */
  updateZone(dtS: number): void {
    let n = 0;
    for (const p of this.players.values()) {
      const o = this.zoneOccupantScratch[n];
      if (!o) break; // bufor = MAX_PLAYERS_PER_ROOM; nigdy nie przekroczone
      o.faction = p.faction; // FFA: frakcja = id; drużynowy: drużyna (skrzydłowi liczą się wspólnie)
      o.alive = p.sim.state.life === 'alive';
      o.xM = p.sim.state.position.x;
      o.zM = p.sim.state.position.z;
      n++;
    }
    const tick = this.zone.update(this.zoneOccupantScratch, dtS, n);
    this.zoneControlling = tick.controlling;
    this.zoneOccupied = tick.occupied;
  }

  /**
   * Rozstrzyga koniec meczu. Boty są pełnymi uczestnikami (mogą wygrać — protokołowo
   * nieodróżnialne, faza 12). Wołane co tick po rozliczeniu trafień; pierwszy spełniony warunek
   * (strefa albo eliminacja) kończy mecz. P1 (2026-06-19): OBA tryby eliminacyjne jak SP — brak
   * limitu zestrzeleń i czasu (usunięte evaluateFfa/zegar).
   */
  checkMatchEnd(): void {
    // mecz już rozstrzygnięty (czeka na upływ zwłoki przed tabelą) — nie rozstrzygaj ponownie
    if (this.pendingEnd) return;
    // strefa KotH (faza 17) ma pierwszeństwo w OBU trybach: pełne przejęcie = natychmiastowe
    // zwycięstwo frakcji (FFA: gracza; drużynowy: drużyny) — to główny cel gry (parytet z SP).
    if (this.zone.captured !== null) {
      this.endByFaction(this.zone.captured, 'zone');
      return;
    }
    // eliminacja (parytet z SP/match.ts) — ostatnia FRAKCJA z samolotami wygrywa, bez limitu czasu.
    // W FFA frakcja = id → last-man-standing; w drużynowym → ostatnia drużyna.
    this.checkElimination();
  }

  /**
   * Po rozstrzygnięciu odlicza zwłokę i — po jej upływie — oddaje werdykt: pora kończyć mecz (matchEnded).
   * Zwłoka to MINIMUM MATCH_END_VIEW_DELAY_S, ale jest WYDŁUŻANA, dopóki jakikolwiek wrak jeszcze
   * spada ('dying') — bo w 'ended' świat zamarza (snapshoty stają) i niedokończony upadek zawisłby
   * w powietrzu u klienta (interpolator bez nowych snapshotów trzyma ostatnią pozycję). Twardy sufit
   * MATCH_END_WRECK_SETTLE_MAX_S chroni przed wrakiem z bardzo wysoka, który nie zdąży spaść.
   */
  advancePendingEnd(dtS: number): Verdict | null {
    if (!this.pendingEnd) return null;
    this.pendingEndTimerS += dtS;
    if (this.pendingEndTimerS < MATCH_END_VIEW_DELAY_S) return null;
    if (this.pendingEndTimerS < MATCH_END_WRECK_SETTLE_MAX_S && this.anyWreckFalling()) return null;
    const verdict = this.pendingEnd;
    this.pendingEnd = null;
    this.pendingEndTimerS = 0;
    return verdict;
  }

  /** Czy jakakolwiek encja jest wciąż spadającym wrakiem ('dying') — gate dla zamrożenia świata. */
  private anyWreckFalling(): boolean {
    for (const p of this.players.values()) {
      if (p.sim.state.life === 'dying') return true;
    }
    return false;
  }

  /**
   * Eliminacja w OBU trybach (P1, parytet z SP/match.ts): mecz kończy się, gdy zostaje ≤1 frakcja
   * z samolotami (życiami). Wymaga ≥2 frakcji w grze — degeneracja: pokój z jedną frakcją (FFA solo
   * bez wrogów / drużynowy z 1 drużyną) NIE „wygrywa przez eliminację", czeka na strefę (jak SP
   * wymaga przeciwników). Obustronna eliminacja w tym samym ticku (0 frakcji w grze) → remis.
   * FFA: `winningFaction` = null (brak drużyn), zwycięzcą jest ocalały gracz (= jego id).
   */
  private checkElimination(): void {
    this.teamMembersScratch.length = 0;
    const factions = new Set<number>();
    for (const p of this.players.values()) {
      this.teamMembersScratch.push({ faction: p.faction, livesLeft: p.livesLeft });
      factions.add(p.faction);
    }
    if (factions.size < TEAM_COUNT) return; // <2 frakcji → brak rozstrzygnięcia eliminacją (TEAM_COUNT=2)
    const inPlay = factionsInPlay(this.teamMembersScratch);
    if (inPlay.size > 1) return; // ≥2 frakcje wciąż mają samoloty — mecz trwa
    const survivingFaction = inPlay.size === 1 ? [...inPlay][0]! : null; // null = remis (obustronna)
    if (this.rules.mode === 'team') {
      const winnerId = survivingFaction === null ? null : this.topPlayerOfFaction(survivingFaction);
      this.scheduleEnd(winnerId, survivingFaction, 'score');
    } else {
      // FFA: frakcja = id → ocalała frakcja to id zwycięzcy; brak drużyn (winningFaction = null)
      this.scheduleEnd(survivingFaction, null, 'score');
    }
  }

  /** Planuje koniec meczu z perspektywy zwycięskiej FRAKCJI (przejęcie strefy). FFA: frakcja = id
   *  zwycięzcy; drużynowy: zwycięska drużyna + jej najlepszy gracz jako `winnerId` (do ekranu wyników). */
  private endByFaction(faction: number, reason: MatchEndReason): void {
    if (this.rules.mode === 'team') this.scheduleEnd(this.topPlayerOfFaction(faction), faction, reason);
    else this.scheduleEnd(faction, null, reason);
  }

  /**
   * Planuje koniec meczu ze zwłoką (MATCH_END_VIEW_DELAY_S jako minimum, dłużej póki wraki spadają):
   * pokój zostaje 'playing', więc fizyka i snapshoty lecą dalej (klienci widzą CAŁY upadek ostatniego
   * wroga), a matchEnded pójdzie dopiero po upływie zwłoki (advancePendingEnd). Idempotentne — werdykt
   * ustalany raz.
   */
  private scheduleEnd(winnerId: number | null, winningFaction: number | null, reason: MatchEndReason): void {
    if (this.pendingEnd) return;
    this.pendingEnd = { winnerId, winningFaction, reason };
    this.pendingEndTimerS = 0;
  }

  /** Id najlepszego gracza danej frakcji (ranking FFA: zestrzelenia↓/śmierci↑/id↑) albo null. */
  private topPlayerOfFaction(faction: number): number | null {
    let best: ServerPlayer | null = null;
    for (const p of this.players.values()) {
      if (p.faction !== faction) continue;
      if (best === null || compareFfa(p, best) < 0) best = p; // ServerPlayer spełnia FfaScore (id/kills/deaths)
    }
    return best ? best.id : null;
  }

  /** Buduje tabelę wyników posortowaną rankingiem FFA (najlepszy pierwszy). */
  buildStandings(): StandingRow[] {
    const rows: StandingRow[] = [...this.players.values()].map((p) => ({
      id: p.id,
      nick: p.nick,
      faction: p.faction, // FFA: frakcja = id; drużynowy: drużyna (faza 18) — klient grupuje/koloruje
      kills: p.kills,
      deaths: p.deaths,
      assists: p.assists,
      groundKills: p.groundKills, // zniszczone stanowiska AA (po EMPLACEMENT_POINTS pkt; v6)
      pingMs: p.pingMs,
      isBot: p.isBot,
      // sekundy wyłącznej kontroli strefy przez frakcję gracza (drużynowy: wspólne dla drużyny); faza 17
      zoneSeconds: Math.round(this.zone.seconds(p.faction)),
    }));
    rows.sort(compareFfa); // StandingRow spełnia FfaScore strukturalnie (id/kills/deaths)
    return rows;
  }

  /**
   * Szacuje ping graczy z echa ticku (sinceAck = tick − ostatni potwierdzony tick): pełna
   * droga serwer→klient→serwer + bufor snapshotu, bez synchronizacji zegarów (jak rewind
   * lag-comp). EMA wygładza jitter (snapshot 30 Hz wprowadza ~±33 ms w echu). Bot = 0.
   */
  updatePings(tick: number): void {
    for (const p of this.players.values()) {
      if (p.isBot) {
        p.pingMs = 0;
        continue;
      }
      if (!p.member || p.lastAckServerTick === 0) continue; // brak danych — trzymaj ostatni
      const sinceTicks = (tick - p.lastAckServerTick) >>> 0;
      const sampleMs = Math.min(2000, Math.round(sinceTicks * (1000 / PHYSICS_HZ)));
      p.pingMs = p.pingMs === 0 ? sampleMs : Math.round(p.pingMs * 0.7 + sampleMs * 0.3);
    }
  }
}
