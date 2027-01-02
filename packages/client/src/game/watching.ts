import type { PerspectiveCamera } from 'three';
import {
  MS_TO_KMH,
  airDensityKgM3,
  planeLabelOf,
  readRecording,
  tasToIasMs,
  type EntitySnapshot,
  type ReplaySummary,
  type StandingsMessage,
} from '@air-combat/shared';
import type { PlayState, ViewControl } from '../controls/view-control';
import type { KillFeed } from '../hud/kill-feed';
import type { OwnHud } from '../hud/own-hud';
import type { HudOverlays } from '../hud/overlays';
import { pilotColorCss, type Pilots } from '../hud/standings-view';
import { t } from '../i18n';
import { difficultyLabelOf } from '../labels';
import { createInterpolatedState } from '../net/interpolation';
import type { LiveView } from '../replay/live-view';
import { ReplayBar } from '../replay/replay-bar';
import { replayMarks } from '../replay/replay-marks';
import { ReplaySession, type ReplayStage } from '../replay/replay-session';
import { LiveBar, type WatchControls, type WatchState } from '../replay/watch-bar';
import type { BattleEvents } from './battle-events';
import type { Battlefield } from './battlefield';
import type { Match } from './match';
import { secondaryAmmoMaxOf } from './own-plane';

// Gracz ogląda: mecz na żywo bez własnego samolotu (docs/obserwator-i-5v5.md) albo powtórkę (docs/bot-as-v3.md, T6). Panel na dole,
// kamera i HUD oglądanego samolotu są te same, a powtórka dokłada do tego oś czasu i układanie sceny po skoku.

export interface WatchingHost {
  readonly play: PlayState;
  readonly camera: PerspectiveCamera;
  /** Element z obrazem gry: przeciąganie po nim obraca widok. */
  readonly canvas: HTMLElement;
  readonly view: ViewControl;
  readonly field: Battlefield;
  readonly events: BattleEvents;
  readonly pilots: Pilots;
  readonly ownHud: OwnHud;
  readonly overlays: HudOverlays;
  readonly killFeed: KillFeed;
  /** Dopóki ekran wczytywania zasłania obraz, powtórka czeka. */
  readonly loading: { readonly visible: boolean };
  applyStandings(msg: StandingsMessage): void;
}

const percent = (frac: number): number => Math.round(frac * 100);

export class Watching {
  private liveBar: LiveBar | null = null;
  private replayBar: ReplayBar | null = null;
  /** Położenie oglądanego samolotu z tej klatki. */
  private readonly pose = createInterpolatedState();

  constructor(private readonly host: WatchingHost) {
    const { play, canvas } = host;
    window.addEventListener(
      'pointermove',
      (e) => {
        const dragged = (e.buttons & 1) !== 0 && e.target === canvas;
        const { match } = play;
        if (match && !match.own && match.cameraMode === 'pościgowa' && dragged) this.setCamera(match, 'orbitalna');
      },
      { capture: true }, // przed OrbitCamera, żeby ten sam ruch już obracał
    );
  }

  /** Wołać po wejściu do meczu na żywo. */
  startLive(view: LiveView, exit: () => void): void {
    this.liveBar = new LiveBar(this.controls((step) => view.changePilot(step), exit));
    this.open((id) => (view.viewedId = id));
  }

  /** Odtwarzacz z pliku; uszkodzony plik to wyjątek. */
  readReplay(summary: ReplaySummary, file: Uint8Array): ReplaySession {
    return new ReplaySession(readRecording(file), summary, this.stage);
  }

  /** Wołać po wejściu do powtórki. */
  startReplay(replay: ReplaySession, exit: () => void): void {
    this.open((id) => (replay.viewedId = id));
    this.replayBar = new ReplayBar(
      {
        ...this.controls((step) => replay.changePilot(step), exit),
        togglePlay: () => replay.togglePlay(),
        seek: (timeS, settle) => replay.seek(timeS, settle),
        changeSpeed: (step) => replay.changeSpeed(step),
      },
      replay.line.durationS,
      replayMarks(replay.line.kills, replay.summary),
    );
  }

  /** Gdy nikt nie ogląda, nie szkodzi. */
  stop(): void {
    this.liveBar?.dispose();
    this.replayBar?.dispose();
    this.liveBar = this.replayBar = null;
    this.host.view.setWatching(false);
    this.host.overlays.onPick = null;
  }

  /** Klatka meczu na żywo, po ruchu samolotów. */
  updateLive(game: Match, live: LiveView, dtS: number): void {
    live.update(dtS, (id) => game.fleet.get(id)?.alive === true);
    const { viewedId, viewed } = live;
    if (game.interpolator.sample(viewedId, this.pose)) this.follow(game, dtS);
    if (viewedId >= 0) this.liveBar?.update(this.show(game, viewed, viewedId));
  }

