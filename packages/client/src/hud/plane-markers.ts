import { Vector3, type PerspectiveCamera } from 'three';
import {
  MAX_PLAYERS_PER_ROOM,
  SPOT_RANGE_M,
  airfieldToWorld,
  inServiceArea,
  nearestToroidalImage,
  planeLabelOf,
  surfaceHeightM,
  type GameMap,
} from '@air-combat/shared';
import { EnemyMarker } from '../enemy-marker';
import type { Match } from '../game/match';
import type { OwnPlane } from '../game/own-plane';
import { airfieldCaption, landingReasons, type PlaneCondition } from '../landing-guide';
import { pilotColorHex, type Pilots } from './standings-view';

// Znaczniki nad samolotami i nad lotniskiem.

export interface MarkersHost {
  readonly camera: PerspectiveCamera;
  /** Element z obrazem gry; znaczniki leżą na nim w pikselach. */
  readonly screen: HTMLElement;
  readonly map: GameMap;
  readonly pilots: Pilots;
  /** Strzałki do samolotów poza ekranem. */
  readonly settings: { readonly offscreenArrows: boolean };
  /** [0..1] jak bardzo punkt świata jest w chmurze. */
  readonly world: { cloudCoverAt(point: Vector3): number };
}

export class PlaneMarkers {
  private readonly planes = Array.from({ length: MAX_PLAYERS_PER_ROOM - 1 }, () => new EnemyMarker(document.body));
  // strzałka przy krawędzi działa zawsze, bo pasa z daleka nie widać; ma podpis, więc stoi dalej od krawędzi i nie zasłania
  // wierszy HUD-u, sylwetki uszkodzeń ani horyzontu
  private readonly airfield = new EnemyMarker(document.body, { x: 0.25, y: 0.16 });
  private readonly airfieldPos: Vector3;
  private readonly airfieldImage = new Vector3();

  constructor(private readonly host: MarkersHost) {
    this.airfield.setColorHex(0x9fd8ff);
    const { x, z } = airfieldToWorld(host.map, 0, 0);
    this.airfieldPos = new Vector3(x, surfaceHeightM(host.map, x, z), z);
  }

  /**
   * Walka: żywe samoloty w zasięgu wzroku. Dalszy widać bez znacznika: wroga trzeba wypatrzyć, a nie lecieć na gotowy znacznik.
   * `viewId` = samolot, z którego gracz patrzy.
   */
  showFight(game: Match, viewId: number | null, viewPos: Vector3): void {
    const { pilots, camera, settings, screen } = this.host;
    let used = 0;
    for (const { id, type, alive, object } of game.fleet) {
      if (id === viewId || !alive || object.position.distanceToSquared(viewPos) > SPOT_RANGE_M * SPOT_RANGE_M) continue;
      const marker = this.planes[used];
      if (!marker) break;
      used++;
      marker.setCaption(`${pilots.nameOf(id)}\n${planeLabelOf(type)}`);
      marker.setFoe(game.factionOf(id) !== game.faction);
      marker.update(object.position, viewPos, camera, screen.clientWidth, screen.clientHeight, settings.offscreenArrows);
      marker.setOpacity(1 - 0.8 * this.host.world.cloudCoverAt(object.position)); // schowany w chmurze przygasa (faza 20)
    }
    this.hideFrom(used);
  }

  /** Panel widza: wszystkie żywe samoloty, w barwach pilotów. */
  showWatched(game: Match, viewId: number, viewPos: Vector3): void {
    const { pilots, camera, settings, screen } = this.host;
    let used = 0;
    for (const { id, alive, object } of game.fleet) {
      if (id === viewId || !alive) continue;
      const marker = this.planes[used];
      if (!marker) break;
      used++;
      marker.setCaption(pilots.nameOf(id));
      marker.setColorHex(pilotColorHex(game, id));
      marker.update(object.position, viewPos, camera, screen.clientWidth, screen.clientHeight, settings.offscreenArrows);
      marker.setOpacity(1);
    }
    this.hideFrom(used);
  }

  /** Lotnisko: gdy jest po co lądować albo podwozie jest wysunięte; nad samym lotniskiem znika. */
  showAirfield(own: OwnPlane, condition: PlaneCondition, viewPos: Vector3): void {
    const { camera, screen, map } = this.host;
    const { life, position } = own.predictor.sim.state;
    const reasons = landingReasons(condition);
    const wanted = reasons.length > 0 || own.gearDown;
    if (life !== 'alive' || !wanted || inServiceArea(map, position.x, position.z)) {
      this.airfield.hide();
      return;
    }
    this.airfield.setCaption(airfieldCaption(reasons));
    const at = nearestToroidalImage(this.airfieldPos, viewPos, this.airfieldImage);
    this.airfield.update(at, viewPos, camera, screen.clientWidth, screen.clientHeight, true);
  }

  hide(): void {
    this.hideFrom(0);
    this.airfield.hide();
  }

  private hideFrom(index: number): void {
    for (let i = index; i < this.planes.length; i++) this.planes[i]!.hide();
  }
}
