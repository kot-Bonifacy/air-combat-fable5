import type { PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { MAX_PLAYERS_PER_ROOM, SEA_LEVEL_M } from '@air-combat/shared';
import type { AudioManager } from '../audio/audio-manager';
import { Debris } from '../debris';
import { loadGunfireAtlas } from '../effect-sprites';
import { Effects } from '../effects';
import { buildEmplacements } from '../emplacement-mesh';
import { Explosions } from '../explosion';
import { MAX_FIRE_LIGHTS, fireLights } from '../fire-light';
import { QUALITY_PRESETS, type GraphicsQuality } from '../graphics-quality';
import { GroundMarks } from '../ground-marks';
import { Gunfire } from '../gunfire';
import { RELIEF_MAX_M } from '../island-relief';
import { setPlaneTextures } from '../plane-mesh';
import type { RenderPipeline } from '../render-pipeline';
import { WingVapor } from '../wing-vapor';
import type { World } from '../world';
import { drawnTerrainHeightM, type DrawnTerrain } from '../wreck-pose';
import type { Fleet } from './fleet';
import { GunSites } from './gun-sites';
import type { PlaneStage } from './plane-view';

// Pole walki wspólne dla wszystkich meczów: dymy, wybuchy, odłamki, kratery, pociski i stanowiska AA. Tylko obraz i dźwięk: trafienia
// liczy serwer.

/** Odcinki smug i obrazki naraz: dziesięć wraków z pełną smugą (6,5 s co 0,1 s), płomienie, odłamki i kilka wybuchów. */
const MAX_EFFECTS = 1600;

export interface BattlefieldHost {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly renderer: WebGLRenderer;
  readonly pipeline: RenderPipeline;
  readonly world: World;
  readonly terrain: DrawnTerrain;
  readonly audio: AudioManager;
  /** Element z obrazem gry. */
  readonly screen: HTMLElement;
  /** Rysowana powierzchnia pod punktem: grunt z rzeźbą albo tafla morza. */
  surfaceM(x: number, z: number): number;
}

export class Battlefield implements PlaneStage {
  readonly scene: Scene;
  readonly terrain: DrawnTerrain;
  readonly audio: AudioManager;
  readonly effects: Effects;
  readonly debris: Debris;
  readonly explosions: Explosions;
  readonly groundMarks: GroundMarks;
  readonly wingVapor: WingVapor;
  readonly gunfire: Gunfire;
  readonly gunSites: GunSites;
  /** Czas efektów stoi, bo ustawia je narzędzie zrzutów (tylko DEV). */
  staged = false;
  private density = 1;

  constructor(
    private readonly host: BattlefieldHost,
    quality: GraphicsQuality,
  ) {
    const { scene, renderer, terrain, audio, world } = host;
    this.scene = scene;
    this.terrain = terrain;
    this.audio = audio;
    this.effects = new Effects(scene, renderer, MAX_EFFECTS, QUALITY_PRESETS[quality].depthEffects);
    this.groundMarks = new GroundMarks(scene, terrain, world.site, (bare) => world.setBurns(bare));
    this.groundMarks.load().catch((err: unknown) => {
      console.warn('[ground] kratery niewczytane.', err);
    });
    this.debris = new Debris(
      scene,
      host.surfaceM,
      (x, z) => terrain.heightAt(x, z) <= SEA_LEVEL_M,
      (at, size) => this.explosions.splash(at, size),
    );
    this.explosions = new Explosions(this.effects, this.debris);
    this.wingVapor = new WingVapor(scene, MAX_PLAYERS_PER_ROOM * 2);
    this.gunfire = this.createGunfire();
    this.gunSites = new GunSites(buildEmplacements(scene, terrain), this.gunfire, this.effects, audio);
    this.setQuality(quality);
  }

  /** Atlas i shader wybuchów są dzięki temu gotowe przed pierwszym z nich. */
  setQuality(quality: GraphicsQuality): void {
    const { pipeline, camera, scene } = this.host;
    const { effectDensity, depthEffects, planeTextures } = QUALITY_PRESETS[quality];
    this.density = this.explosions.density = this.gunfire.density = effectDensity;
    this.effects.setDetail(depthEffects);
    fireLights.limit = quality === 'low' ? 2 : MAX_FIRE_LIGHTS;
    void pipeline.compileAsync(this.effects.object, camera, scene);
    this.effects.load(quality === 'ultra').catch((err: unknown) => {
      console.warn('[effects] wybuchy niewczytane.', err);
    });
    setPlaneTextures(planeTextures);
  }

  /** Klatka meczu, po ruchu samolotów. */
  update(fleet: Fleet, dtS: number): void {
    if (!(import.meta.env.DEV && this.staged)) {
      fleet.emit(dtS, this.density);
      this.stepEffects(dtS);
    }
    this.gunSites.update(dtS);
  }

  /** Przy `dtS` = 0 czas stoi, ale kolejność rysowania i wstęgi dopasowują się do kamery. */
  stepEffects(dtS: number): void {
    const { camera, screen } = this.host;
    this.debris.update(dtS, this.effects);
    this.effects.update(dtS, camera);
    this.groundMarks.update(dtS);
    this.gunfire.step(dtS, camera.position);
    this.gunfire.update(dtS, camera, screen.clientHeight);
    this.wingVapor.update(dtS, camera);
  }

  clearEffects(): void {
    this.gunfire.clear();
    this.effects.clear();
    this.debris.clear();
    this.groundMarks.clear();
    this.wingVapor.clear();
  }

  /** Koniec meczu: pole jak przed walką, ze stanowiskami odbudowanymi. */
  reset(): void {
    this.gunSites.silence();
    this.gunSites.rebuild();
    this.clearEffects();
  }

  private createGunfire(): Gunfire {
    const { scene, terrain } = this.host;
    let highestGroundM = 0; // bez rzeźby, więc niżej z zapasem na nią
    for (let i = 0; i < terrain.gridN ** 2; i++)
      highestGroundM = Math.max(highestGroundM, terrain.nodeHeightM(i % terrain.gridN, Math.floor(i / terrain.gridN)));
    const surface = { heightM: 0, water: true };
    return new Gunfire(
      scene,
      loadGunfireAtlas(),
      (x, z) => {
        const groundM = drawnTerrainHeightM(terrain, x, z);
        surface.water = groundM <= SEA_LEVEL_M;
        surface.heightM = Math.max(SEA_LEVEL_M, groundM);
        return surface;
      },
      highestGroundM + RELIEF_MAX_M,
    );
  }
}
