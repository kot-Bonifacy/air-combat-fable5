import { type Group, type Material, Matrix4, Mesh, Vector3 } from 'three';
import { GROUND_BOUNCE } from './ground-objects';
import { createPlaneMesh } from './plane-mesh';
import { GROUND_AMBIENT } from './world';

// Zero w głębi hangaru za stanowiskiem z menu (docs/menu-v2.md §7): ten sam model co w grze, na wysuniętym podwoziu.
// Słońce świeci na hangar od tyłu i przeszłoby przez dach, bo mapa cienia obejmuje tylko oglądany samolot. Dlatego materiały
// tego jednego samolotu nie mają słońca, a światło rozproszone dostają wyłącznie przez otwarte wrota.

/** Hangar z `ground.json`: środek, kierunek wrót (x, z) i odległość wrót od środka [m] (pilnuje scripts/ground-models.test.ts). */
export const HANGAR = { x: -3.58, z: -3392.25, mouth: [0.0175, -0.9998], mouthM: 7 } as const;
/** Tak daleko od środka hangaru ku wrotom stoi początek samolotu [m]: nos lekko wystaje, skrzydła mieszczą się za wrotami. */
export const PLANE_FORWARD_M = 3.6;
/** Światło wpada przez otwór o takiej powierzchni [m²], ze środkiem na takiej wysokości [m]. */
const OPENING_M2 = 60;
const OPENING_HEIGHT_M = 2.4;
/** Ile światła krąży w środku po odbiciu od ścian i piasku. */
const INSIDE = 0.2;
/** Połowa rozstawu punktów, z których bierzemy nachylenie gruntu [m]. */
const REACH_M = 3;

const f = (v: number): string => v.toFixed(4);
const vec3 = (v: { toArray(): number[] }): string => `vec3(${v.toArray().map(f).join(', ')})`;

/** Położenie w świecie układu postojowego (`stance`): nos ku wrotom, koła na gruncie `groundM`. */
export function hangarStand(groundM: (x: number, z: number) => number): Matrix4 {
  const [mx, mz] = HANGAR.mouth;
  const [x, z] = [HANGAR.x + mx * PLANE_FORWARD_M, HANGAR.z + mz * PLANE_FORWARD_M];
  const slope = (dx: number, dz: number): number =>
    (groundM(x - dx * REACH_M, z - dz * REACH_M) - groundM(x + dx * REACH_M, z + dz * REACH_M)) / (2 * REACH_M);
  const up = new Vector3(slope(1, 0), 1, slope(0, 1)).normalize();
  const nose = new Vector3(mx, 0, mz).projectOnPlane(up).normalize();
  return new Matrix4().makeBasis(new Vector3().crossVectors(up, nose), up, nose).setPosition(x, groundM(x, z), z);
}

/** Kopia materiału oświetlona tylko przez wrota; `mouth` = środek otworu w świecie. */
function litThroughMouth(source: Material, mouth: Vector3): Material {
  const m = source.clone();
  if (source.defines) m.defines = { ...source.defines }; // `clone()` gubi oznaczenia samolotu i odbić
  m.onBeforeCompile = (shader, renderer) => {
    source.onBeforeCompile(shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <lights_fragment_maps>',
        `#include <lights_fragment_maps>
        vec3 toMouth = (viewMatrix * vec4(${vec3(mouth)}, 1.0)).xyz + vViewPosition;
        float mouthM2 = dot(toMouth, toMouth);
        toMouth /= sqrt(mouthM2);
        float opening = ${f(OPENING_M2)} / (${f(OPENING_M2)} + PI * mouthM2);
        float facing = 0.5 + 0.5 * dot(geometryNormal, toMouth);
        float skyward = 0.5 + 0.5 * dot(geometryNormal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
        irradiance = vec3(0.0);
        iblIrradiance = PI * mix(${vec3(GROUND_BOUNCE)}, ${vec3(GROUND_AMBIENT)}, skyward) * (${f(INSIDE)} + 1.5 * opening * facing);
        // w lakierze i szybie odbija się jasny otwór, a poza nim ciemne ściany
        radiance *= mix(${f(INSIDE)}, 1.0, smoothstep(0.35, 0.8, dot(reflect(-geometryViewDir, geometryNormal), toMouth)));`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        reflectedLight.directDiffuse = reflectedLight.directSpecular = vec3(0.0);`,
      );
  };
  m.customProgramCacheKey = () => `hangar-${source.customProgramCacheKey()}`;
  return m;
}

/** Samolot gotowy do dodania na scenę; null, gdy modelu nie da się wczytać (hangar zostaje pusty). */
export async function loadHangarPlane(groundM: (x: number, z: number) => number): Promise<Group | null> {
  const plane = createPlaneMesh('zero');
  await plane.ready;
  if (!plane.wingTips || !plane.stance) return null;
  const { object } = plane;
  hangarStand(groundM).multiply(plane.stance).decompose(object.position, object.quaternion, object.scale);
  plane.setGear(1);
  object.name = 'hangar_zero';
  const [mx, mz] = HANGAR.mouth;
  const mouth = new Vector3(HANGAR.x + mx * HANGAR.mouthM, 0, HANGAR.z + mz * HANGAR.mouthM);
  mouth.y = groundM(mouth.x, mouth.z) + OPENING_HEIGHT_M;
  const lit = new Map<Material, Material>();
  object.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const source = o.material as Material;
    let own = lit.get(source);
    if (!own) lit.set(source, (own = litThroughMouth(source, mouth)));
    o.material = own;
    o.castShadow = o.receiveShadow = false;
  });
  return object;
}
