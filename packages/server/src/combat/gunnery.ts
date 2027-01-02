import { Vector3 } from 'three';
import {
  AA_BALLISTICS,
  BOT_CONFIG,
  BULLET_POOL_CAPACITY,
  BulletPool,
  CANNON_DAMAGE_THRESHOLD,
  EMPLACEMENT_BULLET_OWNER,
  EMPLACEMENT_DISPERSION_MRAD,
  EMPLACEMENT_HIT_RADIUS_M,
  INTERP_DELAY_MS,
  LAGCOMP_HISTORY_TICKS,
  LAGCOMP_MAX_REWIND_MS,
  MAX_PLAYERS_PER_ROOM,
  MRAD_TO_RAD,
  PHYSICS_HZ,
  PositionHistory,
  applyDamage,
  applyDispersion,
  applyZoneHit,
  createEmplacements,
  createRng,
  firstZoneHit,
  maybeIgnite,
  nearestZoneToPoint,
  planesCollide,
  segmentSphereHit,
  segmentSphereHitT,
  updateFire,
  type AaFire,
  type AaTarget,
  type Emplacement,
  type Terrain,
} from '@air-combat/shared';
import type { BotManager } from '../bot-manager';
import { isPilotless, type Players, type ServerPlayer } from '../room/server-player';
import type { EventSink, Losses } from './losses';

// Broń i trafienia: strzały samolotów i stanowisk AA, lot pocisków, trafienia z cofnięciem celów oraz zderzenia.

/** Bufor interpolacji klienta w tickach — składnik rewindu lag-comp (faza 11). */
const INTERP_DELAY_TICKS = Math.round((INTERP_DELAY_MS / 1000) * PHYSICS_HZ);
/** Cap rewindu lag-comp w tickach (decyzja designerska z faza-11.md). */
const MAX_REWIND_TICKS = Math.round((LAGCOMP_MAX_REWIND_MS / 1000) * PHYSICS_HZ);

const scratchHitCenter = new Vector3();
/** Koniec wydłużonego odcinka narrow-phase (pos + v·dt) — patrz resolveHits (anty-tunelowanie stref). */
const scratchZoneEnd = new Vector3();
/** Punkt wejścia pocisku w sferę obrysu — fallback wyboru najbliższej strefy (resolveHits). */
const scratchHitEntry = new Vector3();
/** Bufory kierunku/prędkości pocisku AA (zero alokacji per strzał stanowiska). */
const scratchAaDir = new Vector3();
const scratchAaVel = new Vector3();

export class Gunnery {
  /** Pociski autorytatywne (wszyscy gracze w pokoju dzielą pulę — kill credit po ownerId). */
  private readonly pool = new BulletPool(BULLET_POOL_CAPACITY);
  /** Historia pozycji do rewindu celów przy hit-detekcji. */
  private readonly history = new PositionHistory(LAGCOMP_HISTORY_TICKS, MAX_PLAYERS_PER_ROOM);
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
  /** Scratch listy żywych, nietykalnych encji do testu kolizji (faza 15) — zero alokacji per tick. */
  private readonly collisionScratch: ServerPlayer[] = [];

  constructor(
    private readonly players: Players,
    private readonly botManager: BotManager,
    private readonly terrain: Terrain,
    private readonly events: EventSink,
    private readonly losses: Losses,
  ) {
    this.emplacements = createEmplacements(terrain);
  }

  get activeBulletCount(): number {
    return this.pool.activeCount;
  }

  /** Które stanowiska są zniszczone. */
  get destroyedEmplacements(): boolean[] {
    return this.emplacements.map((e) => e.destroyed);
  }

  clearBullets(): void {
    for (const b of this.pool.bullets) b.active = false;
  }

  /** Odbudowane stanowiska ogniowe na nowy mecz (pełne taśmy, bez celu). */
  rebuildEmplacements(): void {
    for (const e of this.emplacements) e.reset();
  }

  /** Zapisuje pozycje do cofania celów; tylko żywi mogą oberwać. */
  recordPositions(tick: number): void {
    this.history.beginTick(tick);
    for (const player of this.players.values()) {
      if (player.sim.state.life === 'alive') this.history.record(player.id, player.sim.state.position);
    }
  }

  fireGuns(tick: number, dtS: number): void {
    for (const player of this.players.values()) this.fireWeapon(player, tick, dtS);
  }

  /** Ruch pocisków i trafienia. */
  moveBullets(tick: number, dtS: number): void {
    this.pool.update(dtS); // balistyka per pocisk (dragK/lifetime z grupy broni przy strzale)
    this.resolveHits(tick, dtS);
  }

