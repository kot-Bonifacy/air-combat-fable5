import type { PlayState } from '../controls/view-control';
import { isEditingText } from '../dom';
import { NetDebugOverlay } from '../net/net-debug-overlay';
import type { NetConditionsPanel } from '../net/net-conditions-panel';
import type { Session } from '../session/session';

// Klawisze gry poza lotem i menu: pauza, tabela wyników, wyciszenie i podgląd sieci.

export interface KeysHost {
  readonly session: Session;
  readonly play: PlayState;
  openPause(): void;
  /** Tabela wyników na czas trzymania klawisza. */
  peekStandings(on: boolean): void;
  /** Chowa i przywraca ekran wyników. */
  toggleResults(): void;
  toggleMute(): void;
}

/** Zakłada słuchaczy i oddaje podgląd sieci. */
export function listenToMatchKeys(host: KeysHost): NetDebugOverlay {
  const { session, play } = host;
  const overlay = new NetDebugOverlay();
  /** Powtórka ma własne klawisze. */
  const playing = (): boolean => session.phase === 'playing';
  let conditions: Promise<NetConditionsPanel> | null = null;

  window.addEventListener('keydown', (e) => {
    switch (e.code) {
      case 'Escape':
        // gdy pauza jest otwarta, klawisz zużywa ona sama
        if (e.defaultPrevented || !playing()) return;
        e.preventDefault();
        if (!e.repeat) host.openPause(); // przytrzymany Esc zamyka pełny ekran, a pauza ma zostać
        return;
      case 'Tab':
        e.preventDefault(); // inaczej zmieniałby fokus
        if (!play.match) return;
        if (!play.match.resultsShown) host.peekStandings(true);
        else if (!e.repeat) host.toggleResults();
        return;
    }
    if (isEditingText()) return;
    if (e.code === 'KeyM') host.toggleMute();
    else if (e.code === 'KeyN') overlay.toggle();
    else if (e.code === 'KeyP' && import.meta.env.DEV && session.net) {
      const { conditions: link } = session.net;
      if (conditions) void conditions.then((panel) => panel.toggle());
      else conditions = import('../net/net-conditions-panel').then((m) => m.createNetConditionsPanel(link));
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code !== 'Tab') return;
    e.preventDefault();
    if (!play.match?.resultsShown) host.peekStandings(false);
  });
  // prawy przycisk to luneta, więc w meczu nie może wysuwać menu przeglądarki także nad nakładkami HUD-u
  window.addEventListener('contextmenu', (e) => {
    if (playing() && !isEditingText()) e.preventDefault();
  });
  return overlay;
}
