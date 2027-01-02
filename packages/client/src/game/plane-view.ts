import { type Object3D, type Quaternion, type Scene, Vector3, Vector4 } from 'three';
import {
  CANNON_DAMAGE_THRESHOLD,
  feedPowerFrac,
  getForward,
  getUp,
  planeConfigOf,
  SEA_LEVEL_M,
  ZONE_ROLES,
  type Armament,
  type EntityDamage,
  type EntitySnapshot,
  type LifePhase,
  type PilotCommand,
  type PlaneConfig,
  type PlaneType,
} from '@air-combat/shared';
import type { AudioManager } from '../audio/audio-manager';
import type { EngineVoice, GunVoice, LandingVoice } from '../audio/voices';
import { ControlSurfaces } from '../control-surfaces';
import type { Debris } from '../debris';
import type { Effects } from '../effects';
import type { Explosions } from '../explosion';
import type { GroundMarks } from '../ground-marks';
import { shadowGround } from '../ground-shadow';
import type { Gunner } from '../gunfire';
import { addHotAir } from '../heat-haze';
import { LandingFx } from '../landing-fx';
import type { Pose } from '../net/interpolation';
import type { Predictor } from '../net/prediction';
import { WING_SIDES, type WingSide } from '../plane-damage';
import type { PlaneModel } from '../plane-mesh';
import { PLANE_LOOKS, visualMuzzles } from '../planes';
import {
  FIRE_TIER,
  GROUND_FIRE_TIER,
  GROUND_FLAME_TIER,
  livingSmokeTier,
  SmokeEmitter,
  WRECK_TIER,
  zoneSmokeTier,
} from '../smoke';
import type { TrailLook } from '../smoke-trail';
import { LoadFactorEstimate, vaporStrength, type WingVapor } from '../wing-vapor';
import { type DrawnTerrain, drawnTerrainHeightM, wreckPose } from '../wreck-pose';

// Jeden samolot na ekranie: model i wszystko, co klient o nim pamięta. Nie wie, skąd bierze się jego ruch, i nie zna sieci.

/** Scena, efekty i dźwięk wspólne dla wszystkich samolotów. */
export interface PlaneStage {
  readonly scene: Scene;
  readonly terrain: DrawnTerrain;
  readonly audio: AudioManager;
  readonly effects: Effects;
  readonly explosions: Explosions;
  readonly debris: Debris;
  readonly groundMarks: GroundMarks;
  readonly wingVapor: WingVapor;
}

/** Ruch samolotu w tej klatce: własny z predykcji, obcy z interpolacji, w powtórce z nagrania. */
export interface PlaneMotion extends Omit<Pose, 'stalled'> {
  /** Tylko dla własnego samolotu; obcym zostaje bit `gearDown`. */
  gearFrac?: number;
}

/** Samolot prowadzony przez gracza przed tym ekranem: to, czego nie ma w snapshocie obcych. */
export interface OwnPilot {
  /** null = gracz nie ma w tej chwili samolotu. */
  readonly id: number | null;
  readonly predictor: Predictor;
  readonly command: PilotCommand;
}

/**
 * Rozbity samolot. Na lądzie złamany i zwęglony wrak leży i dymi do końca meczu (`pose` = ułożenie na gruncie; null = leży tak, jak
 * uderzył, bo nie ma modelu wraku). Na wodzie osiada na tafli, po chwili tonie i znika.
 */
type Wreck =
  | { on: 'land'; ageS: number; pose: { position: Vector3; quaternion: Quaternion } | null }
  | { on: 'water'; ageS: number };

interface PlaneVoices {
  engine: EngineVoice;
  gun: GunVoice;
  landing: LandingVoice;
}

