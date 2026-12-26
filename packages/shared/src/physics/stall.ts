import { Vector3 } from 'three';
import { getRight } from '../math/frame';
import type { PlaneConfig } from '../planes/loader';
import type { PlaneState } from './state';

// Maszyna stanów przeciągnięcia (fizyka-lotu.md rozdz. 6.5):
// normal → buffet → stalled, z wing dropem po przetrzymaniu przeciągnięcia.
// Wejściem jest clRatio = n_demand/n_avail (równoważnie |Cl wymagany|/clMax);
// progi działają na |clRatio| (znak nieistotny — przeciągnięcie ujemne, czyli
// pchanie, wykrywane symetrycznie). Maszyna celowo NIE wymusza obrotu nosa:
// wyjście z przeciągnięcia jest naturalne — obcięcie Cl do clMax (n→n_avail
// w kopercie) sprawia, że nośna nie utrzymuje toru, tor (a za nim nos) opada,
// a pilot odzyskuje prędkość nurkując.
//
// Głębokość przeciągnięcia `depth` 0..1 (fizyka v3 L4) to udział oderwanych strug: narasta, gdy pilot żąda
// więcej, niż daje skrzydło, i zanika po oddaniu steru, więc wejście i wyjście nie dzieją się w jednym ticku.
// Skaluje opór oderwania, osłabienie lotek i tempo zwału. Nośna zostaje na clMax: karą za ciągnięcie do oporu
// jest energia, nie wolniejszy zakręt (decyzja D2).

const DEG_TO_RAD = Math.PI / 180;

export type StallPhase = 'normal' | 'buffet' | 'stalled';

/** Głębokość, od której samolot uznajemy za przeciągnięty (faza, HUD, odliczanie do zwału). */
const STALLED_DEPTH = 0.35;
/** Poniżej tej głębokości opływ jest w pełni przyklejony: bez tego zanik wykładniczy nigdy by się nie skończył. */
const MIN_DEPTH = 1e-3;

export interface StallEffects {
  phase: StallPhase;
  /** Głębokość przeciągnięcia 0..1: udział oderwanych strug (mnoży opór oderwania). */
  depth: number;
  /** 0..1 — narasta liniowo od progu buffetu do progu przeciągnięcia (drganie kamery/HUD). */
  buffetIntensity: number;
  /** Mnożnik żądania roll pilota (utrata sterowności lotek w przeciągnięciu). */
  aileronFactor: number;
  /** Wing drop [rad/s] — powolny przewrót po wingDropDelayS, w stronę z `wingDropDirection`. */
  rollRateOffsetRadS: number;
}

export function createStallEffects(): StallEffects {
  return {
    phase: 'normal',
    depth: 0,
    buffetIntensity: 0,
    aileronFactor: 1,
    rollRateOffsetRadS: 0,
  };
}

/** Sinus kąta ślizgu / przechyłu, poniżej którego kierunek uznajemy za nieokreślony (0,5° i 1°).
 *  To próg szumu, nie strojenie: musi być większy od kwantyzacji snapshotu, żeby klient i serwer
 *  przy locie prawie symetrycznym nie wybrały przeciwnych stron. */
const SLIP_DEADBAND_SIN = Math.sin(0.5 * DEG_TO_RAD);
const BANK_DEADBAND_SIN = Math.sin(1 * DEG_TO_RAD);

const scratchRight = new Vector3();

/**
 * Które skrzydło opadnie: −1 lewe, +1 prawe. Decyduje ślizg (opada skrzydło zawietrzne, przeciwne do
 * kierunku ślizgu), przy locie bez ślizgu przechył (opada niższe), a przy symetrycznym moment śmigła.
 * Czysta funkcja stanu, NIE losowanie: klient odtwarza przeciągnięcie przy każdym snapshocie i musi
 * za każdym razem dostać tę samą stronę co serwer (docs/fizyka-v3-poprawki.md, U1).
 */
