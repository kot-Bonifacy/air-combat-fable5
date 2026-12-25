/** Częstotliwość symulacji fizyki (stały krok). Zmiana = decyzja w PLAN.md. */
export const PHYSICS_HZ = 60;

/** Częstotliwość snapshotów serwer → klient. */
export const SNAPSHOT_HZ = 30;

/** Częstotliwość ramek input klient → serwer. */
export const INPUT_HZ = 60;

/** Port WebSocket serwera gry (dev; na produkcji za reverse proxy). */
export const PORT = 3001;

/** Przyspieszenie ziemskie [m/s²]. */
export const GRAVITY_MS2 = 9.81;

/** Stały krok fizyki [s] — pochodna PHYSICS_HZ. */
export const FIXED_DT_S = 1 / PHYSICS_HZ;

/** Gęstość powietrza na poziomie morza wg ISA [kg/m³]. */
export const SEA_LEVEL_AIR_DENSITY_KGM3 = 1.225;

/** Współczynnik liniowy modelu gęstości ISA w troposferze [1/m] (fizyka-lotu.md rozdz. 4). */
export const ISA_DENSITY_LAPSE_PER_M = 2.2558e-5;

/** Wykładnik modelu gęstości ISA w troposferze. */
export const ISA_DENSITY_EXPONENT = 4.2559;

/**
 * Dolny próg prędkości w mianowniku T = η·P/V [m/s].
 * Razem z clampem ciągu statycznego usuwa osobliwość przy V→0 (fizyka-lotu.md rozdz. 5.3).
 */
export const THRUST_V_EPS_MS = 1;

/** Konwersja m/s → km/h (HUD i cele osiągów podawane w km/h). */
export const MS_TO_KMH = 3.6;

// --- WEP / boost (fizyka v2 R2, §6.3) ---

/**
 * Minimalny gaz, przy którym WEP w ogóle działa (kop mocy + agresywne grzanie). WT: WEP dostępny
 * dopiero „na maksie". Klawiatura dobija gaz do 1.0 (Shift), więc 0.99 jest osiągalne bez ślizgania
 * się poniżej progu. Poniżej — bit WEP z inputu ignorowany (wepActive=false), bez mocy i bez grzania.
 */
export const WEP_MIN_THROTTLE = 0.99;

// --- klapy (fizyka v2 R3, §6.4) ---

/**
 * Poziom uszkodzenia skrzydła (0..3, kwantyzacja damage-model), od którego klapy są URWANE (trwale
 * bezużyteczne do końca życia samolotu — decyzja usera 2026-07-11). Zamiast osobnego ukrytego stanu
 * „ripped" (który przy replayu reconcile mógłby fałszywie zatrzasnąć się na kliencie) wywodzimy urwanie
 * z POZIOMU strefy skrzydła — a te jadą w snapshocie v8, więc klient i serwer liczą je identycznie
 * (reconcile-safe). Konsekwencja przyjęta świadomie: MOCNE postrzelenie skrzydła (poziom ≥ tego) też
 * wyłącza klapy. 2 = „ciężkie" — light combat/rip (poziom 1) klap nie urywa.
 */
export const FLAP_DISABLE_WING_LEVEL = 2;

// --- przegrzewanie silnika (fizyka v2 R2, §6.3: 100% gazu = moc bojowa TRWAŁA; przegrzewa się WEP) ---

/**
 * „Czerwona linia" temperatury silnika (engineHeatFrac, bezwymiarowo): od tej wartości w górę silnik
 * się PRZEGRZEWA i bierze realne obrażenia strefy 'silnik' (serwer, autorytatywnie). 1.0 z definicji
 * modelu. Fizyka v2 R2: equilibrium przy 100% gazu MOCY BOJOWEJ (militaryEqHeat) osiada PONIŻEJ tej
 * linii — lot na maksie bez limitu; dopiero WEP (mnożnik wepHeatMul) wypycha equilibrium powyżej i po
 * wepTimeToRedlineS sięga przegrzania (patrz physics/engine-heat.ts).
 */
