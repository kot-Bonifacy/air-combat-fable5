import type { GameEvent, KillCause } from '@air-combat/shared';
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
   * Księguje stratę w chwili, gdy samolot wypada z walki, a nie gdy wrak spadnie: strzelec zasłużył już teraz.
   * `killerId` podaje się tylko przy zestrzeleniu przez gracza lub bota; zderzenie, działo, ziemia, rozpad
   * i przegrzanie są bez sprawcy. Asysty wcześniejszych napastników liczą się zawsze.
   */
  recordLoss(victim: ServerPlayer, cause: KillCause, killerId: number | null = null): void {
    if (cause !== 'ground') {
      // spadający wrak; `dead` i odliczanie odrodzenia dopiero po uderzeniu w ziemię (updateLifecycle: wreckImpact)
      victim.sim.state.life = 'dying';
      victim.sim.state.lifeTimerS = 0;
    }
    victim.deaths++;
    victim.livesLeft = Math.max(0, victim.livesLeft - 1); // 0 = brak odrodzenia (canRespawn), w obu trybach
    this.events.queueEvent({ kind: 'kill', killerId: killerId ?? NO_KILLER, victimId: victim.id, cause });
    const killer = killerId === null ? undefined : this.players.get(killerId);
    if (killer && isEnemy(killer, victim)) killer.kills++;
    for (const attackerId of victim.damagedBy) {
      if (attackerId === killerId) continue; // ma już zestrzelenie
      const attacker = this.players.get(attackerId);
      if (attacker && isEnemy(attacker, victim)) attacker.assists++;
    }
    victim.damagedBy.clear();
  }
}

/** Zestrzelenie i asysta należą się tylko za wroga. W FFA frakcja = id, więc wyklucza to samego siebie. */
function isEnemy(shooter: ServerPlayer, victim: ServerPlayer): boolean {
  return shooter !== victim && shooter.faction !== victim.faction;
}
