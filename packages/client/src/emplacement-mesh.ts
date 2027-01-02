import { Group, LOD, type Mesh, type Object3D, type Scene, Vector3 } from 'three';
import { EMPLACEMENT_MUZZLE_HEIGHT_M, emplacementBasePositions, type GameMap, type Terrain } from '@air-combat/shared';
import { loadGroundScene } from './ground-objects';
import { drawnTerrainHeightM } from './wreck-pose';

// Stanowiska przeciwlotnicze (docs/grafika-v2-blender.md, etap G6). Model buduje tools/blender/aa_gun.py: krąg
// z worków (`aa_base`), obrotowa podstawa ze strzelcem (`aa_yaw`), lufy (`aa_guns`) i wersja zniszczona (`aa_wreck`).
// Pozycje liczone z terenu tak jak na serwerze, bez protokołu.

const MODEL_URL = '/models/ground/aa-gun-v1.glb';
/** Od tej odległości [m] kamery wchodzi uproszczony model. */
const LOD1_DISTANCE_M = 140;
/** Wylot luf przed osią podniesienia [m] — stąd ruszają smugacze. */
export const BARREL_LENGTH_M = 1.3;
/** Stała czasowa obracania luf [s]: krótka, bo serwer strzela od razu po wykryciu celu. */
const AIM_TAU_S = 0.09;
/** Lufy przed pierwszą serią: 35° w górę. */
const REST_PITCH_RAD = (35 * Math.PI) / 180;
/** Na tej odległości [m] mierzymy spadek stoku. */
const SLOPE_REACH_M = 4;

/** Obrót lafety (wokół +Y) i luf (wokół +X), przy którym +Z modelu patrzy wzdłuż `dir` (jednostkowy). */
export function aimAngles(dir: Vector3): { yaw: number; pitch: number } {
  return {
    yaw: Math.atan2(dir.x, dir.z),
    pitch: -Math.asin(Math.min(1, Math.max(-1, dir.y))),
  };
}

/** Miejsce na RYSOWANYM terenie (na stoku różni się od `heightAt` nawet o 2,4 m) i obrót wejściem w stronę stoku. */
export function emplacementPose(terrain: Terrain, base: Vector3): { position: Vector3; turnRad: number } {
  const at = (dx: number, dz: number): number => drawnTerrainHeightM(terrain, base.x + dx, base.z + dz);
  const downX = at(-SLOPE_REACH_M, 0) - at(SLOPE_REACH_M, 0);
  const downZ = at(0, -SLOPE_REACH_M) - at(0, SLOPE_REACH_M);
  return { position: new Vector3(base.x, at(0, 0), base.z), turnRad: Math.atan2(downX, downZ) };
}

export class EmplacementView {
  /** Początek = grunt pośrodku stanowiska. */
  readonly object = new Group();
  /** Oś podniesienia luf w świecie: smugacze lecą od niej wzdłuż luf. */
  readonly pivot: Vector3;
  private readonly intact = new Group();
  private readonly wreck = new Group();
  private readonly turret = new Group();
  private readonly guns = new Group();
  private yaw: number;
  private pitch = -REST_PITCH_RAD;
  private readonly target: { yaw: number; pitch: number };

  constructor(terrain: Terrain, base: Vector3) {
    const { position, turnRad } = emplacementPose(terrain, base);
    this.object.name = 'emplacement';
    this.object.position.copy(position);
    this.pivot = position.clone();
    this.pivot.y += EMPLACEMENT_MUZZLE_HEIGHT_M;
    this.intact.rotation.y = this.wreck.rotation.y = turnRad;
    this.guns.position.y = EMPLACEMENT_MUZZLE_HEIGHT_M;
    this.turret.add(this.guns);
    this.object.add(this.intact, this.turret, this.wreck);
    this.wreck.visible = false;
    this.yaw = turnRad; // w spoczynku w stronę doliny
    this.target = { yaw: this.yaw, pitch: this.pitch };
    this.applyAim();
  }

  /** Podpina wczytany model; geometria i tekstury są wspólne dla wszystkich stanowisk. */
  attach(model: Object3D): void {
    for (const [name, parent] of [
      ['aa_base', this.intact],
      ['aa_yaw', this.turret],
      ['aa_guns', this.guns],
      ['aa_wreck', this.wreck],
    ] as const) {
      const lod = new LOD();
      [0, LOD1_DISTANCE_M].forEach((distanceM, level) => {
        const source = model.getObjectByName(`${name}_lod${String(level)}`) as Mesh | undefined;
        if (!source) throw new Error(`brak węzła ${name}_lod${String(level)} w ${MODEL_URL}`);
        const mesh = source.clone();
        mesh.position.set(0, 0, 0); // wysokość luf daje grupa `guns`
        lod.addLevel(mesh, distanceM, 0.05);
      });
      parent.add(lod);
    }
  }

  /** Kierunek ognia z serwera (jednostkowy). */
  aim(dir: Vector3): void {
    Object.assign(this.target, aimAngles(dir));
  }

  update(dtS: number): void {
    const k = 1 - Math.exp(-dtS / AIM_TAU_S);
    const turn = this.target.yaw - this.yaw;
    this.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * k; // krótszą drogą
    this.pitch += (this.target.pitch - this.pitch) * k;
    this.applyAim();
  }

  setDestroyed(destroyed: boolean): void {
    this.intact.visible = this.turret.visible = !destroyed;
    this.wreck.visible = destroyed;
  }

  private applyAim(): void {
    this.turret.rotation.y = this.yaw;
    this.guns.rotation.x = this.pitch;
  }
}

/** Stanowiska na scenie; modele pojawiają się po wczytaniu (przy błędzie zostają same smugacze). */
export function buildEmplacements(scene: Scene, map: GameMap): EmplacementView[] {
  const views = emplacementBasePositions(map).map((p) => new EmplacementView(map, p));
  for (const v of views) scene.add(v.object);
  loadGroundScene(MODEL_URL).then(
    (model) => {
      for (const v of views) v.attach(model);
    },
    (err: unknown) => {
      console.warn('[aa] model stanowiska nie wczytany.', err);
    },
  );
  return views;
}