export const ENGINE_HEAT_REDLINE = 1;

/** Próg „gorąco" (bezwymiarowo): HUD ostrzega (bursztyn) między tym a czerwoną linią — jeszcze bez obrażeń. */
export const ENGINE_HEAT_WARN = 0.85;

/** Górny clamp temperatury silnika — equilibrium na 100% gazu w wolnym locie nie ucieka w nieskończoność. */
export const ENGINE_HEAT_MAX = 2;

/**
 * Łączny czas lotu z PRZEGRZANYM silnikiem (engineHeatFrac ≥ czerwona linia), po którym następuje
 * katastrofalna awaria: silnik staje i bucha pożar [s]. Akumulowany z przerwami przez całe życie
 * samolotu (życzenie usera 2026-06-30: „nawet jeżeli wykonywał przerwy i schodził w międzyczasie").
 * Niewidoczny dla gracza, liczony i egzekwowany autorytatywnie na serwerze (tylko ludzie — boty
 * przegrzania nie odczuwają poważnie). Reset do 0 przy (re)spawnie.
 */
export const OVERHEAT_FAILURE_TIME_S = 60;

/** Clamp mnożnika chłodzenia chłodnicą od opływu: lot bardzo wolny ≥0.6×, bardzo szybki ≤1.4× (referencja = 1×). */
export const ENGINE_SPEED_COOL_MIN = 0.6;
export const ENGINE_SPEED_COOL_MAX = 1.4;

// --- świat (faza 4) ---

/** Bok kwadratowej areny [m] (PLAN.md: 20×20 km, bez streamingu mapy). */
export const ARENA_SIZE_M = 20_000;

/** Odległość do granicy areny, od której HUD ostrzega o nadchodzącym przeniesieniu (torus) [m]. */
export const ARENA_WARNING_DISTANCE_M = 1_000;

/** Seed heightmapy świata — identyczna mapa po obu stronach sieci (serwer od fazy 8). */
export const TERRAIN_SEED = 1940;

/** Poziom morza [m] — ocean jest płaszczyzną kolizji tam, gdzie teren jest niżej. */
export const SEA_LEVEL_M = 0;

/** Margines kolizji kadłuba z powierzchnią [m] (simcade: punkt + margines, bez hull mesh). */
export const CRASH_MARGIN_M = 2;

// --- lądowanie i ruch po ziemi (docs/lotnisko.md) ---

/** Największy przechył przy przyziemieniu [°]. */
export const LANDING_MAX_BANK_DEG = 15;
/** Dopuszczalne pochylenie nosa przy przyziemieniu [°]. */
export const LANDING_MIN_PITCH_DEG = -5;
export const LANDING_MAX_PITCH_DEG = 20;
/** Największe odchylenie kierunku lotu od nosa przy przyziemieniu [°], w poziomie. */
export const LANDING_MAX_DRIFT_DEG = 15;

/** Poniżej tej wysokości nad gruntem wysunięte podwozie się nie chowa [m]: G wciśnięte w rozbiegu rozbiłoby start. */
export const GEAR_RETRACT_MIN_AGL_M = 3;

/** Hamulce działają same przy gazie na zerze; próg obejmuje tylko kwantyzację gazu. */
export const BRAKE_MAX_THROTTLE = 0.005;
/** Oderwanie: tyle razy prędkość przeciągnięcia (przy bieżących klapach) i co najmniej taki gaz. */
export const TAKEOFF_STALL_SPEED_RATIO = 1.1;
export const TAKEOFF_MIN_THROTTLE = 0.6;

/** Obsługa na lotnisku: tyle samolot musi stać bez ruchu, żeby odzyskać amunicję, paliwo i sprawność [s]. */
export const SERVICE_TIME_S = 30;

