import { Vector3 } from 'three';
import {
  BOT_CONFIG,
  BULLET_POOL_CAPACITY,
  BulletPool,
  INTERP_DELAY_MS,
  Instructor,
  LAGCOMP_HISTORY_TICKS,
  LAGCOMP_MAX_REWIND_MS,
  MATCH_END_VIEW_DELAY_S,
  MATCH_END_WRECK_SETTLE_MAX_S,
  MAX_EVENTS_PER_FRAME,
  MAX_OBSERVERS_PER_ROOM,
  MAX_PLAYERS_PER_ROOM,
  PHYSICS_HZ,
  DEFAULT_PLANE_TYPE,
  ENGINE_HEAT_REDLINE,
  OVERHEAT_FAILURE_TIME_S,
  PositionHistory,
  SPAWN_PROTECTION_S,
  airDensityKgM3,
  applyDamage,
  applyZoneHit,
  CANNON_DAMAGE_THRESHOLD,
  chooseSpawnIndex,
  compareFfa,
  createDamageState,
  createFireControl,
  createHealth,
  createPilotDemands,
  createRng,
  createSimPlane,
  createTerrain,
  createEmplacements,
  applyDispersion,
  AA_BALLISTICS,
  EMPLACEMENT_BULLET_OWNER,
  EMPLACEMENT_DISPERSION_MRAD,
  EMPLACEMENT_HIT_RADIUS_M,
  MRAD_TO_RAD,
  encodeEvents,
  encodeSnapshot,
  eventsByteLength,
  factionsInPlay,
  firstZoneHit,
  flutterWingDamageHp,
  effectiveFlapIndex,
  flapRipWingDamageHp,
  nearestZoneToPoint,
  getForward,
  MATCH_LIVES,
  nearestToroidalImage,
  overheatDamageHp,
  pilotStep,
  PLANE_TYPES,
  planeConfigOf,
  planesCollide,
  resetFireControl,
  resetHealth,
  maybeIgnite,
  resetDamageState,
  segmentSphereHit,
  segmentSphereHitT,
  smallerTeamIndex,
  snapshotByteLength,
  SPOT_RANGE_M,
  stepFire,
  resetHiddenPilotState,
  stepPilotedPlane,
  stepWreckPiloted,
  tasToIasMs,
  TEAM_COUNT,
  totalAmmo,
  updateFire,
  updateLifecycle,
  validatePlaneState,
  WEP_MIN_THROTTLE,
  wrapToArena,
  isCriticalDamage,
  zoneLevels,
  zoneRoleIndex,
  ZONE_COUNT,
  ZoneControl,
  type AaFire,
  type AaTarget,
  type BotWingOrders,
  type DamageState,
  type Emplacement,
  type ChatMessage,
  type ControlMessage,
  type DifficultyLevel,
  type FireControl,
  type GameEvent,
  type Health,
  type InputFrame,
  type MatchEndReason,
  type MatchMember,
  type MatchMode,
  type PilotCommand,
  type PilotDemands,
  type PlaneConfig,
  type PlaneState,
  type PlaneType,
  type RoomObserver,
  type RoomPlayer,
  type RoomState,
  type RoomSummary,
  type SimPlane,
  type SnapshotEntitySource,
  type StandingRow,
  type Terrain,
  type ZoneOccupant,
  type ZoneRole,
} from '@air-combat/shared';
import { stepAirfieldService, type AirfieldService } from './airfield-service';
import { BOT_THINK_INTERVAL, BotManager, MAX_BOTS_PER_ROOM } from './bot-manager';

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

const SPAWN_ALTITUDE_M = 800;
const SPAWN_THROTTLE = 0.8;
/** Gaz krążenia samolotu bez pilota (rozłączony gracz) — podtrzymuje energię w locie auto-poziomym. */
const DISCONNECT_CRUISE_THROTTLE = 0.7;
/** Z wysuniętym podwoziem krążenie na 0,7 gazu to opadanie 2 m/s, więc wtedy pełny gaz. */
const DISCONNECT_GEAR_DOWN_THROTTLE = 1;
/** Najwyżej tyle ponad horyzont autopilot unosi nos, żeby utrzymać wysokość [rad]. */
const AUTOPILOT_MAX_NOSE_UP_RAD = (12 * Math.PI) / 180;
/** Promień pierścienia spawnów [m] (jak w kliencie: start na obrzeżach, nosem do środka). */
const SPAWN_RING_RADIUS_M = 8000;
/** Tyle slotów ma pierścień do 8 samolotów; na nim stoją wszystkie pomiary botów, więc się nie zmienia. */
const SPAWN_RING_SLOTS = 8;
/** Różnica wysokości sąsiednich slotów [m]. */
const SPAWN_SLOT_CLIMB_M = 60;

const FORWARD_Z = new Vector3(0, 0, 1);

/** Bufor interpolacji klienta w tickach — składnik rewindu lag-comp (faza 11). */
const INTERP_DELAY_TICKS = Math.round((INTERP_DELAY_MS / 1000) * PHYSICS_HZ);
/** Cap rewindu lag-comp w tickach (decyzja designerska z faza-11.md). */
const MAX_REWIND_TICKS = Math.round((LAGCOMP_MAX_REWIND_MS / 1000) * PHYSICS_HZ);

/**
 * Kolejka inputów gracza: jeden input = jeden krok fizyki (niezmiennik reconciliation —
 * patrz piloted-plane.ts). Klient predykuje DOKŁADNIE jeden krok na wysłany input; serwer musi
 * skonsumować ten sam ciąg. Model „latest wins" gubił/powtarzał inputy przy dryfie faz zegarów
 * klient↔serwer (oba 60 Hz, ale niezsynchronizowane) → stały rozjazd ~1 tick (~1,5 m co snapshot
 * nawet przy 2 ms ping) → drżenie kamery pościgowej. TARGET = docelowa głębokość bufora jittera:
 * w normalnej grze kolejka ma 0–2 wpisy (drain się nie odpala, każdy input zużyty raz → korekty
 * ~mm). Po przestoju klienta (burst do ~15 ramek) nextInput odrzuca nadmiar ponad TARGET, by nie
 * narastało opóźnienie inputu. MAX = twardy limit pamięci (gdy gracz martwy/respawn nie konsumuje;
 * spawn i tak czyści kolejkę). */
const INPUT_QUEUE_TARGET = 3;
const INPUT_QUEUE_MAX = 64;

/** Sentinel „brak strzelca" w evencie KILL (śmierć od ziemi/kolizji). */
const NO_KILLER = 0;
/** Snapshot rejestratora i obserwatorów nie oznacza żadnego samolotu jako własnego. */
const NO_LOCAL_PLANE = -1;

/** Limit historii czatu pokoju (poczekalnia) — tyle ostatnich wiadomości dostaje nowy gracz. */
const CHAT_HISTORY_MAX = 30;

const scratchHitCenter = new Vector3();
/** Koniec wydłużonego odcinka narrow-phase (pos + v·dt) — patrz resolveHits (anty-tunelowanie stref). */
const scratchZoneEnd = new Vector3();
/** Punkt wejścia pocisku w sferę obrysu — fallback wyboru najbliższej strefy (resolveHits). */
const scratchHitEntry = new Vector3();
/** Bufor zawinięcia torusa dla kroku bota (caller `wrapToArena` go nie czyta). */
const scratchBotWrap = new Vector3();
/** Bufory kierunku/prędkości pocisku AA (zero alokacji per strzał stanowiska). */
const scratchAaDir = new Vector3();
const scratchAaVel = new Vector3();
/** Bufor kierunku auto-poziomowania samolotu bez pilota (zero alokacji per tick). */
const scratchAutopilotDir = new Vector3();
/** Reużywalna komenda auto-stabilizacji (jeden wątek, sekwencyjnie) — pola aim nadpisywane per tick. */
const autopilotCommand: PilotCommand = {
  throttle: DISCONNECT_CRUISE_THROTTLE,
  wep: false,
  flaps: 0,
  gear: false,
  pitchUp: 0,
  rollRight: 0,
  yawRight: 0,
  aimX: 0,
  aimY: 0,
  aimZ: 1,
};

/** Koordynacja asów (2026-07-19): obecny lider TRACI rolę, gdy oddali się od wspólnego wroga poza
 *  ten dystans [m] (albo skończy mu się amunicja) — wtedy najbliższy skrzydłowy z amunicją przejmuje
 *  atak. Nieco większy od `wingmanRangeM` skrzydłowego (~1000 m) o histerezę: rola nie migocze, gdy
 *  lider oscyluje wokół granicy trzymania skrzydłowego. */
const WING_LEADER_HANDOFF_RANGE_M = 1100;

interface SpawnSlot {
  pos: Vector3;
  dir: Vector3;
}

/**
 * Buduje pierścień slotów startowych: pozycja na obrzeżach areny, nos poziomo ku środkowi
 * (strefa kontroli w centrum). Wysokość rośnie ze slotem, żeby spawny się nie nakładały w
 * pionie; na większym pierścieniu każda połowa ma te same wysokości, więc w 5 na 5 żadna strona
 * nie zaczyna wyżej. Sloty są jednocześnie kandydatami wyboru miejsca respawnu (shared/world/spawn).
 */
function buildSpawnRing(slots: number): SpawnSlot[] {
  const ring: SpawnSlot[] = [];
  for (let slot = 0; slot < slots; slot++) {
    const angle = (slot / slots) * Math.PI * 2;
    const step = slots > SPAWN_RING_SLOTS ? slot % Math.ceil(slots / 2) : slot;
    const pos = new Vector3(
      Math.cos(angle) * SPAWN_RING_RADIUS_M,
      SPAWN_ALTITUDE_M + step * SPAWN_SLOT_CLIMB_M,
      Math.sin(angle) * SPAWN_RING_RADIUS_M,
    );
    const dir = new Vector3(-Math.cos(angle), 0, -Math.sin(angle)).normalize();
    ring.push({ pos, dir });
  }
  return ring;
}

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
interface Seat {
  readonly id: number;
  nick: string;
  readonly sessionToken: string;
  /** Połączenie gracza; null = rozłączony, slot trzymany na reconnect do wygaśnięcia okna. */
  member: RoomMember | null;
  /** Moment rozłączenia [ms]; null gdy podłączony. Po RECONNECT_WINDOW_MS slot zwalniany. */
  disconnectedAtMs: number | null;
}

/** Stan gracza po stronie serwera: symulacja + filtr instruktora + ostatni input + tożsamość lobby. */
interface ServerPlayer extends Seat {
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

export class GameRoom {
  readonly terrain: Terrain;
  state: RoomState = 'waiting';
  /** Tryb meczu (faza 18): 'ffa' (deathmatch + respawn, faza 13) albo 'team' (drużynowy,
   *  eliminacja jak SP). Ustawiany przez lobby przy tworzeniu pokoju; stały przez życie pokoju. */
  mode: MatchMode = 'ffa';
  /** Poziom trudności botów. Ustawiany przy tworzeniu pokoju (lobby) i zmienialny przez HOSTA w
   *  poczekalni (applyRoomSettings). Stosowany przy przebudowie rosteru botów (setBots). */
  difficulty: DifficultyLevel = 'normalny';
  hostId: number | null = null;
  /** Prywatna walka z botami: lista pokoi jej nie pokazuje. */
  hidden = false;
  /** Rejestrator walki (fight-recording.ts): dostaje to samo co gracze; null = wyłączony. */
  recorder: RoomMember | null = null;
  private readonly players = new Map<number, ServerPlayer>();
  /** Obserwatorzy: osobno od `players`, więc symulacja, wyniki i snapshot w ogóle ich nie widzą. */
  private readonly observers = new Map<number, Seat>();
  /** Ostatnie wiadomości czatu pokoju (poczekalnia) — wysyłane nowemu graczowi po wejściu, by
   *  widział kontekst rozmowy. Bufor pierścieniowy o pojemności CHAT_HISTORY_MAX. */
  private readonly chatHistory: ChatMessage[] = [];
  private nextId = 0;
  private nextSlot = 0;
  /** Licznik ticków fizyki (u32 w protokole) — monotoniczny, znacznik snapshotu. */
  tick = 0;

  /** Bufor źródeł snapshotu — przebudowywany przy zmianie składu (zero alokacji per tick). */
  private snapshotSources: SnapshotEntitySource[] = [];

  // --- pętla meczu (faza 13; P1 2026-06-19: oba tryby eliminacyjne jak SP) ---
  /**
   * Mecz rozstrzygnięty, ale matchEnded WSTRZYMANE (≥ MATCH_END_VIEW_DELAY_S, dłużej póki wraki
   * spadają): pokój zostaje 'playing' (fizyka + snapshoty lecą), więc klienci widzą, jak ostatni
   * pokonany wróg dymi i spada AŻ DO UDERZENIA, zanim dostaną tabelę. null = brak oczekującego końca;
   * werdykt zamrożony przy rozstrzygnięciu. Parytet z SP (matchEndPending w main.ts).
   */
  private pendingEnd: { winnerId: number | null; winningFaction: number | null; reason: MatchEndReason } | null = null;
  private pendingEndTimerS = 0;
  /** Wynik ostatniego meczu (ekran wyników / diagnostyka). */
  winnerId: number | null = null;
  /** Zwycięska drużyna ostatniego meczu drużynowego (faza 18); null w FFA i przy remisie. */
  winningFaction: number | null = null;
  lastEndReason: MatchEndReason | null = null;
  /** Pierścień slotów startowych (pozycja + nos ku środkowi) — kandydaci wyboru spawnu. */
  private spawnRing = buildSpawnRing(SPAWN_RING_SLOTS);
  private spawnRingPositions = this.spawnRing.map((s) => s.pos);
  /** Scratch pozycji żywych wrogów do wyboru spawnu (zero alokacji per respawn). */
  private readonly occupantScratch: Vector3[] = [];
  /** Scratch uczestników do oceny eliminacji (faza 18 / P1; factionsInPlay, zero alokacji). */
  private readonly teamMembersScratch: MatchMember[] = [];

  // --- kontrola strefy KotH (faza 17): dodatkowy warunek zwycięstwa, parytet z SP ---
  /** Autorytatywny stan przejmowania strefy (KotH bez cofania); reset przy starcie meczu. */
  private readonly zone = new ZoneControl();
  /** Bufor okupantów strefy wielokrotnego użytku (zero alokacji per tick). */
  private readonly zoneOccupantScratch: ZoneOccupant[] = Array.from(
    { length: MAX_PLAYERS_PER_ROOM },
    () => ({ faction: 0, alive: false, xM: 0, zM: 0 }),
  );
  /** Frakcja kontrolująca strefę teraz albo null (pusta/sporna) — do statusu paska klienta. */
  private zoneControlling: number | null = null;
  /** Czy w strefie jest żywy samolot (pauza spornej ≠ pusta) — do statusu paska klienta. */
  private zoneOccupied = false;

