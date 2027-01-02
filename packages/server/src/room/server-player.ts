import { Vector3 } from 'three';
import {
  DEFAULT_PLANE_TYPE,
  Instructor,
  MATCH_LIVES,
  PLANE_TYPES,
  ZONE_COUNT,
  createDamageState,
  createFireControl,
  createHealth,
  createPilotDemands,
  createRng,
  createSimPlane,
  planeConfigOf,
  type ControlMessage,
  type DamageState,
  type DifficultyLevel,
  type FireControl,
  type Health,
  type InputFrame,
  type MatchMode,
  type PilotDemands,
  type PlaneConfig,
  type PlaneType,
  type RoomState,
  type SimPlane,
} from '@air-combat/shared';
import type { AirfieldService } from '../airfield-service';

// Kto jest w pokoju: miejsce człowieka i samolot (człowieka albo bota) ze wszystkim, co serwer o nim wie.

/**
 * Połączenie widziane przez pokój — tylko to, co potrzebne do rozsyłki. Interfejs
 * (zamiast importu Connection) przecina cykl zależności: connection.ts importuje GameRoom.
 */
export interface RoomMember {
  sendControl(msg: ControlMessage): void;
  /** Wysyła ramkę binarną (snapshot lub paczka EVENT — klient rozróżnia po pierwszym bajcie). */
  sendSnapshotBytes(bytes: Uint8Array): void;
  /** Zamknięcie połączenia z inicjatywy serwera (przejęcie slotu przez świeży reconnect zamyka
   *  stare „zombie"-połączenie). Opcjonalne — mocki testowe go nie implementują. */
  close?(): void;
  /** Skrót klucza przeglądarki gracza: po nim serwer poznaje, czyja jest powtórka. */
  readonly pilotId?: string | null;
}

/** Miejsce w pokoju: kto na nim siedzi i czy jest połączony. */
export interface Seat {
  readonly id: number;
  nick: string;
  readonly sessionToken: string;
  /** Połączenie gracza; null = rozłączony, slot trzymany na reconnect do wygaśnięcia okna. */
  member: RoomMember | null;
  /** Moment rozłączenia [ms]; null gdy podłączony. Po RECONNECT_WINDOW_MS slot zwalniany. */
  disconnectedAtMs: number | null;
}

