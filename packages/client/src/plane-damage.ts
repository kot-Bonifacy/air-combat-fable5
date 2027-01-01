import {
  BufferAttribute,
  type BufferGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Quaternion,
  Texture,
  Vector3,
} from 'three';
import { markPlane } from './frame-alpha';
import { reflectSurroundings } from './surroundings';
import { nearestZoneToPoint, ZONE_COUNT, ZONE_ROLES, zoneRoleIndex, type HitZone } from '@air-combat/shared';

// Uszkodzenia na poszyciu (docs/grafika-v2-blender.md, etap G5). Maska z tools/blender/damage.py leży w atlasie modelu,
// a każdy wierzchołek zna swoją strefę trafień, więc poziomy stref ze snapshotu odsłaniają dziury i sadzę
// bez dodatkowych draw calli. Strefy liczymy z JSON samolotu tą samą funkcją, którą serwer przypisuje trafienia.

export type WingSide = 'L' | 'R';
export const WING_SIDES = ['L', 'R'] as const;
const WING_ZONE: Record<WingSide, number> = {
  L: ZONE_ROLES.indexOf('wingL'),
  R: ZONE_ROLES.indexOf('wingR'),
};
/** Poziom strefy skrzydła, przy którym końcówka odpada (HP strefy = 0; serwer zabija wtedy samolot). */
const TORN_LEVEL = 3;

export function isWingTorn(levels: readonly number[] | null, side: WingSide): boolean {
  return (levels?.[WING_ZONE[side]] ?? 0) >= TORN_LEVEL;
}

/** Części z pliku `<samolot>-damage-v1.glb` i maska; wspólne dla wszystkich samolotów tego typu. */
export interface DamageKit {
  mask: Texture;
  /** Null, gdy nie wczytały się siatki: zostaje sama maska, a wrak to zwęglony cały samolot. */
  parts: Object3D | null;
}

/** Stan uszkodzeń jednego samolotu, czytany wprost przez shader poszycia. */
export interface DamageUniforms {
  /** Poziomy 0..3 w kolejności ZONE_ROLES. */
  uLevels: { value: number[] };
  /** 1 = spalony wrak. */
  uChar: { value: number };
}

export function createDamageUniforms(): DamageUniforms {
  return { uLevels: { value: new Array<number>(ZONE_COUNT).fill(0) }, uChar: { value: 0 } };
}

const ORIGIN = new Vector3();
const NO_TURN = new Quaternion();
const point = new Vector3();

/** Numer strefy (ZONE_ROLES) każdego wierzchołka; `toBody` = położenie siatki w układzie samolotu. */
export function addZoneAttribute(geometry: BufferGeometry, zones: readonly HitZone[], toBody: Matrix4): void {
  const pos = geometry.getAttribute('position');
  const out = new Uint8Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    point.fromBufferAttribute(pos, i).applyMatrix4(toBody);
    const zone = zones[nearestZoneToPoint(zones, ORIGIN, NO_TURN, point)];
    out[i] = zone ? zoneRoleIndex(zone.role) : 0;
  }
  geometry.setAttribute('aZone', new BufferAttribute(out, 1));
}

/** Kopia materiału poszycia, która nakłada maskę wg `state`. Program shadera wspólny dla wszystkich kopii. */
export function damageMaterial(
  source: MeshStandardMaterial,
  mask: Texture,
  state: DamageUniforms,
): MeshStandardMaterial {
  const m = source.clone();
  markPlane(m);
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, state, { uDamageMap: { value: mask } });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aZone;
        uniform float uLevels[${String(ZONE_COUNT)}];
        varying float vDamage;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vDamage = uLevels[int(aZone + 0.5)];`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uDamageMap;
        uniform float uChar;
        varying float vDamage;`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        {
          vec3 hurt = texture2D(uDamageMap, vMapUv).rgb;
          float light = smoothstep(0.0, 1.0, vDamage);
          float heavy = smoothstep(1.0, 2.0, vDamage);
          float dead = smoothstep(2.0, 3.0, vDamage);
          // maska rośnie od 0 (farba) przez goły brzeg blachy do 1 (dziura)
          float torn = max(hurt.r * light, hurt.g * heavy);
          float bare = smoothstep(0.12, 0.35, torn);
          float hole = smoothstep(0.55, 0.8, torn);
          float soot = min(1.0, hurt.b * (0.35 * light + 0.95 * heavy + 0.4 * dead));
          float burnt = uChar * smoothstep(-0.6, 0.12, hurt.b);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.4), bare * (1.0 - 0.8 * uChar));
          diffuseColor.rgb *= 1.0 - 0.92 * soot;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.011, 0.010, 0.009), max(hole, burnt * 0.94));
          roughnessFactor = mix(mix(roughnessFactor, 0.45, bare), 0.95, max(max(soot, hole), burnt));
          metalnessFactor = mix(metalnessFactor, 0.6, bare) * (1.0 - max(max(soot, hole), burnt));
        }`,
      );
  };
  reflectSurroundings(m);
  m.customProgramCacheKey = () => 'plane-damage';
  return m;
}

/** Wnętrze urwanego skrzydła i wraku: osmalona blacha. Jeden materiał dla wszystkich. */
export const INNER_MATERIAL = new MeshStandardMaterial({ color: 0x24231f, metalness: 0.2, roughness: 0.85 });
markPlane(INNER_MATERIAL);

/** Części zestawu o danych nazwach (`x` i `x_inner`) z podstawionymi materiałami. */
export function damageParts(kit: DamageKit, paint: MeshStandardMaterial, ...names: string[]): Group {
  const group = new Group();
  for (const name of names)
    for (const suffix of ['', '_inner']) {
      const node = kit.parts?.getObjectByName(name + suffix);
      if (!(node instanceof Mesh)) continue;
      const inner = node.name.endsWith('_inner');
      const mesh = new Mesh(node.geometry as BufferGeometry, inner ? INNER_MATERIAL : paint);
      mesh.name = node.name;
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
  return group;
}
