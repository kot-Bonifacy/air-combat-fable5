// Wygaszanie obrazu przy przeciążeniu (G-LOC, decyzja 2026-06-14) i czerwienienie przy ujemnym
// G (redout, fizyka v3 L6). Model w shared (physics/g-load.ts) zwraca blackoutFactor i redoutFactor 0..1; tu zamieniamy go na
// efekt „tunelu" — czysty radialny gradient na pełnym ekranie, którego czysty
// środek kurczy się, a ciemne obrzeże gęstnieje wraz z przeciążeniem. Nigdy
// pełna czerń (cap < 1), żeby gracz nie tracił całkowicie orientacji. Tylko
// dla widoku gracza w locie; pointer-events: none — nie blokuje kursora/UI.

/** Górny limit krycia — nawet przy pełnym G-LOC zostaje wąski prześwit. */
const MAX_ALPHA = 0.94;
/** Czerwień jest jaskrawsza niż czerń, więc przy tym samym kryciu zasłania mocniej. */
const MAX_RED_ALPHA = 0.8;

export class GreyoutOverlay {
  private readonly el: HTMLElement;
  private lastFactor = -1;
  private lastRed = false;

  constructor() {
    this.el = document.createElement('div');
    this.el.style.cssText =
      'position:fixed;inset:0;z-index:6;pointer-events:none;display:none;' +
      'transition:opacity 80ms linear;';
    document.body.appendChild(this.el);
  }

  /** Oba 0..1, z fizyki; widać silniejszy z efektów. Wołać co klatkę dla widoku gracza. */
  update(blackoutFactor: number, redoutFactor = 0): void {
    const red = redoutFactor > blackoutFactor;
    const f = Math.min(1, Math.max(0, blackoutFactor, redoutFactor));
    if (red === this.lastRed && Math.abs(f - this.lastFactor) < 0.01) return; // bez przemalowań przy znikomej zmianie
    this.lastFactor = f;
    this.lastRed = red;
    if (f <= 0.01) {
      this.el.style.display = 'none';
      return;
    }
    const rgb = red ? '130,8,8' : '0,0,0';
    const alpha = ((red ? MAX_RED_ALPHA : MAX_ALPHA) * f).toFixed(2);
    const clearPct = ((1 - f) * 65).toFixed(0); // promień czystego środka — kurczy się
    const darkPct = ((1 - f) * 65 + 30).toFixed(0);
    this.el.style.background = `radial-gradient(circle at 50% 50%, rgba(${rgb},0) ${clearPct}%, rgba(${rgb},${alpha}) ${darkPct}%)`;
    this.el.style.display = 'block';
  }

  hide(): void {
    this.update(0);
  }
}
