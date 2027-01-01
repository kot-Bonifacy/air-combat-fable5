import { MS_TO_KMH } from '../constants';
import { AiConfigError } from '../errors';
import difficultyRaw from './difficulty.json';

// Strojenie botów i poziomy trudności (faza-06.md): liczby żyją w JSON
// (niezmiennik nr 3). `tuning` to wspólna geometria/zachowanie FSM, `levels` to
// degradacja per poziom (czas reakcji, szum celowania, limit G, throttle,
// dyscyplina ognia). Jednostki w JSON "ludzkie" (°, km/h) — tu konwersja do SI.

const DEG_TO_RAD = Math.PI / 180;
const KMH_TO_MS = 1 / MS_TO_KMH;

/** Wspólne progi FSM/sterowania (SI), niezależne od poziomu trudności. */
export interface BotTuning {
  /** patrol → engage, gdy cel bliżej niż to [m]. */
  detectRangeM: number;
  /** engage → patrol, gdy cel dalej niż to [m] (histereza > detect). */
  disengageRangeM: number;
  /** Cel "na moim ogonie", gdy jego off-boresight < tego [rad]. */
  threatConeRad: number;
  /** ...i mój off-boresight > tego [rad] (cel za linią 3-9). */
  threatBehindRad: number;
  /** ...i dystans < tego [m]. */
  threatRangeM: number;
  /** Pozycja ofensywna (engage trzyma się mimo małej energii), gdy mój off-boresight < tego [rad]. */
  offensiveConeRad: number;
  /** ...i dystans < tego [m]. */
  offensiveRangeM: number;
  /** Poniżej tego dystansu engage zdejmuje gaz (unikanie taranowania) [m]. */
  minRangeM: number;
  /** Minimalny dystans otwarcia ognia [m] (zbyt blisko = ryzyko kolizji). */
  minFireRangeM: number;
  /** Próg "mała energia" → rozważ extend [m/s IAS]. */
  lowEnergyIasMs: number;
  /** Próg "energia odbudowana" → wyjście z extend [m/s IAS]. */
  recoveredEnergyIasMs: number;
  /** Gaz przelotowy w patrol/extend bazie. */
  cruiseThrottle: number;
  /** Kąt zrywu (break) od bieżącego kierunku nosa w evade [rad]. */
  evadeBreakRad: number;
  /** Amplituda zwodu (jink) w evade [rad]. */
  evadeJinkRad: number;
  /** Okres zwodu w evade [s]. */
  evadeJinkPeriodS: number;
  /** Kąt zniżania w extend [rad]. */
  extendDiveRad: number;
  /** Promień zaliczenia waypointu w patrol [m]. */
  waypointReachedM: number;
  /** Margines bezpieczeństwa nad terenem dla predykcji (start wyrównania) [m]. */
  groundSafetyMarginM: number;
  /** Twarda podłoga AGL — poniżej zawsze wznoszenie [m]. */
  groundHardFloorM: number;
  /** Horyzont predykcji zderzenia z terenem [s]. */
  groundLookAheadS: number;
  /** Kąt wznoszenia przy override unikania ziemi [rad]. */
  groundClimbRad: number;
  /** Maksymalny kąt zniżania dozwolony wysoko nad terenem [rad] (sufit AGL go zaostrza nisko). */
  maxDiveRad: number;
  /** Czas trwania zrywu obronnego po trafieniu [s] — wspólny dla poziomów, które reagują na ostrzał. */
  hitReactionDurationS: number;
}

/** Degradacja per poziom trudności (SI). Pola „asa" są knobami liczbowymi z konwencją 0 = zachowanie wyłączone / użyj
 *  wspólnego tuning, więc łatwy i normalny latają BITOWO tak jak dawniej. Od 2026-12-26 mają je dwa poziomy: `trudny` to
 *  dawny as bez zmian, a `as` dodatkowo atakuje z daleka (`detectRangeM`) po chwili zawahania (`noticeDelayS`), zbiera przewagę przed walką i stosuje boom and zoom. Komentarze
 *  o „asie" w kodzie botów dotyczą obu. */
