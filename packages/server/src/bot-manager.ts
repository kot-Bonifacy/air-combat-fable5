import { Vector3 } from 'three';
import {
  BOT_CONFIG,
  Bot,
  TargetPicker,
  MAX_PLAYERS_PER_ROOM,
  SPOT_RANGE_M,
  lookaheadSurfaceM,
  selectNearestTarget,
  surfaceHeightM,
  type BotWingOrders,
  type DifficultyLevel,
  type GameMap,
  type GroupAmmo,
  type PilotDemands,
  type PlaneConfig,
  type PlaneState,
  type Terrain,
} from '@air-combat/shared';

// Boty na serwerze (faza 12). Bot jest pełnoprawną encją pokoju (ServerPlayer bez
// połączenia) — przechodzi DOKŁADNIE tymi samymi ścieżkami co gracz: fizyka, ogień,
// hit detection, HP, kredyt, snapshot (kryterium fazy: protokołowo nieodróżnialny).
// Ten moduł trzyma TYLKO kontrolery AI (decyzja FSM z fazy 6) i decymację myślenia.
// GameRoom decyduje KIEDY bot myśli (zna licznik ticków); BotManager wykonuje decyzję
// i pamięta sterowanie między decyzjami (10 Hz myślenie, 60 Hz sterowanie).

/** Tyle co samolotów: gospodarz może tylko oglądać. Gdy sam leci, ogranicza go wolne miejsce w pokoju. */
export const MAX_BOTS_PER_ROOM = MAX_PLAYERS_PER_ROOM;

/**
 * Decymacja myślenia: AI decyduje co tyle ticków fizyki (60 Hz / 6 = 10 Hz), a steruje
 * co tick (powtarzając ostatnie żądania). Pułapka fazy: 7 botów × pełen potok decyzji
 * (FSM + raycast unikania ziemi) co tick zjada budżet — myślenie rzadziej, ruch płynny,
 * bo żądania instruktora to STAWKI (rolka/pitch), które fizyka wygładza każdą klatką.
 */
export const BOT_THINK_INTERVAL = 6;

/**
 * Dystanse lookahead unikania ziemi [m] — bot omija grań z przodu, nie tylko ziemię pod
 * sobą (jak offline w fazie 6). Liczone tylko w ticku myślenia (10 Hz), więc 7× raycast
 * nie obciąża każdej klatki (pułapka faza-12.md).
 */
const GROUND_LOOKAHEAD_M = [300, 600, 1000, 1500];

// Neutralna pula nicków botów (2026-06-26: koniec historycznego dobierania narodowości do samolotu —
// drużyna i samolot są rozdzielone, więc skład nie ma „strony narodowej"). Krótkie callsigny lotnicze,
// żeby zmieścić prefiks [BOT]. Przydzielane po kolei; po wyczerpaniu puli zawijają z numerem.
const BOT_NAMES: readonly string[] = [
  'Falcon',
  'Viper',
  'Echo',
  'Comet',
  'Ghost',
  'Hawk',
  'Raptor',
  'Cobra',
  'Saber',
  'Talon',
  'Bandit',
  'Maverick',
];

const BOT_NAMES_SET = new Set(BOT_NAMES);

/** Sterowanie bota wyznaczone w ticku myślenia, powtarzane do kolejnej decyzji. */
export interface BotControl {
  throttle: number;
  fire: boolean;
  /** Zamiar WEP (poziom „as"): pokój bramkuje jak input gracza (pełny gaz + wepBoostFrac>0). */
  wep: boolean;
}

/** Co bot wie o stanie walki poza pozycjami; używa tego tylko as (A3). */
export interface BotCombatInfo {
  /** Zapas amunicji grup broni bota. */
  ammo: readonly GroupAmmo[];
  /** Pozostała część wytrzymałości bota (0..1). */
  healthFrac: number;
  /** Część wytrzymałości kolejnych kandydatów na cel (0..1). */
  enemyHealthFracs: readonly number[];
  /** Samoloty kolejnych kandydatów na cel (styl walki, A4). */
  enemyPlanes: readonly PlaneConfig[];
  /** Którzy kandydaci na cel to ludzie (T5). */
  enemyHumans: readonly boolean[];
  /** Żywi sojusznicy bota; w FFA pusta lista. */
  allies: readonly PlaneState[];
}

