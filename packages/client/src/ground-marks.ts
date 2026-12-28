import { type BufferGeometry, Mesh, type MeshStandardMaterial, type Quaternion, type Scene, SRGBColorSpace, TextureLoader, Vector3 } from 'three';
import { getForward } from '@air-combat/shared';
import { loadGroundScene } from './ground-objects';
import type { Clearing } from './ground-survey';
import type { PlantSite } from './plant-material';
import { craterMaterial } from './wreckage-material';
import { type DrawnTerrain, drawnTerrainHeightM } from './wreck-pose';

// Krater albo wypalona bruzda pod rozbitym samolotem (docs/grafika-v3-rtx.md, etap W13; pliki z tools/blender/crater.py). Kładą się
// na rysowanym gruncie, stygną, a trawa na nich nie rośnie.

const DIR = '/models/ground/crater-v1';
/** Nos stromiej w dół niż tyle (sinus) wybija krater, płytsze uderzenie żłobi bruzdę. */
const STEEP = 0.5;
/** Tyle [s] żarzy się spalenizna. */
const EMBER_S = 45;
/** Promień bez trawy [m]. */
const BARE_M = { crater: 9.5, scorch: 7.5 } as const;
type Kind = keyof typeof BARE_M;

interface Mark {
  mesh: Mesh<BufferGeometry, MeshStandardMaterial>;
  kind: Kind;
  heading: number;
  ember: { value: number };
}

const nose = new Vector3();

export class GroundMarks {
  private readonly marks = new Map<number, Mark>();
  private shapes: Record<Kind, BufferGeometry> | null = null;
  private material: ((ember: { value: number }) => MeshStandardMaterial) | null = null;

  /** `onChanged` dostaje miejsca, w których nie ma rosnąć trawa. */
  constructor(
    private readonly scene: Scene,
    private readonly terrain: DrawnTerrain,
    private readonly site: PlantSite,
    private readonly onChanged: (bare: Clearing[]) => void,
  ) {}

  async load(): Promise<void> {
    const [model, color, detail] = await Promise.all([
      loadGroundScene(`${DIR}.glb`),
      new TextureLoader().loadAsync(`${DIR}-color.avif`),
      new TextureLoader().loadAsync(`${DIR}-detail.avif`),
    ]);
    const shape = (name: Kind): BufferGeometry => {
      const node = model.getObjectByName(name);
      if (!(node instanceof Mesh)) throw new Error(`brak węzła ${name} w ${DIR}.glb`);
      return node.geometry as BufferGeometry;
    };
    color.colorSpace = SRGBColorSpace;
    for (const t of [color, detail]) {
      t.flipY = false; // UV z glTF
      t.anisotropy = 4;
    }
    this.material = (ember) => craterMaterial(color, detail, ember, this.site);
    this.shapes = { crater: shape('crater'), scorch: shape('scorch') };
  }

  /** Ślad po rozbiciu encji `id` w punkcie `at`; `orientation` = położenie samolotu w chwili uderzenia. */
  put(id: number, at: Vector3, orientation: Quaternion): void {
    this.remove(id);
    if (!this.shapes || !this.material) return;
    getForward(orientation, nose);
    const kind: Kind = nose.y < -STEEP ? 'crater' : 'scorch';
    const ember = { value: 1 };
    const mark: Mark = { mesh: new Mesh(this.shapes[kind].clone(), this.material(ember)), kind, heading: Math.atan2(nose.x, nose.z), ember };
    mark.mesh.name = 'ground_mark';
    mark.mesh.renderOrder = -1; // jak inne nakładki na grunt: przed dymem i chmurami
    mark.mesh.receiveShadow = true;
    mark.mesh.position.set(at.x, 0, at.z);
    this.marks.set(id, mark);
    this.lay(mark);
    this.scene.add(mark.mesh);
    this.report();
  }

  remove(id: number): void {
    const mark = this.marks.get(id);
    if (!mark) return;
    this.marks.delete(id);
    this.drop(mark);
    this.report();
  }

  clear(): void {
    if (this.marks.size === 0) return;
    for (const mark of this.marks.values()) this.drop(mark);
    this.marks.clear();
    this.report();
  }

  /** Rysowany grunt zmienił kształt. */
  settle(): void {
    for (const mark of this.marks.values()) this.lay(mark);
  }

  update(dtS: number): void {
    for (const { ember } of this.marks.values()) ember.value = Math.max(0, ember.value - dtS / EMBER_S);
  }

  private drop({ mesh }: Mark): void {
    this.scene.remove(mesh);
    mesh.geometry.dispose();
    mesh.material.dispose();
  }

  /** Wysokość z pliku dodaje się do wysokości gruntu pod każdym wierzchołkiem. */
  private lay({ mesh, kind, heading }: Mark): void {
    const from = this.shapes![kind].getAttribute('position');
    const to = mesh.geometry.getAttribute('position');
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    const { x, z } = mesh.position;
    mesh.position.y = drawnTerrainHeightM(this.terrain, x, z);
    for (let i = 0; i < from.count; i++) {
      const [px, pz] = [from.getX(i) * c + from.getZ(i) * s, from.getZ(i) * c - from.getX(i) * s];
      to.setXYZ(i, px, from.getY(i) + drawnTerrainHeightM(this.terrain, x + px, z + pz) - mesh.position.y, pz);
    }
    to.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
    mesh.geometry.computeBoundingSphere();
  }

  private report(): void {
    this.onChanged([...this.marks.values()].map(({ mesh, kind }) => ({ x: mesh.position.x, z: mesh.position.z, r: BARE_M[kind] })));
  }
}
