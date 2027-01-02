import { ARENA_WARNING_DISTANCE_M, type KillCause, type LifePhase } from '@air-combat/shared';
import type { OwnDeath } from '../game/own-death';
import { t, type MessageKey } from '../i18n';

// Napis na środku ekranu: jeden naraz, najważniejszy. Bez DOM.

export interface CentreAlert {
  text: string;
  /** Klasa z hud.css. */
  tone: '' | 'is-good' | 'is-warn' | 'is-bad';
}

export interface AlertSituation {
  /** Gracz po stracie samolotu ogląda innych: kogo (null = nie ma kogo) i ilu ma do wyboru. */
  spectated: { name: string | null; choices: number } | null;
  /** Los własnego samolotu. */
  life: LifePhase;
  /** Pasek po zestrzeleniu już wisi i sam mówi, co się stało. */
  downedShown: boolean;
  death: Pick<OwnDeath, 'cause' | 'module' | 'landingCrash'>;
  /** Odległość do krawędzi mapy [m]. */
  edgeM: number;
  /** Podpowiedź do lądowania (`landing-guide.ts`); liczona tylko wtedy, gdy nic ważniejszego jej nie zasłoni. */
  landingHint: () => MessageKey | null;
}

/** Od najważniejszego: obserwator, spadający wrak, zestrzelenie, krawędź mapy, lądowanie. null = nic. */
export function centreAlert(s: AlertSituation): CentreAlert | null {
  if (s.spectated) {
    const { name, choices } = s.spectated;
    // kogo się ogląda, bez tego po przełączeniu nie wiadomo (zgłoszenie usera 2026-07-12)
    const who = name === null ? t('alert.spectating') : t('alert.spectatingWho', { name });
    return { text: choices > 1 ? t('alert.spectateSwitch', { who }) : who, tone: '' };
  }
  if (s.life === 'dying' || s.downedShown) return null; // wrakiem się steruje: środek ma być czysty, a wybór jest na pasku u dołu
  if (s.life !== 'alive') return { text: deathLabel(s.death), tone: 'is-bad' };
  if (s.edgeM <= ARENA_WARNING_DISTANCE_M) return { text: t('alert.arenaEdge', { m: Math.max(0, s.edgeM).toFixed(0) }), tone: 'is-warn' };
  const hint = s.landingHint();
  return hint && { text: t(hint), tone: hint === 'landing.hint.ready' ? 'is-good' : 'is-warn' };
}

const DEATH_KEYS: Record<KillCause, MessageKey> = {
  air: 'death.shotDown',
  flak: 'death.shotDown',
  ground: 'death.crashed',
  collision: 'death.collision',
  overheat: 'death.engineFire',
  structure: 'death.structural',
};

/**
 * Co stało się z samolotem gracza. Bez przyczyny (`null`, zanim przyjdzie zdarzenie z serwera) „ZESTRZELONY”. Przy zestrzeleniu
 * dochodzi strefa, która zabiła, a przy rozbiciu powód nieudanego lądowania; reszta sama mówi o przyczynie.
 */
export function deathLabel({ cause, module, landingCrash }: AlertSituation['death']): string {
  const base = t(DEATH_KEYS[cause ?? 'air']);
  const shotDown = cause === null || cause === 'air' || cause === 'flak';
  const detail = shotDown ? module : cause === 'ground' ? landingCrash : null;
  return detail ? t('death.withModule', { base, module: detail }) : base;
}
