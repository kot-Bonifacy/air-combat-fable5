import {
  MAX_PLAYERS_PER_ROOM,
  TEAM_COUNT,
  smallerTeamIndex,
  type DifficultyLevel,
  type MatchMode,
  type PlaneType,
} from '@air-combat/shared';
import { MAX_BOTS_PER_ROOM, type BotManager } from '../bot-manager';
import type { Seats } from './seats';
import { createServerPlayer, type RoomMember, type RoomRules, type ServerPlayer } from './server-player';
import type { Spawner } from './spawn';

// Skład pokoju przed meczem: wejście pilota i bota, drużyny, samoloty, gotowość i boty gospodarza.
// Metody zwracające boolean mówią, czy coś się zmieniło; listę graczy rozsyła wtedy pokój.

/** Ustawienia pokoju, które gospodarz zmienia w poczekalni. */
export interface LineupRules extends RoomRules {
  mode: MatchMode;
  difficulty: DifficultyLevel;
}

export class Lineup {
  constructor(
    private readonly seats: Seats,
    private readonly botManager: BotManager,
    private readonly spawner: Spawner,
    private readonly rules: LineupRules,
  ) {}

  private get players(): Map<number, ServerPlayer> {
    return this.seats.players;
  }

  /** Samolot dla człowieka; `id` podaje ten, kto wraca z widowni. */
  addHuman(nick: string, sessionToken: string, member: RoomMember | null, id = this.seats.newId()): ServerPlayer {
    return this.enter(createServerPlayer(id, this.spawner.takeSlot(), nick, sessionToken, member, false));
  }

  /**
   * Dokłada bota jako pełnoprawną encję pokoju (member=null, sterowany przez AI). Bot NIGDY
   * nie zostaje hostem ani nie trzyma pokoju przy życiu (patrz humanCount). Nick z puli [BOT].
   * `planeType` wymusza samolot (sesje balansowe/testy); bez niego bot losuje typ (faza 19b).
   */
  addBot(difficulty: DifficultyLevel, planeType?: PlaneType, team?: number): number {
    // neutralny nick nadaje spawn() (2026-06-26: nazwy botów nie zależą już od
    // samolotu/strony); pusty startowy nick zostaje zastąpiony pierwszym callsignem z puli.
    const player = createServerPlayer(this.seats.newId(), this.spawner.takeSlot(), '', '', null, true, planeType);
    player.botDifficulty = difficulty;
    // Lobby slotowe RTS (2026-06-26): bot dodany do KONKRETNEJ drużyny dostaje jawne teamPref —
    // assignFaction(s) honoruje je jak wybór człowieka (umożliwia dowolne składy, np. „2 vs 6 botów").
    // Bez team (stary addBot / FFA) teamPref=null → bot jest wypełniaczem auto-balansu (jak dotąd).
    if (team !== undefined && this.rules.mode === 'team' && team >= 0 && team < TEAM_COUNT) {
      player.teamPref = team;
    }
    // strumień RNG bota osobny od strumienia rozrzutu ognia (inna stała mieszająca)
    this.botManager.add(player.id, difficulty, this.botSeed(player.id));
    this.enter(player); // spawn() zresetuje też kontroler AI (isBot) i nada nick wg typu
    return player.id;
  }

  /** Deterministyczny seed strumienia RNG bota (stały dla danego id) — używany przy add i przy
   *  odtworzeniu kontrolera po zmianie poziomu (setBotDifficulty), żeby zachowanie było powtarzalne. */
  private botSeed(id: number): number {
    return (id + 1) ^ 0x0b07;
  }

  private enter(player: ServerPlayer): ServerPlayer {
    this.players.set(player.id, player);
    this.assignFaction(player); // auto-balans drużyn (faza 18); w FFA → frakcja = id
    this.spawner.enterWorld(player);
    return player;
  }

  /**
   * Przydziela frakcję pojedynczej encji (auto-balans, faza 18). FFA: frakcja = id (każdy
   * osobno, zgodnie ze strefą f17). Drużynowy: do MNIEJSZEJ drużyny (host, boty i late-join
   * trafiają na zmianę) — istniejący gracze mają już frakcje drużyn 0..TEAM_COUNT−1.
   */
  private assignFaction(player: ServerPlayer): void {
    if (this.rules.mode !== 'team') {
      player.faction = player.id;
      return;
    }
    // gracz, który wybrał drużynę (selectTeam), trafia na nią; reszta do mniejszej drużyny
    if (player.teamPref !== null && player.teamPref >= 0 && player.teamPref < TEAM_COUNT) {
      player.faction = player.teamPref;
      return;
    }
    const counts = new Array<number>(TEAM_COUNT).fill(0);
    for (const p of this.players.values()) {
      if (p !== player && p.faction >= 0 && p.faction < TEAM_COUNT) counts[p.faction] = (counts[p.faction] ?? 0) + 1;
    }
    player.faction = smallerTeamIndex(counts);
  }