  /** Klatka powtórki, razem z ruchem samolotów. */
  updateReplay(game: Match, replay: ReplaySession, frameDtS: number): void {
    const { loading, killFeed } = this.host;
    const dtS = replay.frame(loading.visible ? 0 : frameDtS);
    const { line, viewedId } = replay;
    if (line.sample(viewedId, this.pose)) this.follow(game, frameDtS);
    killFeed.update(game, dtS);
    this.replayBar?.update({
      ...this.show(game, line.entity(viewedId) ?? null, viewedId),
      timeS: line.timeS,
      playing: replay.playing,
      ended: line.ended,
      speed: replay.speed,
    });
  }

  private open(onPick: (id: number) => void): void {
    this.host.view.setWatching(true);
    this.host.overlays.onPick = onPick;
  }

  private controls(changePilot: WatchControls['changePilot'], exit: () => void): WatchControls {
    return { changePilot, toggleCamera: () => this.toggleCamera(), click: () => this.host.field.audio.uiClick(), exit };
  }

  private toggleCamera(): void {
    const { match } = this.host.play;
    if (match) this.setCamera(match, match.cameraMode === 'orbitalna' ? 'pościgowa' : 'orbitalna');
  }

  private setCamera(game: Match, mode: Match['cameraMode']): void {
    this.host.view.setWatchCamera(game, mode, this.pose.position);
  }

  private follow(game: Match, dtS: number): void {
    const { position, orientation, velocity, onGround, life } = this.pose;
    // rozbity samolot kamera ogląda z poziomu, jak stojący: z góry patrzyłaby prosto w jego dym
    this.host.view.follow(game, dtS, position, orientation, velocity, 0, onGround || life === 'dead');
  }

  /** Znaczniki, lista pilotów, strefa i sylwetka oglądanego samolotu; oddaje treść panelu. */
  private show(game: Match, entity: EntitySnapshot | null, viewedId: number): WatchState {
    const { camera, overlays, ownHud, pilots } = this.host;
    const { position, life } = this.pose;
    camera.updateMatrixWorld(); // znaczniki liczą się z kamery ustawionej przed chwilą
    overlays.updateWatch(game, viewedId, position);
    const flying = entity && life !== 'dead' ? entity : null;
    ownHud.showDamage(flying?.damage ?? null, entity?.healthFrac ?? 0);

    const level = pilots.get(viewedId)?.botDifficulty;
    return {
      camera: game.cameraMode === 'orbitalna' ? 'replay.camera.orbit' : 'replay.camera.chase',
      pilot: pilots.nameOf(viewedId),
      plane: [planeLabelOf(game.fleet.typeOf(viewedId)), ...(level ? [difficultyLabelOf(level)] : [])].join(', '),
      colorCss: pilotColorCss(game, viewedId),
      data: flying ? this.instruments(game, flying, viewedId) : [t('replay.lost')],
    };
  }

  private instruments({ fleet }: Match, entity: EntitySnapshot, viewedId: number): string[] {
    const { position, velocity } = this.pose;
    const iasMs = tasToIasMs(velocity.length(), airDensityKgM3(position.y));
    const ammo = percent(entity.ammoFrac);
    const plane = fleet.get(viewedId);
    const twoGroups = plane !== undefined && secondaryAmmoMaxOf(plane.config) > 0;
    return [
      t('replay.speedKmh', { n: Math.round(iasMs * MS_TO_KMH) }),
      t('replay.altitude', { n: Math.round(position.y) }),
      `${(plane?.loadG ?? 1).toFixed(1)} G`,
      t('replay.ammo', { n: twoGroups ? `${String(ammo)}% / ${String(percent(entity.ammoSecondaryFrac))}` : ammo }),
      t('replay.fuel', { n: percent(entity.fuelFrac) }),
    ];
  }

  // --- scena powtórki ---

  private readonly stage: ReplayStage = {
    step: (dtS, quiet) => {
      const { play, events, field, applyStandings } = this.host;
      const { match } = play;
      if (!match?.replay) return;
      const { line } = match.replay;
      const before = line.standings;
      line.advance(dtS, (batch) => events.play(match, batch, quiet));
      if (line.standings && line.standings !== before) applyStandings(line.standings);
      match.fleet.sync(line.entities);
      match.movePlanes(dtS, quiet);
      field.update(match.fleet, dtS);
    },
    silence: () => {
      this.host.play.match?.fleet.silence();
      this.host.field.gunSites.silence();
    },
    // cofa wraki i uszkodzenia, a rozbite wcześniej samoloty kładzie bez wybuchu
    restage: () => {
      const { play, field, view, applyStandings } = this.host;
      if (!play.match?.replay) return;
      const { fleet, killFeed, replay } = play.match;
      const { line } = replay;
      field.clearEffects();
      killFeed.length = 0;
      fleet.forgetHistory();
      fleet.sync(line.entities);
      if (line.standings) applyStandings(line.standings);
      const destroyed = line.destroyedEmplacements();
      field.gunSites.views.forEach((_, i) => field.gunSites.setDestroyed(i, destroyed.has(i)));
      for (const e of line.entities) if (e.life === 'dead') fleet.get(e.id)?.layDead(e);
      view.cut();
    },
  };
}