/** Czas od rozbicia do gotowości respawnu [s]. */
export const RESPAWN_DELAY_S = 3;

// --- walka (faza 5) ---

/**
 * Pojemność puli pocisków (zero alokacji w pętli — niezmiennik nr 6 ducha:
 * hot path bez GC). Spitfire: 8 luf × 1150 rpm ≈ 153 poc./s × 3 s życia ≈ 460
 * aktywnych w szczycie; 768 daje zapas także na pierwsze obce samoloty (faza 8+).
 */
export const BULLET_POOL_CAPACITY = 768;

/** Konwersja milliradianów (rozrzut w JSON) → radiany. */
export const MRAD_TO_RAD = 1e-3;

/**
 * Próg `damagePerHit` odróżniający DZIAŁKO (20 mm) od karabinu maszynowego (7,7 mm) przy
 * decyzji o szansie pożaru (faza 22). Pocisk niesie tylko `damage` (= damagePerHit grupy),
 * więc kaliber rozpoznajemy z niego: Spitfire .303 = 1,5 i Bf 109 MG 17 = 1,4 (kaem) << MG FF
 * 20 mm = 40 (działko). 10 leży z dużym zapasem między tymi klasami — działko zapala dużo
 * częściej (osobne szanse w JSON: fireIgniteChanceCannon vs fireIgniteChanceMg).
 */
export const CANNON_DAMAGE_THRESHOLD = 10;

// --- mecz offline (faza 6) ---

/** Liczba zestrzeleń kończąca pojedynek 1v1 (punkty do N, z respawnami). */
export const MATCH_SCORE_TO_WIN = 3;

// --- wykrywanie wrogów / „spotting" (faza 7) ---

/**
 * Zasięg wizualnego wykrycia wroga [m]. Bliżej niż to: gracz dostaje marker HUD,
 * a bot pozyskuje cel. Dalej widać WYŁĄCZNIE goły mesh
 * (mała sylwetka na horyzoncie) — gracz i bot muszą najpierw wypatrzyć przeciwnika,
 * zamiast lecieć na gotowy znacznik od początku meczu. Próg twardy (bez histerezy):
 * za granicą bot natychmiast gubi cel. Jedna reguła dla gracza i botów (mgła zaczyna
 * się dopiero od 2,5 km, więc do 2 km cel jest w pełni czysty — patrz world.ts).
 */
export const SPOT_RANGE_M = 2_000;

// --- tryby multi (faza 7: FFA i drużynowy) ---

/**
 * Liczba żyć (samolotów) na uczestnika w trybach eliminacyjnych. Frakcja odpada,
 * gdy wszyscy jej uczestnicy wyczerpią życia; ostatnia frakcja wygrywa. Jedno =
 * jedna śmierć eliminuje uczestnika (brak respawnów w meczu).
 */
export const MATCH_LIVES = 1;

/** Maksymalna liczba botów obok gracza w trybach multi (budżet wydajności/HUD). */
export const MAX_BOTS = 5;

// --- kontrola strefy (faza 7: główny cel — „przeciąganie liny" nad górą) ---

/**
 * Środek strefy kontroli = szczyt góry w centrum wyspy. Teren ma radialną maskę
 * wokół (0,0) (terrain.ts), więc rdzeń góry leży dokładnie w origin — strefa jest
 * z nim współśrodkowa, bez osobnego „landmarku" do utrzymania w synchronizacji.
 */
export const ZONE_CENTER_X_M = 0;
export const ZONE_CENTER_Z_M = 0;

/** Promień strefy kontroli [m] — POZIOMY walec bez limitu wysokości (liczy się nad górą). */
export const ZONE_RADIUS_M = 3_000;

/**
 * Sekundy WYŁĄCZNEJ kontroli (jedna frakcja sama w strefie) potrzebne do przejęcia
 * strefy = zwycięstwo. 180 s = 3 min (decyzja briefingu). Model KotH bez cofania:
 * sporna/pusta strefa pauzuje liczniki, nic nie zanika (patrz world/zone.ts).
 */