interface BotRuntime {
  readonly bot: Bot;
  /** Wybór celu z pamięcią (as); null = zawsze najbliższy wróg. */
  readonly picker: TargetPicker | null;
  readonly control: BotControl;
}

function createRuntime(difficulty: DifficultyLevel, seed: number, patrol: readonly Vector3[]): BotRuntime {
  const level = BOT_CONFIG.levels[difficulty];
  return {
    bot: new Bot(BOT_CONFIG.tuning, level, seed, patrol),
    picker: level.targetHoldS > 0 ? new TargetPicker(level) : null,
    control: { throttle: BOT_CONFIG.tuning.cruiseThrottle, fire: false, wep: false },
  };
}

const NO_CONTROL: BotControl = { throttle: BOT_CONFIG.tuning.cruiseThrottle, fire: false, wep: false };

export class BotManager {
  private readonly runtimes = new Map<number, BotRuntime>();
  /** Kursor nadawania nicków (jedna neutralna pula) — numeracja nadwyżek po wyczerpaniu puli. */
  private nameCursor = 0;
  /**
   * Waypoint patrolu = środek strefy. Bot bez pilnego celu (FSM patrol) ciąży ku niemu → boty
   * kontestują strefę zamiast rozłazić się po mapie. Wspólny dla botów pokoju (Bot tylko go czyta).
   */
  private readonly patrol: readonly Vector3[];

  constructor({ zone, botPatrolAltM }: GameMap) {
    this.patrol = [new Vector3(zone.xM, botPatrolAltM, zone.zM)];
  }

  get count(): number {
    return this.runtimes.size;
  }

  has(id: number): boolean {
    return this.runtimes.has(id);
  }

  /** Kolejny neutralny nick z puli z prefiksem [BOT]; nadwyżkę numeruje (np. „[BOT] Falcon 2").
   *  Niezależny od samolotu (2026-06-26: koniec dobierania narodowości do płatowca). */
  nextName(): string {
    const i = this.nameCursor++;
    const base = BOT_NAMES[i % BOT_NAMES.length];
    const round = Math.floor(i / BOT_NAMES.length);
    return round === 0 ? `[BOT] ${base}` : `[BOT] ${base} ${String(round + 1)}`;
  }

  /** Czy nick należy już do puli botów (z ewentualnym numerem nadwyżki) — pozwala utrzymać stabilny
   *  nick między respawnami i zmianami trybu, nadając nowy tylko botowi bez nicku z puli. */
  hasBotName(nick: string): boolean {
    const base = nick.replace(/^\[BOT\]\s+/, '').replace(/\s+\d+$/, '');
    return BOT_NAMES_SET.has(base);
  }

  /** Bota trafiono (resolveHits) — przekazuje sygnał do kontrolera AI (zryw na „trudnym"). */
  notifyHit(id: number): void {
    this.runtimes.get(id)?.bot.notifyHit();
  }

  /** Tworzy kontroler AI dla istniejącej już encji pokoju. */
  add(id: number, difficulty: DifficultyLevel, seed: number): void {
    this.runtimes.set(id, createRuntime(difficulty, seed, this.patrol));
  }

  remove(id: number): void {
    this.runtimes.delete(id);
  }

  /** Zmienia poziom trudności istniejącego bota (lobby slotowe RTS 2026-06-26): poziom jest „zapieczony"
   *  w kontrolerze AI (BOT_CONFIG.levels[difficulty]), więc odtwarzamy runtime z tym samym seedem (caller
   *  podaje deterministyczny seed jak przy add). No-op, gdy bota nie ma. Wołane tylko w poczekalni. */
  setDifficulty(id: number, difficulty: DifficultyLevel, seed: number): void {
    if (!this.runtimes.has(id)) return;
    this.runtimes.set(id, createRuntime(difficulty, seed, this.patrol));
  }

  /** Po (re)spawnie: zeruje filtry kontrolera i celownik na bieżący nos, gasi spust. */
  reset(id: number, state: PlaneState): void {
    const rt = this.runtimes.get(id);
    if (!rt) return;
    rt.bot.reset(state);
    rt.picker?.reset();
    rt.control.throttle = BOT_CONFIG.tuning.cruiseThrottle;
    rt.control.fire = false;
    rt.control.wep = false;
  }

