import { ASSIST_POINTS, EMPLACEMENT_POINTS, KILL_POINTS, ZONE_POINTS_PER_SECOND } from '../constants';

// Punkty w tabeli wyników (pilota i drużyny). Wiersze tabeli składa klient (menu/score-table.ts).
//
// Strefa jest własnością FRAKCJI (wspólna dla skrzydłowych). Świadoma decyzja: w punktach
// pilota doliczamy ją KAŻDEMU członkowi drużyny, a w wyniku drużyny liczymy ją RAZ, więc suma
// punktów pilotów drużyny ≠ punkty drużyny. To celowe (dwa różne widoki), nie błąd zaokrąglenia.

/**
 * Punkty = zestrzelenia · KILL_POINTS + asysty · ASSIST_POINTS + zniszczone stanowiska · EMPLACEMENT_POINTS
 * + sekundy strefy · ZONE_POINTS_PER_SECOND. `groundKills` domyślnie 0 (zgodność wstecz wywołań).
 */
export function scorePoints(kills: number, assists: number, zoneSeconds: number, groundKills = 0): number {
  return (
    kills * KILL_POINTS +
    assists * ASSIST_POINTS +
    groundKills * EMPLACEMENT_POINTS +
    zoneSeconds * ZONE_POINTS_PER_SECOND
  );
}
