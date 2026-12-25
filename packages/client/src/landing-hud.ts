import {
  SERVICE_TIME_S,
  TAKEOFF_MIN_THROTTLE,
  TAKEOFF_STALL_SPEED_RATIO,
  type PlaneConfig,
  type PlaneState,
} from '@air-combat/shared';
import type { HudStatusRow } from './hud';
import { t } from './i18n';

// Wiersze HUD-u o podwoziu, obsłudze i starcie (docs/lotnisko.md, N2). W locie ze schowanym podwoziem nie ma żadnego.

const GOOD = '#8fe0a0';
const WAIT = '#ffd24a';

/** `wantDown` = klawisz G, `serviceLeftS` z `ServiceCountdown`, `nAvailG` = dostępne przeciążenie, czyli (V/przeciągnięcie)². */
export function landingRows(
  state: PlaneState,
  plane: PlaneConfig,
  wantDown: boolean,
  serviceLeftS: number | null,
  nAvailG: number,
): HudStatusRow[] {
  const rows: HudStatusRow[] = [];
  const gear = (value: string, color?: string): void => void rows.push({ label: t('hud.gear'), value, color });
  if (state.gearDown) {
    if (!wantDown) gear(t('hud.gear.upAfterTakeoff'), WAIT); // koła dźwigają samolot, schowa się samo
    else if (state.gearFrac < 1) gear(t('hud.gear.extending'), WAIT);
    else gear(t('hud.gear.down'), GOOD);
  } else if (wantDown) {
    gear(t('hud.gear.tooFast', { kmh: plane.gear.maxExtendKmh }), WAIT);
  } else if (state.gearFrac > 0) {
    gear(t('hud.gear.retracting'), WAIT);
  }
  if (serviceLeftS !== null) rows.push({ label: t('hud.service'), value: `${String(serviceLeftS)} s`, color: GOOD });
  // samolot mógłby już lecieć, ale nos jest za nisko: bez podpowiedzi gracz wyjeżdża poza pas
  if (
    state.onGround &&
    state.throttle >= TAKEOFF_MIN_THROTTLE &&
    nAvailG >= TAKEOFF_STALL_SPEED_RATIO * TAKEOFF_STALL_SPEED_RATIO
  ) {
    rows.push({ label: t('hud.takeoff'), value: t('hud.takeoff.pullUp'), color: WAIT });
  }
  return rows;
}

/**
 * Odliczanie obsługi. Snapshot niesie sam bit, więc klient liczy czas tak jak serwer (server/airfield-service.ts): pożar
 * zatrzymuje licznik, a każda inna przerwa go zeruje. Po powrocie do meczu w trakcie obsługi liczy od pełnych 30 s.
 */
export class ServiceCountdown {
  private elapsedS = 0;

  /** Zwraca pozostałe pełne sekundy albo null, gdy obsługa nie trwa. */
  update(dtS: number, servicing: boolean, onFire: boolean, standing: boolean): number | null {
    if (servicing) this.elapsedS += dtS;
    else if (!onFire || !standing) this.elapsedS = 0;
    return servicing ? Math.max(1, Math.ceil(SERVICE_TIME_S - this.elapsedS)) : null;
  }
}