export interface BotDifficulty {
  /** Stała czasowa opóźnienia reakcji / wodzenia celownika [s]. */
  reactionTimeS: number;
  /** Amplituda błądzącego szumu celowania [rad]. */
  aimErrorRad: number;
  /** Limit przeciążenia bota [G] (ogranicza energiczność skrętu przez interfejs instruktora). */
  maxG: number;
  /** Maksymalny gaz bota 0..1. */
  throttle: number;
  /** Maksymalny dystans otwarcia ognia [m]. */
  fireRangeM: number;
  /** Stożek otwarcia ognia [rad]: nos musi być w nim względem rozwiązania wyprzedzenia. */
  fireConeRad: number;
  /** Opóźnienie zrywu obronnego po otrzymaniu trafienia [s]; 0 = poziom nie reaguje na ostrzał
   *  (tylko „trudny" i „as" zrywają po trafieniu — niższe poziomy lecą prosto). */
  hitReactionDelayS: number;
  /** Bańka separacji od KAŻDEGO samolotu (też sojusznika) [m]; 0 = brak antykolizji.
   *  Bot przewiduje punkt największego zbliżenia (CPA) i odchyla kurs — leczy „sklejanie
   *  się skrzydłami" dwóch botów goniących ten sam cel. */
  separationRangeM: number;
  /** Dystans, poniżej którego przy geometrii czołowej bot robi boczny offset zamiast celować
   *  w przeciwnika [m]; 0 = gra w cykora jak dotąd (unikanie czołówek — tylko as). */
  headOnAvoidRangeM: number;
  /** Odchylenie w uniku czołówki [m]: o tyle obok wroga celuje nos; mniejsze = as po minięciu szybciej wraca nosem na
   *  wroga; 0 = domyślne 280 m. */
  headOnMissM: number;
  /** W czołówce bot strzela do ostatniej chwili, gdy jego przewaga (`headOnEdge`: siła ognia i wytrzymałość obu samolotów)
   *  jest co najmniej taka; 0 = zawsze schodzi od `headOnAvoidRangeM` i nie strzela. As ma próg tak niski, że robi tak w
   *  każdym samolocie (docs/bot-as-v3.md, T2). */
  headOnAttackEdge: number;
  /** W takiej czołówce strzela już z tej odległości [m], a odbija na tyle [s] przed zderzeniem. */
  headOnFireRangeM: number;
  headOnBreakS: number;
  /** Odchylenie przy takim odbiciu [m], zamiast `headOnMissM`: słabszy bot nie ustępuje i po płytkim odbiciu dochodziło do
   *  zderzeń; 0 = `headOnMissM`. */
  headOnBreakMissM: number;
  /** Od takiego kąta nosa wroga [rad] as traktuje spotkanie jak czołówkę: obraca się na wroga, zanim ten wyceluje; 0 = 26°. */
  headOnNoseRad: number;
  /** W czołówce as celuje w dół według terenu przed sobą i schodzi najniżej na tyle [m] nad niego, jak w `lowAttackFloorM`;
   *  0 = zwykłe unikanie ziemi, przez które wróg z dołu strzelał, a as nie mógł. */
  headOnFloorM: number;
  /** Zasięg, w którym bot widzi zagrożenie od KAŻDEGO wroga i z każdej strony, także z boku, góry i dołu [m]
   *  (docs/bot-as-v2.md, D1); 0 = zagrożenie tylko od bieżącego celu i tylko z tyłu. */
  awarenessRangeM: number;
  /** Zryw obronny: o tyle od poziomego kierunku lotu bot wystawia cel nosa, w stronę napastnika [rad];
   *  0 = dawny unik, który prawie nie skręca (O1). */
  breakTurnRad: number;
  /** Napastnik bliżej niż to [m] i prawie z asem na celowniku: zryw co chwilę zmienia płaszczyznę, a trafienie zmienia ją
   *  od razu zamiast ciągnięcia w górę (O3); 0 = stała płaszczyzna. */
  jinkRangeM: number;
  /** Rewers, gdy napastnik przestrzeli tor asa bliżej niż to [m]; 0 = strona zrywu trzymana do końca. */
  reverseRangeM: number;
  /** Przy małej prędkości bot odzyskuje ją w zakręcie na wroga, najwyżej o tyle od kursu [rad]; 0 = odlatuje od wroga
   *  i pokazuje mu ogon (O4). Ciężko uszkodzony ucieka zawsze, chyba że ma `fightsDamaged`. */
  regainTurnRad: number;
  /** Wyprzedzenie asa (A3): 1 = liczone dla najgroźniejszej broni, z oporem pocisku i zakrętem celu; 0 = dla kaemów,
   *  bez oporu i po prostej (`solveLead`). */
  fullGunSolution: number;
  /** O ile sekund ruchu punktu celowania bot prowadzi przed nim nos [s]; 0 = nos zostaje za skręcającym celem (T1). */
  noseLeadS: number;
  /** Pociski bota sprawdzane z bieżącą pozycją celu: 1. Zero = jak dotąd z cofniętą o 250 ms, bo bot nie potwierdza ticków
   *  i kompensacja opóźnień bierze go za gracza z najgorszym łączem. */
  presentTimeHits: number;
  /** Najstromsze nurkowanie za celem [rad]; 0 = wspólne `tuning.maxDiveRad` (T5). */
  attackDiveRad: number;
  /** Odległość, na której as kończy zbliżanie do ogona celu [m]; 0 = dochodzi na pełnym gazie aż do `minRangeM`. */
  chaseRangeM: number;
  /** 1 = nisko nad zboczem bot skręca tam, gdzie teren opada; 0 = tylko zadziera nos. */
  slopeEscape: number;
  /** 1 = bot bez nabojów nie atakuje, tylko broni się i leci do strefy (T3); 0 = nie wie, że nie ma czym strzelać. */
  knowsAmmo: number;
  /** Wybór celu (T4): odległość, kąt, uszkodzenia i zagrożenie, a wybrany cel trzymany tyle [s]; 0 = zawsze najbliższy. */
  targetHoldS: number;
  /** WEP bota: >0 = dopalacz ZAWSZE przy pełnym gazie (decyzja usera 2026-07-12 — as lata
   *  na WEP bez limitu; boty są immune na obrażenia z przegrzania, decyzja 2026-06-30);
   *  0 = bot nigdy nie włącza WEP. */
  useWep: number;
  /** Minimalny autorytet lotek (maxRoll(IAS)/szczyt krzywej), poniżej którego bot w walce
   *  MANEWROWEJ redukuje gaz (prędkość bojowa per samolot — Zero zwalnia z „betonu",
   *  Spit/Bf prawie nieodczuwalne); 0 = pełny gaz zawsze. */
  rollAuthorityMinFrac: number;
  /** Próg prędkości zbliżania [m/s], powyżej którego bot w strefie strzału zdejmuje gaz
   *  (i WEP), by NIE wyprzedzić wolniejszego celu, za którym siedzi — zamiast przelecieć
   *  na dopalaczu, dopasowuje prędkość i zostaje na ogonie. Działa TYLKO gdy bot jest z celem
   *  „sam" (żaden inny żywy wróg w promieniu 1 km) — w kłębowisku nadmiar prędkości to
   *  przewaga (dynamiczna sytuacja), więc guard się wyłącza. 0 = bez kontroli przestrzelenia
   *  (niższe poziomy: pełny gaz aż do minRangeM). Poza strefą strzału pełny gaz (energia). */
  overshootGuardClosureMs: number;
  /** Powyżej tego dystansu do celu [m] bot strzela KRÓTKIMI SERIAMI (przerywany ogień —
   *  nie wystrzeliwuje całej amunicji na dalekim, mniej celnym dystansie); 0 = ogień ciągły
   *  jak niższe poziomy. Bliżej progu (pewny strzał) ogień jest ciągły. */
  burstFireRangeM: number;
  /** Kompensacja opadu grawitacyjnego w celowaniu 0..1 (bot podnosi namiar o
   *  frac·½·g·t² na czasie lotu pocisku). 0 = bez kompensacji (jak dotąd — pocisk pada pod
   *  cel na dalekim dystansie, bo convergenceRise przystrzeliwuje tylko do ~200 m); 1 = pełna
   *  (as celuje z uwzględnieniem grawitacji, jak działka AA). Tylko as — decyzja usera 2026-07-19. */
  leadGravityFrac: number;
  /** Udział nowego sterowania na bliski cel 0..1 (fizyka v3 L3): 1 = nos staje na celu bez kołysania, jak u gracza;
   *  0 = dawny instruktor, który przestrzeliwuje małe cele w bok. Słabsze poziomy mają 0, żeby poprawka
   *  instruktora nie zrobiła z nich strzelców. */
  steadyAimFrac: number;
  /** Dystans [m], na jaki SKRZYDŁOWY (koordynacja asów, 2026-07-19) trzyma się od wspólnego
   *  wroga, ORAZ włącznik całej koordynacji lider/skrzydłowy. Gdy dwa sojusznicze asy mają tego
   *  samego wroga za cel, jeden atakuje (lider), reszta trzyma ten dystans i ubezpiecza. 0 = brak
   *  koordynacji: każdy atakuje. As ma 0 od T4, bo skrzydłowy, który nie strzela, tylko osłabiał grupę. */
  wingmanRangeM: number;
  /** Override tuning.detectRangeM [m]; 0 = wspólny. Trudny: 1000 m — wróg dalej → patrol, czyli lot do strefy
   *  (priorytet zajmowania terenu). As: 2000 m, czyli wszystko, co widzi (SPOT_RANGE_M). */
  detectRangeM: number;
  /** Override tuning.disengageRangeM [m]; 0 = wspólny (histereza > detect). */
  disengageRangeM: number;
  /** Zawahanie: przez tyle [s] od pojawienia się wroga w zasięgu wzroku bot na niego nie reaguje; 0 = bez zawahania.
   *  Nie dotyczy wrogów bliżej niż `awarenessRangeM`. */
  noticeDelayS: number;
  /** Mała i odbudowana energia jako część prędkości zakrętu danego samolotu (`turnSpeedMs`), zamiast wspólnych progów
   *  `tuning` w km/h; 0 = wspólne. */
  lowEnergyFrac: number;
  recoveredEnergyFrac: number;
  /** W drodze do strefy bot leci na pełnym gazie i wznosi się tylko tak stromo, żeby trzymać tę część prędkości zakrętu;
   *  0 = gaz przelotowy i prosto do celu, więc do walki dolatuje bez prędkości. */
  patrolSpeedFrac: number;
  /** Ile razy dalej wystawiony jest cel nosa, gdy zakręt nie nadąża za skręcającym wrogiem: samolot ciągnie wtedy na
   *  granicy skrzydła zamiast proporcjonalnie do błędu; 0 = bez wzmocnienia. */
  pullGain: number;
  /** Stożek ognia rośnie z bliska o kąt, pod jakim widać cel o takim promieniu [m]; 0 = stały stożek. */
  fireTargetRadiusM: number;
  /** Styl walki: szybszy, ale gorszy w zakręcie samolot po minięciu odchodzi od wroga na tyle [m], a zwrotniejszy nie
   *  przerywa koła; 0 = wszystkie samoloty walczą tak samo (T6). */
  breakawayRangeM: number;
  /** O tyle większą prędkość trzyma w ostrym zakręcie samolot gorszy w zakręcie, na jednostkę różnicy `turnFighting`. */
  styleSpeedGain: number;
  /** Osłona w drużynie: as, który sam nie ma pozycji do strzału, atakuje wroga siedzącego na ogonie sojusznika, jeśli ma do
   *  tego wroga najwyżej tyle [m]; 0 = skrzydłowy osłania tylko lidera, a pozostali nikogo. */
  coverRangeM: number;
  /** W drodze do strefy bot leci o tyle wyżej niż pozostałe [m], żeby zacząć walkę z przewagą wysokości. */
  patrolAboveM: number;
  /** W strefie as zakręca najwyżej z takim odchyleniem nosa [rad], żeby nie wytracać prędkości nad jej środkiem (T7). 0 = bez limitu. */
  patrolTurnRad: number;
  /** Najdłuższe podejście [s]: zanim bot wleci w `awarenessRangeM`, przewiduje tor wroga i ustawia się za jego ogonem
   *  (`approach.ts`); 0 = od razu leci prosto na wroga. */
  approachMaxS: number;
  /** Boom and zoom: bot szybszy od wroga o tyle [m/s] po minięciu odchodzi w górę na `zoomRangeM` i podchodzi od nowa,
   *  niezależnie od stylu samolotu; 0 = odchodzą tylko samoloty gorsze w zakręcie (`breakawayRangeM`). */
  zoomSpeedEdgeMs: number;
  zoomRangeM: number;
  /** Najmniejsza wysokość nad terenem [m], do jakiej bot schodzi za nisko lecącym celem i strzela do niego;
   *  0 = zwykłe unikanie ziemi także w pościgu. */
  lowAttackFloorM: number;
  /** 1 = ciężko uszkodzony bot walczy dalej; 0 = przerywa walkę i ucieka, pokazując wrogowi ogon (docs/bot-as-v3.md, T4). */
  fightsDamaged: number;
  /** Bliżej niż tyle [m] od celu bot przelicza naprzód kilkanaście manewrów i wybiera najlepszy (`trials.ts`); 0 = latają same
   *  reguły (docs/bot-as-v3.md, T5). */
  trialRangeM: number;
  /** Co tyle [s] liczy je od nowa. */
  trialPeriodS: number;
}