export const ZONE_CAPTURE_SECONDS = 180;

/**
 * Pułap krążenia botów nad strefą [m] — bezpiecznie nad szczytem (rdzeń ~1010 m
 * + szum do ~400 m), z zapasem ponad margines unikania ziemi bota. To waypoint
 * „patrolu" botów: bez pilnego celu ciążą ku temu punktowi (kontestują strefę).
 */
export const ZONE_LOITER_ALT_M = 2_000;

// --- punktacja tabeli wyników (faza 7) ---

/** Punkty za zestrzelenie WROGA w tabeli końcowej. Teamkill/samobójstwo = 0 pkt. */
export const KILL_POINTS = 100;

/**
 * Punkty za ASYSTĘ: wcześniejsze trafienie WROGA, który ginie później (dobity przez
 * innego, kolizja albo rozbicie o ziemię). Zabójca dostaje zestrzelenie, nie asystę;
 * trafienie sojusznika nie liczy się (jak teamkill). Połowa wartości zestrzelenia.
 */
export const ASSIST_POINTS = 50;

/**
 * Punkty za każdą sekundę WYŁĄCZNEJ kontroli strefy (akumulowane per frakcja).
 * Pełne przejęcie (ZONE_CAPTURE_SECONDS = 180 s) = 180 pkt ≈ 1,8 zestrzelenia —
 * walka i strefa mniej więcej równoważne (decyzja briefingu 2026-06-14).
 */
export const ZONE_POINTS_PER_SECOND = 1;

// --- pętla meczu sieciowego (faza 13: scoreboard + respawn; P1 2026-06-19: oba tryby
//     eliminacyjne jak SP — bez limitu zestrzeleń i czasu, last-man-standing / ostatnia drużyna) ---

// Uwaga (2026-06-27): tabela wyników NIE znika sama — usunięto auto-powrót 'ended'→'waiting'
// po MATCH_RESULTS_LINGER_S. Pokój wisi w 'ended', aż gracz wróci do poczekalni własnym przyciskiem
// (wiadomość returnToWaiting; każdy zamyka tabelę niezależnie). Patrz GameRoom.returnToWaiting.

/**
 * MINIMALNA zwłoka między rozstrzygnięciem meczu a pokazaniem tabeli wyników [s]. W tym czasie
 * świat WCIĄŻ żyje (fizyka + render + snapshoty), więc widać, jak ostatni pokonany
 * przeciwnik dymi i spada / rozbija się — satysfakcjonujące domknięcie zamiast natychmiastowego
 * modala. Stosowane przy KAŻDYM naturalnym końcu meczu (eliminacja/strefa, zwycięstwo i porażka),
 * w SP i na serwerze. NIE dotyczy ręcznego „zakończ misję" (gracz świadomie przerywa — od razu).
 * Zwłoka jest WYDŁUŻANA, dopóki jakikolwiek wrak jeszcze spada (do MATCH_END_WRECK_SETTLE_MAX_S),
 * bo w 'ended' świat zamarza (snapshoty stają) i niedokończony upadek zawisłby w powietrzu u klienta.
 */
export const MATCH_END_VIEW_DELAY_S = 5;

/**
 * Górny limit zwłoki końca meczu [s] (twardy sufit MATCH_END_VIEW_DELAY_S + czekania na upadek
 * wraków). Wrak zderzonych na dużym pułapie spada dłużej niż minimum — trzymamy świat żywy, by
 * dokończył upadek, ale nie w nieskończoność: po tym czasie pokazujemy tabelę nawet jeśli coś
 * jeszcze leci (rzadki przypadek wraku z bardzo wysoka). Liczone od rozstrzygnięcia, nie od minimum.
 */
export const MATCH_END_WRECK_SETTLE_MAX_S = 12;