  /**
   * Przydziela frakcje WSZYSTKIM uczestnikom (start/rewanż meczu). FFA: frakcja = id. Drużynowy:
   * honoruje drużynę, którą KAŻDY CZŁOWIEK JUŻ WIDZI w poczekalni (jawny wybór selectTeam ALBO bieżąca,
   * prawidłowa frakcja z auto-przydziału przy wejściu), a boty dokłada do mniejszej drużyny.
   *
   * Zasada „co widać w poczekalni, to startuje" (WYSIWYG) — fix buga 2026-06-26: poprzednia wersja
   * honorowała TYLKO jawne `teamPref`, a wszystkich bez wyboru (w tym ludzi auto-przydzielonych do
   * drużyny widocznej w poczekalni) wyrównywała od nowa. Gdy jeden gracz wybrał drużynę jawnie, a drugi
   * tylko „wylądował" na tej samej stronie (teamPref=null), start przerzucał tego drugiego na przeciwną
   * drużynę „dla balansu" — choć poczekalnia pokazywała ich razem. Efekt: znajomi startowali po przeciwnych
   * stronach. Teraz frakcja widoczna w poczekalni = frakcja na starcie; balansują tylko boty i świeżo
   * dołączający bez przydziału (np. po zmianie trybu FFA→drużynowy, gdy frakcja=id jest poza zakresem).
   * Wolny wybór: dwóch ludzi może być w tej samej drużynie (nie wymuszamy balansu między ludźmi).
   */
  assignFactions(): void {
    if (this.rules.mode !== 'team') {
      for (const p of this.players.values()) p.faction = p.id;
      return;
    }
    const counts = new Array<number>(TEAM_COUNT).fill(0);
    const unassignedHumans: ServerPlayer[] = [];
    const fillerBots: ServerPlayer[] = [];
    // 1) JAWNE wybory drużyn (WYSIWYG): ludzie (teamPref albo bieżąca, prawidłowa frakcja) ORAZ boty
    //    z jawnie przypisaną drużyną (lobby slotowe RTS 2026-06-26 — host postawił bota po konkretnej
    //    stronie). To honorowanie botów umożliwia dowolne składy (np. „2 ludzi vs 6 botów"); wcześniej
    //    boty były wyłącznie wypełniaczem auto-balansu, więc nie dało się ich skupić po jednej stronie.
    for (const p of this.players.values()) {
      let team: number | null = null;
      if (p.teamPref !== null && p.teamPref >= 0 && p.teamPref < TEAM_COUNT) team = p.teamPref;
      else if (!p.isBot && p.faction >= 0 && p.faction < TEAM_COUNT) team = p.faction;
      if (team !== null) {
        p.faction = team;
        counts[team] = (counts[team] ?? 0) + 1;
      } else if (p.isBot) {
        fillerBots.push(p); // bot bez przypisanej drużyny → wypełniacz auto-balansu (jak dotąd)
      } else {
        unassignedHumans.push(p); // człowiek bez prawidłowej drużyny (np. świeże przejście z FFA: frakcja = id)
      }
    }
    // 2) ludzie bez prawidłowej drużyny → do mniejszej (pierwszy przydział po zmianie trybu)
    for (const p of unassignedHumans) {
      const t = smallerTeamIndex(counts);
      p.faction = t;
      counts[t] = (counts[t] ?? 0) + 1;
    }
    // 3) BOTY-wypełniacze: równoważą drużyny wokół jawnych wyborów (deterministycznie w kolejności id)
    for (const p of fillerBots) {
      const t = smallerTeamIndex(counts);
      p.faction = t;
      counts[t] = (counts[t] ?? 0) + 1;
    }
  }

  /**
   * Wybór samolotu gracza w poczekalni (faza 19b). Od 2026-06-25 w OBU trybach wprost wybór płatowca
   * (selectedType) — drużyna i samolot są rozdzielone (dowolny samolot w dowolnej drużynie), więc
   * wybór samolotu NIE zmienia już frakcji. Drużynę gracz wybiera osobno (selectTeam). Stosowane
   * przy najbliższym (re)spawnie (start meczu). Boty/nieznani ignorowani (niezm. nr 11: clamp w connection).
   */
  selectPlane(id: number, type: PlaneType): boolean {
    const player = this.players.get(id);
    if (!player || player.isBot) return false;
    if (player.selectedType === type) return false;
    player.selectedType = type;
    player.ready = false; // zmiana składu → ponowne potwierdzenie gotowości (system „Gotów")
    return true;
  }

