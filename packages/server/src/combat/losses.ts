import type { GameEvent } from '@air-combat/shared';
import type { Players, ServerPlayer } from '../room/server-player';

// Strata samolotu: wrak albo śmierć na ziemi, zużyte życie, zdarzenie KILL, zestrzelenie dla sprawcy i asysty.

/** Kolejka zdarzeń walki do najbliższej ramki. */
export interface EventSink {
  queueEvent(ev: GameEvent): void;
}

/** Sentinel „brak strzelca" w evencie KILL (śmierć od ziemi/kolizji). */
const NO_KILLER = 0;

export class Losses {
  constructor(
    private readonly players: Players,
    private readonly events: EventSink,
  ) {}

  /**
   * Zestrzelenie w POWIETRZU → spadający wrak (life 'dying', faza 15): buchalteria (śmierć,
   * kredyt, asysty) liczona TERAZ — strzelec zasłużył w chwili zestrzelenia, jak w SP. Wrak
   * spada (stepWreck), a respawn rusza dopiero po uderzeniu w ziemię (updateLifecycle: wreckImpact).
   */
  onAirKill(victim: ServerPlayer, killerId: number): void {
    this.enterWreck(victim);
    this.events.queueEvent({ kind: 'kill', killerId, victimId: victim.id, cause: 'air' });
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

  /** Śmierć w zderzeniu: spadający wrak bez kredytu (jak rozbicie), event KILL cause 'collision'
   *  (serwer ZACZYNA go emitować — faza 15) + asysty wcześniejszych napastników. */
  onCollisionDeath(victim: ServerPlayer): void {
    this.enterWreck(victim);
    this.events.queueEvent({ kind: 'kill', killerId: NO_KILLER, victimId: victim.id, cause: 'collision' });
    this.creditAssists(victim, null);
  }

  /**
   * Zestrzelenie przez naziemne stanowisko ogniowe (flak, v6) → spadający wrak jak przy zestrzeleniu
   * w powietrzu (parytet), ale BEZ sprawcy-gracza (kredytu nie ma). event KILL cause 'flak'.
   */
  onAaKill(victim: ServerPlayer): void {
    this.enterWreck(victim);
    this.events.queueEvent({ kind: 'kill', killerId: NO_KILLER, victimId: victim.id, cause: 'flak' });
    this.creditAssists(victim, null);
  }

  /** Rozbicie o teren: śmierć, zużycie życia, event KILL bez sprawcy + asysty dla napastników. */
  onGroundDeath(victim: ServerPlayer): void {
    victim.deaths++;
    this.loseLife(victim);
    this.events.queueEvent({ kind: 'kill', killerId: NO_KILLER, victimId: victim.id, cause: 'ground' });
    this.creditAssists(victim, null);
  }

  /** Rozpad konstrukcji (przekroczenie Vne → utrata skrzydła, fizyka v2 R2): spadający wrak BEZ kredytu
   *  dla kogokolwiek (cause 'structure', śmierć z własnej winy). Ta sama buchalteria asyst co inne
   *  śmierci bez sprawcy (creditAssists null). Bias roll z modyfikatorów utraconego skrzydła daje
   *  autorotację w stepWreck (parytet z zestrzeleniem skrzydła pociskiem). */
  onStructureKill(victim: ServerPlayer): void {
    this.enterWreck(victim);
    this.events.queueEvent({ kind: 'kill', killerId: NO_KILLER, victimId: victim.id, cause: 'structure' });
    this.creditAssists(victim, null);
  }

  /**
   * Dobicie ogniem (faza 22): wrak spada. Kredyt dla podpalacza (cause 'air'), gdy znamy żywego
   * sprawcę-gracza; gdy ogień wzniecił flak (fireFromAa) albo podpalacza już nie ma — bez kredytu
   * (cause 'flak', jak zestrzelenie z ziemi). Ta sama buchalteria co onAirKill/onAaKill (asysty itp.).
   */
  onFireKill(victim: ServerPlayer): void {
    if (victim.fireSelfInflicted) this.onOverheatKill(victim);
    else if (!victim.fireFromAa && victim.fireStarterId >= 0) this.onAirKill(victim, victim.fireStarterId);
    else this.onAaKill(victim);
  }

  /** Dobicie pożarem z PRZEGRZANIA (awaria z własnej winy, 2026-06-30): spadający wrak BEZ kredytu dla
   *  kogokolwiek (cause 'overheat'). Ta sama buchalteria asyst co inne śmierci bez sprawcy. */
  private onOverheatKill(victim: ServerPlayer): void {
    this.enterWreck(victim);
    this.events.queueEvent({ kind: 'kill', killerId: NO_KILLER, victimId: victim.id, cause: 'overheat' });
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
}