  // --- walka (faza 11): autorytatywne pociski + lag-comp + kolejka eventów ---
  /** Pociski autorytatywne (wszyscy gracze w pokoju dzielą pulę — kill credit po ownerId). */
  private readonly pool = new BulletPool(BULLET_POOL_CAPACITY);
  /** Historia pozycji do rewindu celów przy hit-detekcji. */
  private readonly history = new PositionHistory(LAGCOMP_HISTORY_TICKS, MAX_PLAYERS_PER_ROOM);
  /** Zdarzenia walki uzbierane w tej klatce, rozsyłane razem ze snapshotem (binarnie). */
  private pendingEvents: GameEvent[] = [];
  /** Bufor wyjściowy ramki EVENT (alokowany leniwie pod największą paczkę). */
  private eventScratch = new Uint8Array(0);

  // --- naziemne stanowiska ogniowe (AA, v6): autorytatywne cele naziemne na zboczach góry ---
  /** Stanowiska — pozycje deterministyczne z seeda terenu (klient liczy je sam, bez snapshotu). */
  private readonly emplacements: Emplacement[];
  /** Strumień RNG rozrzutu pocisków AA (osobny od strumieni graczy). */
  private readonly aaRng = createRng(0xa1a1 >>> 0);
  /** Strumień RNG losów zapłonu po trafieniu (faza 22) — osobny od rozrzutu, by nie zaburzać
   *  determinizmu balistyki; pożar jest stanem czysto serwerowym (klient nie predykuje zapłonu). */
  private readonly damageRng = createRng(0xf12e >>> 0);
  /** Scratch celów dla stanowisk (żywe, nietykalne samoloty) — zero alokacji wpisów per tick. */
  private readonly aaTargetScratch: AaTarget[] = Array.from({ length: MAX_PLAYERS_PER_ROOM }, () => ({
    id: 0,
    position: new Vector3(),
    velocity: new Vector3(),
  }));

  // --- boty (faza 12): kontrolery AI dla encji bez połączenia ---
  private readonly botManager = new BotManager();
  /** Scratch listy celów bota (żywe stany innych uczestników) — zero alokacji per decyzja. */
  private readonly botTargetScratch: PlaneState[] = [];
  /** Część wytrzymałości kolejnych wrogów z `botTargetScratch`. */
  private readonly botTargetHealthScratch: number[] = [];
  private readonly botTargetPlaneScratch: PlaneConfig[] = [];
  private readonly botTargetHumanScratch: boolean[] = [];
  private readonly botAllyScratch: PlaneState[] = [];
  /** Ruch dla separacji asa: wszyscy INNI żywi, TAKŻE sojusznicy (osobny bufor, bo
   *  botTargetScratch filtruje frakcję). */
  private readonly botTrafficScratch: PlaneState[] = [];
  /** Scratch arbitrażu ról lider/skrzydłowy (2026-07-19): żywe asy z ich wspólnym celem i kwadratem
   *  dystansu do niego. Pre-alokowane sloty (zero alokacji per tick); `wingAceCount` = ile użytych. */
  private readonly wingAceScratch: {
    ace: ServerPlayer | null;
    target: ServerPlayer | null;
    distSq: number;
  }[] = Array.from({ length: MAX_PLAYERS_PER_ROOM }, () => ({ ace: null, target: null, distSq: 0 }));
  private wingAceCount = 0;
  private readonly wingImageScratch = new Vector3();
  /** Reużywalny rozkaz skrzydłowego (wingOrdersFor) — pole `leader` nadpisywane per bot. */
  private readonly wingOrderScratch: BotWingOrders = { role: 'wingman', leader: null };
  /** Scratch listy żywych, nietykalnych encji do testu kolizji (faza 15) — zero alokacji per tick. */
  private readonly collisionScratch: ServerPlayer[] = [];

  constructor(
    readonly code: string,
    seed?: number,
    private readonly onError?: (msg: string) => void,
    /** Kanał logów informacyjnych (start/koniec meczu) — konsola serwera. */
    private readonly onInfo?: (msg: string) => void,
  ) {
    this.terrain = createTerrain(seed);
    this.emplacements = createEmplacements(this.terrain);
  }

  get playerCount(): number {
    return this.players.size;
  }

