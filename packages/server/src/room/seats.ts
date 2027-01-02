import {
  MAX_OBSERVERS_PER_ROOM,
  MAX_PLAYERS_PER_ROOM,
  type RoomObserver,
  type RoomPlayer,
} from '@air-combat/shared';
import type { RoomMember, Seat, ServerPlayer } from './server-player';

// Kto siedzi w pokoju: piloci i obserwatorzy, ich połączenia, powrót po zerwaniu i gospodarz.

export class Seats {
  readonly players = new Map<number, ServerPlayer>();
  /** Obserwatorzy: osobno od `players`, więc symulacja, wyniki i snapshot w ogóle ich nie widzą. */
  readonly observers = new Map<number, Seat>();
  hostId: number | null = null;
  private nextId = 0;

  newId(): number {
    return this.nextId++;
  }

  /** Pierwszy w pokoju zostaje gospodarzem. */
  claimHost(id: number): void {
    if (this.hostId === null) this.hostId = id;
  }

  /** Liczba podłączonych (nie czekających na reconnect) graczy — do sprzątania pustych pokoi. */
  get connectedCount(): number {
    let n = 0;
    for (const seat of this.all()) if (seat.member) n++;
    return n;
  }

  /** Czy jest jeszcze miejsce na kolejnego gracza (z uwzględnieniem slotów trzymanych na reconnect). */
  get hasFreeSlot(): boolean {
    return this.players.size < MAX_PLAYERS_PER_ROOM;
  }

  get hasFreeObserverSeat(): boolean {
    return this.observers.size < MAX_OBSERVERS_PER_ROOM;
  }

  /** Wszystkie miejsca w pokoju: piloci (też boty), potem obserwatorzy. */
  *all(): Generator<Seat> {
    yield* this.players.values();
    yield* this.observers.values();
  }

  get(id: number): Seat | undefined {
    return this.players.get(id) ?? this.observers.get(id);
  }

  /** Liczba ludzi, także obserwatorów (z połączeniem lub w oknie reconnectu) — boty NIE trzymają pokoju przy życiu. */
  get humanCount(): number {
    let n = this.observers.size;
    for (const p of this.players.values()) if (!p.isBot) n++;
    return n;
  }

  roomObservers(): RoomObserver[] {
    return Array.from(this.observers.values(), ({ id, nick }) => ({ id, nick }));
  }

  roomPlayers(): RoomPlayer[] {
    // planeType = wybór gracza (w obu trybach od 2026-06-25); faction =
    // drużyna do grupowania/kolorowania w poczekalni. Pokazuje, czym i po której stronie gracz poleci.
    return [...this.players.values()].map((p) => ({
      id: p.id,
      nick: p.nick,
      planeType: p.selectedType,
      faction: p.faction,
      isBot: p.isBot,
      ready: p.ready,
      // poziom bota tylko dla botów (lobby slotowe RTS): host edytuje go per slot w poczekalni
      ...(p.isBot ? { botDifficulty: p.botDifficulty } : {}),
      // stan „strzałek wskazujących" tylko dla ludzi (rozgłoszony z klienta) — tabela wyników pokazuje pomoc
      ...(!p.isBot ? { offscreenArrows: p.offscreenArrows } : {}),
      // człowiek w oknie reconnectu (rozłączony) — poczekalnia oznacza go „(rozłączony)"; obecne tylko gdy true
      ...(!p.isBot && p.member === null ? { disconnected: true } : {}),
    }));
  }

  /** Wpuszcza człowieka bez samolotu, w każdym stanie pokoju. Pierwszy w pokoju też zostaje hostem. */
  addObserver(nick: string, sessionToken: string, member: RoomMember | null): number {
    const id = this.newId();
    this.observers.set(id, { id, nick, sessionToken, member, disconnectedAtMs: null });
    this.claimHost(id);
    return id;
  }

  /** Czy w pokoju jest już gracz o tym nicku (ignorując rozłączonych — slot na reconnect). */
  isNickTaken(nick: string): boolean {
    const lower = nick.toLowerCase();
    for (const p of this.players.values()) {
      if (p.member && p.nick.toLowerCase() === lower) return true;
    }
    return false;
  }

