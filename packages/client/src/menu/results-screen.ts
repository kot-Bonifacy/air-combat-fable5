import type { MatchEndedMessage } from '@air-combat/shared';
import { t, type MessageKey } from '../i18n';
import { el, heading, paper, text } from './menu-parts';
import { matchOutcome } from './match-outcome';
import { PANEL_LAYER, Panel, keyHint } from './panel';
import { standingsTable, type StandingExtras } from './score-table';

// Koniec meczu: kto wygrał i końcowa tabela. Ekran nie znika sam, każdy gracz zamyka go po swojemu; Tab chowa go
// i przywraca (app/match-keys.ts).

export interface ResultsActions {
  /** Poczekalnia tego pokoju, a po walce z botami jej ustawienia. */
  onReturn(): void;
  /** Po walce z botami: lista powtórek z tą walką na początku. */
  onReplay(): void;
  /** Wyjście z pokoju, a po walce z botami menu główne. */
  onLeave(): void;
}

export interface Results {
  msg: MatchEndedMessage;
  localId: number | null;
  /** null = obserwator. */
  localFaction: number | null;
  extras: StandingExtras;
  /** Walka z botami nie ma poczekalni. */
  solo: boolean;
}

/** Wyniki wyskakują w środku lotu, a Spacja to ogień i zarazem „Zatwierdź”. */
const ARM_MS = 1000;

export class ResultsScreen extends Panel {
  private results: Results | null = null;

  constructor(private readonly actions: ResultsActions) {
    super('results', PANEL_LAYER.results);
    this.root.classList.add('menu-modal');
  }

  open(results: Results): void {
    this.results = results;
    this.show('', ARM_MS);
  }

  protected build(): void {
    if (!this.results) return;
    const { msg, localId, localFaction, extras, solo } = this.results;
    const { title, params, reason } = matchOutcome(msg, localId, localFaction);
    const list = el('nav', 'menu-list');
    list.append(
      this.action('return', t(solo ? 'results.backToSolo' : 'results.backToLobby'), () => this.actions.onReturn()),
      // w pokoju ze znajomymi oznaczałoby to wyjście z niego
      ...(solo ? [this.action('replay', t('replays.watchAfterMatch'), () => this.actions.onReplay())] : []),
      this.action('leave', t(solo ? 'results.mainMenu' : 'room.leave'), () => this.actions.onLeave()),
    );
    this.body.replaceChildren(
      heading(t(title, params)),
      text('p', 'menu-results-reason', t(reason)),
      paper(false, standingsTable(msg.rows, msg.mode, localId, localFaction, extras)),
      list,
    );
  }

  protected back(): void {
    this.press(this.items[0]!);
  }

  protected backHint(): { label: MessageKey; run: () => void } {
    return { label: 'menu.hint.back', run: () => this.back() };
  }

  protected override hintButtons(): HTMLElement[] {
    return [...super.hintButtons(), keyHint(['Tab'], 'results.hideTable')];
  }
}