export type DifficultyLevel = 'latwy' | 'normalny' | 'trudny' | 'as';

export const DIFFICULTY_LEVELS: readonly DifficultyLevel[] = ['latwy', 'normalny', 'trudny', 'as'];

/**
 * Wspólny tuning z nałożonymi per-poziomowymi override'ami (pola > 0). FSM czyta wyłącznie
 * BotTuning, więc poziomowe progi wykrycia/energii wchodzą tą ścieżką bez zmian w fsm.ts.
 * Bez override'ów zwraca oryginał (zero alokacji dla łatwego i normalnego).
 */
export function effectiveTuning(tuning: BotTuning, d: BotDifficulty): BotTuning {
  if (
    d.awarenessRangeM <= 0 &&
    d.detectRangeM <= 0 &&
    d.disengageRangeM <= 0 &&
    d.lowEnergyFrac <= 0 &&
    d.breakawayRangeM <= 0
  ) {
    return tuning;
  }
  return {
    ...tuning,
    // pełna ocena zagrożeń zastępuje dawny test „cel na moim ogonie”
    threatRangeM: d.awarenessRangeM > 0 ? 0 : tuning.threatRangeM,
    detectRangeM: d.detectRangeM > 0 ? d.detectRangeM : tuning.detectRangeM,
    disengageRangeM: d.disengageRangeM > 0 ? d.disengageRangeM : tuning.disengageRangeM,
  };
}

