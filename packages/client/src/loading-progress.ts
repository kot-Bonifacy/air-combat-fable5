// Postęp wczytywania sceny jako jeden ułamek i to, na co się czeka. Czysta logika, bez DOM.

/** Części sceny, na które czeka ekran wczytywania; karta graficzna na końcu, bo rusza dopiero po reszcie. */
export const LOAD_STEPS = ['ground', 'forest', 'clouds', 'planes', 'graphics'] as const;
export type LoadStep = (typeof LOAD_STEPS)[number];
/** Ułamek gotowości [0..1] każdej części sceny. */
export type Loaded = Record<LoadStep, number>;

/** Udział w pasku: mniej więcej tyle trwa dana część przy pierwszym wejściu na „wysokiej”. */
const SHARE: Loaded = { ground: 0.35, forest: 0.12, clouds: 0.08, planes: 0.15, graphics: 0.3 };

export class LoadProgress {
  private start: Loaded | null = null;
  private best = 0;
  private sum = -1;
  private changedAtMs = 0;

  /** Nowe wczytywanie: liczy się tylko to, czego brakuje przy pierwszym `update`. */
  reset(): void {
    this.start = null;
    this.best = 0;
    this.sum = -1;
  }

  /** Ułamek [0..1] całości; nigdy się nie cofa, choć samolotów do wczytania może przybyć. */
  update(now: Loaded, nowMs: number): number {
    this.start ??= { ...now };
    let missing = 0;
    let done = 0;
    let sum = 0;
    for (const step of LOAD_STEPS) {
      missing += SHARE[step] * (1 - this.start[step]);
      done += SHARE[step] * Math.max(0, now[step] - this.start[step]);
      sum += now[step];
    }
    if (sum !== this.sum) {
      this.sum = sum;
      this.changedAtMs = nowMs;
    }
    this.best = Math.max(this.best, missing > 0 ? done / missing : 1);
    return this.best;
  }

  /** Od ilu [ms] nic nie doszło. */
  idleMs(nowMs: number): number {
    return this.sum < 0 ? 0 : nowMs - this.changedAtMs;
  }
}

/** Dokąd [0..1] pasek dochodzi sam, zanim karta graficzna skończy. */
const LAST_STRETCH = 0.97;

/**
 * Wypełnienie paska [0..1]. Póki pasek jest na ekranie, tylko rośnie: kolejny etap dzieli między siebie to, co zostało.
 * `visible` = ile widać teraz, bo pasek bywa w połowie własnego ruchu.
 */
export class BarLevel {
  private from = 0;
  private level = 0;
  private last = false;

  /** Pasek pojawia się pusty. */
  clear(): void {
    this.from = 0;
    this.level = 0;
    this.last = false;
  }

  /** Następny etap przy pasku, który już widać. */
  continueFrom(visible: number): void {
    this.from = visible;
    this.level = visible;
    this.last = false;
  }

  /** `last` = zostało samo przygotowanie karty graficznej, którego postępu nie znamy. */
  update(done: number, last: boolean, visible: () => number): number {
    if (this.last && !last) this.level = visible();
    this.last = last;
    this.level = Math.max(this.level, last ? LAST_STRETCH : this.from + (1 - this.from) * done);
    return this.level;
  }
}

/** Pierwsza niegotowa część; null, gdy jest już wszystko. */
export function waitingFor(now: Loaded): LoadStep | null {
  return LOAD_STEPS.find((step) => now[step] < 1) ?? null;
}
