import { Vector3 } from 'three';
import {
  WEP_MIN_THROTTLE,
  getForward,
  isCriticalDamage,
  nearestToroidalImage,
  pilotStep,
  stepPilotedPlane,
  stepWreckPiloted,
  updateLifecycle,
  validatePlaneState,
  wrapToArena,
  type InputFrame,
  type PilotCommand,
  type Terrain,
} from '@air-combat/shared';
import { BOT_THINK_INTERVAL, type BotManager } from '../bot-manager';
import type { BotSituation } from './bot-situation';
import { isPilotless, type ServerPlayer } from './server-player';

// Ruch samolotów w jednym ticku: człowiek z kolejki inputów, bot z decyzji AI, rozłączony na autopilocie, wrak do uderzenia w ziemię.

/** Gaz krążenia samolotu bez pilota (rozłączony gracz) — podtrzymuje energię w locie auto-poziomym. */
const DISCONNECT_CRUISE_THROTTLE = 0.7;
/** Z wysuniętym podwoziem krążenie na 0,7 gazu to opadanie 2 m/s, więc wtedy pełny gaz. */
const DISCONNECT_GEAR_DOWN_THROTTLE = 1;
/** Najwyżej tyle ponad horyzont autopilot unosi nos, żeby utrzymać wysokość [rad]. */
const AUTOPILOT_MAX_NOSE_UP_RAD = (12 * Math.PI) / 180;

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

/** Bufor zawinięcia torusa dla kroku bota (caller `wrapToArena` go nie czyta). */
const scratchBotWrap = new Vector3();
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

/** Co lot zgłasza pokojowi. */
export interface FlightOutcome {
  onGroundDeath(player: ServerPlayer): void;
  /** Wraca do walki w trakcie meczu. */
  respawn(player: ServerPlayer): void;
}

/** Dokłada input do kolejki gracza (już zwalidowany przez warstwę połączenia). `lastAckServerTick`
 *  (świeżość widoku klienta dla rewindu lag-comp) bierzemy z NAJŚWIEŻSZEGO odbioru — niezależnie
 *  od kolejki ruchu. Konsumpcja (jeden input = jeden krok) dzieje się w nextInput podczas stepu. */
export function queueInput(player: ServerPlayer, frame: InputFrame): void {
  player.inputQueue.push(frame);
  // twardy limit pamięci: gracz martwy/respawn nie konsumuje, a klient nadal śle (spawn czyści)
  if (player.inputQueue.length > INPUT_QUEUE_MAX) player.inputQueue.shift();
  player.lastAckServerTick = frame.ackServerTick >>> 0;
}

/**
 * Kolejny input do kroku fizyki: zdejmij jeden z kolejki FIFO (jeden input = jeden krok —
 * niezmiennik reconciliation). Gdy kolejka głębsza niż TARGET (burst po przestoju klienta /
 * dryf zegara) — przeskocz nadmiar, by nie narastało opóźnienie inputu (bierz najświeższe
 * intencje). Pusta kolejka → podtrzymaj ostatni skonsumowany (klient chwilowo się spóźnia).
 * Aktualizuje `lastProcessedSeq` (ack rekonsyliacji) ze SKONSUMOWANEGO inputu.
 */
