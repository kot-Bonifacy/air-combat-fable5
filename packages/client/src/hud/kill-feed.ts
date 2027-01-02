import type { KillCause } from '@air-combat/shared';
import { requireEl } from '../dom';
import { KILL_FEED_TTL_S, type Match } from '../game/match';
import { t, type MessageKey } from '../i18n';
import type { Pilots, Sides } from './standings-view';

// Lista strat w rogu ekranu: treść wierszy i ich rysowanie.

const REASON_KEYS: Record<KillCause, MessageKey> = {
  air: 'feed.reason.crash',
  ground: 'feed.reason.crash',
  collision: 'feed.reason.collision',
  flak: 'feed.reason.flak',
  overheat: 'feed.reason.overheat',
  structure: 'feed.reason.structure',
};

export interface Loss {
  killerId: number;
  victimId: number;
  cause: KillCause;
}

/** Wiersz o stracie; `sides` = null bez oznaczania strzałów do swoich. */
export function lossLine({ killerId, victimId, cause }: Loss, nameOf: Pilots['nameOf'], sides: Sides | null): string {
  const victim = nameOf(victimId);
  if (cause !== 'air') return t('feed.death', { victim, reason: t(REASON_KEYS[cause]) }); // strata bez sprawcy
  // zestrzelenia swojego serwer nie zalicza, więc gracz ma wiedzieć, czemu wynik stoi
  const friendly = sides?.mode === 'team' && sides.factionOf(killerId) === sides.factionOf(victimId);
  return t('feed.kill', { killer: nameOf(killerId), victim, teamkill: friendly ? t('feed.teammate') : '' });
}

export class KillFeed {
  private readonly root = requireEl('kill-feed');

  /** Wołać co klatkę: wiersze gasną i znikają. */
  update(game: Match, dtS: number): void {
    game.ageKillFeed(dtS);
    const { killFeed } = game;
    if (killFeed.length === 0 && this.root.childElementCount === 0) return;
    this.root.replaceChildren(
      ...killFeed.map((line) => {
        const div = document.createElement('div');
        div.textContent = line.text;
        div.style.opacity = Math.min(1, KILL_FEED_TTL_S - line.ageS).toFixed(2);
        return div;
      }),
    );
  }
}
