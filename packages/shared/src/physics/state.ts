import { Quaternion, Vector3 } from 'three';

/**
 * Kinematyczne prędkości kątowe w body frame [rad/s].
 * Konwencja znaków (z perspektywy pilota): pitch > 0 = nos w górę,
 * roll > 0 = przechylenie w prawo, yaw > 0 = nos w prawo.
 */
export interface AngularRates {
  pitch: number;
  roll: number;
  yaw: number;
}

/**
 * Cykl życia samolotu:
 * - alive      — leci, fizyka i walka pełne;
 * - dying       — zestrzelony w POWIETRZU: spadający wrak (silnik martwy, ster
 *                 ograniczony); fizyka biegnie, ale maszyna nie jest już CELEM
 *                 (nie celują w nią, nie zderza się). Broń wciąż działa — gracz
 *                 może strzelać z wraku do uderzenia w ziemię (parytet z SP);
 * - dead        — rozbity o ziemię (też po uderzeniu wraku): fizyka stoi;
 * - respawning  — czeka, aż autorytet ustawi spawn i 'alive' (faza 4).
 */
export type LifePhase = 'alive' | 'dying' | 'dead' | 'respawning';

/** Stan symulowanego obiektu (w fazie 1: sześcian testowy; od fazy 2: samolot). */
export interface PlaneState {
  /** Pozycja w układzie świata [m]. */
  position: Vector3;
  /** Prędkość w układzie świata [m/s]. */
  velocity: Vector3;
  /** Orientacja body→world. */
  orientation: Quaternion;
  angularRates: AngularRates;
  /** Przepustnica 0..1. */
  throttle: number;
  /**
   * Zapas paliwa jako ułamek pełnego baku 0..1. Spala się proporcjonalnie do gazu w
   * `pilotStep` (pełny bak przy 100% gazu starcza na plane.fuelEnduranceFullThrottleS);
   * po wyczerpaniu (=0) silnik gaśnie — `thrustForce` daje T=0. Ukryty stan fizyki:
   * NIE jest w snapshocie (jak maszyna stallu/G-LOC) — serwer liczy autorytatywnie,
   * klient predykuje lokalnie, reconcile resetuje do 1 tylko przy świeżym spawnie.
   */
  fuelFrac: number;
  /**
   * Zapas paliwa w komorze gaźnika 0..1 (physics/engine-feed.ts, fizyka v3 L6): opróżnia się przy ujemnym G i silnik
   * przerywa; z wtryskiem zawsze 1. Poza snapshotem, więc klient cofa go razem z resztą ukrytego stanu (HiddenPilotState).
   */
  fuelFeedFrac: number;
  /**
   * Temperatura silnika jako ułamek względem „czerwonej linii" (ENGINE_HEAT_REDLINE = 1): 0 = zimny,
   * 1 = próg przegrzania, >1 = przegrzany (silnik bierze obrażenia). Rośnie z gazem (∝ gaz²), spada z
   * opływem chłodnicy (∝ IAS) — patrz physics/engine-heat.ts. Ukryty stan fizyki jak `stalled`/G-LOC:
   * NIE jest w snapshocie (klient predykuje lokalnie pod wskaźnik HUD; realna konsekwencja — utrata mocy
   * — idzie autorytatywnie przez poziomy uszkodzeń strefy 'silnik'). Klient cofa ją do potwierdzonego inputu
   * razem z resztą ukrytego stanu (HiddenPilotState); (re)spawn startuje od temperatury ustalonej.
   */
  engineHeatFrac: number;
  /**
   * Czy WEP (boost) jest AKTYWNY w tym ticku (fizyka v2 R2, §6.3). Echo inputu (bit WEP z ramki INPUT)
   * przefiltrowane przez próg gazu i `wepBoostFrac>0` — ustawiane w `stepPilotedPlane`. Wpływa na moc
   * (thrustForce: ·(1+wepBoostFrac)) i na grzanie (engine-heat: ·wepHeatMul). NIE jest w snapshocie —
   * jak wychylenia sterów: to per-tick input, replay deterministyczny (bez akumulatora → reconcile-safe).
   * Boty go nie ustawiają (zawsze false — nie używają WEP). Reset do false przy (re)spawnie i we wraku.
   */
  wepActive: boolean;
  /**
   * Wybrana pozycja klap (fizyka v2 R3, §6.4): indeks w `plane.flaps.positions[]` (0 = schowane).
   * Echo inputu (2 bity klap z ramki INPUT) — ustawiane w `stepPilotedPlane`, jak `wepActive`. Wpływa
   * na aerodynamikę (clMax/cd0 przez efektywną konfigurację) w `pilotStep`. NIE jest w snapshocie: to
   * per-tick input, replay deterministyczny (bez akumulatora → reconcile-safe). URWANIE klap (przekroczenie
   * ripIasKmh) nie żyje tutaj — wywodzi się z poziomu uszkodzenia skrzydła (snapshot v8), więc pole trzyma
   * ŻĄDANY indeks, a efektywny (po urwaniu 0) liczy `effectiveFlapIndex`. Boty go nie ustawiają (0). Reset
   * do 0 przy (re)spawnie i we wraku.
   */
  flapIndex: number;
  /**
   * Bezwładność sterów (fizyka v3 L4): faktyczne ciągnięcie ponad lot po prostej [G] i tempo beczki od lotek
   * [rad/s]. Dochodzą do żądania ze stałymi `pitchResponseTauS` i `rollResponseTauS`. Poza snapshotem, więc klient
   * cofa je razem z resztą ukrytego stanu (HiddenPilotState).
   */
  pullResponseG: number;
  rollResponseRadS: number;
  /** Podwozie wysunięte albo wysuwane (physics/gear.ts); żądanie pilota po sprawdzeniu prędkości. Jest w snapshocie (v12). */
  gearDown: boolean;
  /** Ruch podwozia: 0 = schowane, 1 = wysunięte i zablokowane. Poza snapshotem, więc należy do HiddenPilotState. */
  gearFrac: number;
  /** Samolot stoi albo toczy się na kołach: liczy go `groundStep` zamiast `pilotStep`. Jest w snapshocie (v12). */
  onGround: boolean;
  /** Prędkość wskazywana [m/s] (pochodna, liczona od fazy 2). */
  iasMs: number;
  /** Bieżące przeciążenie [G] (pochodne, liczone od fazy 2). */
  loadFactor: number;
  stalled: boolean;
  life: LifePhase;
  /** Czas w stanie 'dead' [s] — odlicza do respawnu. */
  lifeTimerS: number;
}