  /**
   * Wybór DRUŻYNY gracza w poczekalni (rozdzielenie drużyna↔samolot 2026-06-25): pozwala dwóm ludziom
   * celowo grać po tej samej stronie. Zapamiętuje preferencję (teamPref) i od razu przenosi gracza na
   * tę frakcję — natychmiast widoczne w roster/kolorach poczekalni. WOLNY WYBÓR: nie wymuszamy balansu
   * między ludźmi (boty wyrównują w assignFactions). Tylko tryb drużynowy; poza nim / dla bota / nieznanego
   * gracza = no-op. `team` jest już zwalidowany/zklampowany w connection (niezm. nr 11).
   */
  selectTeam(id: number, team: number): boolean {
    if (this.rules.mode !== 'team') return false;
    const player = this.players.get(id);
    if (!player || player.isBot) return false;
    if (team < 0 || team >= TEAM_COUNT) return false; // obrona — connection klampuje wcześniej
    if (player.teamPref === team) return false;
    player.teamPref = team;
    player.ready = false; // zmiana składu → ponowne potwierdzenie gotowości (system „Gotów")
    // utrwal wybór i rebalansuj boty na żywo: poczekalnia pokazuje DOKŁADNIE skład, który wystartuje
    // (WYSIWYG) — ludzie zostają tam, gdzie ich widać, boty wyrównują wokół nich. assignFactions ustawia
    // faction tego gracza z teamPref; przy starcie jest wołane ponownie (idempotentnie).
    this.assignFactions();
    return true;
  }

  /**
   * Gracz oznacza GOTOWOŚĆ do startu (system „Gotów" 2026-06-26). Host widzi licznik gotowych i
   * startuje świadomie (nie czeka na wszystkich — AFK nie blokuje gry). Tylko człowiek; bot/nieznany
   * gracz = no-op (boty są gotowe z definicji). Zerowane przy zmianie samolotu/drużyny i na starcie.
   */
  setReady(id: number, ready: boolean): boolean {
    const player = this.players.get(id);
    if (!player || player.isBot) return false;
    if (player.ready === ready) return false;
    player.ready = ready;
    return true;
  }

  /**
   * Gracz zmienia osobistą pomoc HUD „strzałki wskazujące" (2026-07-19). Ustawienie jest lokalne po
   * stronie klienta (localStorage), ale rozgłaszamy je do rostera, by tabela wyników pokazała u każdego,
   * czy lata z pomocą. Serwer NIE używa tej flagi mechanicznie. Tylko człowiek; bot/nieznany = no-op.
   * Bez ograniczenia do 'waiting' — gracz może ją przełączyć również w trakcie meczu (roster leci dalej).
   */
  setOffscreenArrows(id: number, enabled: boolean): boolean {
    const player = this.players.get(id);
    if (!player || player.isBot) return false;
    if (player.offscreenArrows === enabled) return false;
    player.offscreenArrows = enabled;
    return true;
  }

  /**
   * HOST zmienia ustawienia pokoju w poczekalni: tryb meczu / liczba botów / poziom trudności
   * (decyzja użytkownika 2026-06-21: ustawienia ustala host; reszta przez czat). Tylko w stanie
   * 'waiting' — w trakcie meczu no-op (caller w connection sprawdza też, czy to host). Pola
   * opcjonalne (undefined = bez zmian); wartości już zwalidowane/zklampowane w connection.
   * Zmiana liczby/poziomu botów przebudowuje roster botów (brak pojedynczego removeBot).
   */
  applySettings(opts: { mode?: MatchMode; bots?: number; difficulty?: DifficultyLevel }): boolean {
    if (this.rules.state !== 'waiting') return false;
    let changed = false;
    if (opts.mode !== undefined && opts.mode !== this.rules.mode) {
      this.rules.mode = opts.mode;
      // tryb wpływa na frakcje (drużynowy → auto-balans / utrwalone wybory drużyn). Frakcje i tak
      // przydziela assignFactions() przy start(), ale przydzielamy je już teraz, żeby poczekalnia
      // od razu pokazała poprawny podział na drużyny (kolumny + kolory).
      this.assignFactions();
      // zmiana trybu = istotna zmiana składu (FFA↔drużyny) → ludzie potwierdzają gotowość od nowa
      for (const p of this.players.values()) if (!p.isBot) p.ready = false;
      changed = true;
    }
    let diffChanged = false;
    if (opts.difficulty !== undefined && opts.difficulty !== this.rules.difficulty) {
      this.rules.difficulty = opts.difficulty;
      diffChanged = true;
    }
    // przebuduj boty tylko gdy faktycznie zmienia się liczba ALBO poziom (poziom „zapieka się"
    // w bocie przy dodaniu) — bez tego sama zmiana trybu churn'owałaby id botów bez potrzeby.
    const wantBots = opts.bots !== undefined ? Math.floor(opts.bots) : this.botManager.count;
    if (wantBots !== this.botManager.count || diffChanged) {
      this.setBots(wantBots, this.rules.difficulty);
      changed = true;
    }
    return changed;
  }