/** Punkt emisji dymu cofnięty za ogon [m]. */
const SMOKE_BACK_OFFSET_M = 3;
/** Wolniej niż tyle [m/s] uszkodzony samolot nie dymi: na postoju dym zbierałby się w miejscu i zasłaniał widok. */
const DAMAGE_SMOKE_MIN_SPEED_MS = 15;
/** Kiedy [s] gasną płomienie na leżącym wraku; dymi dalej do końca meczu. */
const WRECK_FLAMES_S = 40;
/** Tyle [s] wrak leży na tafli, zanim zacznie tonąć. */
const WATER_SINK_HOLD_S = 0.6;
const WATER_SINK_SPEED_MS = 9;
/** Po takim czasie [s] od uderzenia w wodę wrak znika. */
const WATER_SINK_TOTAL_S = 1.5;
/** Powietrze grzane wydechem: długość słupa [m], promień [m] i siła względem ognia. */
const EXHAUST = { lengthM: 7, radiusM: 1.2, strength: 0.5 } as const;

// miejsca stref w poziomach uszkodzeń ze snapshotu
const ENGINE_ZONE = ZONE_ROLES.indexOf('engine');
const WING_L_ZONE = ZONE_ROLES.indexOf('wingL');
const WING_R_ZONE = ZONE_ROLES.indexOf('wingR');

const UNDAMAGED: EntityDamage = { levels: [], onFire: false };

interface ZoneAnchors {
  engine: Vector3;
  wingL: Vector3;
  wingR: Vector3;
}
const anchorsByType = new Map<PlaneType, ZoneAnchors>();

/**
 * Silnik i końcówki skrzydeł w układzie samolotu, wzięte ze stref trafień (ten sam JSON co na serwerze), więc ogień i dym
 * wychodzą dokładnie z tego, co obrywa.
 */
function zoneAnchorsOf(type: PlaneType): ZoneAnchors {
  let anchors = anchorsByType.get(type);
  if (!anchors) {
    anchors = { engine: anchorFor(type, 'engine'), wingL: anchorFor(type, 'wingL'), wingR: anchorFor(type, 'wingR') };
    anchorsByType.set(type, anchors);
  }
  return anchors;
}

function anchorFor(type: PlaneType, role: 'engine' | 'wingL' | 'wingR'): Vector3 {
  const shape = planeConfigOf(type).zones.find((z) => z.role === role)?.shape;
  if (!shape) return new Vector3();
  return new Vector3(...(shape.kind === 'sphere' ? shape.center : shape.b)); // `b` = zewnętrzny koniec skrzydła
}

// scratch (jeden wątek, sekwencyjnie)
const anchor = new Vector3();
const smokeAt = new Vector3();
const dir = new Vector3();
const up = new Vector3();
const shadowPlane = new Vector4();

export class PlaneView implements Gunner {
  readonly config: PlaneConfig;
  readonly muzzlesM: Gunner['muzzlesM'];
  /** Faza życia na ekranie, czyli spóźniona względem snapshotu o bufor interpolacji; null = jeszcze go nie pokazaliśmy. */
  life: LifePhase | null = null;
  /** Integralność konstrukcji 0..1. */
  healthFrac = 1;
  damage = UNDAMAGED;
  /** Prędkość z ostatniej klatki. */
  readonly velocity = new Vector3();
  readonly landing = new LandingFx();
  /** Po zestrzeleniu stery zastygają. */
  readonly controls = new ControlSurfaces();
  private readonly loadFactor = new LoadFactorEstimate();
  private wreck: Wreck | null = null;
  private voices: PlaneVoices | null = null;
  private readonly smoke = {
    body: new SmokeEmitter(),
    fire: new SmokeEmitter(),
    wingL: new SmokeEmitter(),
    wingR: new SmokeEmitter(),
  };
  private readonly vaporKeys: Readonly<Record<WingSide, string>>;

  constructor(
    readonly id: number,
    readonly type: PlaneType,
    readonly model: PlaneModel,
    private readonly stage: PlaneStage,
  ) {
    this.config = planeConfigOf(type);
    this.muzzlesM = visualMuzzles(type, this.armament);
    this.vaporKeys = { L: `${String(id)}L`, R: `${String(id)}R` };
  }

