import { GRAVITY_MS2, MS_TO_KMH } from '../constants';
import { airDensityKgM3, dynamicPressurePa, tasToIasMs } from '../physics/atmosphere';
import { maxRollRateRadS, nAvailG, peakRollRateRadS, pitchAuthorityFrac } from '../physics/envelope';
import type { PlaneConfig } from '../planes/loader';

// Prognoza wyprowadzenia z nurkowania dla unikania ziemi przez boty (fizyka v3, U5). Stały horyzont czasu
// nie widzi najgroźniejszego przypadku: samolot na plecach przyspiesza, lotki sztywnieją z prędkością i obrót,
// który teraz trwałby 4 s, trwa kilkanaście.

const STEP_S = 0.25;
const MAX_STEPS = 80;
/** Czas, zanim bot zacznie manewr: decyzje 10 Hz i wygładzanie żądań [s]; bezwładność samolotu dochodzi osobno. */
const REACTION_S = 0.5;
/** Przechył, przy którym instruktor już ciągnie [rad]. */
const PULL_BANK_RAD = 0.5;
/** Część dostępnej nośnej użyta w wyrwaniu (instruktor zatrzymuje się na 0,85). */
const PULL_CL_FRAC = 0.8;
/** Gaz zdjęty, gdy lotki dają mniej niż ta część szczytu krzywej. */
const STIFF_ROLL_FRAC = 0.6;

/**
 * Wysokość [m], jaką straci samolot, jeśli zacznie wyprowadzać teraz: obrót nośną ku górze najkrótszą drogą, potem
 * ciągnięcie na granicy tolerancji pilota aż do lotu poziomego. Silnik pominięty (w nurkowaniu gaz zdjęty).
 */
export function pullOutLossM(
  plane: PlaneConfig,
  altitudeM: number,
  speedMs: number,
  verticalSpeedMs: number,
  bankRad: number,
): number {
  if (verticalSpeedMs >= 0 || speedMs < 1) return 0;
  const rhoKgM3 = airDensityKgM3(altitudeM);
  let v = speedMs;
  let pathRad = Math.asin(Math.max(-1, verticalSpeedMs / speedMs));
  let bank = Math.abs(bankRad);
  let lossM = 0;
  // v3 L4: beczka i przeciążenie narastają ze stałą czasową, więc obrót zaczyna się później o ich sumę
  const startS = REACTION_S + plane.rollResponseTauS + plane.pitchResponseTauS;
  for (let i = 0; i < MAX_STEPS && pathRad < 0; i++) {
    const qPa = dynamicPressurePa(rhoKgM3, v);
    const iasMs = tasToIasMs(v, rhoKgM3);
    if (i * STEP_S >= startS) bank = Math.max(0, bank - maxRollRateRadS(iasMs, plane) * STEP_S);
    // zanim skrzydła wrócą, instruktor trzyma nośną bazową cosφ: tor dalej opada
    const pullG =
      bank > PULL_BANK_RAD
        ? Math.cos(bank)
        : Math.min(
            PULL_CL_FRAC * nAvailG(qPa, plane),
            plane.nMaxG * pitchAuthorityFrac(iasMs, plane),
            plane.gTolerance.onsetG,
          );
    lossM -= v * Math.sin(pathRad) * STEP_S;
    const dragMs2 = (qPa * plane.wingAreaM2 * plane.cd0) / plane.massKg;
    const pathRateRadS = ((pullG * Math.cos(bank) - Math.cos(pathRad)) * GRAVITY_MS2) / v;
    v = Math.max(1, v + (-GRAVITY_MS2 * Math.sin(pathRad) - dragMs2) * STEP_S);
    pathRad = Math.max(-Math.PI / 2, pathRad + pathRateRadS * STEP_S);
  }
  return lossM;
}

/** Lotki sztywne od PRĘDKOŚCI: poniżej progu i na opadającej części krzywej (przy małej prędkości też są słabe). */
export function aileronsStiffened(iasMs: number, plane: PlaneConfig): boolean {
  return (
    iasMs * MS_TO_KMH > peakRollIasKmh(plane) &&
    maxRollRateRadS(iasMs, plane) < STIFF_ROLL_FRAC * peakRollRateRadS(plane)
  );
}

function peakRollIasKmh(plane: PlaneConfig): number {
  let best = plane.rollRateCurve[0];
  for (const point of plane.rollRateCurve) if (!best || point[1] > best[1]) best = point;
  return best ? best[0] : 0;
}