/** Stan gracza po stronie serwera: symulacja + filtr instruktora + ostatni input + tożsamość lobby. */
export interface ServerPlayer extends Seat {
  /** Frakcja/drużyna (faza 18). FFA: frakcja = id (każdy osobno). Drużynowy: 0..TEAM_COUNT−1.
   *  Ustawiana przy wejściu i przy starcie meczu (auto-balans); stabilna w trakcie meczu. */
  faction: number;
  /** Pozostałe życia w trybie eliminacyjnym (drużynowy, faza 18): MATCH_LIVES na samolot, jak SP.
   *  0 = brak respawnu (gracz przechodzi w obserwatora). W FFA bez znaczenia (respawn nieskończony). */
  livesLeft: number;
  /** Wybór samolotu gracza z poczekalni (faza 19b). Bot: losowany przy dodaniu. Stosowany przy
   *  (re)spawnie w OBU trybach — od 2026-06-25 drużyna i samolot są rozdzielone (dowolny samolot
   *  w dowolnej drużynie), więc także w drużynowym leci się wybranym płatowcem. */
  selectedType: PlaneType;
  /** Preferowana DRUŻYNA w trybie drużynowym (rozdzielenie drużyna↔samolot 2026-06-25): gracz
   *  wybiera ją niezależnie od samolotu (selectTeam), by dwóch ludzi mogło grać razem. null = bez
   *  wyboru → auto-balans. Choosery są utrwalani w assignFactions, resztę (boty, niewybierający)
   *  balansuje serwer. W FFA bez znaczenia (frakcja = id). */
  teamPref: number | null;
  /** Typ samolotu, którym encja LATA w bieżącym życiu (faza 19b) — ustawiany w spawn(); kodowany
   *  do snapshotu (v4) i do roster. */
  planeType: PlaneType;
  /** Konfiguracja fizyki/uzbrojenia bieżącego samolotu (faza 19b) — per gracz, nie per pokój. */
  plane: PlaneConfig;
  readonly sim: SimPlane;
  readonly instructor: Instructor;
  readonly demands: PilotDemands;
  /** HP — autorytet serwera (niezmiennik nr 5). Kodowane do snapshotu jako ułamek. */
  health: Health;
  /** Kontrola ognia (kadencja + amunicja) liczona serwerowo — klient nie może jej oszukać.
   *  Re-tworzona przy zmianie typu samolotu (liczba grup broni różni się: Spitfire 1, Bf 109 2). */
  fire: FireControl;
  /** Strumień RNG rozrzutu (osobny per gracz). */
  readonly rng: () => number;
  /** Zestrzelenia wrogów (kredyt), asysty i śmierci w bieżącym meczu (tabela wyników, faza 13). */
  kills: number;
  assists: number;
  deaths: number;
  /** Zniszczone naziemne stanowiska ogniowe (po EMPLACEMENT_POINTS pkt; v6). */
  groundKills: number;
  /** Czas pozostałej ochrony po (re)spawnie [s] — nietykalny i nie zadaje sam (faza 13). */
  protectionTimerS: number;
  /** Szacowany ping [ms] (EMA z echa ticku) — diagnostyka w standings; bot = 0. */
  pingMs: number;
  /** Id strzelców, którzy trafili tę maszynę w bieżącym życiu (kredyt asyst); czyszczone przy spawnie. */
  readonly damagedBy: Set<number>;
  /** Kolejka FIFO nieskonsumowanych inputów (jeden input = jeden krok fizyki — niezmiennik
   *  reconciliation). WS gwarantuje porządek dostarczania, więc kolejność przyjścia = kolejność
   *  sekwencji. Zastępuje model „latest wins", który gubił/powtarzał inputy → drżenie kamery. */
  readonly inputQueue: InputFrame[];
  /** Ostatni SKONSUMOWANY input: podtrzymywany przy pustej kolejce (klient się spóźnia) i źródło
   *  spustu w fireWeapon. null = brak inputu w tym życiu (lot prosto neutralnymi żądaniami). */
  lastInput: InputFrame | null;
  /** Numer ostatniego INPUT uwzględnionego w fizyce — odsyłany jako ack w snapshocie. */
  lastProcessedSeq: number;
  /** Najnowszy serverTick potwierdzony przez klienta (z INPUT.ackServerTick) — baza rewindu lag-comp. */
  lastAckServerTick: number;
  readonly spawnPos: Vector3;
  readonly spawnDir: Vector3;
  /** Slot pierścienia startowego. Wstępnie kolejny (nextSlot), ale start() przydziela go
   *  na nowo (assignStartSlots) dla kolizyjnie-bezpiecznego, równomiernego rozrzutu uczestników. */
  slot: number;
  /** Pozycja na POCZĄTKU bieżącego ticku — początek zamiatanego odcinka kolizji (faza 15);
   *  po zawinięciu torusa korygowana do obrazu najbliższego pozycji końcowej. */
  readonly prevPos: Vector3;
  /** Bot serwerowy (faza 12): sterowany przez AI, member zawsze null. */
  readonly isBot: boolean;
  /** Gracz wycofał się z BIEŻĄCEGO meczu, zostając w pokoju (powrót do poczekalni bez kończenia gry
   *  innym — leaveMatch). Samolot martwy i bez respawnu; flaga znika przy starcie kolejnego meczu. */
  withdrawn: boolean;
  /** Gotowość do startu (system „Gotów" 2026-06-26): host widzi licznik gotowych. Boty zawsze true.
   *  Zerowana przy zmianie samolotu/drużyny i na starcie meczu (gracz potwierdza AKTUALNY skład). */
  ready: boolean;
  /** Poziom trudności bota (lobby slotowe RTS 2026-06-26): host edytuje per slot, więc boty mogą mieć
   *  różne poziomy. Tylko dla botów; dla ludzi pole istnieje, ale jest nieużywane. Kodowane do roster
   *  (RoomPlayer.botDifficulty) i używane przy odtworzeniu kontrolera AI (BotManager.setDifficulty). */
  botDifficulty: DifficultyLevel;
  /** Osobista pomoc HUD „strzałki wskazujące" tego gracza (localStorage klienta, rozgłaszana do pokoju
   *  2026-07-19). Serwer jej NIE używa mechanicznie — tylko przekazuje do rostera, by tabela wyników
   *  pokazała, kto lata z pomocą. Dotyczy ludzi; dla botów pozostaje domyślne false (i tak pomijane). */
  offscreenArrows: boolean;
  /** Pełny, autorytatywny stan modułowych uszkodzeń (faza 22): HP stref + pożar. NIE jedzie jeszcze
   *  w snapshocie (Część 3 doda poziomy v8) — tu serwer trzyma go i działa lokalnie. Re-tworzony przy
   *  zmianie typu samolotu (inne strefy/HP), resetowany przy (re)spawnie. */
  damage: DamageState;
  /** Bufor poziomów stref (indeks = ZONE_ROLES, 0..3) — przepisywany co tick z `damage` i podpinany
   *  pod `sim.damageLevels`, gdy są uszkodzenia (inaczej sim.damageLevels=null → tożsamość fizyki). */
  readonly damageLevelsBuf: number[];
  /** Id gracza, którego pocisk wzniecił bieżący pożar (kredyt zestrzelenia, gdy ogień dobije). −1 =
   *  brak/nieznany. Ustawiany w resolveHits przy zapłonie; zerowany przy (re)spawnie. */
  fireStarterId: number;
  /** Czy pożar wzniecił pocisk naziemnego stanowiska (flak) — wtedy ewentualne dobicie ogniem nie ma
   *  sprawcy-gracza (kill cause 'flak'). */
  fireFromAa: boolean;
  /** Czy bieżący pożar to AWARIA Z PRZEGRZANIA (z własnej winy) — wtedy dobicie ogniem nie kredytuje
   *  nikogo (kill cause 'overheat'). Ma pierwszeństwo przed fireStarterId/fireFromAa. */
  fireSelfInflicted: boolean;
  /** Łączny czas [s] lotu z przegrzanym silnikiem (heat ≥ czerwona linia) na BIEŻĄCYM życiu —
   *  ukryty (poza snapshotem), liczony serwerowo tylko dla ludzi; po OVERHEAT_FAILURE_TIME_S → awaria.
   *  Reset przy (re)spawnie. */
  overheatAccumS: number;
  /** Czy katastrofalna awaria z przegrzania już nastąpiła na tym życiu (raz na życie). */
  overheatFailed: boolean;
  /** Obsługa na lotnisku (docs/lotnisko.md, §4.4); żywa referencja w źródle snapshotu. */
  readonly service: AirfieldService;
  /** Rola w koordynacji asów (2026-07-19): 'none' = brak; 'leader' = atakuje wspólnego wroga;
   *  'wingman' = trzyma dystans i ubezpiecza lidera. Wyliczana co tick przez assignWingRoles (tylko
   *  boty-asy z wingmanRangeM>0); dla reszty stale 'none'. Serwerowe — poza snapshotem. */
  wingRole: 'none' | 'leader' | 'wingman';
  /** Id lidera dla skrzydłowego (wingRole='wingman'); −1 dla lidera/none. Utrzymywane między
   *  tickami — assignWingRoles czyta poprzednią decyzję dla histerezy (bez migotania ról). */
  wingLeaderId: number;
}