  /** Odłącza połączenie gracza, trzymając slot na reconnect (okno RECONNECT_WINDOW_MS). `member`
   *  (opcjonalny) = połączenie zgłaszające rozłączenie: odpinamy TYLKO gdy to wciąż ono trzyma slot.
   *  Bez tego strażnika spóźniony `close` STAREGO (zombie) połączenia wyzerowałby member świeżo
   *  wróconego gracza (reconnect podmienił już member) → kopnięcie tuż po powrocie. */
  detach(id: number, nowMs: number, member?: RoomMember): boolean {
    const seat = this.get(id);
    if (!seat) return false;
    if (member !== undefined && seat.member !== member) return false; // slot przejęło już nowe połączenie
    seat.member = null;
    seat.disconnectedAtMs = nowMs;
    if (this.hostId === id) this.reassignHost();
    return true;
  }

  /**
   * Próbuje wznowić sesję po tokenie: ponownie podpina połączenie do istniejącego gracza. Token to
   * sekret sesji — jego okaziciel JEST tym graczem, więc przejmujemy slot TAKŻE gdy stare połączenie
   * wciąż wisi (`member !== null`). Przy zerwaniu PO STRONIE KLIENTA serwer nie zauważa go od razu
   * (jego TCP czeka na timeout — sekundy/minuty), więc świeża próba wznowienia trafiałaby na „zajęty"
   * slot, dostawała `null` → klient lądował w lobby ze ŚWIEŻYM tokenem (zatruwał zapisany) i pętlił
   * wznawianie. Zombie-połączenie zamykamy (jeśli umie), a strażnik w detach broni przed jego
   * spóźnionym `close`.
   */
  reconnect(token: string, member: RoomMember): Seat | null {
    for (const seat of this.all()) {
      if (seat.sessionToken !== token) continue;
      const stale = seat.member;
      if (stale && stale !== member) stale.close?.(); // domknij stare „zombie"-połączenie tego slotu
      const player = this.players.get(seat.id);
      if (player && stale !== member) {
        // sterowanie sprzed zerwania już nie obowiązuje: stary gaz ruszyłby samolot, który autopilot zatrzymał na
        // lotnisku. Numeracja od zera, bo po odświeżeniu strony klient liczy inputy od nowa.
        player.inputQueue.length = 0;
        player.lastInput = null;
        player.lastProcessedSeq = 0;
      }
      seat.member = member;
      seat.disconnectedAtMs = null;
      this.claimHost(seat.id);
      return seat;
    }
    return null;
  }

  /** Połączeni ludzie ze znanym kluczem: klucz i numer pilota, a u obserwatora null. */
  *connectedPilots(): Generator<[pilotId: string, playerId: number | null]> {
    for (const { id, member } of this.all())
      if (member?.pilotId) yield [member.pilotId, this.players.has(id) ? id : null];
  }

  /** Zwalnia miejsce na dobre. Zwraca false, gdy nikogo takiego nie było. */
  remove(id: number): boolean {
    if (!this.players.delete(id) && !this.observers.delete(id)) return false;
    if (this.hostId === id) this.reassignHost();
    return true;
  }

  /** Zwalnia sloty graczy, których okno reconnectu wygasło. Zwraca tokeny sesji usuniętych graczy —
   *  lobby czyści po nich mapę sesji (`sessions`). Wołane co tick z `lobby.maintain` ZAWSZE (także w
   *  pokoju z innymi połączonymi graczami), inaczej slot rozłączonego wisiałby wiecznie = „duch gracza". */
  pruneExpired(nowMs: number, windowMs: number): string[] {
    const removedTokens: string[] = [];
    for (const { id, member, disconnectedAtMs, sessionToken } of [...this.all()]) {
      if (member === null && disconnectedAtMs !== null && nowMs - disconnectedAtMs >= windowMs) {
        this.remove(id);
        if (sessionToken) removedTokens.push(sessionToken); // boty mają '' — pomijamy
      }
    }
    return removedTokens;
  }

  private reassignHost(): void {
    this.hostId = null;
    for (const seat of this.all()) {
      if (seat.member) {
        this.hostId = seat.id;
        break;
      }
    }
  }
}