export function createPlaneState(): PlaneState {
  return {
    position: new Vector3(),
    velocity: new Vector3(),
    orientation: new Quaternion(),
    angularRates: { pitch: 0, roll: 0, yaw: 0 },
    throttle: 0,
    fuelFrac: 1,
    fuelFeedFrac: 1,
    engineHeatFrac: 0,
    wepActive: false,
    flapIndex: 0,
    pullResponseG: 0,
    rollResponseRadS: 0,
    gearDown: false,
    gearFrac: 0,
    onGround: false,
    iasMs: 0,
    loadFactor: 1,
    stalled: false,
    life: 'alive',
    lifeTimerS: 0,
  };
}

/** Głęboka kopia stanu (m.in. snapshot „prev" do interpolacji renderu). */
export function copyPlaneState(src: PlaneState, dst: PlaneState): PlaneState {
  dst.position.copy(src.position);
  dst.velocity.copy(src.velocity);
  dst.orientation.copy(src.orientation);
  dst.angularRates.pitch = src.angularRates.pitch;
  dst.angularRates.roll = src.angularRates.roll;
  dst.angularRates.yaw = src.angularRates.yaw;
  dst.throttle = src.throttle;
  dst.fuelFrac = src.fuelFrac;
  dst.fuelFeedFrac = src.fuelFeedFrac;
  dst.engineHeatFrac = src.engineHeatFrac;
  dst.wepActive = src.wepActive;
  dst.flapIndex = src.flapIndex;
  dst.pullResponseG = src.pullResponseG;
  dst.rollResponseRadS = src.rollResponseRadS;
  dst.gearDown = src.gearDown;
  dst.gearFrac = src.gearFrac;
  dst.onGround = src.onGround;
  dst.iasMs = src.iasMs;
  dst.loadFactor = src.loadFactor;
  dst.stalled = src.stalled;
  dst.life = src.life;
  dst.lifeTimerS = src.lifeTimerS;
  return dst;
}