  get object(): Object3D {
    return this.model.object;
  }

  get armament(): Armament {
    return this.config.armament;
  }

  get alive(): boolean {
    return this.life === 'alive';
  }

  get wingLost(): boolean {
    return this.levelOf(WING_L_ZONE) >= 3 || this.levelOf(WING_R_ZONE) >= 3;
  }

  /** Przeciążenie odczytane z ruchu [G]. */
  get loadG(): number {
    return this.loadFactor.loadG;
  }

  /** Stan z najnowszego snapshotu. */
  sync(entity: EntitySnapshot): void {
    this.healthFrac = entity.healthFrac;
    this.damage = entity.damage;
    if (this.life === null) this.velocity.copy(entity.velocity); // zestrzelenie może nadejść przed pierwszą klatką
  }

  /** Położenie, uszkodzenia, wrak i dźwięk; wołać co klatkę. `own` = tym samolotem leci gracz. */
  update(dtS: number, motion: PlaneMotion, own: OwnPilot | null, quiet: boolean): void {
    const { model, landing, config } = this;
    const { object } = model;
    const { life } = motion;
    const alive = life === 'alive';
    object.position.copy(motion.position);
    object.quaternion.copy(motion.orientation);
    object.visible = life !== 'dead' || this.wreck !== null;
    model.update(dtS, motion.throttle, alive, motion.onGround);
    landing.update(model, motion, this.stage.terrain, dtS, config.gear.extendTimeS);
    if (alive) this.moveControls(dtS, motion, own);
    this.velocity.copy(motion.velocity);

    this.showDamage(life); // przed uderzeniem w ziemię, bo wrak bierze stan skrzydeł z modelu
    if (life === 'dead' && this.life !== null && this.life !== 'dead') this.hitSurface(quiet);
    else if (alive && this.wreck) this.rise();
    if (this.wreck?.on === 'land' && this.wreck.pose) {
      object.position.copy(this.wreck.pose.position);
      object.quaternion.copy(this.wreck.pose.quaternion);
    }

    if (this.stage.audio.ready && !quiet) this.sound(dtS, motion, own);
    this.sink(dtS);
    this.life = life;
  }

  /** Dym, ogień, kurz i para; wołać co klatkę po `update`. `density` = mnożnik liczby kłębów. */
  emit(dtS: number, density: number): void {
    const { model, velocity, smoke, wreck } = this;
    const { effects } = this.stage;
    const { object } = model;
    const { alive, life } = this;
    const onFire = alive && this.damage.onFire;
    const parked = alive && velocity.length() < DAMAGE_SMOKE_MIN_SPEED_MS;
    const wreckOnLand = life !== 'dying' && wreck?.on === 'land' ? wreck : null;
    if (wreckOnLand) wreckOnLand.ageS += dtS;

    let bodyTier: TrailLook | null = null;
    if (life === 'dying') bodyTier = WRECK_TIER;
    else if (alive && !parked) bodyTier = livingSmokeTier(this.healthFrac, onFire ? 3 : this.levelOf(ENGINE_ZONE)); // pożar = czarny dym
    else if (wreckOnLand) bodyTier = GROUND_FIRE_TIER;

    const anchors = zoneAnchorsOf(this.type);
    if (life === 'dying' || life === 'dead' || onFire) smokeAt.copy(this.toWorld(anchors.engine)); // pali się silnik
    else getForward(object.quaternion, smokeAt).multiplyScalar(-SMOKE_BACK_OFFSET_M).add(object.position);
    smoke.body.update(effects, bodyTier, smokeAt, dtS);

    const flames = onFire || life === 'dying' ? FIRE_TIER : wreckOnLand && wreckOnLand.ageS < WRECK_FLAMES_S ? GROUND_FLAME_TIER : null;
    smoke.fire.update(effects, flames, this.toWorld(anchors.engine), dtS);
    const torn = alive && !parked; // ciężko uszkodzona końcówka dymi osobno
    smoke.wingL.update(effects, torn ? zoneSmokeTier(this.levelOf(WING_L_ZONE)) : null, this.toWorld(anchors.wingL), dtS);
    smoke.wingR.update(effects, torn ? zoneSmokeTier(this.levelOf(WING_R_ZONE)) : null, this.toWorld(anchors.wingR), dtS);

    if (alive) this.landing.emit(effects, model, velocity, dtS, density);

    const loadG = this.loadFactor.update(velocity, getUp(object.quaternion, up), dtS);
    const vapor = alive ? vaporStrength(loadG, velocity.length()) : 0;
    if (model.wingTips)
      for (const side of WING_SIDES)
        this.stage.wingVapor.track(this.vaporKeys[side], this.toWorld(model.wingTips[side]), vapor, dtS);
  }