export interface BotConfig {
  tuning: BotTuning;
  levels: Record<DifficultyLevel, BotDifficulty>;
}

// Zakresy sanity — łapią literówki i pomyłki jednostek (np. dystans w km zamiast m).
const TUNING_RANGES: Record<string, readonly [min: number, max: number]> = {
  detectRangeM: [200, 10000],
  disengageRangeM: [300, 12000],
  threatConeDeg: [5, 90],
  threatBehindDeg: [45, 135],
  threatRangeM: [100, 3000],
  offensiveConeDeg: [3, 60],
  offensiveRangeM: [100, 2000],
  minRangeM: [10, 500],
  minFireRangeM: [10, 500],
  lowEnergyIasKmh: [50, 500],
  recoveredEnergyIasKmh: [80, 700],
  cruiseThrottle: [0.3, 1],
  evadeBreakDeg: [30, 110],
  evadeJinkDeg: [0, 60],
  evadeJinkPeriodS: [0.3, 6],
  extendDiveDeg: [0, 45],
  waypointReachedM: [50, 2000],
  groundSafetyMarginM: [50, 1500],
  groundHardFloorM: [20, 1000],
  groundLookAheadS: [0.5, 15],
  groundClimbDeg: [5, 60],
  maxDiveDeg: [15, 80],
  hitReactionDurationS: [0.3, 6],
};

