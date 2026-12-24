import {
  AddEquation,
  CustomBlending,
  FrontSide,
  Group,
  LOD,
  Material,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Vector3,
} from 'three';

// Samoloty z pipeline'u Blendera (docs/grafika-v2-blender.md, §5): GLB w metrach i w naszym body frame,
// węzły o znaczących nazwach z sufiksem `_lod0/1/2`, śmigło z początkiem w piaście i lokalną osią +Z = wał.
// Nic tu nie zgadujemy z geometrii.

/** Od tej odległości [m] kamery wchodzi dany poziom szczegółów (§4: LOD0 do 150 m, LOD1 do 600 m). */
export const LOD_DISTANCES_M = [0, 150, 600] as const;
/** Histereza progów — kamera na granicy nie przełącza modelu co klatkę. */
const LOD_HYSTERESIS = 0.05;

/** Obroty tarczy rozmycia [obr./s]: wolny, stały połysk zamiast strobowania prawdziwych obrotów. */
const DISC_REV_S = 1.3;
/** Anizotropia tekstur — linie blach widziane pod kątem nie rozmywają się i nie migoczą. */
const TEXTURE_ANISOTROPY = 8;

/** Klucz w userData: mesha nie zwęglać (tarcza śmigła zmieniłaby się w czarny krąg). */
export const NO_CHAR_KEY = '__noChar';

/** Animacja śmigła niezależna od budowy modelu. */
export interface PropAnimator {
  /** `angleRad` = przyrost obrotu w tej klatce, `blur01` = 0 łopaty ostre … 1 rozmyta tarcza. */
  update(angleRad: number, blur01: number, dtS: number): void;
}

const AXIS_Z = new Vector3(0, 0, 1);

/**
 * Składa samolot z wczytanego pliku: `scene` jest tylko czytana (wspólna dla wszystkich samolotów tego
 * typu), geometria, tekstury i materiał poszycia są współdzielone; własne są jedynie materiały śmigła.
 */
export function buildLodPlane(scene: Object3D): { root: Group; prop: PropAnimator } {
  const root = new Group();
  const lod = new LOD();
  root.add(lod);

  const blades: Object3D[] = [];
  const spinning: Object3D[] = [];
  const bladeMats: Material[] = [];
  const discs: Object3D[] = [];
  const discMats: Material[] = [];

  LOD_DISTANCES_M.forEach((distanceM, level) => {
    const suffix = `_lod${String(level)}`;
    const group = new Group();
    for (const source of scene.children) {
      if (!source.name.endsWith(suffix)) continue;
      const node = source.clone(true);
      group.add(node);
      if (node.name.startsWith('prop_')) spinning.push(node);
      if (node.name.startsWith('prop_blades')) {
        blades.push(node);
        bladeMats.push(...ownMaterials(node));
      }
    }
    const disc = scene.getObjectByName('prop_disc')?.clone(true);
    if (disc) {
      group.add(disc);
      discs.push(disc);
      discMats.push(...ownMaterials(disc));
    }
    lod.addLevel(group, distanceM, LOD_HYSTERESIS);
  });

  // zawsze „przezroczyste”, żeby przejście w tarczę nie przełączało wariantu shadera w locie
  for (const m of bladeMats) m.transparent = true;
  for (const d of discs) {
    d.traverse((o) => {
      o.userData[NO_CHAR_KEY] = true;
    });
  }

  const prop: PropAnimator = {
    update(angleRad, blur01, dtS) {
      for (const n of spinning) n.rotateOnAxis(AXIS_Z, angleRad);
      for (const d of discs) {
        d.visible = blur01 > 0;
        d.rotateOnAxis(AXIS_Z, DISC_REV_S * Math.PI * 2 * dtS);
      }
      for (const b of blades) b.visible = blur01 < 1;
      for (const m of bladeMats) m.opacity = 1 - blur01;
      for (const m of discMats) m.opacity = blur01;
    },
  };
  prop.update(0, 0, 0);
  return { root, prop };
}

/** Własne kopie materiałów poddrzewa (animowana przezroczystość nie może ruszyć wspólnych). */
function ownMaterials(node: Object3D): Material[] {
  const mats: Material[] = [];
  node.traverse((o) => {
    if (!(o instanceof Mesh) || !(o.material instanceof Material)) return;
    o.material = o.material.clone();
    mats.push(o.material as Material);
  });
  return mats;
}

/** Ustawienia materiałów, których glTF nie wyraża. Raz na wczytany plik. */
export function prepareLodScene(scene: Object3D): void {
  scene.traverse((o) => {
    if (!(o instanceof Mesh) || !(o.material instanceof MeshStandardMaterial)) return;
    const m = o.material;
    // cień rzuca i przyjmuje samo poszycie: szyba zaciemniłaby kabinę, a obracające się łopaty migałyby na skrzydłach
    const solid = !/^(glass|prop_blades|prop_disc)/.test(o.name);
    o.castShadow = o.receiveShadow = solid;
    for (const tex of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap]) {
      if (tex) tex.anisotropy = TEXTURE_ANISOTROPY;
    }
    if (m.name === 'glass') {
      // Odbicia dodają się w całości, a tło gaśnie o `opacity` — zwykłe mieszanie alfą zgasiłoby odbicia
      // razem ze szkłem. Przy takim mieszaniu mgła dodałaby swoją barwę, więc szyba jej nie dostaje.
      m.side = FrontSide;
      m.blending = CustomBlending;
      m.blendEquation = AddEquation;
      m.blendSrc = OneFactor;
      m.blendDst = OneMinusSrcAlphaFactor;
      m.depthWrite = false;
      m.fog = false;
    } else if (m.name === 'prop_disc') {
      m.depthWrite = false;
      m.forceSinglePass = true;
    }
  });
}