/**
 * Czas nietykalności po (re)spawnie [s] — chroni przed spawn-killem (faza-13.md).
 * Ochrona wygasa po tym czasie ALBO gdy gracz sam otworzy ogień (oddanie ochrony za
 * możliwość ataku — standardowy wzorzec, eliminuje „nieśmiertelnego napastnika").
 */
export const SPAWN_PROTECTION_S = 3;

/**
 * Pożądany minimalny dystans świeżego spawnu od najbliższego żywego wroga [m]
 * (kryterium fazy 13: „spawn nigdy < 1,5 km od wroga, jeśli to możliwe"). Wybór spawnu
 * maksymalizuje prześwit; ten próg służy tylko testom/diagnostyce (gdy areny nie da się
 * spełnić przy pełnym pokoju, bierzemy najlepszy dostępny — patrz world/spawn.ts).
 */
export const MIN_SPAWN_CLEARANCE_M = 1_500;

/** Częstotliwość rozsyłki tabeli wyników (standings) — poza hot pathem, JSON. */
export const STANDINGS_BROADCAST_HZ = 2;

// --- multiplayer cz.2 (faza 9): predykcja, reconciliation, interpolacja ---

/**
 * Opóźnienie bufora interpolacji obcych encji [ms]. Render obcych „w przeszłości"
 * o tyle, by dwa kolejne snapshoty (30 Hz → 33 ms odstępu) prawie zawsze
 * bracketowały czas renderu mimo jitteru — bez tego jitter daje teleporty.
 * 100 ms to start, nie dogmat (faza-09.md): pole celowania (faza 11) może je obniżyć.
 */
export const INTERP_DELAY_MS = 100;

/**
 * Maksymalna ekstrapolacja obcej encji, gdy bufor się opróżni (zgubiony snapshot) [ms].
 * Powyżej tego trzymamy ostatnią pozycję, zamiast wystrzelić samolot po stycznej.
 */
export const INTERP_EXTRAPOLATION_MAX_MS = 100;

/**
 * Próg „snap" korekty reconciliation [m]. Błąd predykcji własnego samolotu PONIŻEJ
 * tej wartości wygładzamy zanikającym offsetem renderu (bez szarpnięcia); POWYŻEJ —
 * render przeskakuje wprost na stan serwera (respawn, duży rozjazd po stracie pakietów).
 */
export const RECONCILE_SNAP_DIST_M = 50;

/**
 * Stała czasowa zaniku offsetu wygładzania korekty [s]. Mała korekta znika wizualnie
 * w ~tej skali czasu; za duża = obcy „guma", za mała = widoczne mikro-szarpnięcia.
 */
export const RECONCILE_SMOOTH_TAU_S = 0.1;

// --- walka sieciowa (faza 11): serwerowy hit detection + lag compensation ---

/**
 * Pojemność historii pozycji do lag-compensation [ticki]. ~333 ms @ 60 Hz — z zapasem
 * nad capem rewindu (250 ms = 15 ticków), żeby potrzebna klatka nigdy nie była nadpisana
 * (margines pokrywa też tick tuż po zawinięciu u32). Patrz shared/combat/lag-comp.ts.
 */
export const LAGCOMP_HISTORY_TICKS = 20;

/**
 * Górny limit rewindu celów przy hit-detekcji [ms] (faza-11.md, decyzja designerska):
 * gracze z bardzo wysokim pingiem muszą wyprzedzać, ale dla pozostałych nie istnieje
 * „śmierć zza ściany czasu". Łączny rewind liczymy DOKŁADNIE z echa ticku (server/game-room.ts
 * computeRewindTicks): rewind = (tick − ostatni potwierdzony tick) + bufor interpolacji =
 * RTT + bufor (wierne odtworzenie tego, co strzelec WIDZIAŁ — nie przybliżenie ping/2).
 * 250 ms pokrywa w pełni ping ≤ 150 ms przy buforze 100 ms (kryterium fazy „co widzę, to trafiam").
 */