const LEVEL_RANGES: Record<string, readonly [min: number, max: number]> = {
  reactionTimeS: [0.02, 2],
  aimErrorDeg: [0, 15],
  maxG: [1.5, 10],
  throttle: [0.3, 1],
  fireRangeM: [100, 1000],
  fireConeDeg: [0.5, 20],
  hitReactionDelayS: [0, 3],
  // knoby „asa" — wszystkie z konwencją 0 = wyłączone / użyj tuning
  separationRangeM: [0, 500],
  headOnAvoidRangeM: [0, 2000],
  headOnMissM: [0, 500],
  headOnAttackEdge: [0, 20],
  headOnFireRangeM: [0, 1500],
  headOnBreakS: [0, 5],
  headOnBreakMissM: [0, 1000],
  headOnNoseDeg: [0, 120],
  headOnFloorM: [0, 400],
  awarenessRangeM: [0, 3000],
  breakTurnDeg: [0, 110],
  jinkRangeM: [0, 1500],
  reverseRangeM: [0, 1500],
  regainTurnDeg: [0, 90],
  fullGunSolution: [0, 1],
  noseLeadS: [0, 3],
  presentTimeHits: [0, 1],
  attackDiveDeg: [0, 85],
  chaseRangeM: [0, 500],
  slopeEscape: [0, 1],
  knowsAmmo: [0, 1],
  targetHoldS: [0, 20],
  useWep: [0, 1],
  rollAuthorityMinFrac: [0, 1],
  overshootGuardClosureMs: [0, 200],
  burstFireRangeM: [0, 1000],
  leadGravityFrac: [0, 1],
  steadyAimFrac: [0, 1],
  wingmanRangeM: [0, 3000],
  detectRangeM: [0, 10000],
  disengageRangeM: [0, 12000],
  noticeDelayS: [0, 10],
  lowEnergyFrac: [0, 2],
  recoveredEnergyFrac: [0, 3],
  patrolSpeedFrac: [0, 3],
  pullGain: [0, 10],
  fireTargetRadiusM: [0, 30],
  breakawayRangeM: [0, 5000],
  styleSpeedGain: [0, 1],
  coverRangeM: [0, 3000],
  patrolAboveM: [0, 2000],
  patrolTurnDeg: [0, 180],
  approachMaxS: [0, 120],
  zoomSpeedEdgeMs: [0, 100],
  zoomRangeM: [0, 3000],
  lowAttackFloorM: [0, 400],
  fightsDamaged: [0, 1],
  trialRangeM: [0, 3000],
  trialPeriodS: [0, 5],
};

