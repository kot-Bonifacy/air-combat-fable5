import type { GameMap, KillCause, LifePhase, PlaneConfig, PlaneState } from '@air-combat/shared';
import { landingCrashReason } from '../landing-guide';
import { createInterpolatedState } from '../net/interpolation';

// Strata własnego samolotu: co się stało, kogo gracz potem ogląda i kiedy wolno pokazać wyniki.

/** Wyniki zasłoniłyby upadek, więc czekają tyle [s] od uderzenia wraku w ziemię albo wodę. */
export const RESULTS_AFTER_IMPACT_S = 5;

export class OwnDeath {
  /** `wreck` = samolot spada albo już leży, a gracz widzi pasek z wyborem; `spectating` = wybrał tryb obserwatora. */
  state: 'none' | 'wreck' | 'spectating' = 'none';
  /** Spadającym wrakiem da się sterować; rozbity prosto o ziemię nie ma czym. */
  flyableWreck = true;
  cause: KillCause | null = null;
  /** Strefa, która najpewniej zabiła („SILNIK”, „POŻAR”); null = żadna nie była krytyczna. */
  module: string | null = null;
  /** Dlaczego lądowanie skończyło się rozbiciem; null = to nie było lądowanie. */
  landingCrash: string | null = null;
  private life: LifePhase = 'alive';
  /** Rozbicie kasuje `onGround`, więc pamiętamy je z poprzedniej klatki. */
  private wasOnGround = false;
  private sinceImpactS: number | null = null;

  /** Serwer podał przyczynę; przychodzi chwilę po tym, jak stratę pokazała już predykcja. */
  noteKill(cause: KillCause, module: string | null): void {
    this.cause = cause;
    this.module = module;
  }

  /** Wołać co klatkę po ruchu samolotu. */
  update(dtS: number, state: PlaneState, plane: PlaneConfig, map: GameMap): 'lost' | 'respawned' | null {
    const before = this.life;
    const { life } = state;
    let change: 'lost' | 'respawned' | null = null;
    if (before === 'alive' && life === 'dying') {
      change = this.lose(true);
    } else if (before === 'alive' && life === 'dead') {
      this.cause ??= 'ground';
      this.landingCrash = landingCrashReason(state, plane, map, this.wasOnGround);
      change = this.lose(false);
    } else if (life === 'alive' && before !== 'alive') {
      this.state = 'none';
      this.cause = this.module = this.landingCrash = null;
      change = 'respawned';
    }
    this.life = life;
    this.wasOnGround = state.onGround;
    this.sinceImpactS = life === 'dead' ? (this.sinceImpactS ?? 0) + dtS : null;
    return change;
  }

  /** Nic już nie spada: zwycięzca w locie i dawno rozbity widzą wyniki od razu. */
  get settled(): boolean {
    return this.life !== 'dying' && (this.sinceImpactS === null || this.sinceImpactS >= RESULTS_AFTER_IMPACT_S);
  }

  private lose(flyableWreck: boolean): 'lost' {
    this.state = 'wreck';
    this.flyableWreck = flyableWreck;
    return 'lost';
  }
}

/** Samolot oglądany po stracie własnego. */
export class Spectator {
  /** Położenie z tej klatki, dla kamery; ważne tylko przy `valid`. */
  readonly pose = createInterpolatedState();
  valid = false;
  private chosen: number | null = null;

  constructor(
    private readonly planes: Iterable<{ readonly id: number }>,
    private readonly canWatch: (id: number) => boolean,
  ) {}

  /** Wybrany, dopóki da się go oglądać, potem pierwszy z brzegu; null = nie ma kogo. */
  get targetId(): number | null {
    if (this.chosen === null || !this.canWatch(this.chosen)) this.chosen = this.first();
    return this.chosen;
  }

  get count(): number {
    let n = 0;
    for (const { id } of this.planes) if (this.canWatch(id)) n++;
    return n;
  }

  forget(): void {
    this.chosen = null;
  }

  /** Następny według numeru, w kółko. */
  next(): void {
    const ids: number[] = [];
    for (const { id } of this.planes) if (this.canWatch(id)) ids.push(id);
    ids.sort((a, b) => a - b);
    const at = this.chosen === null ? -1 : ids.indexOf(this.chosen);
    this.chosen = ids[(at + 1) % ids.length] ?? null;
  }

  private first(): number | null {
    for (const { id } of this.planes) if (this.canWatch(id)) return id;
    return null;
  }
}