  /** Bieżące sterowanie (powtarzane między decyzjami). Brak kontrolera → neutralne. */
  controlOf(id: number): BotControl {
    return this.runtimes.get(id)?.control ?? NO_CONTROL;
  }

  /** Cel, z którym as właśnie walczy, albo null. Role lider–skrzydłowy muszą liczyć się z tego samego celu. */
  targetOf(id: number): PlaneState | null {
    return this.runtimes.get(id)?.picker?.target ?? null;
  }

  /** Czy bot już zauważył tego wroga; tylko as reaguje na nowego z opóźnieniem (`noticeDelayS`). */
  hasNoticed(id: number, enemy: PlaneState): boolean {
    return this.runtimes.get(id)?.picker?.hasNoticed(enemy) ?? true;
  }

  /** Czy bot trzyma spust — czytane przez pokój w fazie ognia (jak `input.fire` gracza). */
  fireOf(id: number): boolean {
    return this.runtimes.get(id)?.control.fire ?? false;
  }

  /**
   * Jedna DECYZJA bota (wołać co BOT_THINK_INTERVAL ticków): geometria + FSM + sterowanie
   * + degradacja + unikanie ziemi → wypełnia `demands` (do pilotStep) i zapamiętuje
   * throttle/fire/wep. `candidates` = żywe stany WROGÓW (FFA: każdy poza tym botem).
   * `traffic` (poziom „as", 2026-07-12) = żywe stany WSZYSTKICH innych, też sojuszników —
   * separacja antykolizyjna; pusta lista/undefined = bez separacji (stare wywołania testów).
   * `dtS` to czas, który UPŁYNĄŁ od ostatniej decyzji (= fixedDt × interwał), żeby filtry
   * czasowe (reakcja, szum, jink) szły zgodnie z realnym tempem decyzji. `criticalDamage` (faza 22
   * cz.3) sygnalizuje krytyczne uszkodzenia — bot przerywa walkę i ucieka. `wing` (koordynacja asów
   * 2026-07-19) = rola lider/skrzydłowy wyliczona przez pokój; undefined = brak koordynacji. `combat` = amunicja
   * bota oraz uszkodzenia i typy wrogów.
   */
  think(
    id: number,
    self: PlaneState,
    plane: PlaneConfig,
    candidates: readonly PlaneState[],
    terrain: Terrain,
    demands: PilotDemands,
    dtS: number,
    criticalDamage = false,
    traffic: readonly PlaneState[] = candidates,
    wing?: BotWingOrders,
    combat?: BotCombatInfo,
  ): void {
    const rt = this.runtimes.get(id);
    if (!rt) return;
    const surf = lookaheadSurfaceM(
      terrain,
      self.position.x,
      self.position.z,
      self.velocity.x,
      self.velocity.z,
      GROUND_LOOKAHEAD_M,
    );
    const target = rt.picker
      ? rt.picker.pick(self, candidates, combat?.enemyHealthFracs ?? [], SPOT_RANGE_M, dtS)
      : selectNearestTarget(self.position, candidates, SPOT_RANGE_M);
    const out = rt.bot.update(
      self,
      plane,
      target,
      {
        surfaceHeightM: surf,
        surfaceAlong: (dirX, dirZ) =>
          lookaheadSurfaceM(terrain, self.position.x, self.position.z, dirX, dirZ, GROUND_LOOKAHEAD_M),
        surfaceAt: (dirX, dirZ, distM) =>
          surfaceHeightM(terrain, self.position.x + dirX * distM, self.position.z + dirZ * distM),
      },
      dtS,
      demands,
      criticalDamage,
      combat
        ? {
            enemies: candidates,
            enemyPlanes: combat.enemyPlanes,
            enemyHumans: combat.enemyHumans,
            traffic,
            allies: combat.allies,
            ammo: combat.ammo,
            healthFrac: combat.healthFrac,
          }
        : { enemies: candidates, traffic },
      wing,
    );
    rt.control.throttle = out.throttle;
    rt.control.fire = out.fire;
    rt.control.wep = out.wep;
  }
}