  /** Krok kontroli ognia: spust z inputu (gracz) albo z decyzji AI (bot); rewind lag-comp, event MUZZLE. */
  private fireWeapon(player: ServerPlayer, tick: number, dtS: number): void {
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
      : !isPilotless(player) && !state.onGround && (player.lastInput?.fire ?? false);
    // otwarcie ognia oddaje ochronę respawnu (nietykalny nie może też zadawać — faza 13)
    if (triggerHeld && player.protectionTimerS > 0) player.protectionTimerS = 0;
    const rewindTicks = this.computeRewindTicks(player, tick);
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
      const seed = ((((player.id + 1) * 0x9e3779b1) >>> 0) ^ tick) >>> 0;
      const groups = player.fire.groups;
      const groupShots = [groups[0]?.firedNow ?? 0, groups[1]?.firedNow ?? 0] as const;
      this.events.queueEvent({ kind: 'muzzle', ownerId: player.id, seed, groupShots });
    }
  }

  /**
   * Rewind celów dla pocisków tego strzelca [ticki] = (teraz − ostatni potwierdzony tick)
   * + bufor interpolacji, clamp do MAX_REWIND_TICKS. Pierwszy człon ≈ ping/2 + droga w drugą
   * stronę (serwer→klient→serwer), mierzony echem ticku bez synchronizacji zegarów (faza 11).
   */
  private computeRewindTicks(player: ServerPlayer, tick: number): number {
    // bot widzi bieżący stan świata, więc nie ma czego cofać. Słabsze boty zostają przy dawnym błędzie: nie potwierdzają
    // ticków, więc dostają największe cofnięcie i nie trafiają skręcających celów (docs/bot-as-v2.md, A3 i D2)
    if (player.isBot && BOT_CONFIG.levels[player.botDifficulty].presentTimeHits > 0) return 0;
    const sinceAck = (tick - player.lastAckServerTick) >>> 0;
    const rewind = sinceAck + INTERP_DELAY_TICKS;
    return rewind > MAX_REWIND_TICKS ? MAX_REWIND_TICKS : rewind;
  }

  /**
   * Krok naziemnych stanowisk ogniowych (AA, v6). Zbiera żywe, nietykalne samoloty jako cele
   * (stanowisko jest neutralne — strzela do każdego: gracza i bota), po czym każde NIEzniszczone
   * stanowisko decyduje o ogniu (zasięg + widoczność + wyprzedzenie z błędem + seria/taśma). Z wyniku
   * spawnujemy pociski w puli (te same, co broń pokładowa) i emitujemy event AA_FIRE (tracery klienta).
   */
  stepEmplacements(tick: number, dtS: number): void {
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
      if (fire) this.spawnAaBullets(e, fire, tick);
    }
  }

  /** Spawnuje pociski jednej salwy stanowiska (rozrzut per pocisk) i kolejkuje event AA_FIRE. */
  private spawnAaBullets(e: Emplacement, fire: AaFire, tick: number): void {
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
    const seed = ((((e.index + 1) * 0x85ebca6b) >>> 0) ^ tick) >>> 0;
    this.events.queueEvent({ kind: 'aaFire', index: e.index, seed, shots: fire.shots, dir: fire.dir.clone() });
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
  private resolveHits(tick: number, dtS: number): void {
    for (const b of this.pool.bullets) {
      if (!b.active) continue;
      const fromAa = b.ownerId === EMPLACEMENT_BULLET_OWNER;
      let consumed = false;
      for (const target of this.players.values()) {
        const ts = target.sim.state;
        // cel pod ochroną respawnu jest nietykalny (faza 13) — pocisk go ignoruje
        if (ts.life !== 'alive' || target.id === b.ownerId || target.protectionTimerS > 0) continue;
        const targetTick = (tick - b.rewindTicks) >>> 0;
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
        this.events.queueEvent({ kind: 'hit', shooterId: b.ownerId, victimId: target.id, zone: zoneIdx, cannon });

        if (healthDestroyed || criticalDestroyed) {
          // pocisk AA → zestrzelenie z ziemi (flak, bez sprawcy-gracza); inaczej zwykłe zestrzelenie
          // (także pilot kill / utrata skrzydła od ognia wroga — kredyt należy do strzelca).
          if (fromAa) this.losses.recordLoss(target, 'flak');
          else this.losses.recordLoss(target, 'air', b.ownerId);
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
        this.events.queueEvent({ kind: 'aaDestroyed', index: e.index, killerId: b.ownerId & 0xff });
        break;
      }
    }
  }

  /**
   * Zderzenia samolot↔samolot (faza 15, parytet z SP): para ŻYWYCH płatowców, których sfery
   * kolizji (collisionRadiusM) zetkną się W TRAKCIE ticku, ulega natychmiastowemu zniszczeniu —
   * oba stają się spadającymi wrakami (cause 'collision', bez kredytu). Test ZAMIATANY
   * (planesCollide na prevPos→pozycja) łapie lot czołowy mimo dużej prędkości zbliżania.
   * Nietykalni po respawnie (protectionTimerS) i nie-żywi są wyłączeni. Pary liczone raz (i<j);
   * gdy `a` zginie, przerywamy pętlę wewnętrzną — martwy płatowiec nie zderza się dalej.
   */
  resolvePlaneCollisions(): void {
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
        this.losses.recordLoss(a, 'collision');
        this.losses.recordLoss(b, 'collision');
        break;
      }
    }
  }
}
