/**
 * Rozkłada trafienia we własny samolot w czasie: serwer przysyła je paczkami co 33 ms, więc zagrane od razu
 * zlałyby się w jeden przesterowany trzask. Nadmiar ponad `maxDelayS` przepada.
 */
export class HitSpacing {
  private nextS = 0;

  constructor(
    private readonly gapS: number,
    private readonly maxDelayS: number,
  ) {}

  /** Opóźnienie [s] kolejnego uderzenia albo null, gdy jest ich już za dużo. */
  delay(nowS: number, random: () => number = Math.random): number | null {
    const delayS = Math.max(0, this.nextS - nowS);
    if (delayS > this.maxDelayS) return null;
    this.nextS = nowS + delayS + this.gapS * (0.7 + 0.6 * random());
    return delayS;
  }
}