export const LAGCOMP_MAX_REWIND_MS = 250;

// --- stanowiska ogniowe naziemne (AA) — cele naziemne na zboczach góry ---

/** Liczba stanowisk ogniowych na wyspie (rozmieszczone na zboczach góry, poza plażą i zatoką). */
export const EMPLACEMENT_COUNT = 3;

/**
 * Zasięg wykrycia/ognia stanowiska [m]: strzela do samolotów bliżej niż to (o ile widoczne,
 * nieprzesłonięte górą). Twardy próg odległości środka stanowiska do środka samolotu.
 * 1000 m mieści się w donośności .303 (pocisk żyje 3 s ≈ max ~1170 m; czas lotu na 1000 m ≈ 2,3 s).
 */
export const EMPLACEMENT_RANGE_M = 1000;

/** Liczba luf stanowiska — 2× .303 (balistyka jak Spitfire; decyzja usera: ten sam kaem). */
export const EMPLACEMENT_BARRELS = 2;

/** Rozmiar taśmy [pociski] — po jej wystrzeleniu stanowisko musi przeładować (zmiana taśmy). */
export const EMPLACEMENT_BELT_SIZE = 400;

/** Czas zmiany taśmy / przeładowania [s] — w tym czasie stanowisko milczy (~30 s przerwy). */
export const EMPLACEMENT_RELOAD_S = 30;

/** Długość pojedynczej serii ognia [s] (z taśmy strzela seriami, nie ciągłym strumieniem). */
export const EMPLACEMENT_BURST_ON_S = 0.8;
/** Przerwa między seriami w obrębie tej samej taśmy [s]. */
export const EMPLACEMENT_BURST_GAP_S = 0.7;

/** Wysokość wylotu luf nad podstawą stanowiska (na gruncie) [m]. */
export const EMPLACEMENT_MUZZLE_HEIGHT_M = 2.6;

/** Promień sfery trafień stanowiska [m] — pocisk SAMOLOTU w tym promieniu niszczy je (jeden strzał). */
export const EMPLACEMENT_HIT_RADIUS_M = 5;

/** Punkty za zniszczenie stanowiska ogniowego (decyzja usera: 20 pkt). */
export const EMPLACEMENT_POINTS = 20;

/**
 * Stała czasowa wygładzania (lag) namiaru stanowiska [s] — KLUCZOWY mechanizm dodawalności
 * („umiarkowane", decyzja usera): działo wyprzedza cel lecący prosto, ale przy manewrze jego
 * namiar opóźnia się i pociski mijają. Większa wartość = łatwiej uniknąć ostrzału manewrem.
 */
export const EMPLACEMENT_AIM_LAG_TAU_S = 0.45;

/** Promień stożka rozrzutu pojedynczego pocisku stanowiska [mrad] — drobny, „niedoskonały" ogień. */
export const EMPLACEMENT_DISPERSION_MRAD = 4.0;

/** Amplituda losowego błędu namiaru na JEDNĄ serię [mrad] — stały dryf w obrębie serii (margines mijania). */
export const EMPLACEMENT_AIM_BIAS_MRAD = 6.0;

/** Liczba próbek wzdłuż odcinka przy teście widoczności (czy górę nie przesłania linii ognia). */
export const EMPLACEMENT_LOS_SAMPLES = 24;

/**
 * Sentinel właściciela pocisku AA — celowo poza zakresem id samolotów (id ≤ 255). Dzięki temu
 * pocisk AA trafia każdy samolot (warunek „nie trafiaj właściciela" nigdy nie zachodzi) i NIE
 * niszczy innych stanowisk (osobny strażnik w resolveHits). Zdarzenia AA mają własny kanał (nie MUZZLE).
 */
export const EMPLACEMENT_BULLET_OWNER = 0xffff;
