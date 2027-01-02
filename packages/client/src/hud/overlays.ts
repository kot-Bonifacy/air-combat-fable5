import { Vector3 } from 'three';
import { distanceToArenaEdgeM, getForward, surfaceHeightM } from '@air-combat/shared';
import type { PlayState } from '../controls/view-control';
import { requireEl } from '../dom';
import type { Match } from '../game/match';
import type { OwnPlane } from '../game/own-plane';
import { GreyoutOverlay } from '../greyout-overlay';
import { landingHint, type PlaneCondition } from '../landing-guide';
import type { DownedOverlay } from '../menu/downed-overlay';
import { projectDirToScreen, type MouseAim } from '../mouse-aim';
import { RosterOverlay } from '../roster-overlay';
import { ZoneBar } from '../zone-bar';
import { centreAlert, deathLabel, type CentreAlert } from './alerts';
import { availableG } from './own-hud';
import { PlaneMarkers, type MarkersHost } from './plane-markers';
import { rosterRows } from './standings-view';
import { zoneStatus } from './zone-status';

// To, co leży na obrazie gry poza przyrządami: znaczniki, celownik, napis na środku, lista pilotów, strefa i pasek po zestrzeleniu.

export interface OverlaysHost extends MarkersHost {
  readonly mouseAim: MouseAim;
  readonly downed: DownedOverlay;
  readonly play: PlayState;
}

const nose = new Vector3();

/** `at` = null chowa. */
function place(el: HTMLElement, at: { x: number; y: number } | null): void {
  el.style.display = at ? 'block' : 'none';
  if (!at) return;
  el.style.left = `${at.x.toFixed(0)}px`;
  el.style.top = `${at.y.toFixed(0)}px`;
}

export class HudOverlays {
  private readonly greyout = new GreyoutOverlay();
  private readonly roster = new RosterOverlay();
  private readonly zoneBar = new ZoneBar(document.body);
  private readonly markers: PlaneMarkers;
  private readonly reticle = requireEl('reticle');
  private readonly noseMarker = requireEl('nose-marker');
  private readonly alert = requireEl('arena-alert');

  constructor(private readonly host: OverlaysHost) {
    this.markers = new PlaneMarkers(host);
  }

  /** Klatka gracza, który leci albo stracił samolot. */
  updatePilot(game: Match, own: OwnPlane): void {
    const { downed, play } = this.host;
    const { death, spectator } = game;
    const { life } = own.predictor.sim.state;
    const condition = own.condition(game.ownView?.damage.levels ?? []);
    // patrzymy z obserwowanego samolotu albo z własnego: w locie, we wraku i w miejscu katastrofy
    const watching = game.spectating && spectator.valid;
    const viewPos = watching ? spectator.pose.position : own.predictor.renderPosition;
    const viewId = watching ? spectator.targetId : own.id;
    this.markers.showFight(game, viewId, viewPos);
    this.markers.showAirfield(own, condition, viewPos);
    this.aim(own);
    this.say(this.alertFor(game, own, condition));

    // po końcu meczu pasek znika, żeby widać było upadek: wyniki i tak nadejdą, a wybór już nic nie zmienia
    if (death.state === 'wreck' && !play.screenOpen && !game.end) {
      downed.show(spectator.count > 0, deathLabel(death), !death.flyableWreck ? 'none' : game.ownView?.wingLost ? 'spinning' : 'flyable');
    } else {
      downed.hide();
    }

    const vision = life === 'alive' && !watching ? own.predictor.sim.gLoadEffects : null;
    this.greyout.update(vision?.blackoutFactor ?? 0, vision?.redoutFactor ?? 0);
    this.board(game, viewId);
  }

  /** Klatka widza, na żywo albo w powtórce. */
  updateWatch(game: Match, viewId: number, viewPos: Vector3): void {
    this.markers.showWatched(game, viewId, viewPos);
    this.board(game, viewId);
  }

  /** Klikanie pilotów na liście: tylko u widza, null wyłącza. */
  set onPick(pick: ((id: number) => void) | null) {
    this.roster.onPick = pick;
  }

  hide(): void {
    this.markers.hide();
    this.roster.hide();
    this.zoneBar.setVisible(false);
    this.greyout.hide();
    this.host.downed.hide();
    place(this.reticle, null);
    place(this.noseMarker, null);
    this.say(null);
  }

  /** Celownik myszy i znacznik nosa. */
  private aim(own: OwnPlane): void {
    const { mouseAim, camera, screen } = this.host;
    const { life, orientation } = own.predictor.sim.state;
    const w = screen.clientWidth;
    const h = screen.clientHeight;
    const byMouse = mouseAim.steering && life === 'alive';
    place(this.reticle, byMouse ? mouseAim.reticlePixel(camera, w, h) : null);
    // wrak nie ma celownika, ale strzela Spacją i celuje nosem
    const showNose = byMouse || life === 'dying';
    getForward(orientation, nose);
    place(this.noseMarker, showNose ? projectDirToScreen(nose, own.predictor.renderPosition, camera, w, h) : null);
  }

  private alertFor(game: Match, own: OwnPlane, condition: PlaneCondition): CentreAlert | null {
    const { pilots, downed, map } = this.host;
    const { spectator } = game;
    const { state } = own.predictor.sim;
    const { x, z } = state.position;
    const watchedId = game.spectating ? spectator.targetId : null;
    return centreAlert({
      spectated: game.spectating ? { name: watchedId === null ? null : pilots.nameOf(watchedId), choices: spectator.count } : null,
      life: state.life,
      downedShown: downed.visible,
      death: game.death,
      edgeM: distanceToArenaEdgeM(x, z),
      landingHint: () =>
        landingHint({
          map,
          state,
          plane: own.config,
          condition,
          surfaceM: surfaceHeightM(map, x, z),
          wantDown: own.gearDown,
          servicing: own.servicing,
          onFire: game.ownView?.damage.onFire ?? false,
          standingS: own.standingS,
          nAvailG: availableG(state, own),
        }),
    });
  }

  private say(alert: CentreAlert | null): void {
    this.alert.style.opacity = alert ? '1' : '0';
    if (!alert) return;
    this.alert.textContent = alert.text;
    this.alert.className = alert.tone;
  }

  /** Lista pilotów i pasek strefy. */
  private board(game: Match, viewId: number | null): void {
    this.roster.update(rosterRows(game, viewId), game.mode, game.faction);
    const zone = zoneStatus(game);
    this.zoneBar.setVisible(zone !== null);
    if (zone) this.zoneBar.update(zone.state, zone.rightS, zone.leftS, zone.teams);
  }
}