function num(obj: Record<string, unknown>, key: string, prefix: string, problems: string[]): number {
  const v = obj[key];
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    problems.push(`${prefix}${key}: oczekiwano skończonej liczby, jest ${JSON.stringify(v)}`);
    return NaN;
  }
  const range = (prefix.startsWith('levels.') ? LEVEL_RANGES : TUNING_RANGES)[key];
  if (range && (v < range[0] || v > range[1])) {
    problems.push(`${prefix}${key}: ${String(v)} poza zakresem sanity [${String(range[0])}, ${String(range[1])}]`);
  }
  return v;
}

/**
 * Wariant `num` dla pola OPCJONALNEGO: gdy klucza nie ma (undefined), zwraca `fallback`
 * bez zgłaszania problemu (zgodność wstecz — stare configi/testy bez nowego pola). Gdy pole
 * jest obecne, waliduje jak `num` (typ + zakres sanity).
 */
function optNum(
  obj: Record<string, unknown>,
  key: string,
  prefix: string,
  problems: string[],
  fallback: number,
): number {
  if (obj[key] === undefined) return fallback;
  return num(obj, key, prefix, problems);
}

function asObject(value: unknown, label: string, problems: string[]): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    problems.push(`${label}: oczekiwano obiektu`);
    return {};
  }
  return value as Record<string, unknown>;
}

function checkUnknown(
  obj: Record<string, unknown>,
  known: readonly string[],
  prefix: string,
  problems: string[],
): void {
  const set = new Set(known);
  for (const key of Object.keys(obj)) {
    if (!set.has(key)) problems.push(`${prefix}${key}: nieznane pole (literówka?)`);
  }
}

/**
 * Walidacja + konwersja JSON → runtime (SI). Wszystkie problemy zbierane do
 * jednego wyjątku (fail fast przy imporcie modułu, jak loader samolotu).
 */