/** Samoloty pokoju w kolejności wejścia. Ta sama mapa przez całe życie pokoju. */
export type Players = ReadonlyMap<number, ServerPlayer>;

/** Ustawienia i stan pokoju, które czytają jego moduły. */
export interface RoomRules {
  readonly mode: MatchMode;
  readonly state: RoomState;
}

/** Samolot bez pilota: gracz-człowiek z zerwanym połączeniem (slot trzymany na reconnect).
 *  Boty mają member=null, ale isBot je wyklucza; wycofani/martwi nie wchodzą w gałąź 'alive'. */
export function isPilotless(player: ServerPlayer): boolean {
  return !player.isBot && player.member === null;
}

/** Wariant samolotu bota losowany deterministycznie z id (różnorodność w pokoju + powtarzalność
 *  testów; faza 19b). W trybie drużynowym i tak nadpisywany sprzętem strony (effectiveType). */
function randomBotType(id: number): PlaneType {
  const h = ((id + 1) * 2654435761) >>> 0;
  return PLANE_TYPES[h % PLANE_TYPES.length] ?? DEFAULT_PLANE_TYPE;
}

/** Nowa encja (gracz lub bot); nie spawnuje jej ani nie wpisuje do pokoju. */
export function createServerPlayer(
  id: number,
  slot: number,
  nick: string,
  sessionToken: string,
  member: RoomMember | null,
  isBot: boolean,
  forcedType?: PlaneType,
): ServerPlayer {
  // typ startowy: wymuszony (testy/balans) > losowy (bot) > domyślny Spitfire (gracz). Efektywny
  // typ na życie ustala Spawner.spawn.
  const initType = forcedType ?? (isBot ? randomBotType(id) : DEFAULT_PLANE_TYPE);
  const initPlane = planeConfigOf(initType);
  return {
    id,
    faction: id, // FFA domyślnie; tryb drużynowy nadpisze w assignFaction (auto-balans)
    livesLeft: MATCH_LIVES,
    selectedType: initType,
    teamPref: null, // brak wyboru drużyny → auto-balans (drużynowy); ustawiany przez selectTeam
    planeType: initType,
    plane: initPlane,
    sim: createSimPlane(),
    instructor: new Instructor(),
    demands: createPilotDemands(),
    health: createHealth(initPlane.hpPool),
    fire: createFireControl(initPlane.armament),
    rng: createRng((id + 1) ^ 0x9e37),
    kills: 0,
    assists: 0,
    deaths: 0,
    groundKills: 0,
    protectionTimerS: 0,
    pingMs: 0,
    damagedBy: new Set<number>(),
    nick,
    sessionToken,
    member,
    disconnectedAtMs: null,
    inputQueue: [],
    lastInput: null,
    lastProcessedSeq: 0,
    lastAckServerTick: 0,
    spawnPos: new Vector3(),
    spawnDir: new Vector3(),
    slot,
    prevPos: new Vector3(),
    isBot,
    withdrawn: false,
    ready: isBot, // boty zawsze gotowe; człowiek potwierdza przyciskiem „Gotów"
    botDifficulty: 'normalny', // nadpisywane przez addBot dla botów; dla ludzi nieużywane
    offscreenArrows: false, // klient dośle stan z localStorage (setOffscreenArrows) po wejściu do pokoju
    damage: createDamageState(initPlane.zones), // pełna sprawność; reset też na (re)spawnie
    damageLevelsBuf: new Array<number>(ZONE_COUNT).fill(0),
    fireStarterId: -1,
    fireFromAa: false,
    fireSelfInflicted: false,
    overheatAccumS: 0,
    overheatFailed: false,
    service: { servicing: false, timerS: 0 },
    wingRole: 'none',
    wingLeaderId: -1,
  };
}