function nextInput(player: ServerPlayer): InputFrame | null {
  const q = player.inputQueue;
  while (q.length > INPUT_QUEUE_TARGET) q.shift();
  const next = q.shift();
  if (next) {
    player.lastInput = next;
    player.lastProcessedSeq = next.sequence;
  }
  return player.lastInput;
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
function autopilotCommandFor(player: ServerPlayer): PilotCommand {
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

/** Czy gracz może się odrodzić (P1 2026-06-19: oba tryby eliminacyjne jak SP — respawn tylko
 *  z zapasem żyć, MATCH_LIVES=1/samolot). Bez żyć → obserwator, nie respawnuje; przy normalnej
 *  grze ścieżka „respawn w trakcie" jest więc martwa, zostaje dla LATE-JOIN i guardu NaN
 *  (catch w step → spawn(player, true) z pominięciem tego gatingu). updateLifecycle i tak biegnie. */
function canRespawn(player: ServerPlayer): boolean {
  return player.livesLeft > 0 && !player.withdrawn;
}

/**
 * Po zawinięciu torusa sprowadza `prevPos` do obrazu najbliższego pozycji końcowej. Bez tego
 * encja przeniesiona na drugą stronę areny miałaby zamiatany odcinek kolizji długości ~areny
 * (fałszywe zderzenia z odległymi maszynami). `nearestToroidalImage(p, ref, p)` jest in-place
 * bezpieczne (argumenty `.set` liczone przed zapisem).
 */
function fixWrapPrev(player: ServerPlayer): void {
  nearestToroidalImage(player.prevPos, player.sim.state.position, player.prevPos);
}

export class Pilots {
  constructor(
    private readonly code: string,
    private readonly terrain: Terrain,
    private readonly botManager: BotManager,
    private readonly situation: BotSituation,
    private readonly outcome: FlightOutcome,
  ) {}

  /** Bot i gracz różnią się TYLKO źródłem sterowania (AI vs input) — dalej identyczna ścieżka. */
  step(player: ServerPlayer, tick: number, dtS: number): void {
    if (player.isBot) this.stepBot(player, tick, dtS);
    else this.stepPlayer(player, dtS);
  }

  private stepPlayer(player: ServerPlayer, dtS: number): void {
    const state = player.sim.state;
    player.prevPos.copy(state.position); // początek zamiatanego odcinka kolizji (faza 15)

    if (state.life === 'alive') {
      if (player.protectionTimerS > 0) player.protectionTimerS = Math.max(0, player.protectionTimerS - dtS);
      // bez pilota (rozłączony gracz, slot trzymany na reconnect): auto-stabilizacja zamiast trzymania
      // ostatniego inputu — inaczej manewr sprzed zerwania (zakręt/nurkowanie) rozbiłby maszynę, zanim
      // gracz wróci. Z pilotem: jeden input = jeden krok (niezmiennik reconciliation).
      const input = isPilotless(player) ? autopilotCommandFor(player) : nextInput(player);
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
      fixWrapPrev(player);
      if (event === 'crashed') this.outcome.onGroundDeath(player);
    } else if (state.life === 'dying') {
      // spadający wrak gracza (faza 15): silnik martwy, ster ograniczony; steruje gracz
      // klawiaturą wprost. TA SAMA ścieżka co predykcja wraku u klienta (faza 16,
      // shared/world/piloted-plane: stepWreckPiloted) — niezmiennik reconciliation.
      // Ack sekwencji tu, by replay wraku po stronie klienta miał punkt odniesienia.
      // wreckImpact w środku → 'dead' i start odliczania respawnu (buchalteria była przy zestrzeleniu).
      const input = nextInput(player); // jeden input = jeden krok (niezmiennik reconciliation)
      stepWreckPiloted(
        player.sim,
        player.plane,
        player.demands,
        input,
        this.terrain,
        dtS,
        `serwer ${this.code}: wrak ${String(player.id)}`,
      );
      fixWrapPrev(player);
    } else if (updateLifecycle(state, this.terrain, dtS, player.plane) === 'respawnReady' && canRespawn(player)) {
      this.outcome.respawn(player);
    }
  }

  /**
   * Jeden tick bota: decyzja AI (z decymacją 10 Hz) → ta sama sekwencja co stepPilotedPlane
   * (pilotStep → zawinięcie torusa → strażnik NaN → cykl życia), tylko żądania pochodzą z
   * instruktora bota, nie z inputu sieciowego. Faza decyzji offsetowana slotem, żeby nie
   * wszystkie boty myślały w tym samym ticku (rozłożenie CPU — pułapka faza-12.md).
   */
  private stepBot(player: ServerPlayer, tick: number, dtS: number): void {
    const state = player.sim.state;
    player.prevPos.copy(state.position); // początek zamiatanego odcinka kolizji (faza 15)
    if (state.life === 'alive') {
      if (player.protectionTimerS > 0) player.protectionTimerS = Math.max(0, player.protectionTimerS - dtS);
      if ((tick + player.slot) % BOT_THINK_INTERVAL === 0) {
        // krytyczne uszkodzenia (faza 22 cz.3): bot przerywa walkę i ucieka. damageLevelsBuf jest
        // świeży (refreshDamageLevels w kroku 0 step()), onFire z żywego stanu uszkodzeń.
        const critical = isCriticalDamage(player.damageLevelsBuf, player.damage.onFire);
        this.botManager.think(
          player.id,
          state,
          player.plane,
          this.situation.collectTargets(player),
          this.terrain,
          player.demands,
          dtS * BOT_THINK_INTERVAL,
          critical,
          this.situation.collectTraffic(player),
          this.situation.wingOrdersFor(player),
          this.situation.combatInfo(player),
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
      fixWrapPrev(player);
      if (updateLifecycle(state, this.terrain, dtS, player.plane) === 'crashed') this.outcome.onGroundDeath(player);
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
      fixWrapPrev(player);
    } else if (updateLifecycle(state, this.terrain, dtS, player.plane) === 'respawnReady' && canRespawn(player)) {
      this.outcome.respawn(player);
    }
  }
}
