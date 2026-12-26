import { heading, text } from './menu-parts';
import { PANEL_LAYER, Panel } from './panel';

// Komunikat na cały ekran: utrata połączenia, brak WebGL.

export interface Message {
  title: string;
  text: string;
  /** Bez przycisku komunikat czeka, aż zdejmie go gra. */
  action?: { label: string; run: () => void };
}

/** Komunikat może wyskoczyć w środku walki, a Spacja to ogień i zarazem „Zatwierdź”. */
const ARM_MS = 1000;

export class MessageScreen extends Panel {
  private message: Message | null = null;

  constructor() {
    super('message', PANEL_LAYER.message);
    this.root.classList.add('menu-modal');
  }

  /** null chowa. Tanie, gdy nic się nie zmieniło, więc można wołać co klatkę. */
  set(message: Message | null): void {
    const old = this.message;
    this.message = message;
    if (!message) this.hide();
    else if (old?.title !== message.title || old.action?.label !== message.action?.label) this.show('', ARM_MS);
    else if (old.text !== message.text) this.render(); // odliczanie, bez ponownej animacji
  }

  protected build(): void {
    const { message } = this;
    if (!message) return;
    this.body.replaceChildren(heading(message.title), text('p', 'menu-text', message.text));
    const { action } = message;
    if (action) this.body.append(this.action('action', action.label, action.run));
  }

  protected back(): void {
    // nie ma dokąd wrócić
  }

  protected backHint(): null {
    return null;
  }
}