export function wingDropDirection(state: PlaneState, plane: PlaneConfig): -1 | 1 {
  getRight(state.orientation, scratchRight);
  const speedMs = state.velocity.length();
  const slipSin = speedMs > 0 ? state.velocity.dot(scratchRight) / speedMs : 0;
  if (Math.abs(slipSin) > SLIP_DEADBAND_SIN) return slipSin > 0 ? -1 : 1;
  if (Math.abs(scratchRight.y) > BANK_DEADBAND_SIN) return scratchRight.y > 0 ? -1 : 1;
  return plane.propEffect.rollBiasMaxRadS > 0 ? 1 : -1;
}

/** Stan maszyny przeciągnięcia do zapisu i przywrócenia (historia predyktora klienta). */
export interface StallState {
  phase: StallPhase;
  depth: number;
  stalledTimeS: number;
  /** Strona zwału: −1 lewe skrzydło, +1 prawe; 0 = jeszcze nie było przeciągnięcia. */
  wingDropSign: number;
}

export function createStallState(): StallState {
  return { phase: 'normal', depth: 0, stalledTimeS: 0, wingDropSign: 0 };
}

export class StallMachine {
  private phase: StallPhase = 'normal';
  private depth = 0;
  private stalledTimeS = 0;
  /** Strona zwału ustalona przy wejściu w przeciągnięcie, stała do wyjścia. */
  private wingDropSign = 0;

  /** Po (re)spawnie: opływ przyklejony. */
  reset(): void {
    this.phase = 'normal';
    this.depth = 0;
    this.stalledTimeS = 0;
    this.wingDropSign = 0;
  }

  saveState(out: StallState): void {
    out.phase = this.phase;
    out.depth = this.depth;
    out.stalledTimeS = this.stalledTimeS;
    out.wingDropSign = this.wingDropSign;
  }

  restoreState(from: StallState): void {
    this.phase = from.phase;
    this.depth = from.depth;
    this.stalledTimeS = from.stalledTimeS;
    this.wingDropSign = from.wingDropSign;
  }

  /**
   * Jeden tick maszyny. `clRatio` = n_demand/n_avail (równoważnie |Cl wymagany|
   * /clMax); liczy się tylko |clRatio| — znak (kierunek przeciągnięcia) nie
   * wpływa już na wynik. `dropDirection` (z `wingDropDirection`) jest brany pod uwagę
   * tylko w ticku wejścia w przeciągnięcie. Wynik zapisywany do `effects`.
   */
  update(
    clRatio: number,
    dropDirection: -1 | 1,
    plane: PlaneConfig,
    dtS: number,
    effects: StallEffects,
  ): StallEffects {
    const stall = plane.stall;
    const ratioAbs = Math.abs(clRatio);

    const separating = ratioAbs > 1;
    const tauS = separating ? stall.onsetTauS : stall.recoveryTauS;
    this.depth += ((separating ? 1 : 0) - this.depth) * -Math.expm1(-dtS / tauS);
    if (!separating && this.depth < MIN_DEPTH) this.depth = 0;

    const stalledNow = this.depth >= STALLED_DEPTH;
    if (stalledNow && this.phase !== 'stalled') {
      this.stalledTimeS = 0;
      this.wingDropSign = dropDirection;
    }
    const buffeting = this.depth > 0 || ratioAbs >= stall.buffetOnsetRatio;
    this.phase = stalledNow ? 'stalled' : buffeting ? 'buffet' : 'normal';
    this.stalledTimeS = stalledNow ? this.stalledTimeS + dtS : 0;

    // drgania: przed przeciągnięciem z zapasu do clMax, po oddaniu steru z tego, ile strug jest jeszcze oderwanych
    const byRatio = Math.max(0, (ratioAbs - stall.buffetOnsetRatio) / (1 - stall.buffetOnsetRatio));
    effects.phase = this.phase;
    effects.depth = this.depth;
    effects.buffetIntensity = Math.min(1, Math.max(byRatio, this.depth / STALLED_DEPTH));
    effects.aileronFactor = 1 - (1 - stall.aileronEffectiveness) * this.depth;
    // bez wymuszonego nose dropu — nos opada naturalnie za torem (obcięty Cl);
    // jedyny "twardy" skutek to wing drop po przetrzymaniu przeciągnięcia
    effects.rollRateOffsetRadS =
      this.stalledTimeS > stall.wingDropDelayS
        ? this.wingDropSign * stall.wingDropRateDegS * DEG_TO_RAD * this.depth
        : 0;
    return effects;
  }
}