export function loadBotConfig(raw: unknown, source = 'difficulty.json'): BotConfig {
  const problems: string[] = [];
  const root = asObject(raw, source, problems);
  const t = asObject(root['tuning'], 'tuning', problems);
  checkUnknown(t, Object.keys(TUNING_RANGES), 'tuning.', problems);

  const tuning: BotTuning = {
    detectRangeM: num(t, 'detectRangeM', 'tuning.', problems),
    disengageRangeM: num(t, 'disengageRangeM', 'tuning.', problems),
    threatConeRad: num(t, 'threatConeDeg', 'tuning.', problems) * DEG_TO_RAD,
    threatBehindRad: num(t, 'threatBehindDeg', 'tuning.', problems) * DEG_TO_RAD,
    threatRangeM: num(t, 'threatRangeM', 'tuning.', problems),
    offensiveConeRad: num(t, 'offensiveConeDeg', 'tuning.', problems) * DEG_TO_RAD,
    offensiveRangeM: num(t, 'offensiveRangeM', 'tuning.', problems),
    minRangeM: num(t, 'minRangeM', 'tuning.', problems),
    minFireRangeM: num(t, 'minFireRangeM', 'tuning.', problems),
    lowEnergyIasMs: num(t, 'lowEnergyIasKmh', 'tuning.', problems) * KMH_TO_MS,
    recoveredEnergyIasMs: num(t, 'recoveredEnergyIasKmh', 'tuning.', problems) * KMH_TO_MS,
    cruiseThrottle: num(t, 'cruiseThrottle', 'tuning.', problems),
    evadeBreakRad: num(t, 'evadeBreakDeg', 'tuning.', problems) * DEG_TO_RAD,
    evadeJinkRad: num(t, 'evadeJinkDeg', 'tuning.', problems) * DEG_TO_RAD,
    evadeJinkPeriodS: num(t, 'evadeJinkPeriodS', 'tuning.', problems),
    extendDiveRad: num(t, 'extendDiveDeg', 'tuning.', problems) * DEG_TO_RAD,
    waypointReachedM: num(t, 'waypointReachedM', 'tuning.', problems),
    groundSafetyMarginM: num(t, 'groundSafetyMarginM', 'tuning.', problems),
    groundHardFloorM: num(t, 'groundHardFloorM', 'tuning.', problems),
    groundLookAheadS: num(t, 'groundLookAheadS', 'tuning.', problems),
    groundClimbRad: num(t, 'groundClimbDeg', 'tuning.', problems) * DEG_TO_RAD,
    maxDiveRad: num(t, 'maxDiveDeg', 'tuning.', problems) * DEG_TO_RAD,
    hitReactionDurationS: optNum(t, 'hitReactionDurationS', 'tuning.', problems, 2.2),
  };

  const levelsRaw = asObject(root['levels'], 'levels', problems);
  checkUnknown(levelsRaw, DIFFICULTY_LEVELS, 'levels.', problems);
  const levels = {} as Record<DifficultyLevel, BotDifficulty>;
  for (const lvl of DIFFICULTY_LEVELS) {
    const l = asObject(levelsRaw[lvl], `levels.${lvl}`, problems);
    const prefix = `levels.${lvl}.`;
    checkUnknown(l, Object.keys(LEVEL_RANGES), prefix, problems);
    levels[lvl] = {
      reactionTimeS: num(l, 'reactionTimeS', prefix, problems),
      aimErrorRad: num(l, 'aimErrorDeg', prefix, problems) * DEG_TO_RAD,
      maxG: num(l, 'maxG', prefix, problems),
      throttle: num(l, 'throttle', prefix, problems),
      fireRangeM: num(l, 'fireRangeM', prefix, problems),
      fireConeRad: num(l, 'fireConeDeg', prefix, problems) * DEG_TO_RAD,
      hitReactionDelayS: optNum(l, 'hitReactionDelayS', prefix, problems, 0),
      separationRangeM: optNum(l, 'separationRangeM', prefix, problems, 0),
      headOnAvoidRangeM: optNum(l, 'headOnAvoidRangeM', prefix, problems, 0),
      headOnMissM: optNum(l, 'headOnMissM', prefix, problems, 0),
      headOnAttackEdge: optNum(l, 'headOnAttackEdge', prefix, problems, 0),
      headOnFireRangeM: optNum(l, 'headOnFireRangeM', prefix, problems, 0),
      headOnBreakS: optNum(l, 'headOnBreakS', prefix, problems, 0),
      headOnBreakMissM: optNum(l, 'headOnBreakMissM', prefix, problems, 0),
      headOnNoseRad: optNum(l, 'headOnNoseDeg', prefix, problems, 0) * DEG_TO_RAD,
      headOnFloorM: optNum(l, 'headOnFloorM', prefix, problems, 0),
      awarenessRangeM: optNum(l, 'awarenessRangeM', prefix, problems, 0),
      breakTurnRad: optNum(l, 'breakTurnDeg', prefix, problems, 0) * DEG_TO_RAD,
      jinkRangeM: optNum(l, 'jinkRangeM', prefix, problems, 0),
      reverseRangeM: optNum(l, 'reverseRangeM', prefix, problems, 0),
      regainTurnRad: optNum(l, 'regainTurnDeg', prefix, problems, 0) * DEG_TO_RAD,
      fullGunSolution: optNum(l, 'fullGunSolution', prefix, problems, 0),
      noseLeadS: optNum(l, 'noseLeadS', prefix, problems, 0),
      presentTimeHits: optNum(l, 'presentTimeHits', prefix, problems, 0),
      attackDiveRad: optNum(l, 'attackDiveDeg', prefix, problems, 0) * DEG_TO_RAD,
      chaseRangeM: optNum(l, 'chaseRangeM', prefix, problems, 0),
      slopeEscape: optNum(l, 'slopeEscape', prefix, problems, 0),
      knowsAmmo: optNum(l, 'knowsAmmo', prefix, problems, 0),
      targetHoldS: optNum(l, 'targetHoldS', prefix, problems, 0),
      useWep: optNum(l, 'useWep', prefix, problems, 0),
      rollAuthorityMinFrac: optNum(l, 'rollAuthorityMinFrac', prefix, problems, 0),
      overshootGuardClosureMs: optNum(l, 'overshootGuardClosureMs', prefix, problems, 0),
      burstFireRangeM: optNum(l, 'burstFireRangeM', prefix, problems, 0),
      leadGravityFrac: optNum(l, 'leadGravityFrac', prefix, problems, 0),
      steadyAimFrac: optNum(l, 'steadyAimFrac', prefix, problems, 0),
      wingmanRangeM: optNum(l, 'wingmanRangeM', prefix, problems, 0),
      detectRangeM: optNum(l, 'detectRangeM', prefix, problems, 0),
      disengageRangeM: optNum(l, 'disengageRangeM', prefix, problems, 0),
      noticeDelayS: optNum(l, 'noticeDelayS', prefix, problems, 0),
      lowEnergyFrac: optNum(l, 'lowEnergyFrac', prefix, problems, 0),
      recoveredEnergyFrac: optNum(l, 'recoveredEnergyFrac', prefix, problems, 0),
      patrolSpeedFrac: optNum(l, 'patrolSpeedFrac', prefix, problems, 0),
      pullGain: optNum(l, 'pullGain', prefix, problems, 0),
      fireTargetRadiusM: optNum(l, 'fireTargetRadiusM', prefix, problems, 0),
      breakawayRangeM: optNum(l, 'breakawayRangeM', prefix, problems, 0),
      styleSpeedGain: optNum(l, 'styleSpeedGain', prefix, problems, 0),
      coverRangeM: optNum(l, 'coverRangeM', prefix, problems, 0),
      patrolAboveM: optNum(l, 'patrolAboveM', prefix, problems, 0),
      patrolTurnRad: optNum(l, 'patrolTurnDeg', prefix, problems, 0) * DEG_TO_RAD,
      approachMaxS: optNum(l, 'approachMaxS', prefix, problems, 0),
      zoomSpeedEdgeMs: optNum(l, 'zoomSpeedEdgeMs', prefix, problems, 0),
      zoomRangeM: optNum(l, 'zoomRangeM', prefix, problems, 0),
      lowAttackFloorM: optNum(l, 'lowAttackFloorM', prefix, problems, 0),
      fightsDamaged: optNum(l, 'fightsDamaged', prefix, problems, 0),
      trialRangeM: optNum(l, 'trialRangeM', prefix, problems, 0),
      trialPeriodS: optNum(l, 'trialPeriodS', prefix, problems, 0),
    };
  }

  checkUnknown(root, ['tuning', 'levels'], '', problems);

  if (problems.length > 0) {
    throw new AiConfigError(`${source}: niepoprawna konfiguracja:\n- ${problems.join('\n- ')}`);
  }
  return { tuning, levels };
}

/** Ustawienia w jednostkach z pliku: sondy budują z nich warianty poziomów. */
export const BOT_CONFIG_RAW = difficultyRaw;

/** Konfiguracja botów — walidowana przy imporcie modułu (fail fast). */
export const BOT_CONFIG: BotConfig = loadBotConfig(difficultyRaw, 'difficulty.json');
