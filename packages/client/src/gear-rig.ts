import { type Material, Mesh, MeshStandardMaterial, type Object3D, Quaternion, Vector3 } from 'three';
import { markPlane } from './frame-alpha';

// Ruch podwozia (docs/lotnisko.md, N3). Plik z tools/blender/gear_parts.py ma każdą część w położeniu wysuniętym, z początkiem
// w zawiasie, a obok pusty węzeł `<część>_up`: to samo miejsce po schowaniu. Kierunku składania kod więc nie zna.

/** Poziomy szczegółów z podwoziem: dalej niż 600 m go nie rysujemy. */
export const GEAR_LEVELS = 2;

/** W jakiej części całego ruchu porusza się dana część: klapa robi miejsce kołu, a prawa goleń idzie tuż za lewą. */
const WINDOWS: readonly (readonly [prefix: string, from: number, to: number])[] = [
  ['gear_flap', 0, 0.16],
  ['gear_L', 0.1, 0.92],
  ['gear_R', 0.18, 1],
  ['gear_tail', 0.1, 0.9],
];

/** Wysunięcie części 0..1 przy całym podwoziu wysuniętym w `gearFrac`; rusza i staje łagodnie. */
export function gearPartExtension(part: string, gearFrac: number): number {
  const [, from, to] = WINDOWS.find(([prefix]) => part.startsWith(prefix)) ?? ['', 0, 1];
  const t = Math.min(1, Math.max(0, (gearFrac - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** Podwozie obcego samolotu: snapshot niesie sam bit „wysuwane”, więc ruch odtwarzamy tym samym tempem co fizyka. */
export function followGear(gearFrac: number | null, down: boolean, dtS: number, extendTimeS: number): number {
  if (gearFrac === null) return down ? 1 : 0; // pierwszy raz widziany: stan zastany
  const step = dtS / extendTimeS;
  return Math.min(1, Math.max(0, gearFrac + (down ? step : -step)));
}

/** Pliki podwozia jednego typu: `base` ma materiał, wnęki i `stance`, `parts` ruchome części. */
export interface GearScenes {
  base: Object3D;
  parts: Object3D;
}

interface Part {
  nodes: Object3D[];
  name: string;
  down: Vector3;
  up: Vector3;
  folded: Quaternion;
}

const EXTENDED = new Quaternion();

export class GearRig {
  private readonly parts: Part[] = [];
  private readonly wells: Object3D[] = [];
  private frac = -1;

  constructor(private readonly scenes: GearScenes | null) {
    for (const up of scenes?.parts.children ?? []) {
      if (!up.name.endsWith('_up')) continue;
      const name = up.name.slice(0, -'_up'.length);
      const down = scenes?.parts.getObjectByName(`${name}_lod0`)?.position ?? up.position;
      this.parts.push({ name, nodes: [], down, up: up.position, folded: up.quaternion });
    }
  }

  /** Kopie części dla poziomu szczegółów; `material` zamiast farby (cień na gruncie, bez wnęk). */
  addLevel(parent: Object3D, level: number, material?: Material): void {
    if (!this.scenes) return;
    const { base, parts } = this.scenes;
    for (const part of this.parts) {
      const node = parts.getObjectByName(`${part.name}_lod${String(level)}`)?.clone(true);
      if (!node) continue;
      if (material && node instanceof Mesh) node.material = material;
      part.nodes.push(node);
      parent.add(node);
    }
    const wells = material ? null : level === 0 ? base.getObjectByName('wells') : parts.getObjectByName('wells_lod1');
    if (wells) {
      const node = wells.clone(true);
      this.wells.push(node);
      parent.add(node);
    }
    this.frac = -1;
  }

  /** 0 = schowane i niewidoczne, 1 = wysunięte. Tanie, gdy nic się nie zmienia. */
  pose(frac: number): void {
    if (frac === this.frac) return;
    this.frac = frac;
    for (const w of this.wells) w.visible = frac > 0;
    for (const { name, nodes, down, up, folded } of this.parts) {
      const k = gearPartExtension(name, frac);
      for (const node of nodes) {
        node.visible = frac > 0;
        node.position.lerpVectors(up, down, k);
        node.quaternion.slerpQuaternions(folded, EXTENDED, k);
      }
    }
  }
}

/** Materiał i cienie podwozia. Raz na wczytane pliki. */
export function prepareGearScenes({ base, parts }: GearScenes, anisotropy: number): void {
  let paint: Material | null = null;
  base.traverse((o) => {
    if (!(o instanceof Mesh) || !(o.material instanceof MeshStandardMaterial)) return;
    o.receiveShadow = true;
    markPlane(o.material);
    paint = o.material;
    for (const tex of [o.material.map, o.material.normalMap, o.material.roughnessMap])
      if (tex) tex.anisotropy = anisotropy;
  });
  parts.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    if (paint) o.material = paint;
    o.receiveShadow = true;
    o.castShadow = !o.name.startsWith('wells'); // wnęka leży tuż przy poszyciu i cieniowałaby samą siebie
  });
}
