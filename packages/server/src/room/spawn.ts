import { Vector3 } from 'three';
import {
  SPAWN_PROTECTION_S,
  airDensityKgM3,
  chooseSpawnIndex,
  createDamageState,
  createFireControl,
  createHealth,
  planeConfigOf,
  resetDamageState,
  resetFireControl,
  resetHealth,
  resetHiddenPilotState,
  tasToIasMs,
} from '@air-combat/shared';
import type { BotManager } from '../bot-manager';
import type { Players, RoomRules, ServerPlayer } from './server-player';

// Start i odrodzenie: pierścień slotów, wybór slotu i świeży stan samolotu na nowe życie.

const SPAWN_ALTITUDE_M = 800;
const SPAWN_THROTTLE = 0.8;
/** Promień pierścienia spawnów [m] (jak w kliencie: start na obrzeżach, nosem do środka). */
const SPAWN_RING_RADIUS_M = 8000;
/** Tyle slotów ma pierścień do 8 samolotów; na nim stoją wszystkie pomiary botów, więc się nie zmienia. */
const SPAWN_RING_SLOTS = 8;
/** Różnica wysokości sąsiednich slotów [m]. */
const SPAWN_SLOT_CLIMB_M = 60;

const FORWARD_Z = new Vector3(0, 0, 1);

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

/** Samolot jak nowy: pełny bak i amunicja, wszystkie części sprawne, bez dawnych trafień (kredyt asyst). */
export function restorePlane(player: ServerPlayer): void {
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

export class Spawner {
  /** Pierścień slotów startowych (pozycja + nos ku środkowi) — kandydaci wyboru spawnu. */
  private spawnRing = buildSpawnRing(SPAWN_RING_SLOTS);
  private spawnRingPositions = this.spawnRing.map((s) => s.pos);
  /** Scratch pozycji żywych wrogów do wyboru spawnu (zero alokacji per respawn). */
  private readonly occupantScratch: Vector3[] = [];
  private nextSlot = 0;

  constructor(
    private readonly players: Players,
    private readonly botManager: BotManager,
    private readonly rules: RoomRules,
    /** Samolot dostał nową konfigurację, HP i broń, więc stare referencje do nich są nieaktualne. */
    private readonly planeChanged: () => void,
  ) {}

  /** Wstępny slot nowej encji; start meczu i tak przydziela sloty od nowa (assignStartSlots). */
  takeSlot(): number {
    return this.nextSlot++ % this.spawnRing.length;
  }

  /** Spawnuje świeżą encję; w trakcie meczu wchodzi jako late join (dead → spawn po RESPAWN_DELAY_S). */
  enterWorld(player: ServerPlayer): void {
    this.spawn(player);
    if (this.rules.state === 'playing') {
      player.sim.state.life = 'dead';
      player.sim.state.lifeTimerS = 0;
    }
  }

  /**
   * Ustawia samolot gracza na bieżące życie wg wyboru z poczekalni (selectedType, faza 19b). Gdy typ się zmienił
   * (zmiana wyboru, przydział drużyny, late-join): podmienia konfigurację, RE-TWORZY kontrolę ognia
   * (liczba grup broni różni się: Spitfire 1, Bf 109 2 — resetFireControl nie zmienia długości)
   * i HP, po czym przebudowuje źródła snapshotu (ammoMax/planeType/ref fire). Zwraca true, gdy
   * doszło do zmiany (caller nie musi już resetować HP/ognia — są świeże).
   */
  private applyPlaneSelection(player: ServerPlayer): boolean {
    const type = player.selectedType;
    if (type === player.planeType) return false;
    player.planeType = type;
    player.plane = planeConfigOf(type);
    player.health = createHealth(player.plane.hpPool);
    player.fire = createFireControl(player.plane.armament);
    player.damage = createDamageState(player.plane.zones); // inne strefy/HP per typ (faza 22)
    this.planeChanged(); // nowe ref fire/health + ammoMax + planeType per encja
    return true;
  }

  /**
   * Ustawia gracza na slocie startowym i zeruje stan symulacji (spawn/respawn). `useSelection`
   * (respawn w trakcie meczu) wybiera slot najdalej od żywych wrogów (anty-spawn-kill, faza 13);
   * bez niego (start meczu / wejście do poczekalni) bierze stały slot gracza (równy rozrzut).
   */
  spawn(player: ServerPlayer, useSelection = false): void {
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

    restorePlane(player);
    player.service.servicing = false;
    player.service.timerS = 0;
    player.wingRole = 'none'; // koordynacja asów przydzieli rolę od nowa w assignWingRoles
    player.wingLeaderId = -1;
    // nietykalność po (re)spawnie (anty-spawn-kill); znika po czasie albo gdy gracz strzeli
    player.protectionTimerS = SPAWN_PROTECTION_S;

    // bot: zeruj filtry kontrolera i celownik na nowy nos (nie myśli starym stanem po respawnie)
    if (player.isBot) {
      this.botManager.reset(player.id, state);
      // nazwy NIE zależą od samolotu/strony (2026-06-26), więc nick z puli zostaje na kolejne życia
      if (!this.botManager.hasBotName(player.nick)) player.nick = this.botManager.nextName();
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
  assignStartSlots(): void {
    const n = this.players.size;
    const slots = Math.max(SPAWN_RING_SLOTS, n);
    if (slots !== this.spawnRing.length) {
      this.spawnRing = buildSpawnRing(slots);
      this.spawnRingPositions = this.spawnRing.map((s) => s.pos);
    }
    const order = [...this.players.values()];
    if (n > SPAWN_RING_SLOTS && this.rules.mode === 'team') order.sort((a, b) => a.faction - b.faction);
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
}