  /** Liczba podłączonych (nie czekających na reconnect) graczy — do sprzątania pustych pokoi. */
  get connectedCount(): number {
    let n = 0;
    for (const seat of this.seats()) if (seat.member) n++;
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
  private *seats(): Generator<Seat> {
    yield* this.players.values();
    yield* this.observers.values();
  }

  private seat(id: number): Seat | undefined {
    return this.players.get(id) ?? this.observers.get(id);
  }

  /** Liczba ludzi, także obserwatorów (z połączeniem lub w oknie reconnectu) — boty NIE trzymają pokoju przy życiu. */
  get humanCount(): number {
    let n = this.observers.size;
    for (const p of this.players.values()) if (!p.isBot) n++;
    return n;
  }

  /** Liczba botów w pokoju — diagnostyka/testy. */
  get botCount(): number {
    return this.botManager.count;
  }

  summary(): RoomSummary {
    return {
      code: this.code,
      playerCount: this.players.size,
      maxPlayers: MAX_PLAYERS_PER_ROOM,
      state: this.state,
      mode: this.mode,
      observersFull: !this.hasFreeObserverSeat,
    };
  }

  roomObservers(): RoomObserver[] {
    return Array.from(this.observers.values(), ({ id, nick }) => ({ id, nick }));
  }

  roomPlayers(): RoomPlayer[] {
    // planeType = wybór gracza (effectiveType = selectedType w obu trybach od 2026-06-25); faction =
    // drużyna do grupowania/kolorowania w poczekalni. Pokazuje, czym i po której stronie gracz poleci.
    return [...this.players.values()].map((p) => ({
      id: p.id,
      nick: p.nick,
      planeType: this.effectiveType(p),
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

  /**
   * Dołącza nowego gracza. W 'waiting' samolot dostaje pozycję spoczynkową; w 'playing'
   * (late join) spawnuje się po RESPAWN_DELAY_S (life='dead' z wyzerowanym timerem — pułapka:
   * MVP fazy 10 nie czeka na koniec meczu). Pierwszy gracz w pokoju zostaje hostem.
   */
  addPlayer(nick: string, sessionToken: string, member: RoomMember | null): number {
    const player = this.createPlayer(nick, sessionToken, member, false);
    if (this.hostId === null) this.hostId = player.id;
    this.enterWorld(player);
    return player.id;
  }

  /** Wpuszcza człowieka bez samolotu, w każdym stanie pokoju. Pierwszy w pokoju też zostaje hostem. */
  addObserver(nick: string, sessionToken: string, member: RoomMember | null): number {
    const id = this.nextId++;
    this.observers.set(id, { id, nick, sessionToken, member, disconnectedAtMs: null });
    if (this.hostId === null) this.hostId = id;
    return id;
  }

  /** Zmiana roli w poczekalni; numer, połączenie i rola gospodarza zostają. Bez wolnego miejsca nic się nie zmienia. */
  setObserver(id: number, observe: boolean): void {
    if (this.state !== 'waiting') return;
    const seat = observe ? this.players.get(id) : this.observers.get(id);
    if (!seat || (observe ? !this.hasFreeObserverSeat : !this.hasFreeSlot)) return;
    const { nick, sessionToken, member, disconnectedAtMs } = seat;
    if (observe) {
      if (this.players.get(id)?.isBot) return;
      this.players.delete(id);
      this.observers.set(id, { id, nick, sessionToken, member, disconnectedAtMs });
      this.rebuildSnapshotSources();
    } else {
      this.observers.delete(id);
      this.enterWorld(this.createPlayer(nick, sessionToken, member, false, undefined, id));
    }
    if (this.mode === 'team') this.assignFactions(); // boty wyrównują składy, jak przy każdej zmianie
    this.broadcastRoomUpdate();
  }

  /**
   * Dokłada bota jako pełnoprawną encję pokoju (member=null, sterowany przez AI). Bot NIGDY
   * nie zostaje hostem ani nie trzyma pokoju przy życiu (patrz humanCount). Nick z puli [BOT].
   * `planeType` wymusza samolot (sesje balansowe/testy); bez niego bot losuje typ (faza 19b).
   */
  addBot(difficulty: DifficultyLevel, planeType?: PlaneType, team?: number): number {
    // neutralny nick nadaje refreshBotName() w spawn() (2026-06-26: nazwy botów nie zależą już od
    // samolotu/strony); pusty startowy nick zostaje zastąpiony pierwszym callsignem z puli.
    const player = this.createPlayer('', '', null, true, planeType);
    player.botDifficulty = difficulty;
    // Lobby slotowe RTS (2026-06-26): bot dodany do KONKRETNEJ drużyny dostaje jawne teamPref —
    // assignFaction(s) honoruje je jak wybór człowieka (umożliwia dowolne składy, np. „2 vs 6 botów").
    // Bez team (stary addBot / FFA) teamPref=null → bot jest wypełniaczem auto-balansu (jak dotąd).
    if (team !== undefined && this.mode === 'team' && team >= 0 && team < TEAM_COUNT) {
      player.teamPref = team;
    }
    // strumień RNG bota osobny od strumienia rozrzutu ognia (inna stała mieszająca)
    this.botManager.add(player.id, difficulty, this.botSeed(player.id));
    this.enterWorld(player); // spawn() zresetuje też kontroler AI (isBot) i nada nick wg typu
    return player.id;
  }

  /** Deterministyczny seed strumienia RNG bota (stały dla danego id) — używany przy add i przy
   *  odtworzeniu kontrolera po zmianie poziomu (setBotDifficulty), żeby zachowanie było powtarzalne. */
  private botSeed(id: number): number {
    return (id + 1) ^ 0x0b07;
  }

  /** Nadaje botowi neutralny nick (callsign), jeśli jeszcze go nie ma. Nazwy NIE zależą już od
   *  samolotu/strony (2026-06-26: koniec historycznego dobierania narodowości do płatowca) — nick
   *  jest stabilny między respawnami i zmianami trybu (no-op, gdy bot ma już nick z puli). */
  private refreshBotName(player: ServerPlayer): void {
    if (!player.isBot) return;
    if (!this.botManager.hasBotName(player.nick)) {
      player.nick = this.botManager.nextName();
    }
  }

  /** Wariant samolotu bota losowany deterministycznie z id (różnorodność w pokoju + powtarzalność
   *  testów; faza 19b). W trybie drużynowym i tak nadpisywany sprzętem strony (effectiveType). */
  private randomBotType(id: number): PlaneType {
    const h = ((id + 1) * 2654435761) >>> 0;
    return PLANE_TYPES[h % PLANE_TYPES.length] ?? DEFAULT_PLANE_TYPE;
  }

  /** Tworzy encję (gracz lub bot) i wpisuje do mapy; nie spawnuje ani nie ustawia hosta. */
  private createPlayer(
    nick: string,
    sessionToken: string,
    member: RoomMember | null,
    isBot: boolean,
    forcedType?: PlaneType,
    id = this.nextId++,
  ): ServerPlayer {
    const slot = this.nextSlot++ % this.spawnRing.length;
    // typ startowy: wymuszony (testy/balans) > losowy (bot) > domyślny Spitfire (gracz). Efektywny
    // typ na życie ustala spawn()→applyPlaneSelection (drużynowy nadpisuje wg strony).
    const initType = forcedType ?? (isBot ? this.randomBotType(id) : DEFAULT_PLANE_TYPE);
    const initPlane = planeConfigOf(initType);
    const player: ServerPlayer = {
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
    this.players.set(id, player);
    return player;
  }

  /** Spawnuje świeżą encję; w trakcie meczu wchodzi jako late join (dead → spawn po RESPAWN_DELAY_S). */
  private enterWorld(player: ServerPlayer): void {
    this.assignFaction(player); // auto-balans drużyn (faza 18); w FFA → frakcja = id
    this.spawn(player);
    if (this.state === 'playing') {
      player.sim.state.life = 'dead';
      player.sim.state.lifeTimerS = 0;
    }
    this.rebuildSnapshotSources();
  }

  /**
   * Przydziela frakcję pojedynczej encji (auto-balans, faza 18). FFA: frakcja = id (każdy
   * osobno, zgodnie ze strefą f17). Drużynowy: do MNIEJSZEJ drużyny (host, boty i late-join
   * trafiają na zmianę) — istniejący gracze mają już frakcje drużyn 0..TEAM_COUNT−1.
   */
  private assignFaction(player: ServerPlayer): void {
    if (this.mode !== 'team') {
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
  private assignFactions(): void {
    if (this.mode !== 'team') {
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

  /** Typ samolotu, którym gracz poleci (faza 19b): od 2026-06-25 w OBU trybach = wybór gracza
   *  (selectedType) — drużyna i samolot są rozdzielone. Jedno źródło dla roster i (re)spawnu. */
  private effectiveType(player: ServerPlayer): PlaneType {
    return player.selectedType;
  }

  /**
   * Ustawia samolot gracza na bieżące życie wg typu efektywnego (faza 19b). Gdy typ się zmienił
   * (zmiana wyboru, przydział drużyny, late-join): podmienia konfigurację, RE-TWORZY kontrolę ognia
   * (liczba grup broni różni się: Spitfire 1, Bf 109 2 — resetFireControl nie zmienia długości)
   * i HP, po czym przebudowuje źródła snapshotu (ammoMax/planeType/ref fire). Zwraca true, gdy
   * doszło do zmiany (caller nie musi już resetować HP/ognia — są świeże).
   */
  private applyPlaneSelection(player: ServerPlayer): boolean {
    const type = this.effectiveType(player);
    if (type === player.planeType) return false;
    player.planeType = type;
    player.plane = planeConfigOf(type);
    player.health = createHealth(player.plane.hpPool);
    player.fire = createFireControl(player.plane.armament);
    player.damage = createDamageState(player.plane.zones); // inne strefy/HP per typ (faza 22)
    this.rebuildSnapshotSources(); // nowe ref fire/health + ammoMax + planeType per encja
    return true;
  }

  /**
   * Wybór samolotu gracza w poczekalni (faza 19b). Od 2026-06-25 w OBU trybach wprost wybór płatowca
   * (selectedType) — drużyna i samolot są rozdzielone (dowolny samolot w dowolnej drużynie), więc
   * wybór samolotu NIE zmienia już frakcji. Drużynę gracz wybiera osobno (selectTeam). Stosowane
   * przy najbliższym (re)spawnie (start meczu). Boty/nieznani ignorowani (niezm. nr 11: clamp w connection).
   */
  selectPlane(id: number, type: PlaneType): void {
    const player = this.players.get(id);
    if (!player || player.isBot) return;
    if (player.selectedType === type) return;
    player.selectedType = type;
    player.ready = false; // zmiana składu → ponowne potwierdzenie gotowości (system „Gotów")
    this.broadcastRoomUpdate(); // roster pokazuje nowy typ w poczekalni
  }

  /**
   * Wybór DRUŻYNY gracza w poczekalni (rozdzielenie drużyna↔samolot 2026-06-25): pozwala dwóm ludziom
   * celowo grać po tej samej stronie. Zapamiętuje preferencję (teamPref) i od razu przenosi gracza na
   * tę frakcję — natychmiast widoczne w roster/kolorach poczekalni. WOLNY WYBÓR: nie wymuszamy balansu
   * między ludźmi (boty wyrównują w assignFactions). Tylko tryb drużynowy; poza nim / dla bota / nieznanego
   * gracza = no-op. `team` jest już zwalidowany/zklampowany w connection (niezm. nr 11).
   */
  selectTeam(id: number, team: number): void {
    if (this.mode !== 'team') return;
    const player = this.players.get(id);
    if (!player || player.isBot) return;
    if (team < 0 || team >= TEAM_COUNT) return; // obrona — connection klampuje wcześniej
    if (player.teamPref === team) return;
    player.teamPref = team;
    player.ready = false; // zmiana składu → ponowne potwierdzenie gotowości (system „Gotów")
    // utrwal wybór i rebalansuj boty na żywo: poczekalnia pokazuje DOKŁADNIE skład, który wystartuje
    // (WYSIWYG) — ludzie zostają tam, gdzie ich widać, boty wyrównują wokół nich. assignFactions ustawia
    // faction tego gracza z teamPref; przy starcie jest wołane ponownie (idempotentnie).
    this.assignFactions();
    this.broadcastRoomUpdate();
  }

  /**
   * Gracz oznacza GOTOWOŚĆ do startu (system „Gotów" 2026-06-26). Host widzi licznik gotowych i
   * startuje świadomie (nie czeka na wszystkich — AFK nie blokuje gry). Tylko człowiek; bot/nieznany
   * gracz = no-op (boty są gotowe z definicji). Zerowane przy zmianie samolotu/drużyny i na starcie.
   */
  setReady(id: number, ready: boolean): void {
    const player = this.players.get(id);
    if (!player || player.isBot) return;
    if (player.ready === ready) return;
    player.ready = ready;
    this.broadcastRoomUpdate();
  }

  /**
   * Gracz zmienia osobistą pomoc HUD „strzałki wskazujące" (2026-07-19). Ustawienie jest lokalne po
   * stronie klienta (localStorage), ale rozgłaszamy je do rostera, by tabela wyników pokazała u każdego,
   * czy lata z pomocą. Serwer NIE używa tej flagi mechanicznie. Tylko człowiek; bot/nieznany = no-op.
   * Bez ograniczenia do 'waiting' — gracz może ją przełączyć również w trakcie meczu (roster leci dalej).
   */
  setOffscreenArrows(id: number, enabled: boolean): void {
    const player = this.players.get(id);
    if (!player || player.isBot) return;
    if (player.offscreenArrows === enabled) return;
    player.offscreenArrows = enabled;
    this.broadcastRoomUpdate();
  }

  /**
   * HOST zmienia ustawienia pokoju w poczekalni: tryb meczu / liczba botów / poziom trudności
   * (decyzja użytkownika 2026-06-21: ustawienia ustala host; reszta przez czat). Tylko w stanie
   * 'waiting' — w trakcie meczu no-op (caller w connection sprawdza też, czy to host). Pola
   * opcjonalne (undefined = bez zmian); wartości już zwalidowane/zklampowane w connection.
   * Zmiana liczby/poziomu botów przebudowuje roster botów (brak pojedynczego removeBot).
   */
  applyRoomSettings(opts: { mode?: MatchMode; bots?: number; difficulty?: DifficultyLevel }): void {
    if (this.state !== 'waiting') return;
    let changed = false;
    if (opts.mode !== undefined && opts.mode !== this.mode) {
      this.mode = opts.mode;
      // tryb wpływa na frakcje (drużynowy → auto-balans / utrwalone wybory drużyn). Frakcje i tak
      // przydziela assignFactions() przy start(), ale przydzielamy je już teraz, żeby poczekalnia
      // od razu pokazała poprawny podział na drużyny (kolumny + kolory).
      this.assignFactions();
      // zmiana trybu = istotna zmiana składu (FFA↔drużyny) → ludzie potwierdzają gotowość od nowa
      for (const p of this.players.values()) if (!p.isBot) p.ready = false;
      changed = true;
    }
    let diffChanged = false;
    if (opts.difficulty !== undefined && opts.difficulty !== this.difficulty) {
      this.difficulty = opts.difficulty;
      diffChanged = true;
    }
    // przebuduj boty tylko gdy faktycznie zmienia się liczba ALBO poziom (poziom „zapieka się"
    // w bocie przy dodaniu) — bez tego sama zmiana trybu churn'owałaby id botów bez potrzeby.
    const wantBots = opts.bots !== undefined ? Math.floor(opts.bots) : this.botCount;
    if (wantBots !== this.botCount || diffChanged) {
      this.setBots(wantBots, this.difficulty);
      changed = true;
    }
    if (!changed) return;
    this.broadcastRoomUpdate();
    // komunikat systemowy na czacie — wszyscy widzą wynegocjowane ustawienia (wspólne ustalanie)
    const modeLabel = this.mode === 'team' ? 'Drużynowy' : 'FFA';
    this.systemChat(`Ustawienia pokoju: ${modeLabel}, boty ${String(this.botCount)} (${this.difficulty}).`);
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
    for (let i = 0; i < target; i++) this.addBot(difficulty); // addBot odbudowuje też źródła snapshotu
    this.rebuildSnapshotSources();
  }

  /**
   * HOST dodaje pojedynczego bota do slotu (lobby slotowe RTS 2026-06-26). W trybie drużynowym do
   * wskazanej `team` (jawny teamPref → honorowany przez assignFactions, dowolne składy jak „2 vs 6"),
   * w FFA bez drużyny. `planeType` wymusza samolot nowego bota (host wybiera w poczekalni; brak →
   * serwer losuje typ z id). Klamp pojemności: pełny pokój / limit botów = no-op. Tylko w 'waiting'
   * (egzekucja host/stan w connection). Po dodaniu rebalansujemy frakcje, by poczekalnia == start
   * (WYSIWYG: wypełniacze ułożą się wokół jawnie postawionych slotów).
   */
  hostAddBot(team: number | null, difficulty: DifficultyLevel, planeType?: PlaneType): void {
    if (this.state !== 'waiting') return;
    if (this.players.size >= MAX_PLAYERS_PER_ROOM || this.botCount >= MAX_BOTS_PER_ROOM) return;
    // planeType brak → addBot losuje typ z id (różnorodność w pokoju; host wybrał „Losowy" w poczekalni)
    this.addBot(difficulty, planeType, team ?? undefined);
    if (this.mode === 'team') this.assignFactions();
    this.broadcastRoomUpdate();
  }

  /** HOST usuwa konkretnego bota ze slotu (lobby slotowe RTS 2026-06-26). No-op poza 'waiting' / dla
   *  nie-bota. Rebalans frakcji po usunięciu (wypełniacze mogą się przesunąć), żeby poczekalnia == start. */
  hostRemoveBot(botId: number): void {
    if (this.state !== 'waiting') return;
    const player = this.players.get(botId);
    if (!player || !player.isBot) return;
    this.players.delete(botId);
    this.botManager.remove(botId);
    if (this.mode === 'team') this.assignFactions();
    this.rebuildSnapshotSources();
    this.broadcastRoomUpdate();
  }

  /**
   * HOST edytuje slot bota (lobby slotowe RTS 2026-06-26): przenosi go do innej drużyny (`team`, tylko
   * tryb drużynowy) i/lub zmienia poziom (`difficulty`). Oba pola opcjonalne (null = bez zmian). No-op
   * poza 'waiting' / dla nie-bota. Zmiana drużyny ustawia jawne teamPref (honorowane przy starcie) i
   * rebalansuje frakcje; zmiana poziomu odtwarza kontroler AI z tym samym seedem (BotManager).
   */
  hostEditBot(botId: number, team: number | null, difficulty: DifficultyLevel | null): void {
    if (this.state !== 'waiting') return;
    const player = this.players.get(botId);
    if (!player || !player.isBot) return;
    let changed = false;
    if (team !== null && this.mode === 'team' && team >= 0 && team < TEAM_COUNT) {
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
    if (changed) this.broadcastRoomUpdate();
  }

  /**
   * Rozsyła wiadomość czatu gracza do członków pokoju i dopisuje ją do historii (dla nowych
   * graczy). `text` musi być już zsanityzowany (sanitizeChat w connection); pusty/nieznany gracz
   * → no-op. Klient renderuje treść WYŁĄCZNIE przez textContent (XSS) — historia też jest czysta.
   */
  broadcastChat(senderId: number, text: string): void {
    const sender = this.seat(senderId);
    if (!sender || text.length === 0) return;
    const msg: ChatMessage = { t: 'chat', id: senderId, nick: sender.nick, text };
    this.pushChatHistory(msg);
    this.broadcastControl(msg);
  }

  /** Ostatnie wiadomości czatu (kontekst dla nowego gracza) — connection wysyła je po roomJoined. */
  recentChat(): readonly ChatMessage[] {
    return this.chatHistory;
  }

  /** Komunikat systemowy czatu (id=null) — np. zmiana ustawień pokoju przez hosta. */
  private systemChat(text: string): void {
    const msg: ChatMessage = { t: 'chat', id: null, nick: '', text };
    this.pushChatHistory(msg);
    this.broadcastControl(msg);
  }

  private pushChatHistory(msg: ChatMessage): void {
    this.chatHistory.push(msg);
    if (this.chatHistory.length > CHAT_HISTORY_MAX) this.chatHistory.shift();
  }

  /** Czy gracz o tym id istnieje (np. po reconnect/leave). */
  hasPlayer(id: number): boolean {
    return this.seat(id) !== undefined;
  }

  nick(id: number): string | undefined {
    return this.seat(id)?.nick;
  }

  /** Czy w pokoju jest już gracz o tym nicku (ignorując rozłączonych — slot na reconnect). */
  isNickTaken(nick: string): boolean {
    const lower = nick.toLowerCase();
    for (const p of this.players.values()) {
      if (p.member && p.nick.toLowerCase() === lower) return true;
    }
    return false;
  }

  /**
   * Host startuje mecz (waiting → playing) albo rewanż (ended → playing, faza 13). Zeruje
   * wynik, zegar meczu i licznik ekranu wyników; wszyscy gracze spawnują od nowa na swoich
   * slotach (rozrzut), z ochroną respawnu. Z innych stanów = no-op (idempotentne). Bez żadnego
   * samolotu (sami obserwatorzy) mecz nie rusza.
   */
  start(): void {
    if (this.state !== 'waiting' && this.state !== 'ended') return;
    if (this.players.size === 0) return;
    this.state = 'playing';
    this.pendingEnd = null; // świeży mecz — bez zalegającej zwłoki końca z poprzedniego
    this.pendingEndTimerS = 0;
    this.winnerId = null;
    this.lastEndReason = null;
    // czysty stan walki na nowy mecz: żadnych zalegających pocisków ani eventów
    for (const b of this.pool.bullets) b.active = false;
    this.pendingEvents.length = 0;
    // świeża strefa kontroli: zerowe liczniki, brak przejęcia (faza 17)
    this.zone.reset();
    this.zoneControlling = null;
    this.zoneOccupied = false;
    this.winningFaction = null;
    // przydział drużyn na nowy mecz (faza 18): zbalansowane frakcje przed rozliczaniem życia
    this.assignFactions();
    // świeży, kolizyjnie-bezpieczny rozrzut slotów: sticky player.slot churnuje się (nextSlot++
    // przy przebudowie botów w poczekalni) i dwie encje mogły dostać ten sam slot → spawn w tym
    // samym punkcie → zderzenie po wygaśnięciu ochrony. Przydzielamy odrębne sloty na każdy start.
    this.assignStartSlots();
    // odbudowane stanowiska ogniowe na nowy mecz (pełne taśmy, bez celu)
    for (const e of this.emplacements) e.reset();
    for (const player of this.players.values()) {
      player.kills = 0;
      player.assists = 0;
      player.deaths = 0;
      player.groundKills = 0;
      player.livesLeft = MATCH_LIVES; // pełna pula żyć na nowy mecz (drużynowy: 1/samolot jak SP)
      player.withdrawn = false; // wycofani z poprzedniego meczu wracają do gry przy starcie kolejnego
      player.ready = player.isBot; // gotowość „skonsumowana" — po powrocie do poczekalni człowiek potwierdza od nowa
      this.spawn(player);
    }
    this.broadcastControl({ t: 'matchStarted' });
    this.broadcastRoomUpdate();
    // P1: oba tryby eliminacyjne jak SP — last-man-standing (FFA) / ostatnia drużyna (team) + strefa
    const goal = this.mode === 'team' ? 'eliminacja drużyny / strefa' : 'last-man-standing / strefa';
    this.onInfo?.(`pokój ${this.code}: start meczu (${this.mode}, ${goal}, ${String(this.players.size)} uczestników)`);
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
    this.pendingEnd = null;
    this.pendingEndTimerS = 0;
    this.winnerId = null;
    this.winningFaction = null;
    this.lastEndReason = null;
    for (const b of this.pool.bullets) b.active = false;
    this.pendingEvents.length = 0;
    this.zone.reset();
    this.zoneControlling = null;
    this.zoneOccupied = false;
    this.broadcastRoomUpdate();
    this.onInfo?.(`pokój ${this.code}: mecz przerwany (powrót do poczekalni)`);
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
    const player = this.players.get(id);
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

  /** Odłącza połączenie gracza, trzymając slot na reconnect (okno RECONNECT_WINDOW_MS). `member`
   *  (opcjonalny) = połączenie zgłaszające rozłączenie: odpinamy TYLKO gdy to wciąż ono trzyma slot.
   *  Bez tego strażnika spóźniony `close` STAREGO (zombie) połączenia wyzerowałby member świeżo
   *  wróconego gracza (reconnect podmienił już member) → kopnięcie tuż po powrocie. */
  detachMember(id: number, nowMs: number, member?: RoomMember): void {
    const seat = this.seat(id);
    if (!seat) return;
    if (member !== undefined && seat.member !== member) return; // slot przejęło już nowe połączenie
    seat.member = null;
    seat.disconnectedAtMs = nowMs;
    if (this.hostId === id) this.reassignHost();
    this.broadcastRoomUpdate();
  }

  /**
   * Próbuje wznowić sesję po tokenie: ponownie podpina połączenie do istniejącego gracza. Token to
   * sekret sesji — jego okaziciel JEST tym graczem, więc przejmujemy slot TAKŻE gdy stare połączenie
   * wciąż wisi (`member !== null`). Przy zerwaniu PO STRONIE KLIENTA serwer nie zauważa go od razu
   * (jego TCP czeka na timeout — sekundy/minuty), więc świeża próba wznowienia trafiałaby na „zajęty"
   * slot, dostawała `null` → klient lądował w lobby ze ŚWIEŻYM tokenem (zatruwał zapisany) i pętlił
   * wznawianie. Zombie-połączenie zamykamy (jeśli umie), a strażnik w detachMember broni przed jego
   * spóźnionym `close`.
   */
  reconnectByToken(token: string, member: RoomMember): Seat | null {
    for (const seat of this.seats()) {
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
      if (this.hostId === null) this.hostId = seat.id;
      this.broadcastRoomUpdate();
      return seat;
    }
    return null;
  }

  /** Połączeni ludzie ze znanym kluczem: klucz i numer pilota, a u obserwatora null. */
  *connectedPilots(): Generator<[pilotId: string, playerId: number | null]> {
    for (const { id, member } of this.seats())
      if (member?.pilotId) yield [member.pilotId, this.players.has(id) ? id : null];
  }

  /** Trwałe usunięcie gracza (wyjście z pokoju albo wygaśnięcie okna reconnectu). */
  removePlayer(id: number): void {
    if (!this.players.delete(id) && !this.observers.delete(id)) return;
    this.botManager.remove(id); // no-op dla człowieka
    if (this.hostId === id) this.reassignHost();
    this.rebuildSnapshotSources();
    this.abortIfEmpty();
    this.broadcastRoomUpdate();
  }

  /** Ostatni pilot wyszedł, a zostali obserwatorzy: mecz bez samolotów nigdy by się nie skończył. */
  private abortIfEmpty(): void {
    if (this.players.size === 0) this.abortMatch();
  }

  /** Zwalnia sloty graczy, których okno reconnectu wygasło. Zwraca tokeny sesji usuniętych graczy —
   *  lobby czyści po nich mapę sesji (`sessions`). Wołane co tick z `lobby.maintain` ZAWSZE (także w
   *  pokoju z innymi połączonymi graczami), inaczej slot rozłączonego wisiałby wiecznie = „duch gracza". */
  pruneExpiredReconnects(nowMs: number, windowMs: number): string[] {
    const removedTokens: string[] = [];
    for (const { id, member, disconnectedAtMs, sessionToken } of [...this.seats()]) {
      if (member === null && disconnectedAtMs !== null && nowMs - disconnectedAtMs >= windowMs) {
        this.players.delete(id);
        this.observers.delete(id);
        if (this.hostId === id) this.reassignHost();
        if (sessionToken) removedTokens.push(sessionToken); // boty mają '' — pomijamy
      }
    }
    if (removedTokens.length > 0) {
      this.rebuildSnapshotSources();
      this.abortIfEmpty();
      this.broadcastRoomUpdate();
    }
    return removedTokens;
  }

  private reassignHost(): void {
    this.hostId = null;
    for (const seat of this.seats()) {
      if (seat.member) {
        this.hostId = seat.id;
        break;
      }
    }
  }

  /** Dokłada input do kolejki gracza (już zwalidowany przez warstwę połączenia). `lastAckServerTick`
   *  (świeżość widoku klienta dla rewindu lag-comp) bierzemy z NAJŚWIEŻSZEGO odbioru — niezależnie
   *  od kolejki ruchu. Konsumpcja (jeden input = jeden krok) dzieje się w nextInput podczas stepu. */
  applyInput(id: number, frame: InputFrame): void {
    const player = this.players.get(id);
    if (player) {
      player.inputQueue.push(frame);
      // twardy limit pamięci: gracz martwy/respawn nie konsumuje, a klient nadal śle (spawn czyści)
      if (player.inputQueue.length > INPUT_QUEUE_MAX) player.inputQueue.shift();
      player.lastAckServerTick = frame.ackServerTick >>> 0;
    }
  }

  /**
   * Kolejny input do kroku fizyki: zdejmij jeden z kolejki FIFO (jeden input = jeden krok —
   * niezmiennik reconciliation). Gdy kolejka głębsza niż TARGET (burst po przestoju klienta /
   * dryf zegara) — przeskocz nadmiar, by nie narastało opóźnienie inputu (bierz najświeższe
   * intencje). Pusta kolejka → podtrzymaj ostatni skonsumowany (klient chwilowo się spóźnia).
   * Aktualizuje `lastProcessedSeq` (ack rekonsyliacji) ze SKONSUMOWANEGO inputu.
   */
  private nextInput(player: ServerPlayer): InputFrame | null {
    const q = player.inputQueue;
    while (q.length > INPUT_QUEUE_TARGET) q.shift();
    const next = q.shift();
    if (next) {
      player.lastInput = next;
      player.lastProcessedSeq = next.sequence;
    }
    return player.lastInput;
  }

  /** Liczba zestrzeleń gracza (kredyt) — diagnostyka/testy; tabela wyników w fazie 13. */
  killsOf(id: number): number {
    return this.players.get(id)?.kills ?? 0;
  }

  /** Liczba asyst gracza — diagnostyka/testy. */
  assistsOf(id: number): number {
    return this.players.get(id)?.assists ?? 0;
  }

  /** Bieżące HP gracza — diagnostyka/testy (HP jest autorytetem serwera). */
  healthOf(id: number): number {
    return this.players.get(id)?.health.hp ?? 0;
  }

  /** HP strefy o danej roli (faza 22) — diagnostyka/testy; 0 dla nieznanego gracza/strefy. */
  zoneHpOf(id: number, role: ZoneRole): number {
    const p = this.players.get(id);
    if (!p) return 0;
    const idx = p.plane.zones.findIndex((z) => z.role === role);
    return idx >= 0 ? (p.damage.zoneHp[idx] ?? 0) : 0;
  }

  /** Poziom uszkodzenia strefy o danej roli (0=ok..3=zniszczona, faza 22) — diagnostyka/testy. */
  zoneLevelOf(id: number, role: ZoneRole): number {
    const p = this.players.get(id);
    if (!p) return 0;
    const out = new Array<number>(ZONE_COUNT).fill(0); // diagnostyka (poza hot pathem) — alokacja OK
    zoneLevels(p.plane.zones, p.damage, p.plane.damage, out);
    return out[zoneRoleIndex(role)] ?? 0;
  }

  /** Czy płatowiec gracza się pali (faza 22) — diagnostyka/testy. */
  isOnFire(id: number): boolean {
    return this.players.get(id)?.damage.onFire ?? false;
  }

  /** Temperatura silnika (0=zimny, 1=czerwona linia, >1=przegrzany) — diagnostyka/testy. */
  engineHeatOf(id: number): number {
    return this.players.get(id)?.sim.state.engineHeatFrac ?? 0;
  }

  /** Łączny czas [s] lotu z przegrzanym silnikiem na bieżącym życiu — diagnostyka/testy. */
  overheatAccumOf(id: number): number {
    return this.players.get(id)?.overheatAccumS ?? 0;
  }

  /** Czy modyfikatory uszkodzeń są aktywne (sim.damageLevels≠null), tj. fizyka leci uszkodzona —
   *  diagnostyka/testy zasilenia damageLevels. null = sprawny (tożsamość, złote testy). */
  damageActiveOf(id: number): boolean {
    return (this.players.get(id)?.sim.damageLevels ?? null) !== null;
  }

  /** TEST-ONLY: wymusza pożar encji (zapłon jest probabilistyczny — testy pomijają losowanie, by
   *  deterministycznie sprawdzić tor dobicia ogniem: DoT→integralność→kredyt). `starterId` = przyszły
   *  sprawca dobicia (kredyt), `fromAa` → bez sprawcy-gracza (cause 'flak'). No-op dla nieznanego gracza. */
  igniteForTest(id: number, starterId: number, fromAa = false): void {
    const p = this.players.get(id);
    if (!p) return;
    p.damage.onFire = true;
    p.damage.fireTimerS = 0;
    p.fireStarterId = fromAa ? -1 : starterId;
    p.fireFromAa = fromAa;
    p.fireSelfInflicted = false;
  }

  /** Pozostała amunicja gracza — diagnostyka/testy (kadencja i zapas liczone serwerowo). */
  ammoOf(id: number): number {
    return this.players.get(id)?.fire.ammoRemaining ?? 0;
  }

  /** Rola koordynacji asów (diagnostyka/testy): 'none'|'leader'|'wingman'. */
  wingRoleOf(id: number): 'none' | 'leader' | 'wingman' {
    return this.players.get(id)?.wingRole ?? 'none';
  }

  /** Id lidera przypisanego skrzydłowemu (diagnostyka/testy); −1 gdy brak. */
  wingLeaderOf(id: number): number {
    return this.players.get(id)?.wingLeaderId ?? -1;
  }

  /** Liczba aktywnych pocisków w pokoju — diagnostyka/testy. */
  get activeBulletCount(): number {
    return this.pool.activeCount;
  }

  lastProcessedSeq(id: number): number {
    return this.players.get(id)?.lastProcessedSeq ?? 0;
  }

  /** Jeden krok fizyki świata (stały dt). No-op poza stanem 'playing'. W 'ended' świat jest zamrożony
   *  (tabela wyników nie znika sama — pokój czeka na returnToWaiting od gracza, 2026-06-27). */
  step(dtS: number): void {
    if (this.state !== 'playing') return;
    this.tick = (this.tick + 1) >>> 0;

    // 0) odśwież poziomy uszkodzeń → sim.damageLevels (faza 22): skutki z poprzednich ticków
    // (mniejsza moc/clMax, bias roll, słabszy ogon, wyciek) wpływają na RUCH tego ticku. Sprawny
    // płatowiec → null = tożsamość fizyki (złote testy nietknięte).
    for (const player of this.players.values()) this.refreshDamageLevels(player);

    // 0b) arbitraż ról lider/skrzydłowy botów-asów (koordynacja 2026-07-19) — PRZED ruchem, żeby
    // decyzje botów w tym ticku czytały świeże role. Tania pętla O(asy²), asy ≤ 7.
    this.assignWingRoles();

    // 1) ruch wszystkich uczestników (alive: fizyka+cykl-życia; dead: timer respawnu).
    // Bot i gracz różnią się TYLKO źródłem sterowania (AI vs input) — dalej identyczna ścieżka.
    for (const player of this.players.values()) {
      try {
        if (player.isBot) this.stepBot(player, dtS);
        else this.stepPlayer(player, dtS);
      } catch (err) {
        // Niezmiennik nr 7: NaN/Infinity wykryty i zrzucony (validatePlaneState),
        // ale spreparowany input jednego gracza (lub pech bota) NIE kładzie serwera dla
        // pozostałych (niezmiennik nr 11). Logujemy zrzut i respawnujemy winowajcę.
        this.onError?.(`pokój ${this.code} gracz ${String(player.id)}: ${err instanceof Error ? err.message : String(err)}`);
        this.spawn(player, true);
      }
    }

    // 1a2) przegrzanie silnika (autorytatywnie): engineHeatFrac policzony w pilotStep tej pętli ruchu;
    // ponad czerwoną linią silnik bierze obrażenia strefy 'silnik' (utrata mocy → poziom w snapshocie).
    this.stepOverheatDamage(dtS);

    // 1a3) flutter / przekroczenie Vne (autorytatywnie, tylko ludzie): powyżej prędkości
    // nieprzekraczalnej drżenie strukturalne niszczy strefy skrzydeł; oba w 0 HP → rozpad
    // konstrukcji (wrak, cause 'structure'). Skutek jak przegrzanie jedzie w snapshocie v8 (poziomy).
    this.stepFlutterDamage(dtS);

    // 1a4) urwanie klap (autorytatywnie, tylko ludzie): wysunięte klapy powyżej ich ripIas biorą
    // obrażenia skrzydeł (flapRipWingDamageHp); po urwaniu (poziom skrzydła) efekt sam ustaje. R3 §6.4.
    this.stepFlapRipDamage(dtS);

    // 1b) kolizje samolot↔samolot (faza 15): zamiatany test prevPos→pozycja; zderzeni → wrak
    // 'dying'. PRZED historią/ogniem, by encja zderzona w tym ticku nie była celem ani nie strzelała.
    this.resolvePlaneCollisions();

    // 1c) kontrola strefy KotH (faza 17): po ruchu i kolizjach (pozycje ostateczne, świeże wraki
    // już 'dying' i strefy nie kontestują). Akumuluje czas; przejęcie rozstrzyga checkMatchEnd.
    this.updateZone(dtS);

    // 2) historia pozycji TEGO ticku (tylko żywi mogą oberwać) — baza rewindu lag-comp
    this.history.beginTick(this.tick);
    for (const player of this.players.values()) {
      if (player.sim.state.life === 'alive') this.history.record(player.id, player.sim.state.position);
    }

    // 3) ogień autorytatywny (kadencja + amunicja serwerowo) → pociski na puli + event MUZZLE
    for (const player of this.players.values()) this.fireWeapon(player, dtS);

    // 3b) ogień naziemnych stanowisk (AA, v6): pociski do tej samej puli + event AA_FIRE
    this.stepEmplacements(dtS);

    // 4) ruch pocisków + 5) hit detection z cofnięciem celów (lag compensation)
    this.pool.update(dtS); // balistyka per pocisk (dragK/lifetime z grupy broni przy strzale)
    this.resolveHits(dtS);

    // 5b) maszyna stanów pożaru (faza 22): DoT do integralności; pożar może dobić (→ wrak)
    this.stepFireDamage(dtS);

    // 5c) obsługa stojących na lotnisku, po obrażeniach tego ticku
    this.stepAirfieldServices(dtS);

    // 6) rozstrzygnięcie końca meczu (po rozliczeniu trafień tego ticku) — strefa albo eliminacja
    this.checkMatchEnd();

    // 7) zwłoka przed tabelą wyników: gdy mecz rozstrzygnięty, matchEnded wstrzymujemy co najmniej o
    // MATCH_END_VIEW_DELAY_S i dłużej, póki wraki spadają (pokój wciąż 'playing' → fizyka i snapshoty
    // lecą, widać CAŁY upadek wroga aż do uderzenia, nie zawisłe w powietrzu po zamrożeniu świata).
    this.advancePendingEnd(dtS);
  }

  /**
   * Po rozstrzygnięciu odlicza zwłokę i — po jej upływie — faktycznie kończy mecz (matchEnded).
   * Zwłoka to MINIMUM MATCH_END_VIEW_DELAY_S, ale jest WYDŁUŻANA, dopóki jakikolwiek wrak jeszcze
   * spada ('dying') — bo w 'ended' świat zamarza (snapshoty stają) i niedokończony upadek zawisłby
   * w powietrzu u klienta (interpolator bez nowych snapshotów trzyma ostatnią pozycję). Twardy sufit
   * MATCH_END_WRECK_SETTLE_MAX_S chroni przed wrakiem z bardzo wysoka, który nie zdąży spaść.
   */
  private advancePendingEnd(dtS: number): void {
    if (!this.pendingEnd) return;
    this.pendingEndTimerS += dtS;
    if (this.pendingEndTimerS < MATCH_END_VIEW_DELAY_S) return;
    if (this.pendingEndTimerS < MATCH_END_WRECK_SETTLE_MAX_S && this.anyWreckFalling()) return;
    const e = this.pendingEnd;
    this.pendingEnd = null;
    this.endMatch(e.winnerId, e.winningFaction, e.reason);
  }

  /** Czy jakakolwiek encja jest wciąż spadającym wrakiem ('dying') — gate dla zamrożenia świata. */
  private anyWreckFalling(): boolean {
    for (const p of this.players.values()) {
      if (p.sim.state.life === 'dying') return true;
    }
    return false;
  }

  /**
   * Przepisuje poziomy stref z pełnego stanu uszkodzeń do bufora encji i podpina go pod
   * `sim.damageLevels`, gdy COKOLWIEK jest uszkodzone — inaczej null (fizyka tożsama, złote testy
   * nietknięte). Wołane przed ruchem (krok 0 step()), więc uszkodzenia z poprzedniego ticku działają
   * na lot tego ticku. Modyfikatory liczą się WYŁĄCZNIE z poziomów (2 bity/strefa); ten sam wkład
   * dostanie predykcja klienta w Części 3 (spójny reconcile, jak paliwo po v7).
   */
  private refreshDamageLevels(player: ServerPlayer): void {
    const levels = zoneLevels(player.plane.zones, player.damage, player.plane.damage, player.damageLevelsBuf);
    let any = false;
    for (let i = 0; i < levels.length; i++) {
      if (levels[i]! > 0) {
        any = true;
        break;
      }
    }
    player.sim.damageLevels = any ? levels : null;
  }

  /** Samolot bez pilota: żywy gracz-człowiek z zerwanym połączeniem (slot trzymany na reconnect).
   *  Boty mają member=null, ale isBot je wyklucza; wycofani/martwi nie wchodzą w gałąź 'alive'. */
  private isPilotless(player: ServerPlayer): boolean {
    return !player.isBot && player.member === null;
  }

  /**
   * Komenda auto-stabilizacji dla samolotu bez pilota (życzenie usera: po utracie pilota maszyna ma
   * własny, możliwy do odzyskania tor lotu — nie spada w spirali). Instruktor prowadzi nos na POZIOMY
   * kierunek na wprost (rzut nosa na płaszczyznę poziomą) → wyrównuje skrzydła i lot poziomy; gaz
   * krążenia podtrzymuje energię. Celownik prowadzi nos, a tor leci niżej o kąt natarcia, więc celujemy o tyle
   * wyżej: inaczej samolot w podejściu opadałby 4–6 m/s i rozbił się przed powrotem gracza. Przy nosie niemal
   * pionowym rzut się degeneruje → bierzemy poziomą prędkość, a w ostateczności kierunek startowy. Stery klawiatury
   * zerowe, więc stepPilotedPlane wybiera ścieżkę instruktora (jak mysz). Podwozie zostaje, jak było, a na ziemi
   * samolot staje na hamulcach i czeka (docs/lotnisko.md, §4.6). Zachowanie WYŁĄCZNIE serwerowe (klient rozłączony
   * nie predykuje) — bez wpływu na reconciliation.
   */
  private autopilotCommandFor(player: ServerPlayer): PilotCommand {
    const dir = getForward(player.sim.state.orientation, scratchAutopilotDir);
    const noseRad = Math.asin(Math.min(1, Math.max(-1, dir.y)));
    dir.y = 0;
    if (dir.lengthSq() < 1e-6) {
      const vel = player.sim.state.velocity;
      dir.set(vel.x, 0, vel.z);
      if (dir.lengthSq() < 1e-6) dir.copy(player.spawnDir);
    }
    dir.normalize();
    const { onGround, gearDown, flapIndex, velocity } = player.sim.state;
    const pathRad = Math.atan2(velocity.y, Math.hypot(velocity.x, velocity.z));
    const noseUpRad = Math.min(AUTOPILOT_MAX_NOSE_UP_RAD, Math.max(0, noseRad - pathRad));
    dir.multiplyScalar(Math.cos(noseUpRad)).setY(Math.sin(noseUpRad));
    autopilotCommand.throttle = onGround ? 0 : gearDown ? DISCONNECT_GEAR_DOWN_THROTTLE : DISCONNECT_CRUISE_THROTTLE;
    autopilotCommand.gear = gearDown;
    autopilotCommand.flaps = gearDown ? flapIndex : 0; // schowane w wolnym podejściu przeciągnęłyby samolot
    autopilotCommand.aimX = dir.x;
    autopilotCommand.aimY = dir.y;
    autopilotCommand.aimZ = dir.z;
    return autopilotCommand;
  }

  private stepPlayer(player: ServerPlayer, dtS: number): void {
    const state = player.sim.state;
    player.prevPos.copy(state.position); // początek zamiatanego odcinka kolizji (faza 15)

    if (state.life === 'alive') {
      if (player.protectionTimerS > 0) player.protectionTimerS = Math.max(0, player.protectionTimerS - dtS);
      // bez pilota (rozłączony gracz, slot trzymany na reconnect): auto-stabilizacja zamiast trzymania
      // ostatniego inputu — inaczej manewr sprzed zerwania (zakręt/nurkowanie) rozbiłby maszynę, zanim
      // gracz wróci. Z pilotem: jeden input = jeden krok (niezmiennik reconciliation).
      const input = this.isPilotless(player) ? this.autopilotCommandFor(player) : this.nextInput(player);
      // ta sama autorytatywna ścieżka co predykcja klienta (shared/world/piloted-plane).
      const event = stepPilotedPlane(
        player.sim,
        player.instructor,
        player.plane,
        player.demands,
        input,
        this.terrain,
        dtS,
        `serwer ${this.code}: gracz ${String(player.id)}`,
      );
      this.fixWrapPrev(player);
      if (event === 'crashed') this.onGroundDeath(player);
    } else if (state.life === 'dying') {
      // spadający wrak gracza (faza 15): silnik martwy, ster ograniczony; steruje gracz
      // klawiaturą wprost. TA SAMA ścieżka co predykcja wraku u klienta (faza 16,
      // shared/world/piloted-plane: stepWreckPiloted) — niezmiennik reconciliation.
      // Ack sekwencji tu, by replay wraku po stronie klienta miał punkt odniesienia.
      // wreckImpact w środku → 'dead' i start odliczania respawnu (buchalteria była przy zestrzeleniu).
      const input = this.nextInput(player); // jeden input = jeden krok (niezmiennik reconciliation)
      stepWreckPiloted(
        player.sim,
        player.plane,
        player.demands,
        input,
        this.terrain,
        dtS,
        `serwer ${this.code}: wrak ${String(player.id)}`,
      );
      this.fixWrapPrev(player);
    } else if (updateLifecycle(state, this.terrain, dtS, player.plane) === 'respawnReady' && this.canRespawn(player)) {
      this.spawn(player, true);
    }
  }

  /** Czy gracz może się odrodzić (P1 2026-06-19: oba tryby eliminacyjne jak SP — respawn tylko
   *  z zapasem żyć, MATCH_LIVES=1/samolot). Bez żyć → obserwator, nie respawnuje; przy normalnej
   *  grze ścieżka „respawn w trakcie" jest więc martwa, zostaje dla LATE-JOIN i guardu NaN
   *  (catch w step → spawn(player, true) z pominięciem tego gatingu). updateLifecycle i tak biegnie. */
  private canRespawn(player: ServerPlayer): boolean {
    return player.livesLeft > 0 && !player.withdrawn;
  }

  /**
   * Po zawinięciu torusa sprowadza `prevPos` do obrazu najbliższego pozycji końcowej. Bez tego
   * encja przeniesiona na drugą stronę areny miałaby zamiatany odcinek kolizji długości ~areny
   * (fałszywe zderzenia z odległymi maszynami). `nearestToroidalImage(p, ref, p)` jest in-place
   * bezpieczne (argumenty `.set` liczone przed zapisem).
   */
  private fixWrapPrev(player: ServerPlayer): void {
    nearestToroidalImage(player.prevPos, player.sim.state.position, player.prevPos);
  }

  /**
   * Jeden tick bota: decyzja AI (z decymacją 10 Hz) → ta sama sekwencja co stepPilotedPlane
   * (pilotStep → zawinięcie torusa → strażnik NaN → cykl życia), tylko żądania pochodzą z
   * instruktora bota, nie z inputu sieciowego. Faza decyzji offsetowana slotem, żeby nie
   * wszystkie boty myślały w tym samym ticku (rozłożenie CPU — pułapka faza-12.md).
   */
  private stepBot(player: ServerPlayer, dtS: number): void {
    const state = player.sim.state;
    player.prevPos.copy(state.position); // początek zamiatanego odcinka kolizji (faza 15)
    if (state.life === 'alive') {
      if (player.protectionTimerS > 0) player.protectionTimerS = Math.max(0, player.protectionTimerS - dtS);
      if ((this.tick + player.slot) % BOT_THINK_INTERVAL === 0) {
        // krytyczne uszkodzenia (faza 22 cz.3): bot przerywa walkę i ucieka. damageLevelsBuf jest
        // świeży (refreshDamageLevels w kroku 0 step()), onFire z żywego stanu uszkodzeń.
        const critical = isCriticalDamage(player.damageLevelsBuf, player.damage.onFire);
        this.botManager.think(
          player.id,
          state,
          player.plane,
          this.collectBotTargets(player),
          this.terrain,
          player.demands,
          dtS * BOT_THINK_INTERVAL,
          critical,
          this.collectBotTraffic(player),
          this.wingOrdersFor(player),
          {
            ammo: player.fire.groups,
            healthFrac: player.health.hp / player.health.maxHp,
            enemyHealthFracs: this.botTargetHealthScratch,
            enemyPlanes: this.botTargetPlaneScratch,
            enemyHumans: this.botTargetHumanScratch,
            allies: this.botAllyScratch,
          },
        );
      }
      const control = this.botManager.controlOf(player.id);
      state.throttle = control.throttle;
      // WEP bota (poziom „as"): ta sama bramka co input gracza (piloted-plane.ts) — pełny gaz
      // + samolot z WEP; Zero (wepBoostFrac=0) zostaje no-opem. wepActive nie jedzie w
      // snapshocie (jak u graczy), więc czysto serwerowe.
      state.wepActive =
        control.wep && state.throttle >= WEP_MIN_THROTTLE && player.plane.wepBoostFrac > 0;
      pilotStep(player.sim, player.plane, player.demands, dtS);
      wrapToArena(state.position, scratchBotWrap);
      validatePlaneState(state, `serwer ${this.code}: bot ${String(player.id)}`);
      this.fixWrapPrev(player);
      if (updateLifecycle(state, this.terrain, dtS, player.plane) === 'crashed') this.onGroundDeath(player);
    } else if (state.life === 'dying') {
      // wrak bota: neutralny opad balistyczny (bez AI) — command null; wreckImpact w środku
      // → 'dead' → odliczanie respawnu. Ta sama ścieżka co wrak gracza (stepWreckPiloted).
      stepWreckPiloted(
        player.sim,
        player.plane,
        player.demands,
        null,
        this.terrain,
        dtS,
        `serwer ${this.code}: wrak ${String(player.id)}`,
      );
      this.fixWrapPrev(player);
    } else if (updateLifecycle(state, this.terrain, dtS, player.plane) === 'respawnReady' && this.canRespawn(player)) {
      this.spawn(player, true);
    }
  }

  /** Żywe stany WROGÓW jako kandydaci na cel bota: FFA — każdy poza nim; drużynowy — inna drużyna
   *  (bot nie bierze na cel sojuszników, parytet z SP enemyCandidates). Wroga na ziemi boty zostawiają
   *  ludziom (docs/lotnisko.md, D2). */
  private collectBotTargets(self: ServerPlayer): readonly PlaneState[] {
    this.botTargetScratch.length = 0;
    this.botTargetHealthScratch.length = 0;
    this.botTargetPlaneScratch.length = 0;
    this.botTargetHumanScratch.length = 0;
    this.botAllyScratch.length = 0;
    for (const p of this.players.values()) {
      if (p === self || p.sim.state.life !== 'alive') continue;
      if (this.mode === 'team' && p.faction === self.faction) {
        this.botAllyScratch.push(p.sim.state);
        continue;
      }
      if (p.sim.state.onGround) continue;
      this.botTargetScratch.push(p.sim.state);
      this.botTargetHealthScratch.push(p.health.hp / p.health.maxHp);
      this.botTargetPlaneScratch.push(p.plane);
      this.botTargetHumanScratch.push(!p.isBot);
    }
    return this.botTargetScratch;
  }

  /** Żywe stany WSZYSTKICH innych (też sojuszników) — separacja antykolizyjna asa
   *  (dwóch botów w pościgu za tym samym celem nie może się „skleić skrzydłami"). */
  private collectBotTraffic(self: ServerPlayer): readonly PlaneState[] {
    this.botTrafficScratch.length = 0;
    for (const p of this.players.values()) {
      if (p === self || p.sim.state.life !== 'alive') continue;
      this.botTrafficScratch.push(p.sim.state);
    }
    return this.botTrafficScratch;
  }

  /**
   * Najbliższy żywy WRÓG danego bota, zanim as wybierze cel sam (wg frakcji w trybie drużynowym,
   * w FFA każdy inny; torus, w zasięgu spotting, już zauważony). Zwraca ServerPlayer (nie surowy stan), bo arbitraż
   * ról potrzebuje id i amunicji, których `PlaneState` nie niesie.
   */
  private nearestEnemyOf(self: ServerPlayer): ServerPlayer | null {
    let best: ServerPlayer | null = null;
    let bestSq = SPOT_RANGE_M * SPOT_RANGE_M;
    const selfPos = self.sim.state.position;
    for (const p of this.players.values()) {
      if (p === self || p.sim.state.life !== 'alive') continue;
      if (this.mode === 'team' && p.faction === self.faction) continue;
      if (p.sim.state.onGround) continue;
      if (!this.botManager.hasNoticed(self.id, p.sim.state)) continue;
      const img = nearestToroidalImage(p.sim.state.position, selfPos, this.wingImageScratch);
      const d = img.distanceToSquared(selfPos);
      if (d < bestSq) {
        bestSq = d;
        best = p;
      }
    }
    return best;
  }

  /** Wróg, z którym as właśnie walczy wg własnego wyboru celu; null przed pierwszą decyzją. */
  private engagedEnemyOf(self: ServerPlayer): ServerPlayer | null {
    const target = this.botManager.targetOf(self.id);
    if (!target || target.onGround) return null;
    for (const p of this.players.values()) if (p.sim.state === target) return p;
    return null;
  }

  /**
   * Arbitraż ról lider/skrzydłowy dla botów-asów (koordynacja 2026-07-19; wołany raz na tick PRZED
   * ruchem). Grupuje SOJUSZNICZE asy (ta sama frakcja) mające ten sam cel; w
   * grupie ≥2 jeden jest liderem (atakuje), reszta skrzydłowymi (trzymają dystans + ubezpieczają).
   * Lider = najbliższy wrogowi as Z AMUNICJĄ, z histerezą: obecny lider trzyma rolę, dopóki ma
   * amunicję i jest ≤ WING_LEADER_HANDOFF_RANGE_M od wroga — dzięki temu skrzydłowy przejmuje atak
   * dokładnie wtedy, gdy liderowi skończy się amunicja albo oddali się od wroga (życzenie usera).
   * Tylko poziomy z wingmanRangeM>0 (od T4 już tylko „trudny"); pozostali zawsze 'none'.
   */
  private assignWingRoles(): void {
    // 1) żywe asy z aktywną koordynacją → slot (ace, wspólny wróg, dystans²). Bez wroga = 'none'.
    this.wingAceCount = 0;
    for (const p of this.players.values()) {
      if (!p.isBot || p.sim.state.life !== 'alive') continue;
      if (BOT_CONFIG.levels[p.botDifficulty].wingmanRangeM <= 0) continue;
      const enemy = this.engagedEnemyOf(p) ?? this.nearestEnemyOf(p);
      if (!enemy) {
        p.wingRole = 'none';
        p.wingLeaderId = -1;
        continue;
      }
      const slot = this.wingAceScratch[this.wingAceCount];
      if (!slot) break; // slotów = MAX_PLAYERS_PER_ROOM → nie przekroczymy liczby botów
      const img = nearestToroidalImage(enemy.sim.state.position, p.sim.state.position, this.wingImageScratch);
      slot.ace = p;
      slot.target = enemy;
      slot.distSq = img.distanceToSquared(p.sim.state.position);
      this.wingAceCount++;
    }

    // 2) grupuj po (frakcja, wróg) i przydziel role. Slot konsumowany (ace=null) po obsłużeniu grupy.
    const handoffSq = WING_LEADER_HANDOFF_RANGE_M * WING_LEADER_HANDOFF_RANGE_M;
    for (let i = 0; i < this.wingAceCount; i++) {
      const gi = this.wingAceScratch[i];
      if (!gi || gi.ace === null || gi.target === null) continue;
      const targetId = gi.target.id;
      const faction = gi.ace.faction;

      // wybór lidera: obecny (histereza) trzyma rolę, gdy ma amunicję i ≤ handoff; inaczej najbliższy
      // wrogowi as z amunicją. Brak asa z amunicją w grupie → grupa bez lidera (walczą niezależnie).
      let leader: ServerPlayer | null = null;
      let bestAmmoAce: ServerPlayer | null = null;
      let bestAmmoDistSq = Infinity;
      let members = 0;
      for (let j = i; j < this.wingAceCount; j++) {
        const gj = this.wingAceScratch[j];
        if (!gj || gj.ace === null || gj.target === null) continue;
        if (gj.target.id !== targetId || gj.ace.faction !== faction) continue;
        members++;
        const hasAmmo = gj.ace.fire.ammoRemaining > 0;
        if (hasAmmo && gj.ace.wingRole === 'leader' && gj.distSq <= handoffSq) leader = gj.ace;
        if (hasAmmo && gj.distSq < bestAmmoDistSq) {
          bestAmmoDistSq = gj.distSq;
          bestAmmoAce = gj.ace;
        }
      }
      if (leader === null) leader = bestAmmoAce; // brak ważnego obecnego lidera → nowy z amunicją

      for (let j = i; j < this.wingAceCount; j++) {
        const gj = this.wingAceScratch[j];
        if (!gj || gj.ace === null || gj.target === null) continue;
        if (gj.target.id !== targetId || gj.ace.faction !== faction) continue;
        if (members < 2 || leader === null) {
          gj.ace.wingRole = 'none'; // samotny goniący / grupa bez amunicji → bez koordynacji
          gj.ace.wingLeaderId = -1;
        } else if (gj.ace === leader) {
          gj.ace.wingRole = 'leader';
          gj.ace.wingLeaderId = -1;
        } else {
          gj.ace.wingRole = 'wingman';
          gj.ace.wingLeaderId = leader.id;
        }
        gj.ace = null; // konsumuj slot (nie wracamy do niego w pętli zewnętrznej)
      }
    }
  }

  /** Rozkaz koordynacji dla bota do przekazania kontrolerowi AI. Tylko skrzydłowy zmienia zachowanie
   *  (lider/none = normalny engage → undefined). Reużywalny scratch (think→update konsumuje
   *  synchronicznie, jeden bot naraz). null, gdy lider zginął (skrzydłowy wraca do swojej walki). */
  private wingOrdersFor(player: ServerPlayer): BotWingOrders | undefined {
    if (player.wingRole !== 'wingman') return undefined;
    const leader = this.players.get(player.wingLeaderId);
    if (!leader || leader.sim.state.life !== 'alive') return undefined;
    this.wingOrderScratch.leader = leader.sim.state;
    return this.wingOrderScratch;
  }

  /** Krok kontroli ognia: spust z inputu (gracz) albo z decyzji AI (bot); rewind lag-comp, event MUZZLE. */
  private fireWeapon(player: ServerPlayer, dtS: number): void {
    const state = player.sim.state;
    // strzela żywy (gracz/bot) ALBO spadający wrak GRACZA (parytet z SP: wrak pruje do uderzenia
    // w ziemię — bot-wrak nie). Wrak nie jest celem ani się nie zderza (resolveHits/kolizje go
    // pomijają), ale broń wciąż działa z bieżącej pozy.
    const wreckCanFire = state.life === 'dying' && !player.isBot;
    if (state.life !== 'alive' && !wreckCanFire) return;
    // samolot bez pilota (rozłączony) nie strzela, nawet jeśli spust był wciśnięty w chwili zerwania
    // na ziemi broń jest zablokowana: stojącego nie atakują boty, więc on też do nich nie strzela (docs/lotnisko.md, D8)
    const triggerHeld = player.isBot
      ? this.botManager.fireOf(player.id)
      : !this.isPilotless(player) && !state.onGround && (player.lastInput?.fire ?? false);
    // otwarcie ognia oddaje ochronę respawnu (nietykalny nie może też zadawać — faza 13)
    if (triggerHeld && player.protectionTimerS > 0) player.protectionTimerS = 0;
    const rewindTicks = this.computeRewindTicks(player);
    // state spełnia FiringPlatform (position/velocity/orientation); pociski lecą z TERAŹNIEJSZEJ
    // pozycji strzelca (nie cofamy strzelca — pułapka faza-11.md), cele cofamy w resolveHits.
    const fired = updateFire(
      player.fire,
      player.plane.armament,
      state,
      player.id,
      player.rng,
      this.pool,
      triggerHeld,
      dtS,
      rewindTicks,
    );
    if (fired > 0) {
      const seed = ((((player.id + 1) * 0x9e3779b1) >>> 0) ^ this.tick) >>> 0;
      const groups = player.fire.groups;
      const groupShots = [groups[0]?.firedNow ?? 0, groups[1]?.firedNow ?? 0] as const;
      this.queueEvent({ kind: 'muzzle', ownerId: player.id, seed, groupShots });
    }
  }

  /**
   * Rewind celów dla pocisków tego strzelca [ticki] = (teraz − ostatni potwierdzony tick)
   * + bufor interpolacji, clamp do MAX_REWIND_TICKS. Pierwszy człon ≈ ping/2 + droga w drugą
   * stronę (serwer→klient→serwer), mierzony echem ticku bez synchronizacji zegarów (faza 11).
   */
  private computeRewindTicks(player: ServerPlayer): number {
    // bot widzi bieżący stan świata, więc nie ma czego cofać. Słabsze boty zostają przy dawnym błędzie: nie potwierdzają
    // ticków, więc dostają największe cofnięcie i nie trafiają skręcających celów (docs/bot-as-v2.md, A3 i D2)
    if (player.isBot && BOT_CONFIG.levels[player.botDifficulty].presentTimeHits > 0) return 0;
    const sinceAck = (this.tick - player.lastAckServerTick) >>> 0;
    const rewind = sinceAck + INTERP_DELAY_TICKS;
    return rewind > MAX_REWIND_TICKS ? MAX_REWIND_TICKS : rewind;
  }

  /**
   * Krok naziemnych stanowisk ogniowych (AA, v6). Zbiera żywe, nietykalne samoloty jako cele
   * (stanowisko jest neutralne — strzela do każdego: gracza i bota), po czym każde NIEzniszczone
   * stanowisko decyduje o ogniu (zasięg + widoczność + wyprzedzenie z błędem + seria/taśma). Z wyniku
   * spawnujemy pociski w puli (te same, co broń pokładowa) i emitujemy event AA_FIRE (tracery klienta).
   */
  private stepEmplacements(dtS: number): void {
    let n = 0;
    for (const p of this.players.values()) {
      if (p.sim.state.life !== 'alive' || p.protectionTimerS > 0) continue;
      const slot = this.aaTargetScratch[n];
      if (!slot) break; // bufor = MAX_PLAYERS_PER_ROOM; nigdy nie przekroczone
      slot.id = p.id;
      slot.position.copy(p.sim.state.position);
      slot.velocity.copy(p.sim.state.velocity);
      n++;
    }
    const targets = this.aaTargetScratch.slice(0, n);
    for (const e of this.emplacements) {
      if (e.destroyed) continue;
      const fire = e.update(dtS, targets, this.terrain);
      if (fire) this.spawnAaBullets(e, fire);
    }
  }

  /** Spawnuje pociski jednej salwy stanowiska (rozrzut per pocisk) i kolejkuje event AA_FIRE. */
  private spawnAaBullets(e: Emplacement, fire: AaFire): void {
    const dispersionRad = EMPLACEMENT_DISPERSION_MRAD * MRAD_TO_RAD;
    for (let i = 0; i < fire.shots; i++) {
      scratchAaDir.copy(fire.dir);
      applyDispersion(scratchAaDir, dispersionRad, this.aaRng);
      scratchAaVel.copy(scratchAaDir).multiplyScalar(AA_BALLISTICS.muzzleVelocityMs);
      // ownerId = sentinel (nie samolot): pocisk AA trafia każdy samolot i nie niszczy stanowisk.
      // rewindTicks=0 — „strzelcem" jest serwer, cele rażone w teraźniejszej pozycji (bez lag-comp).
      this.pool.spawn(
        e.muzzlePosition,
        scratchAaVel,
        AA_BALLISTICS.damagePerHit,
        EMPLACEMENT_BULLET_OWNER,
        i % 3 === 0,
        AA_BALLISTICS.bulletDragK,
        AA_BALLISTICS.bulletLifetimeS,
        0,
      );
    }
    const seed = ((((e.index + 1) * 0x85ebca6b) >>> 0) ^ this.tick) >>> 0;
    this.queueEvent({ kind: 'aaFire', index: e.index, seed, shots: fire.shots, dir: fire.dir.clone() });
  }

  /**
   * Hit detection (faza 22: po STREFACH). Każdy aktywny pocisk vs każdy żywy cel (poza właścicielem):
   * broad-phase = sfera obrysu (hitRadiusM, cel cofnięty do b.rewindTicks; brak danych → pozycja
   * bieżąca), narrow-phase = wybór najwcześniej trafionej STREFY (firstZoneHit). Każde trafienie zadaje
   * PEŁNE obrażenia integralności (health — TTK ogniem bez krytyków niezmienione) ORAZ obrażenia
   * trafionej strefy (skutki taktyczne). Skutki krytyczne stref (kabina/skrzydło 0 HP) i pożar dobijają
   * niezależnie od integralności (model hybrydowy). HP, kredyt i eventy — wyłącznie tu (niezmiennik
   * nr 5). Friendly fire ON. Pocisk trafia najwyżej jeden cel.
   */
  private resolveHits(dtS: number): void {
    for (const b of this.pool.bullets) {
      if (!b.active) continue;
      const fromAa = b.ownerId === EMPLACEMENT_BULLET_OWNER;
      let consumed = false;
      for (const target of this.players.values()) {
        const ts = target.sim.state;
        // cel pod ochroną respawnu jest nietykalny (faza 13) — pocisk go ignoruje
        if (ts.life !== 'alive' || target.id === b.ownerId || target.protectionTimerS > 0) continue;
        const targetTick = (this.tick - b.rewindTicks) >>> 0;
        const center = this.history.sample(target.id, targetTick, scratchHitCenter)
          ? scratchHitCenter
          : ts.position;
        // broad-phase: sfera obrysu per CEL (faza 19b: Bf 109 5,5 m < Spitfire 6 m). Poza nią na
        // pewno nie trafia żadnej strefy — odrzucamy bez iteracji brył (tańsza ścieżka pudła).
        // `broadT` = parametr wejścia w sferę → punkt wejścia (fallback najbliższej strefy niżej).
        const broadT = segmentSphereHitT(b.prevPosition, b.position, center, target.plane.hitRadiusM);
        if (broadT < 0) continue;
        b.active = false;
        consumed = true;
        target.damagedBy.add(b.ownerId);

        // integralność strukturalna (backstop hybrydy): pełne obrażenia pocisku jak dotąd → czas do
        // killa samym ogniem (bez trafień krytycznych) jest niezmieniony, zawsze da się kogoś dobić.
        const healthDestroyed = applyDamage(target.health, b.damage) === 'destroyed';

        // narrow-phase: która STREFA na torze pocisku (najwcześniej). Pozycja celu cofnięta (center),
        // orientacja bieżąca (decyzja usera 2026-06-27). Odcinek WYDŁUŻONY o jeden tick do przodu
        // (pos + v·dt): broad-phase (sfera 6 m) konsumuje pocisk, gdy WCHODZI w obrys — o tick zanim
        // jego krótki odcinek dosięgnie skupionych przy środku brył stref (a skok ~12 m/tick potrafi
        // przeskoczyć strefę między pozycjami). Skoro konsumujemy pocisk teraz, „zaliczamy" strefę, w
        // którą właśnie wchodzi. −1 (minął wszystkie bryły o włos) → fallback nearestZoneToPoint niżej,
        // bo broad-phase już potwierdził trafienie w obrys („co widzę, to trafiam" + TTK zachowane).
        scratchZoneEnd.copy(b.position).addScaledVector(b.velocity, dtS);
        let zoneIdx = firstZoneHit(target.plane.zones, center, ts.orientation, b.prevPosition, scratchZoneEnd);
        if (zoneIdx < 0) {
          // pocisk wszedł w sferę obrysu, ale minął wszystkie bryły stref „o włos" (muśnięcie
          // krawędzi). Zamiast zaliczać tylko integralność (niewidoczną na sylwetce HUD →
          // „dymię, a wszystko zielone") przypisujemy trafienie NAJBLIŻSZEJ strefie wg punktu
          // WEJŚCIA pocisku w obrys (nie całego toru — patrz nearestZoneToPoint). Wszystkie role
          // na równi: muśnięcie przy końcówce skrzydła trafia w skrzydło.
          scratchHitEntry.lerpVectors(b.prevPosition, b.position, broadT);
          zoneIdx = nearestZoneToPoint(target.plane.zones, center, ts.orientation, scratchHitEntry);
        }
        let criticalDestroyed = false;
        if (zoneIdx >= 0) {
          const res = applyZoneHit(target.plane.zones, target.damage, zoneIdx, b.damage);
          // skutki krytyczne: kabina 0 HP → pilot kill; skrzydło 0 HP → utrata skrzydła → korkociąg
          // (niesterowny wrak z autorotacją: `spinDirection` w pilotStep). Silnik 0% i ogon
          // obsługują same modyfikatory (brak ciągu / słaby ster), bez osobnej gałęzi śmierci.
          if (res.zoneDestroyed && (res.role === 'cockpit' || res.role === 'wingL' || res.role === 'wingR')) {
            criticalDestroyed = true;
          }
        }

        const cannon = b.damage >= CANNON_DAMAGE_THRESHOLD;
        // zapłon po trafieniu (kaliber decyduje o szansie: działko >> kaem). Pożar = osobny tor
        // dobijający (DoT w stepFireDamage); zapamiętujemy podpalacza dla kredytu przy dobiciu ogniem.
        if (!target.damage.onFire) {
          if (maybeIgnite(target.damage, target.plane.damage, cannon, this.damageRng)) {
            target.fireStarterId = fromAa ? -1 : b.ownerId;
            target.fireFromAa = fromAa;
            target.fireSelfInflicted = false; // pożar od pocisku → kredyt strzelcowi/flakowi, nie 'overheat'
          }
        }

        // Każde trafienie, także dobijające: ofiara słyszy uderzenie, a wszyscy widzą iskry albo wybuch na poszyciu.
        // Trafienie z ziemi niesie ownerId = EMPLACEMENT_BULLET_OWNER (0xffff → 255 na drucie u8), którego nie ma żaden gracz.
        this.queueEvent({ kind: 'hit', shooterId: b.ownerId, victimId: target.id, zone: zoneIdx, cannon });

        if (healthDestroyed || criticalDestroyed) {
          // pocisk AA → zestrzelenie z ziemi (flak, bez sprawcy-gracza); inaczej zwykłe zestrzelenie
          // (także pilot kill / utrata skrzydła od ognia wroga — kredyt należy do strzelca).
          if (fromAa) this.onAaKill(target);
          else this.onAirKill(target, b.ownerId);
        } else if (target.isBot) {
          // bot trafiony, ale żywy → reakcja AI (zryw obronny na „trudnym"; niższe poziomy ignorują)
          this.botManager.notifyHit(target.id);
        }
        break; // jeden pocisk = najwyżej jedno trafienie
      }
      if (consumed || fromAa) continue; // pocisk AA NIE niszczy innych stanowisk
      // pocisk SAMOLOTU może zniszczyć naziemne stanowisko ogniowe (jeden strzał wystarcza)
      for (const e of this.emplacements) {
        if (e.destroyed) continue;
        if (!segmentSphereHit(b.prevPosition, b.position, e.muzzlePosition, EMPLACEMENT_HIT_RADIUS_M)) continue;
        b.active = false;
        e.destroyed = true;
        const shooter = this.players.get(b.ownerId);
        if (shooter) shooter.groundKills++; // +EMPLACEMENT_POINTS w tabeli (scorePoints)
        this.queueEvent({ kind: 'aaDestroyed', index: e.index, killerId: b.ownerId & 0xff });
        break;
      }
    }
  }

  /**
   * Zestrzelenie w POWIETRZU → spadający wrak (life 'dying', faza 15): buchalteria (śmierć,
   * kredyt, asysty) liczona TERAZ — strzelec zasłużył w chwili zestrzelenia, jak w SP. Wrak
   * spada (stepWreck), a respawn rusza dopiero po uderzeniu w ziemię (updateLifecycle: wreckImpact).
   */
  private onAirKill(victim: ServerPlayer, killerId: number): void {
    this.enterWreck(victim);
    this.queueEvent({ kind: 'kill', killerId, victimId: victim.id, cause: 'air' });
    const killer = this.players.get(killerId);
    // kredyt tylko za zestrzelenie WROGA (faza 18: teamkill bez punktu). W FFA frakcja = id,
    // więc warunek redukuje się do „nie samobójstwo" → zachowanie z fazy 13 bez zmian.
    if (killer && killer !== victim && killer.faction !== victim.faction) killer.kills++;
    this.creditAssists(victim, killerId);
  }

  /** Przejście ofiary w spadający wrak (zestrzelenie/kolizja): life 'dying' + śmierć + zużycie życia. */
  private enterWreck(victim: ServerPlayer): void {
    victim.sim.state.life = 'dying';
    victim.sim.state.lifeTimerS = 0; // licznik spadania (UI/diagnostyka); reset też przy uderzeniu
    victim.deaths++;
    this.loseLife(victim);
  }

  /** Zużycie życia (P1 2026-06-19: eliminacja w OBU trybach, MATCH_LIVES na samolot jak SP).
   *  0 żyć → brak respawnu (canRespawn) → koniec gry dla tej maszyny (FFA: gracz wypada). */
  private loseLife(victim: ServerPlayer): void {
    victim.livesLeft = Math.max(0, victim.livesLeft - 1);
  }

  /**
   * Zderzenia samolot↔samolot (faza 15, parytet z SP): para ŻYWYCH płatowców, których sfery
   * kolizji (collisionRadiusM) zetkną się W TRAKCIE ticku, ulega natychmiastowemu zniszczeniu —
   * oba stają się spadającymi wrakami (cause 'collision', bez kredytu). Test ZAMIATANY
   * (planesCollide na prevPos→pozycja) łapie lot czołowy mimo dużej prędkości zbliżania.
   * Nietykalni po respawnie (protectionTimerS) i nie-żywi są wyłączeni. Pary liczone raz (i<j);
   * gdy `a` zginie, przerywamy pętlę wewnętrzną — martwy płatowiec nie zderza się dalej.
   */
  private resolvePlaneCollisions(): void {
    const live = this.collisionScratch;
    live.length = 0;
    for (const p of this.players.values()) {
      if (p.sim.state.life === 'alive' && p.protectionTimerS <= 0) live.push(p);
    }
    for (let i = 0; i < live.length; i++) {
      const a = live[i]!;
      if (a.sim.state.life !== 'alive') continue; // a zginął w tej klatce (wcześniejsza para)
      for (let j = i + 1; j < live.length; j++) {
        const b = live[j]!;
        if (b.sim.state.life !== 'alive') continue;
        // promień kolizji per płatowiec (faza 19b): suma promieni środków (mix typów dozwolony)
        if (
          !planesCollide(
            a.prevPos,
            a.sim.state.position,
            a.plane.collisionRadiusM,
            b.prevPos,
            b.sim.state.position,
            b.plane.collisionRadiusM,
          )
        )
          continue;
        this.onCollisionDeath(a);
        this.onCollisionDeath(b);
        break;
      }
    }
  }

  /** Śmierć w zderzeniu: spadający wrak bez kredytu (jak rozbicie), event KILL cause 'collision'
   *  (serwer ZACZYNA go emitować — faza 15) + asysty wcześniejszych napastników. */
  private onCollisionDeath(victim: ServerPlayer): void {
    this.enterWreck(victim);
    this.queueEvent({ kind: 'kill', killerId: NO_KILLER, victimId: victim.id, cause: 'collision' });
    this.creditAssists(victim, null);
  }

  /**
   * Zestrzelenie przez naziemne stanowisko ogniowe (flak, v6) → spadający wrak jak przy zestrzeleniu
   * w powietrzu (parytet), ale BEZ sprawcy-gracza (kredytu nie ma). event KILL cause 'flak'.
   */
  private onAaKill(victim: ServerPlayer): void {
    this.enterWreck(victim);
    this.queueEvent({ kind: 'kill', killerId: NO_KILLER, victimId: victim.id, cause: 'flak' });
    this.creditAssists(victim, null);
  }

  /** Rozbicie o teren: śmierć, zużycie życia, event KILL bez sprawcy + asysty dla napastników. */
  private onGroundDeath(victim: ServerPlayer): void {
    victim.deaths++;
    this.loseLife(victim);
    this.queueEvent({ kind: 'kill', killerId: NO_KILLER, victimId: victim.id, cause: 'ground' });
    this.creditAssists(victim, null);
  }

  /**
   * Maszyna stanów pożaru (faza 22), co tick po rozliczeniu trafień. Płonący płatowiec dostaje DoT do
   * integralności (health) i — po fireSelfExtinguishS — gaśnie sam (stepFire). Pożar może DOBIĆ
   * (health→0): wtedy wrak spada, kredyt dla podpalacza (jego pocisk wzniecił ogień). Tylko żywe encje:
   * wrak już opada (DoT do health bez sensu), a nietykalni po respawnie nie palą się (nie oberwą).
   */
  private stepFireDamage(dtS: number): void {
    for (const player of this.players.values()) {
      if (player.sim.state.life !== 'alive' || !player.damage.onFire) continue;
      const dot = stepFire(player.damage, player.plane.damage, dtS);
      if (dot > 0 && applyDamage(player.health, dot) === 'destroyed') this.onFireKill(player);
    }
  }

  /** Obsługa samolotów stojących na lotnisku; boty nie lądują (docs/lotnisko.md, D1). */
  private stepAirfieldServices(dtS: number): void {
    for (const player of this.players.values()) {
      if (!player.isBot && stepAirfieldService(player.service, player.sim.state, player, dtS)) this.restorePlane(player);
    }
  }

  /** Samolot jak nowy: pełny bak i amunicja, wszystkie części sprawne, bez dawnych trafień (kredyt asyst). */
  private restorePlane(player: ServerPlayer): void {
    player.sim.state.fuelFrac = 1;
    resetHealth(player.health, player.plane.hpPool);
    resetFireControl(player.fire, player.plane.armament); // wszystkie grupy + zerowanie cooldownów
    player.damagedBy.clear();
    resetDamageState(player.damage, player.plane.zones);
    player.fireStarterId = -1;
    player.fireFromAa = false;
    player.fireSelfInflicted = false;
    player.overheatAccumS = 0;
    player.overheatFailed = false;
    player.sim.damageLevels = null;
  }

  /**
   * Przegrzanie silnika (co tick po ruchu), tylko dla LUDZI — boty przegrzania nie odczuwają poważnie
   * (życzenie usera 2026-06-30: temperatura im rośnie wg fizyki, ale konsekwencji nie ma). Dwa skutki
   * (decyzja usera: zostaw stopniowy + dodaj awarię):
   *  (a) STOPNIOWA utrata mocy — obrażenia STREFY 'silnik' proporcjonalne do przekroczenia czerwonej
   *      linii (poziom 1→2→3 = mid/low/0 ciągu); idą w HP strefy (nie w integralność), więc same nie
   *      zestrzeliwują.
   *  (b) Ukryty LICZNIK łącznego czasu lotu z przegrzanym silnikiem; po OVERHEAT_FAILURE_TIME_S (z
   *      przerwami) → katastrofalna AWARIA (triggerOverheatFailure): silnik staje + pożar.
   * engineHeatFrac liczy pilotStep autorytatywnie; klient predykuje tę samą temperaturę pod wskaźnik
   * HUD, a skutki (poziom strefy + bit pożaru) dostaje w snapshocie v8 → predykuje uszkodzony lot spójnie.
   */
  private stepOverheatDamage(dtS: number): void {
    for (const player of this.players.values()) {
      if (player.sim.state.life !== 'alive' || player.isBot) continue;
      const heat = player.sim.state.engineHeatFrac;
      const dmg = overheatDamageHp(heat, player.plane, dtS);
      if (dmg > 0) {
        const engineIdx = player.plane.zones.findIndex((z) => z.role === 'engine');
        if (engineIdx >= 0) applyZoneHit(player.plane.zones, player.damage, engineIdx, dmg);
      }
      if (heat >= ENGINE_HEAT_REDLINE) {
        player.overheatAccumS += dtS;
        if (player.overheatAccumS >= OVERHEAT_FAILURE_TIME_S && !player.overheatFailed) {
          this.triggerOverheatFailure(player);
        }
      }
    }
  }

  /**
   * Katastrofalna awaria z przegrzania (po OVERHEAT_FAILURE_TIME_S łącznego lotu przegrzanym silnikiem,
   * decyzja usera 2026-06-30): strefa 'silnik' → 0 HP (poziom 3 → enginePowerFactor 0 = „silnik się
   * zatrzymuje"), plus POŻAR (DoT do integralności przez istniejący stepFireDamage). Pożar jest
   * SELF-INFLICTED — gdy dobije, nie kredytuje nikogo (cause 'overheat'), więc statystyki flaka/wroga
   * zostają czyste (pułapka pominięta w fazie 22 — teraz domknięta). Raz na życie (`overheatFailed`).
   */
  private triggerOverheatFailure(player: ServerPlayer): void {
    player.overheatFailed = true;
    const engineIdx = player.plane.zones.findIndex((z) => z.role === 'engine');
    if (engineIdx >= 0) player.damage.zoneHp[engineIdx] = 0; // silnik staje (poziom 3)
    if (!player.damage.onFire) {
      player.damage.onFire = true;
      player.damage.fireTimerS = 0;
    }
    player.fireSelfInflicted = true;
    player.fireStarterId = -1;
    player.fireFromAa = false;
  }

  /**
   * Flutter / przekroczenie Vne (fizyka v2 R2, §6.2), co tick po ruchu — tylko dla LUDZI (jak
   * przegrzanie: boty konsekwencji nie odczuwają). Powyżej prędkości nieprzekraczalnej (IAS ≥ Vne)
   * drżenie strukturalne aplikuje obrażenia proporcjonalne do WZGLĘDNEGO przekroczenia (flutterWingDamageHp)
   * do OBU stref skrzydeł symetrycznie. Gdy którekolwiek skrzydło padnie (0 HP) → rozpad konstrukcji
   * (onStructureKill: wrak, cause 'structure', bez kredytu — śmierć z własnej winy). Skutek (poziom stref)
   * jedzie w snapshocie v8 → klient predykuje uszkodzony lot spójnie; ostrzeżenie HUD (vneWarnLevel) jest
   * czysto klienckie. Poniżej Vne dmg=0 → tania ścieżka (bez findIndex), sprawne skrzydła bez zmian.
   */
  private stepFlutterDamage(dtS: number): void {
    for (const player of this.players.values()) {
      if (player.sim.state.life !== 'alive' || player.isBot) continue;
      const dmg = flutterWingDamageHp(player.sim.state.iasMs, player.plane, dtS);
      if (dmg <= 0) continue;
      let destroyed = false;
      const lIdx = player.plane.zones.findIndex((z) => z.role === 'wingL');
      if (lIdx >= 0 && applyZoneHit(player.plane.zones, player.damage, lIdx, dmg).zoneDestroyed) destroyed = true;
      const rIdx = player.plane.zones.findIndex((z) => z.role === 'wingR');
      if (rIdx >= 0 && applyZoneHit(player.plane.zones, player.damage, rIdx, dmg).zoneDestroyed) destroyed = true;
      if (destroyed) this.onStructureKill(player);
    }
  }

  /**
   * Urwanie klap (fizyka v2 R3, §6.4), co tick po ruchu — tylko dla LUDZI (jak flutter/przegrzanie:
   * boty konsekwencji nie odczuwają). Gdy klapy są WYSUNIĘTE (efektywny indeks > 0 — czyli żądane i
   * jeszcze nieurwane) i IAS przekracza ripIas danej pozycji, drżenie mechanizacji aplikuje obrażenia
   * (flapRipWingDamageHp) do OBU stref skrzydeł. Gdy skrzydło osiągnie poziom FLAP_DISABLE_WING_LEVEL,
   * effectiveFlapIndex spada do 0 (klapy urwane trwale) i obrażenia ustają — mechanizm SAM się ogranicza
   * (normalnie skrzydła nie giną). Rzadki combo do 0 HP (już wcześniej postrzelone skrzydło) → rozpad
   * konstrukcji jak flutter (onStructureKill). Efektywny indeks liczony z `sim.state.flapIndex` (żądanie
   * gracza z tego ticku, ustawione w stepPilotedPlane) i `sim.damageLevels` (poziomy z początku ticku).
   */
  private stepFlapRipDamage(dtS: number): void {
    for (const player of this.players.values()) {
      if (player.sim.state.life !== 'alive' || player.isBot) continue;
      const effIndex = effectiveFlapIndex(player.sim.state.flapIndex, player.sim.damageLevels, player.plane);
      const dmg = flapRipWingDamageHp(effIndex, player.sim.state.iasMs, player.plane, dtS);
      if (dmg <= 0) continue;
      let destroyed = false;
      const lIdx = player.plane.zones.findIndex((z) => z.role === 'wingL');
      if (lIdx >= 0 && applyZoneHit(player.plane.zones, player.damage, lIdx, dmg).zoneDestroyed) destroyed = true;
      const rIdx = player.plane.zones.findIndex((z) => z.role === 'wingR');
      if (rIdx >= 0 && applyZoneHit(player.plane.zones, player.damage, rIdx, dmg).zoneDestroyed) destroyed = true;
      if (destroyed) this.onStructureKill(player);
    }
  }

  /** Rozpad konstrukcji (przekroczenie Vne → utrata skrzydła, fizyka v2 R2): spadający wrak BEZ kredytu
   *  dla kogokolwiek (cause 'structure', śmierć z własnej winy). Ta sama buchalteria asyst co inne
   *  śmierci bez sprawcy (creditAssists null). Bias roll z modyfikatorów utraconego skrzydła daje
   *  autorotację w stepWreck (parytet z zestrzeleniem skrzydła pociskiem). */
  private onStructureKill(victim: ServerPlayer): void {
    this.enterWreck(victim);
    this.queueEvent({ kind: 'kill', killerId: NO_KILLER, victimId: victim.id, cause: 'structure' });
    this.creditAssists(victim, null);
  }

  /**
   * Dobicie ogniem (faza 22): wrak spada. Kredyt dla podpalacza (cause 'air'), gdy znamy żywego
   * sprawcę-gracza; gdy ogień wzniecił flak (fireFromAa) albo podpalacza już nie ma — bez kredytu
   * (cause 'flak', jak zestrzelenie z ziemi). Ta sama buchalteria co onAirKill/onAaKill (asysty itp.).
   */
  private onFireKill(victim: ServerPlayer): void {
    if (victim.fireSelfInflicted) this.onOverheatKill(victim);
    else if (!victim.fireFromAa && victim.fireStarterId >= 0) this.onAirKill(victim, victim.fireStarterId);
    else this.onAaKill(victim);
  }

  /** Dobicie pożarem z PRZEGRZANIA (awaria z własnej winy, 2026-06-30): spadający wrak BEZ kredytu dla
   *  kogokolwiek (cause 'overheat'). Ta sama buchalteria asyst co inne śmierci bez sprawcy. */
  private onOverheatKill(victim: ServerPlayer): void {
    this.enterWreck(victim);
    this.queueEvent({ kind: 'kill', killerId: NO_KILLER, victimId: victim.id, cause: 'overheat' });
    this.creditAssists(victim, null);
  }

  /** Asysta dla każdego WROGA, kto wcześniej trafił ofiarę — poza zabójcą (ma już zestrzelenie).
   *  Faza 18: trafienie sojusznika (ta sama frakcja) nie daje asysty. FFA bez zmian (frakcja = id). */
  private creditAssists(victim: ServerPlayer, killerId: number | null): void {
    for (const attackerId of victim.damagedBy) {
      if (attackerId === killerId) continue;
      const attacker = this.players.get(attackerId);
      if (attacker && attacker !== victim && attacker.faction !== victim.faction) attacker.assists++;
    }
    victim.damagedBy.clear();
  }

  private queueEvent(ev: GameEvent): void {
    // cap obronny: przy realnych kadencjach nieosiągalny, ale chroni ramkę EVENT (count u8)
    if (this.pendingEvents.length < MAX_EVENTS_PER_FRAME) this.pendingEvents.push(ev);
  }

  /**
   * Ustawia gracza na slocie startowym i zeruje stan symulacji (spawn/respawn). `useSelection`
   * (respawn w trakcie meczu) wybiera slot najdalej od żywych wrogów (anty-spawn-kill, faza 13);
   * bez niego (start meczu / wejście do poczekalni) bierze stały slot gracza (równy rozrzut).
   */
  private spawn(player: ServerPlayer, useSelection = false): void {
    // typ samolotu na to życie (faza 19b): drużynowy wg strony, FFA wg wyboru gracza. Gdy się
    // zmienił, applyPlaneSelection podmienił już plane/fire/health i przebudował źródła snapshotu.
    this.applyPlaneSelection(player);
    const slotIndex = useSelection ? this.chooseSpawnSlot(player) : player.slot;
    const ring = this.spawnRing[slotIndex]!;
    player.spawnPos.copy(ring.pos);
    player.spawnDir.copy(ring.dir);

    const state = player.sim.state;
    state.position.copy(player.spawnPos);
    // prędkość spawnu per samolot (2026-07-09): wspólne 120 m/s wpychało Zero w reżim
    // zabetonowanych lotek (rollRateCurve przy 430+ km/h) od pierwszej sekundy życia
    state.velocity.copy(player.spawnDir).multiplyScalar(player.plane.spawnSpeedMs);
    state.orientation.setFromUnitVectors(FORWARD_Z, player.spawnDir);
    state.angularRates.pitch = 0;
    state.angularRates.roll = 0;
    state.angularRates.yaw = 0;
    state.throttle = SPAWN_THROTTLE;
    state.wepActive = false; // dopalacz wyłączony na starcie (włącza go input pilota)
    state.flapIndex = 0; // klapy schowane na starcie (wysuwa je input pilota)
    state.gearDown = false; // resetHiddenPilotState chowa też gearFrac
    state.onGround = false;
    // IAS z gęstości na wysokości spawnu, jak u klienta: z niej liczy się temperatura startowa silnika
    state.iasMs = tasToIasMs(player.plane.spawnSpeedMs, airDensityKgM3(state.position.y));
    state.loadFactor = 1;
    state.stalled = false;
    state.life = 'alive';
    state.lifeTimerS = 0;
    // świeży pilot i ciepły silnik; klient woła to samo w reconcile, więc obie strony startują identycznie
    resetHiddenPilotState(player.sim, player.instructor, player.plane);
    // świeże życie: porzuć inputy sprzed śmierci (klient też czyści predykcję przy zmianie fazy) —
    // lot prosto neutralnymi żądaniami, aż przyjdzie pierwszy input nowego życia
    player.inputQueue.length = 0;
    player.lastInput = null;
    player.demands.nDemandG = 1;
    player.demands.rollRateRadS = 0;
    player.demands.yawRateRadS = 0;

    this.restorePlane(player);
    player.service.servicing = false;
    player.service.timerS = 0;
    player.wingRole = 'none'; // koordynacja asów przydzieli rolę od nowa w assignWingRoles
    player.wingLeaderId = -1;
    // nietykalność po (re)spawnie (anty-spawn-kill); znika po czasie albo gdy gracz strzeli
    player.protectionTimerS = SPAWN_PROTECTION_S;

    // bot: zeruj filtry kontrolera i celownik na nowy nos (nie myśli starym stanem po respawnie)
    // oraz nadaj nick wg samolotu na to życie (efektywny typ jest już ustalony przez applyPlaneSelection)
    if (player.isBot) {
      this.botManager.reset(player.id, state);
      this.refreshBotName(player);
    }
  }

  /**
   * Przydziela każdej encji ODRĘBNY slot startowy, równomiernie rozłożony po pierścieniu, tuż przed
   * masowym spawnem na start meczu. Konieczne, bo sticky `player.slot` (kolejny numer modulo pierścień)
   * churnuje się przy przebudowie botów (zmiana ustawień w poczekalni) i dwie encje mogły wylądować
   * na tym samym slocie → spawn w identycznym punkcie → zderzenie po wygaśnięciu ochrony. Liczba
   * uczestników ≤ długość pierścienia (S), więc round(i·S/n) jest różnowartościowe
   * (krok S/n ≥ 1 ⇒ ściśle rosnące, wartości w [0, S−1]) — także maksymalny rozrzut przy małym n
   * (1v1: przeciwne sloty pierścienia zamiast sąsiednich). Powyżej 8 samolotów pierścień rośnie, a drużyny
   * stają na nim po kolei, więc w 5 na 5 każda zaczyna na swojej połowie. */
  private assignStartSlots(): void {
    const n = this.players.size;
    const slots = Math.max(SPAWN_RING_SLOTS, n);
    if (slots !== this.spawnRing.length) {
      this.spawnRing = buildSpawnRing(slots);
      this.spawnRingPositions = this.spawnRing.map((s) => s.pos);
    }
    const order = [...this.players.values()];
    if (n > SPAWN_RING_SLOTS && this.mode === 'team') order.sort((a, b) => a.faction - b.faction);
    order.forEach((player, i) => {
      player.slot = Math.round((i * slots) / n) % slots;
    });
  }

  /** Indeks slotu startowego najdalej od żywych wrogów (anty-spawn-kill); fallback = stały slot. */
  private chooseSpawnSlot(player: ServerPlayer): number {
    this.occupantScratch.length = 0;
    for (const p of this.players.values()) {
      if (p !== player && p.sim.state.life === 'alive') this.occupantScratch.push(p.sim.state.position);
    }
    const idx = chooseSpawnIndex(this.spawnRingPositions, this.occupantScratch);
    return idx >= 0 ? idx : player.slot;
  }

  /** Liczba śmierci gracza w meczu — diagnostyka/testy. */
  deathsOf(id: number): number {
    return this.players.get(id)?.deaths ?? 0;
  }

  /** Frakcja/drużyna gracza (faza 18) — diagnostyka/testy (FFA: = id; drużynowy: 0..TEAM_COUNT−1). */
  factionOf(id: number): number {
    return this.players.get(id)?.faction ?? -1;
  }

  /** Poziom trudności bota (lobby slotowe RTS 2026-06-26) — diagnostyka/testy; undefined dla nie-bota. */
  botDifficultyOf(id: number): DifficultyLevel | undefined {
    const p = this.players.get(id);
    return p?.isBot ? p.botDifficulty : undefined;
  }

  /** Pozostałe życia gracza w trybie eliminacyjnym (faza 18) — diagnostyka/testy. */
  livesOf(id: number): number {
    return this.players.get(id)?.livesLeft ?? 0;
  }

  /**
   * Kontrola strefy KotH w jednym ticku (faza 17, parytet z SP/updateZone). Zbiera ŻYWYCH
   * okupantów (FFA: każdy gracz osobną frakcją = jego id; faza 18 wprowadzi drużyny),
   * akumuluje czas WYŁĄCZNEJ kontroli (sporna/pusta pauzuje, bez cofania) i zapisuje bieżącą
   * okupację do statusu paska. Przejęcie (ZONE_CAPTURE_SECONDS) rozstrzyga checkMatchEnd.
   * Spadający wrak ('dying') strefy NIE kontestuje. Bufor okupantów wielokrotnego użytku.
   */
  private updateZone(dtS: number): void {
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
  private checkMatchEnd(): void {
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
    if (this.mode === 'team') {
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
    if (this.mode === 'team') this.scheduleEnd(this.topPlayerOfFaction(faction), faction, reason);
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

  /** Kończy mecz: playing → ended, gasi walkę, rozsyła finalną tabelę i loguje wynik. */
  private endMatch(winnerId: number | null, winningFaction: number | null, reason: MatchEndReason): void {
    this.state = 'ended';
    this.pendingEnd = null; // zwłoka domknięta (advancePendingEnd) — wyczyść defensywnie
    this.pendingEndTimerS = 0;
    this.winnerId = winnerId;
    this.winningFaction = winningFaction;
    this.lastEndReason = reason;
    for (const b of this.pool.bullets) b.active = false;
    this.pendingEvents.length = 0;
    const rows = this.buildStandings();
    this.broadcastControl({ t: 'matchEnded', mode: this.mode, winnerId, winningFaction, reason, rows });
    this.broadcastRoomUpdate();
    const winnerLabel =
      this.mode === 'team'
        ? winningFaction !== null
          ? `drużyna ${String(winningFaction)}`
          : 'remis'
        : winnerId !== null
          ? (this.players.get(winnerId)?.nick ?? `#${String(winnerId)}`)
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
   * Rozsyła tabelę wyników do podłączonych członków (JSON, poza hot pathem). Wołane przez
   * pętlę serwera z częstotliwością STANDINGS_BROADCAST_HZ. No-op poza 'playing'.
   */
  broadcastStandings(): void {
    if (this.state !== 'playing') return;
    this.updatePings();
    this.broadcastControl({
      t: 'standings',
      mode: this.mode, // klient przełącza render FFA↔drużynowy (kolory markerów, scoreboard) — faza 18
      rows: this.buildStandings(),
      // bieżąca okupacja strefy do statusu paska ZoneBar (faza 17); fronty z zoneSeconds wierszy
      zone: { controlling: this.zoneControlling, occupied: this.zoneOccupied },
      // stan stanowisk AA (v6) — dla późno dołączających: które są już zniszczone (czarne, dymiące)
      aaDestroyed: this.emplacements.map((e) => e.destroyed),
    });
  }

  /**
   * Szacuje ping graczy z echa ticku (sinceAck = tick − ostatni potwierdzony tick): pełna
   * droga serwer→klient→serwer + bufor snapshotu, bez synchronizacji zegarów (jak rewind
   * lag-comp). EMA wygładza jitter (snapshot 30 Hz wprowadza ~±33 ms w echu). Bot = 0.
   */
  private updatePings(): void {
    for (const p of this.players.values()) {
      if (p.isBot) {
        p.pingMs = 0;
        continue;
      }
      if (!p.member || p.lastAckServerTick === 0) continue; // brak danych — trzymaj ostatni
      const sinceTicks = (this.tick - p.lastAckServerTick) >>> 0;
      const sampleMs = Math.min(2000, Math.round(sinceTicks * (1000 / PHYSICS_HZ)));
      p.pingMs = p.pingMs === 0 ? sampleMs : Math.round(p.pingMs * 0.7 + sampleMs * 0.3);
    }
  }

  private rebuildSnapshotSources(): void {
    this.snapshotSources = [...this.players.values()].map((p) => {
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
  snapshotEntities(): readonly SnapshotEntitySource[] {
    return this.snapshotSources;
  }

  /** Rozsyła wiadomość lobby (JSON) do wszystkich podłączonych członków. */
  broadcastControl(msg: ControlMessage): void {
    for (const seat of this.seats()) seat.member?.sendControl(msg);
    this.recorder?.sendControl(msg);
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

  /**
   * Koduje i rozsyła snapshot do podłączonych członków (ack i flaga „własny" są per-gracz).
   * `scratch` to współdzielony bufor serwera — wysyłamy świeżą kopię (ws może buforować).
   * No-op poza 'playing'.
   */
  sendSnapshots(scratch: Uint8Array): void {
    if (this.state !== 'playing') return;
    const view = new DataView(scratch.buffer);
    const entities = this.snapshotSources;
    for (const player of this.players.values()) {
      if (!player.member) continue;
      const len = encodeSnapshot(view, this.tick, player.lastProcessedSeq, player.id, entities);
      player.member.sendSnapshotBytes(scratch.slice(0, len));
    }
    if (this.recorder || this.observers.size > 0) {
      const len = encodeSnapshot(view, this.tick, 0, NO_LOCAL_PLANE, entities);
      for (const { member } of this.observers.values()) member?.sendSnapshotBytes(scratch.slice(0, len));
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
    for (const { member } of this.seats()) member?.sendSnapshotBytes(this.eventScratch.slice(0, len));
    this.recorder?.sendSnapshotBytes(this.eventScratch.slice(0, len));
    events.length = 0;
  }

  /** Rozmiar bufora snapshotu potrzebny dla bieżącego składu. */
  get snapshotCapacityBytes(): number {
    return snapshotByteLength(this.players.size);
  }
}
