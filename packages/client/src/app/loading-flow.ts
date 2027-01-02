import type { LoadingScreen } from '../loading-screen';
import { LoadProgress, waitingFor, type Loaded } from '../loading-progress';
import type { QualitySwitch } from './graphics';

// Ekran wczytywania stoi, aż scena jest gotowa i raz narysowana, bo pierwsza klatka potrafi zająć sekundy.

/** Tyle [ms] bez żadnego postępu i gra pokazuje się z tym, co ma; reszta dojdzie później. */
export const LOADING_STALL_MS = 12_000;

export interface LoadingHost {
  readonly screen: Pick<LoadingScreen, 'start' | 'hide' | 'setProgress'>;
  readonly quality: Pick<QualitySwitch, 'current' | 'pending' | 'apply'>;
  /** Jeszcze nie wiadomo, co wczytywać: trwa pobieranie powtórki albo serwer nie powiedział, czy wracamy do meczu. */
  readonly undecided: boolean;
  /** Co już wczytane. */
  readonly parts: Omit<Loaded, 'graphics'>;
  /** Na ekranie jest mecz albo powtórka: bez samolotów nie ma co pokazywać. */
  readonly inMatch: boolean;
  compileShaders(): Promise<unknown>;
}

export class LoadingFlow {
  private readonly progress = new LoadProgress();
  /**
   * Ostatni krok: czekanie na pliki, pasek już na ekranie, kompilacja shaderów w tle, klatka do narysowania,
   * narysowana. Pasek musi wyprzedzać pracę o klatkę, bo w jej trakcie strona się nie odmalowuje.
   */
  private step: 'waiting' | 'announced' | 'compiling' | 'drawing' | 'drawn' = 'waiting';
  /**
   * Shadery trzeba skompilować od nowa (wejście do gry, inny poziom). Na „niskiej” robi to po staremu pierwsza klatka: zysk to tylko 1 s,
   * a po wspólnej kompilacji menu na Radeonie z procesora rysowało się zwykle o 1,2 ms dłużej.
   */
  private shadersCold = true;

  constructor(private readonly host: LoadingHost) {}

  /** Pokazuje ekran wczytywania; `advance` sam go zdejmie. */
  start(): void {
    this.host.screen.start();
    this.progress.reset();
    this.step = 'waiting';
  }

  /** Wołać po każdej przebudowie sceny na inny poziom grafiki. */
  noteNewShaders(): void {
    this.shadersCold = true;
  }

  /** Wołać co klatkę, dopóki widać ekran wczytywania. Zwraca, czy tę klatkę narysować. */
  advance(nowMs: number): boolean {
    const { host } = this;
    if (this.step === 'drawn') {
      host.screen.hide();
      return true;
    }
    if (host.quality.pending) {
      // pasek musi być na ekranie, zanim przebudowa wyspy zatrzyma stronę
      if (this.step === 'announced') {
        host.quality.apply();
        this.step = 'waiting';
      } else {
        this.step = 'announced';
      }
      return false;
    }
    if (host.undecided) return false;
    const loaded: Loaded = { ...host.parts, graphics: 0 };
    const done = this.progress.update(loaded, nowMs);
    const stalled = this.progress.idleMs(nowMs) > LOADING_STALL_MS;
    const missing = waitingFor(loaded);
    host.screen.setProgress(done, missing === 'graphics');
    switch (this.step) {
      case 'waiting':
        if (missing === 'graphics' || (stalled && (!host.inMatch || loaded.planes === 1))) this.step = 'announced';
        return false;
      case 'announced':
        if (!this.shadersCold || host.quality.current === 'low' || stalled) {
          this.step = 'drawn';
          this.shadersCold = false;
          return true;
        }
        this.step = 'compiling';
        this.shadersCold = false;
        host.compileShaders().then(this.shadersReady, this.shadersReady);
        return false;
      case 'compiling':
        if (stalled) this.step = 'drawing'; // karta nie odpowiada: skompiluje klatka
        return false;
      case 'drawing':
        this.step = 'drawn';
        return true;
    }
  }

  private readonly shadersReady = (): void => {
    if (this.step === 'compiling') this.step = 'drawing';
  };
}