  /** Gorące powietrze za wydechem pracującego silnika. */
  heatExhaust(camera: Vector3): void {
    const { object } = this.model;
    if (!object.visible || !this.alive) return;
    this.toWorld(zoneAnchorsOf(this.type).engine);
    getForward(object.quaternion, dir).multiplyScalar(-EXHAUST.lengthM).add(anchor);
    addHotAir(anchor, dir, EXHAUST.radiusM, EXHAUST.strength, camera);
  }

  castGroundShadow(): void {
    const { model } = this;
    const shown = model.object.visible && this.life !== 'dead';
    model.setGroundShadow(shadowPlane, shown ? shadowGround(this.stage.terrain, model.object.position, shadowPlane) : 0);
  }

  /** Grzechot broni; gra, dopóki przychodzą kolejne strzały. */
  noteShot(): void {
    this.voices?.gun.note();
  }

  /** Mały błysk w chwili zestrzelenia; wybuch przychodzi dopiero z uderzeniem w ziemię. */
  burst(): void {
    this.stage.explosions.burst(this.model.object.position, this.type, this.velocity);
  }

  /** Samolot rozbity, zanim na niego spojrzeliśmy (skok w powtórce): na lądzie leży, w wodzie już go nie ma. */
  layDead({ position, orientation, damage }: EntitySnapshot): void {
    const { model, stage } = this;
    model.object.position.copy(position);
    model.object.quaternion.copy(orientation);
    model.setDamage(damage.levels);
    if (stage.terrain.heightAt(position.x, position.z) > SEA_LEVEL_M) this.layWreck();
    this.life = 'dead';
  }

  /** Zmienił się kształt gruntu: wrak układa się na nim od nowa. */
  settle(): void {
    const { wreck } = this;
    if (wreck?.on === 'land' && wreck.pose) wreck.pose = wreckPose(this.stage.terrain, wreck.pose.position, wreck.pose.quaternion);
  }

  /** Zatrzymuje silnik i broń: pętle nie kończą się same. */
  silence(): void {
    if (!this.voices) return;
    this.voices.engine.dispose();
    this.voices.gun.dispose();
    this.voices.landing.dispose();
    this.voices = null;
  }

  dispose(): void {
    this.stage.scene.remove(this.model.object);
    this.silence();
  }

  private levelOf(zone: number): number {
    return this.damage.levels[zone] ?? 0;
  }

  /** Punkt z układu samolotu w świecie; wynik żyje do następnego wywołania. */
  private toWorld(point: Vector3): Vector3 {
    const { position, quaternion } = this.model.object;
    return anchor.copy(point).applyQuaternion(quaternion).add(position);
  }

  private moveControls(dtS: number, { orientation, velocity, position }: PlaneMotion, own: OwnPilot | null): void {
    const { controls, config } = this;
    this.model.setControls(
      own
        ? controls.fromPilot(dtS, own.predictor.sim, config, own.predictor.demands, own.command)
        : controls.fromMotion(dtS, orientation, velocity, position.y, config),
    );
  }

