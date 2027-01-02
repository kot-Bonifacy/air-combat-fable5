import { fpsHudRow, type HudRow } from '../hud';

/** Ping i liczba klatek na sekundę. Liczby zmieniają się rzadko, żeby nie migotały (decyzja usera 2026-06-21). */
const PING_REFRESH_S = 1;
const FPS_WINDOW_S = 0.5;

export class FrameStats {
  private frames = 0;
  private windowS = 0;
  private fps = 0;
  private pingMs = 0;
  private pingAgeS = PING_REFRESH_S; // pierwsza klatka od razu ustawia świeżą wartość

  /** Wołać co klatkę, także w menu. */
  countFrame(dtS: number): void {
    this.frames++;
    this.windowS += dtS;
    if (this.windowS < FPS_WINDOW_S) return;
    this.fps = Math.round(this.frames / this.windowS);
    this.frames = 0;
    this.windowS = 0;
  }

  /** Wołać co klatkę meczu. */
  notePing(dtS: number, rttMs: number): void {
    this.pingAgeS += dtS;
    if (this.pingAgeS < PING_REFRESH_S) return;
    this.pingAgeS = 0;
    this.pingMs = rttMs;
  }

  // Kodu pokoju, licznika zestrzeleń ani opisu klawiszy tu nie ma (życzenie usera): kod jest w poczekalni, zestrzelenia na liście
  // pilotów, a klawisze w menu „Sterowanie”.
  get rows(): HudRow[] {
    return [{ label: 'ping', value: String(this.pingMs), unit: 'ms', apart: true }, fpsHudRow(this.fps)];
  }
}
