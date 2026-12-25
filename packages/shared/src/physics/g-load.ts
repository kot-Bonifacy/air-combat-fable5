import type { PlaneConfig } from '../planes/loader';

// Tolerancja przeciążenia pilota / G-LOC (decyzja 2026-06-14): bez kombinezonu
// przeciążeniowego pilot Bitwy o Anglię szarzeje już przy ~4 G, a UTRZYMYWANIE
// wysokiego G prowadzi do utraty wzroku/przytomności po kilku sekundach. Bez tego
// model pozwalał trzymać strukturalne nMaxG dowolnie długo — „max zawracanie" było
// za mocne (weryfikacja 2026-06-14). Modelujemy malejącą REZERWĘ fizjologiczną:
//   • chwilowe szarpnięcie do nMaxG zostaje dozwolone (zakręt INSTANTANEOUS),
//   • ale SUFIT ciągnięcia opada ku onsetG, gdy gracz trzyma wysokie G — pilot
//     instynktownie odpuszcza do G, które jeszcze wytrzymuje (likwiduje wieczny
//     max zakręt); jednocześnie obraz szarzeje (sygnał dla gracza),
//   • po zejściu poniżej onsetG rezerwa (i wzrok) wracają.
// Symetria z maszyną przeciągnięcia (stall.ts): stan + bufor efektów per tick.
// Ujemne G (pchanie, fizyka v3 L6) działa lustrzanie z własną rezerwą: niższy próg `redoutOnsetG`, a zamiast
// szarzenia czerwienienie obrazu. Tempo odbudowy i próg efektu są wspólne. Dotyczy gracza I botów (oba idą przez pilotStep).

export interface GLoadEffects {
  /** Rezerwa fizjologiczna 0..1 (1 = świeży pilot, →0 = na granicy zaciemnienia). */
  reserve: number;
  /** Bieżący SUFIT dodatniego przeciążenia [G] po uwzględnieniu zmęczenia G. */
  gLimitG: number;
  /**
   * Przeciążenie faktycznie wyciągnięte w tym ticku [G] = min(żądane-po-kopercie,
   * gLimitG) dla dodatniego, max(żądane, negativeLimitG) dla ujemnego. To ono idzie w siłę nośną.
   */
  nLimitedG: number;
  /** Intensywność zaciemnienia obrazu 0..1 (greyout → blackout) — dla klienta. */
  blackoutFactor: number;
  /** Rezerwa na ujemne G 0..1. */
  negativeReserve: number;
  /** Intensywność czerwienienia obrazu 0..1 (redout) — dla klienta. */
  redoutFactor: number;
}

/** Bufor efektów świeżego pilota; gLimitG/nLimitedG nadpisywane w pierwszym ticku. */
export function createGLoadEffects(): GLoadEffects {
  return { reserve: 1, gLimitG: 1, nLimitedG: 1, blackoutFactor: 0, negativeReserve: 1, redoutFactor: 0 };
}

/** Stan maszyny do zapisu i przywrócenia (część HiddenPilotState). */
export interface GLoadState {
  gReserve: number;
  negativeGReserve: number;
}

/** Efekt obrazu 0..1 z rezerwy: zero powyżej `threshold`, pełny przy pustej. */
function visionLoss(reserve: number, threshold: number): number {
  return reserve >= threshold ? 0 : (threshold - reserve) / threshold;
}

export class GLoadMachine {
  /** Rezerwa fizjologiczna [0..1]; spada przy G > onsetG, wraca poniżej. */
  private reserve = 1;
  /** Osobna rezerwa na ujemne G; spada przy G < redoutOnsetG. */
  private negativeReserve = 1;

  /** Po (re)spawnie: świeży pilot. */
  reset(): void {
    this.reserve = 1;
    this.negativeReserve = 1;
  }

  /** Cały stan maszyny to dwie rezerwy — para zapis/przywrócenie dla historii predyktora klienta. */
  saveState(out: GLoadState): void {
    out.gReserve = this.reserve;
    out.negativeGReserve = this.negativeReserve;
  }

  restoreState(from: GLoadState): void {
    this.reserve = from.gReserve;
    this.negativeReserve = from.negativeGReserve;
  }

  /** Sufit dodatniego przeciążenia [G] z bieżącej rezerwy: pełna → nMaxG (chwilowe G), pusta → onsetG. */
  limitG(plane: PlaneConfig): number {
    const { onsetG } = plane.gTolerance;
    return onsetG + this.reserve * (plane.nMaxG - onsetG);
  }

  /** Granica ujemnego przeciążenia [G]: pełna rezerwa → nMinG, pusta → redoutOnsetG. */
  negativeLimitG(plane: PlaneConfig): number {
    const { redoutOnsetG } = plane.gTolerance;
    return redoutOnsetG + this.negativeReserve * (plane.nMinG - redoutOnsetG);
  }

  /**
   * Jeden tick. `nClampedG` = przeciążenie po kopercie (struktura + n_avail),
   * PRZED limitem od pilota. Metoda liczy granice z bieżących rezerw, obcina do
   * nich G, zużywa rezerwę proporcjonalnie do
   * nadwyżki FAKTYCZNIE wyciągniętego G ponad onsetG, a poniżej onsetG ją
   * odbudowuje. Wynik (sufit, n po limicie, zaciemnienie) zapisuje do `effects`.
   */
  update(nClampedG: number, plane: PlaneConfig, dtS: number, effects: GLoadEffects): GLoadEffects {
    const cfg = plane.gTolerance;
    const gLimitG = this.limitG(plane); // z rezerwy SPRZED zużycia
    const nLimitedG = Math.min(gLimitG, Math.max(this.negativeLimitG(plane), nClampedG));

    // rezerwa ZAWSZE częściowo wraca, a nadwyżka G ją zżera. Równowaga przy
    // utrzymywanym wysokim G to TRWAŁE CZĘŚCIOWE szarzenie (sufit ~ onsetG +
    // recovery·toleranceGS), nie pełna ślepota — fizjologicznie sensowniej niż
    // sufit zatrzaśnięty na onsetG przy rezerwie 0 (artefakt „czerń na zawsze").
    this.reserve += cfg.recoveryRatePerS * dtS;
    const excessG = nLimitedG - cfg.onsetG;
    if (excessG > 0) this.reserve -= (excessG / cfg.toleranceGS) * dtS;
    this.reserve = this.reserve < 0 ? 0 : this.reserve > 1 ? 1 : this.reserve;

    const pushG = Math.max(0, cfg.redoutOnsetG - nLimitedG);
    this.negativeReserve += (cfg.recoveryRatePerS - pushG / cfg.redoutToleranceGS) * dtS;
    this.negativeReserve = Math.min(1, Math.max(0, this.negativeReserve));

    effects.reserve = this.reserve;
    effects.gLimitG = gLimitG;
    effects.nLimitedG = nLimitedG;
    // zaciemnienie zaczyna się dopiero przy realnie niskiej rezerwie (greyoutReserve)
    effects.blackoutFactor = visionLoss(this.reserve, cfg.greyoutReserve);
    effects.negativeReserve = this.negativeReserve;
    effects.redoutFactor = visionLoss(this.negativeReserve, cfg.greyoutReserve);
    return effects;
  }
}
