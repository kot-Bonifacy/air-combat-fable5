import type { Recording, ReplaySummary } from '@air-combat/shared';
import { cycleValue } from '../menu/menu-nav';
import { ReplayTimeline } from './replay-timeline';

// Sterowanie powtórką: pauza, tempo, przewijanie i oglądany samolot. Scenę ustawia `ReplayStage`, czyli `game/watching.ts`.

export interface ReplayStage {
  /** Układa scenę od nowa dla bieżącej chwili osi czasu, bez dymu i smugaczy. */
  restage(): void;
  /** Krok gry; `quiet` = bez dźwięku. */
  step(dtS: number, quiet: boolean): void;
  /** Zatrzymuje dźwięki samolotów. */
  silence(): void;
}

export const REPLAY_SPEEDS = [0.25, 0.5, 1, 2, 4] as const;
/** Po skoku tyle [s] przed nim odgrywa się w jednej klatce, żeby dym i smugacze już wisiały w powietrzu. */
const WARM_UP_S = 2.5;
const WARM_UP_STEP_S = 1 / 30;

export class ReplaySession {
  readonly line: ReplayTimeline;
  playing = true;
  speed = 1;
  viewedId: number;
  private staged = false;

  constructor(
    recording: Recording,
    readonly summary: ReplaySummary,
    private readonly stage: ReplayStage,
  ) {
    this.line = new ReplayTimeline(recording);
    this.viewedId = summary.youId ?? -1; // widz nie leciał: `seek` wybierze pierwszego z brzegu
  }

  /** Co klatkę; oddaje, ile czasu gry minęło. */
  frame(frameDtS: number): number {
    if (!this.staged) this.seek(0, false);
    if (!this.playing) {
      this.stage.step(0, true);
      return 0;
    }
    const dtS = Math.min(frameDtS * this.speed, this.line.durationS - this.line.timeS);
    this.stage.step(dtS, false);
    if (this.line.ended) this.pause();
    // samolot gracza, który wyszedł z walki, znika
    if (!this.line.entity(this.viewedId)) this.changePilot(1);
    return dtS;
  }

  togglePlay(): void {
    if (this.playing) {
      this.pause();
      return;
    }
    if (this.line.ended) this.seek(0, false);
    this.playing = true;
  }

  /** `settle` = skok jest ostateczny, więc warto odtworzyć dym; przy ciągnięciu suwaka szkoda na to czasu. */
  seek(timeS: number, settle: boolean): void {
    const { line, stage } = this;
    const target = Math.min(line.durationS, Math.max(0, timeS));
    const from = settle ? Math.max(0, target - WARM_UP_S) : target;
    this.staged = true;
    line.seek(from);
    stage.silence();
    stage.restage();
    const steps = Math.ceil((target - from) / WARM_UP_STEP_S);
    for (let i = 0; i < steps; i++) stage.step((target - from) / steps, true);
    if (!line.entity(this.viewedId)) this.changePilot(1);
  }

  changeSpeed(step: -1 | 1): void {
    const at = REPLAY_SPEEDS.indexOf(this.speed as (typeof REPLAY_SPEEDS)[number]);
    this.speed = REPLAY_SPEEDS[Math.min(REPLAY_SPEEDS.length - 1, Math.max(0, at + step))]!;
  }

  changePilot(step: -1 | 1): void {
    const ids = this.line.entities.map((e) => e.id).sort((a, b) => a - b);
    if (ids.length > 0) this.viewedId = cycleValue(ids, this.viewedId, step);
  }

  private pause(): void {
    this.playing = false;
    this.stage.silence();
  }
}