  /** Poziomy stref na poszycie; skrzydło, które właśnie doszło do zera, traci końcówkę. */
  private showDamage(life: LifePhase): void {
    const { model, stage } = this;
    for (const side of model.setDamage(this.damage.levels)) {
      if (this.life === null || life === 'dead') continue; // np. powrót do gry: odpadła, zanim patrzyliśmy
      const piece = model.looseWing(side);
      if (!piece) continue;
      piece.object.position.copy(this.toWorld(piece.offset));
      piece.object.quaternion.copy(model.object.quaternion);
      stage.debris.addWing(piece.object, this.velocity, side === 'L' ? 1 : -1);
    }
  }

  /** Uderzenie w powierzchnię. O wodzie i lądzie decyduje teren z tego samego ziarna co na serwerze. */
  private hitSurface(quiet: boolean): void {
    const { terrain, explosions, groundMarks, audio } = this.stage;
    const { position, quaternion } = this.model.object;
    if (terrain.heightAt(position.x, position.z) > SEA_LEVEL_M) {
      // kolizja nie zna rzeźby, więc uderzenie bywa kilka metrów pod rysowanym gruntem
      position.y = Math.max(SEA_LEVEL_M, drawnTerrainHeightM(terrain, position.x, position.z));
      explosions.crash(position, this.type, this.velocity);
      groundMarks.put(this.id, position, quaternion); // przed `layWreck`, bo ten kładzie samolot płasko
      if (!quiet) audio.playAt('explosion', position, 1);
      this.layWreck();
    } else {
      explosions.splash(position);
      if (!quiet) audio.playAt('explosion', position, 0.45, 1.35); // głuchy, wyższy plusk (brak osobnego sampla wody)
      this.wreck = { on: 'water', ageS: 0 };
    }
  }

  private layWreck(): void {
    const { model, stage } = this;
    const { object } = model;
    const pose = model.showWreck() ? wreckPose(stage.terrain, object.position, object.quaternion) : null;
    this.wreck = { on: 'land', ageS: 0, pose };
    object.visible = true;
  }

  /** Nowe życie zamiast wraku. */
  private rise(): void {
    this.model.hideWreck();
    this.stage.groundMarks.remove(this.id);
    this.wreck = null;
  }

  /** Po `WATER_SINK_TOTAL_S` nie zostaje nic. */
  private sink(dtS: number): void {
    const { wreck } = this;
    if (wreck?.on !== 'water') return;
    const { object } = this.model;
    wreck.ageS += dtS;
    object.visible = wreck.ageS < WATER_SINK_TOTAL_S;
    if (object.visible) object.position.y -= Math.max(0, wreck.ageS - WATER_SINK_HOLD_S) * WATER_SINK_SPEED_MS;
    else this.wreck = null;
  }

  /** Własny samolot słychać z kabiny, obce z ich miejsca; zestrzelony milknie. */
  private sound(dtS: number, { life, throttle, velocity }: PlaneMotion, own: OwnPilot | null): void {
    if (life !== 'alive') {
      this.silence();
      return;
    }
    const { object } = this.model;
    const { engine, gun, landing } = (this.voices ??= this.createVoices(own !== null));
    // paliwa, dopalacza i przerywania przy ujemnym G u obcych nie znamy: grają, póki żyją
    const state = own?.predictor.sim.state;
    engine.update(
      dtS,
      throttle,
      velocity.length(),
      state ? state.fuelFrac > 0.001 : true,
      state?.wepActive ?? false,
      state ? feedPowerFrac(state) : 1,
    );
    gun.update(dtS, object.position);
    landing.update(dtS, object.position, this.landing);
  }

  private createVoices(local: boolean): PlaneVoices {
    const { audio } = this.stage;
    const host = local ? undefined : this.model.object;
    const cannon = this.armament.groups.some((g) => g.damagePerHit >= CANNON_DAMAGE_THRESHOLD);
    return {
      engine: audio.createEngine(this.type, local, host),
      gun: audio.createGun({ rate: PLANE_LOOKS[this.type].gunRate, cannon }, local, host),
      landing: audio.createLanding(host),
    };
  }
}
