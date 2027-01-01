import { t, type MessageKey } from '../i18n';
import { el, heading, text } from './menu-parts';
import { PANEL_LAYER, Panel } from './panel';

// Pauza (Esc w meczu). Mecz liczy serwer, więc świat leci dalej: ekran tylko zwalnia mysz i klawiaturę.

export interface PauseHost {
  resume(): void;
  /** Wyjście z meczu: do poczekalni, do ustawień walki z botami albo koniec meczu dla wszystkich. */
  end(): void;
  /** 0..1; wyciszenie czyta się jako 0. */
  volume: number;
}

/**
 * Co się stanie po wyjściu: `humans` = w meczu są inni ludzie, `solo` = „Walka z botami”, `bots` = zwykły pokój z botami;
 * `watching…` to samo u obserwatora, sam albo z innymi ludźmi.
 */
export type PauseContext = 'humans' | 'solo' | 'bots' | 'watching' | 'watchingHumans';

const END_KEYS: Record<PauseContext, readonly [label: MessageKey, note: MessageKey]> = {
  humans: ['pause.backToLobby', 'pause.hintHumans'],
  solo: ['pause.end', 'pause.hintSolo'],
  bots: ['pause.end', 'pause.hintBots'],
  watching: ['pause.endWatching', 'pause.hintWatching'],
  watchingHumans: ['pause.backToLobby', 'pause.hintWatchingHumans'],
};

export class PauseScreen extends Panel {
  private context: PauseContext = 'bots';

  constructor(private readonly host: PauseHost) {
    super('pause', PANEL_LAYER.pause);
    this.root.classList.add('menu-modal');
  }

  open(context: PauseContext): void {
    this.context = context;
    this.show();
  }

  protected build(): void {
    const [label, note] = END_KEYS[this.context];
    const list = el('nav', 'menu-list');
    list.append(
      this.action('resume', t('pause.resume'), () => this.host.resume()),
      this.action('end', t(label), () => this.host.end()),
    );
    const rows = el('div', 'menu-rows');
    rows.append(this.volumeRow(this.host));
    this.body.replaceChildren(heading(t('pause.title')), list, text('p', 'menu-note', t(note)), rows);
  }

  protected back(): void {
    this.host.resume();
  }

  protected backHint(): { label: MessageKey; run: () => void } {
    return { label: 'pause.resume', run: () => this.host.resume() };
  }
}