  /**
   * Ustawia liczbę botów w pokoju na `count` (poziom `difficulty`) przez PRZEBUDOWĘ rosteru:
   * usuwa wszystkie istniejące boty i dodaje od nowa. Liczba jest klampowana do wolnych slotów
   * (MAX_PLAYERS_PER_ROOM − ludzie) oraz MAX_BOTS_PER_ROOM (niezm. nr 11). Tylko poczekalnia.
   */
  private setBots(count: number, difficulty: DifficultyLevel): void {
    for (const p of [...this.players.values()]) {
      if (!p.isBot) continue;
      this.players.delete(p.id);
      this.botManager.remove(p.id);
      // bot nigdy nie jest hostem (addBot tego pilnuje), więc reassignHost zbędny
    }
    const freeForBots = Math.max(0, MAX_PLAYERS_PER_ROOM - this.players.size);
    const target = Math.max(0, Math.min(MAX_BOTS_PER_ROOM, freeForBots, Math.floor(count)));
    for (let i = 0; i < target; i++) this.addBot(difficulty);
  }

  /**
   * HOST dodaje pojedynczego bota do slotu (lobby slotowe RTS 2026-06-26). W trybie drużynowym do
   * wskazanej `team` (jawny teamPref → honorowany przez assignFactions, dowolne składy jak „2 vs 6"),
   * w FFA bez drużyny. `planeType` wymusza samolot nowego bota (host wybiera w poczekalni; brak →
   * serwer losuje typ z id). Klamp pojemności: pełny pokój / limit botów = no-op. Tylko w 'waiting'
   * (egzekucja host/stan w connection). Po dodaniu rebalansujemy frakcje, by poczekalnia == start
   * (WYSIWYG: wypełniacze ułożą się wokół jawnie postawionych slotów).
   */
  hostAddBot(team: number | null, difficulty: DifficultyLevel, planeType?: PlaneType): boolean {
    if (this.rules.state !== 'waiting') return false;
    if (this.players.size >= MAX_PLAYERS_PER_ROOM || this.botManager.count >= MAX_BOTS_PER_ROOM) return false;
    // planeType brak → addBot losuje typ z id (różnorodność w pokoju; host wybrał „Losowy" w poczekalni)
    this.addBot(difficulty, planeType, team ?? undefined);
    if (this.rules.mode === 'team') this.assignFactions();
    return true;
  }

  /** HOST usuwa konkretnego bota ze slotu (lobby slotowe RTS 2026-06-26). No-op poza 'waiting' / dla
   *  nie-bota. Rebalans frakcji po usunięciu (wypełniacze mogą się przesunąć), żeby poczekalnia == start. */
  hostRemoveBot(botId: number): boolean {
    if (this.rules.state !== 'waiting') return false;
    const player = this.players.get(botId);
    if (!player || !player.isBot) return false;
    this.players.delete(botId);
    this.botManager.remove(botId);
    if (this.rules.mode === 'team') this.assignFactions();
    return true;
  }

  /**
   * HOST edytuje slot bota (lobby slotowe RTS 2026-06-26): przenosi go do innej drużyny (`team`, tylko
   * tryb drużynowy) i/lub zmienia poziom (`difficulty`). Oba pola opcjonalne (null = bez zmian). No-op
   * poza 'waiting' / dla nie-bota. Zmiana drużyny ustawia jawne teamPref (honorowane przy starcie) i
   * rebalansuje frakcje; zmiana poziomu odtwarza kontroler AI z tym samym seedem (BotManager).
   */
  hostEditBot(botId: number, team: number | null, difficulty: DifficultyLevel | null): boolean {
    if (this.rules.state !== 'waiting') return false;
    const player = this.players.get(botId);
    if (!player || !player.isBot) return false;
    let changed = false;
    if (team !== null && this.rules.mode === 'team' && team >= 0 && team < TEAM_COUNT) {
      player.teamPref = team;
      player.faction = team;
      this.assignFactions(); // wypełniacze ułożą się wokół przeniesionego slotu (WYSIWYG)
      changed = true;
    }
    if (difficulty !== null) {
      player.botDifficulty = difficulty;
      this.botManager.setDifficulty(botId, difficulty, this.botSeed(botId));
      changed = true;
    }
    return changed;
  }
}
