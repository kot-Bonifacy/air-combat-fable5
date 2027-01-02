import { Vector3 } from 'three';
import {
  BOT_CONFIG,
  MAX_PLAYERS_PER_ROOM,
  SPOT_RANGE_M,
  nearestToroidalImage,
  type BotWingOrders,
  type PlaneConfig,
  type PlaneState,
} from '@air-combat/shared';
import type { BotCombatInfo, BotManager } from '../bot-manager';
import type { Players, RoomRules, ServerPlayer } from './server-player';

// Co bot widzi, gdy podejmuje decyzję: wrogowie, sojusznicy, ruch wokół i jego rola w parze lider–skrzydłowy.

/** Koordynacja asów (2026-07-19): obecny lider TRACI rolę, gdy oddali się od wspólnego wroga poza
 *  ten dystans [m] (albo skończy mu się amunicja) — wtedy najbliższy skrzydłowy z amunicją przejmuje
 *  atak. Nieco większy od `wingmanRangeM` skrzydłowego (~1000 m) o histerezę: rola nie migocze, gdy
 *  lider oscyluje wokół granicy trzymania skrzydłowego. */
const WING_LEADER_HANDOFF_RANGE_M = 1100;

export class BotSituation {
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

  constructor(
    private readonly players: Players,
    private readonly botManager: BotManager,
    private readonly rules: RoomRules,
  ) {}

  /** Żywe stany WROGÓW jako kandydaci na cel bota: FFA — każdy poza nim; drużynowy — inna drużyna
   *  (bot nie bierze na cel sojuszników, parytet z SP enemyCandidates). Wroga na ziemi boty zostawiają
   *  ludziom (docs/lotnisko.md, D2). */
  collectTargets(self: ServerPlayer): readonly PlaneState[] {
    this.botTargetScratch.length = 0;
    this.botTargetHealthScratch.length = 0;
    this.botTargetPlaneScratch.length = 0;
    this.botTargetHumanScratch.length = 0;
    this.botAllyScratch.length = 0;
    for (const p of this.players.values()) {
      if (p === self || p.sim.state.life !== 'alive') continue;
      if (this.rules.mode === 'team' && p.faction === self.faction) {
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

  /** Stan walki dla bota. Listy o wrogach wypełnia collectTargets, więc wołać zaraz po nim. */
  combatInfo(player: ServerPlayer): BotCombatInfo {
    return {
      ammo: player.fire.groups,
      healthFrac: player.health.hp / player.health.maxHp,
      enemyHealthFracs: this.botTargetHealthScratch,
      enemyPlanes: this.botTargetPlaneScratch,
      enemyHumans: this.botTargetHumanScratch,
      allies: this.botAllyScratch,
    };
  }

  /** Żywe stany WSZYSTKICH innych (też sojuszników) — separacja antykolizyjna asa
   *  (dwóch botów w pościgu za tym samym celem nie może się „skleić skrzydłami"). */
  collectTraffic(self: ServerPlayer): readonly PlaneState[] {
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
      if (this.rules.mode === 'team' && p.faction === self.faction) continue;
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
  assignWingRoles(): void {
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
  wingOrdersFor(player: ServerPlayer): BotWingOrders | undefined {
    if (player.wingRole !== 'wingman') return undefined;
    const leader = this.players.get(player.wingLeaderId);
    if (!leader || leader.sim.state.life !== 'alive') return undefined;
    this.wingOrderScratch.leader = leader.sim.state;
    return this.wingOrderScratch;
  }
}
