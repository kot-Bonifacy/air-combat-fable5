// Nakładka decyzji gracza po zestrzeleniu w powietrzu (faza 7+). Gdy samolot gracza
// staje się spadającym wrakiem, gracz może NIM STEROWAĆ (klawiatura) albo kliknąć
// jedną z akcji: przejść w tryb obserwatora (jeśli walczą jeszcze sojusznicze
// maszyny) lub zakończyć misję. Czysty DOM/CSS u dołu ekranu, pod ekranem wyniku
// (z-index niższy niż menu), pointer-events: auto — kursor jest wolny (wrak sterowany
// klawiaturą), więc przyciski są klikalne.

import { onLangChange, t } from './i18n';

function styleActionButton(b: HTMLButtonElement, accent: string): void {
  b.style.cssText =
    'font:600 15px/1 monospace;padding:11px 20px;margin:0 6px;cursor:pointer;' +
    `color:#eef;background:rgba(20,32,46,0.92);border:1px solid ${accent};border-radius:6px;`;
}

export class DownedOverlay {
  private readonly root: HTMLElement;
  private readonly spectateBtn: HTMLButtonElement;
  /** Tytuł nakładki — zależny od przyczyny śmierci (ZESTRZELONY / KOLIZJA / ROZBITY), ustawiany w show(). */
  private readonly title: HTMLElement;
  /** Podpowiedź o sterowaniu spadającym wrakiem — chowana, gdy nie ma czym sterować (rozbicie/kolizja
   *  prosto w ziemię, alive→dead bez fazy 'dying'). */
  private readonly hint: HTMLElement;
  private readonly standingsBtn: HTMLButtonElement;
  private readonly endBtn: HTMLButtonElement;

  constructor(onSpectate: () => void, onStandings: () => void, onEnd: () => void) {
    this.root = document.createElement('div');
    this.root.style.cssText =
      'position:fixed;left:50%;bottom:14%;transform:translateX(-50%);z-index:8;' +
      'display:none;flex-direction:column;align-items:center;gap:10px;' +
      'font-family:monospace;text-align:center;pointer-events:auto;';

    const title = document.createElement('div');
    title.style.cssText =
      'font:700 20px/1 monospace;color:#ff6a4a;letter-spacing:2px;' +
      'text-shadow:0 0 12px rgba(255,90,60,0.6);';
    this.title = title;

    const hint = document.createElement('div');
    hint.style.cssText = 'font:12px monospace;color:#9ab;';
    this.hint = hint;

    const buttons = document.createElement('div');
    buttons.style.cssText = 'display:flex;justify-content:center;';

    this.spectateBtn = document.createElement('button');
    styleActionButton(this.spectateBtn, '#4a8c6c');
    this.spectateBtn.addEventListener('click', onSpectate);

    this.standingsBtn = document.createElement('button');
    styleActionButton(this.standingsBtn, '#4a6c8c');
    this.standingsBtn.addEventListener('click', onStandings);

    this.endBtn = document.createElement('button');
    styleActionButton(this.endBtn, '#8c4a4a');
    this.endBtn.addEventListener('click', onEnd);

    buttons.append(this.spectateBtn, this.standingsBtn, this.endBtn);
    this.root.append(title, hint, buttons);
    document.body.appendChild(this.root);
    this.applyStaticTexts();
    onLangChange(() => this.applyStaticTexts());
  }

  /** Ustawia/odświeża teksty stałe (podpowiedź + przyciski + domyślny tytuł). Tytuł jest i tak
   *  nadpisywany komunikatem śmierci w show(), ale ustawiamy sensowny default. */
  private applyStaticTexts(): void {
    this.title.textContent = t('death.shotDown');
    this.hint.textContent = t('downed.hint');
    this.spectateBtn.textContent = t('downed.spectate');
    this.standingsBtn.textContent = t('downed.scoreboard');
    this.endBtn.textContent = t('downed.end');
  }

  /** Pokazuje nakładkę; `canSpectate` decyduje, czy dostępny jest tryb obserwatora.
   *  `title` to komunikat śmierci wg przyczyny (ZESTRZELONY / KOLIZJA / ROZBITY).
   *  `wreck`: `flyable` = wrakiem da się sterować, `spinning` = bez skrzydła, więc działa tylko broń,
   *  `none` = rozbicie/kolizja prosto w ziemię, bez spadającego wraku (podpowiedź schowana). */
  show(canSpectate: boolean, title: string, wreck: 'flyable' | 'spinning' | 'none'): void {
    this.title.textContent = title;
    this.hint.style.display = wreck === 'none' ? 'none' : 'block';
    this.hint.textContent = t(wreck === 'spinning' ? 'downed.hintSpinning' : 'downed.hint');
    this.spectateBtn.style.display = canSpectate ? 'inline-block' : 'none';
    this.root.style.display = 'flex';
  }

  hide(): void {
    this.root.style.display = 'none';
  }
}
