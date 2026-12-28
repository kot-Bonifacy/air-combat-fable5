import { Color, type Group, type Material, Mesh, MeshStandardMaterial, type Object3D, type Scene } from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { coverLikeScreen } from './tone-mapping';
import { GROUND_AMBIENT } from './world';

// Obiekty na wyspie (docs/grafika-v2-blender.md, etap G6): lotnisko polowe, port, latarnia i skały. Same ozdoby, bez
// kolizji. Plik buduje tools/blender/ground.py: jeden węzeł na miejsce, już ustawiony na rysowanym terenie.

const MODEL_URL = '/models/ground/ground-v2.glb';
const TEXTURE_ANISOTROPY = 8;
/** O tyle bliżej kamery (ułamek odległości) leży nakładka na grunt: wygrywa z terenem, a na ekranie stoi w miejscu. */
export const DECAL_PULL = 0.002;

/** Światło odbite od piasku i trawy; mapa otoczenia ma od dołu morze i mury w cieniu robiły się granatowe. */
export const GROUND_BOUNCE = new Color(0.36, 0.31, 0.22);

const glslColor = (c: Color): string => `vec3(${c.toArray().map((v) => v.toFixed(4)).join(', ')})`;

/** Światło rozproszone jak na gruncie zamiast mapy nieba: od góry niebo, od dołu odbicie od ziemi. */
export function groundLighting(shader: Parameters<Material['onBeforeCompile']>[0], pull: number): void {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <lights_fragment_maps>',
    `float skyward = 0.5 + 0.5 * dot(geometryNormal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
    irradiance += PI * mix(${glslColor(GROUND_BOUNCE)}, ${glslColor(GROUND_AMBIENT)}, skyward);`,
  );
  if (pull > 0) {
    coverLikeScreen(shader);
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      mvPosition.xyz *= ${(1 - pull).toFixed(4)};
      gl_Position = projectionMatrix * mvPosition;`,
    );
  }
}

function lightLikeGround(material: Material, pull = 0): void {
  material.onBeforeCompile = (shader) => {
    groundLighting(shader, pull);
  };
  material.customProgramCacheKey = () => `ground-${String(pull)}`;
}

/** Wczytuje model naziemny i ustawia materiały. */
export async function loadGroundScene(url: string): Promise<Group> {
  const draco = new DRACOLoader();
  draco.setDecoderPath('/draco/');
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  try {
    const { scene } = await loader.loadAsync(url);
    scene.traverse((o) => {
      if (!(o instanceof Mesh) || !(o.material instanceof MeshStandardMaterial)) return;
      for (const tex of [o.material.map, o.material.normalMap])
        if (tex) tex.anisotropy = TEXTURE_ANISOTROPY;
      lightLikeGround(o.material);
    });
    return scene;
  } finally {
    draco.dispose();
  }
}

/** Pas startowy, ścieżki i cienie leżą dokładnie na trójkątach terenu, więc bez przesunięcia by migotały. */
export function prepareDecal(mesh: Mesh, renderOrder = -1): void {
  const material = mesh.material as Material;
  material.transparent = true;
  material.depthWrite = false;
  lightLikeGround(material, DECAL_PULL);
  mesh.renderOrder = renderOrder; // przed dymem, wybuchami i chmurami, które zawsze są nad gruntem
}

/** Dodaje ozdoby do sceny po wczytaniu; przy błędzie wyspa zostaje pusta. */
export function addGroundObjects(scene: Scene): void {
  loadGroundScene(MODEL_URL).then(
    (model) => {
      model.name = 'ground_objects';
      model.traverse((o: Object3D) => {
        if (o instanceof Mesh && o.name.endsWith('_decal')) prepareDecal(o);
        o.updateMatrix();
        o.matrixAutoUpdate = false;
      });
      scene.add(model);
    },
    (err: unknown) => {
      console.warn('[ground] obiekty naziemne nie wczytane.', err);
    },
  );
}
