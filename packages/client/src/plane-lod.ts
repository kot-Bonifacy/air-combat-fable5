import {
  AddEquation,
  Box3,
  type BufferGeometry,
  CustomBlending,
  FrontSide,
  Group,
  LOD,
  Material,
  Mesh,
  MeshStandardMaterial,
  Matrix4,
  type Object3D,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Vector3,
  type Vector4,
} from 'three';
import type { HitZone } from '@air-combat/shared';
import {
  addZoneAttribute,
  createDamageUniforms,
  type DamageKit,
  damageMaterial,
  damageParts,
  isWingTorn,
  WING_SIDES,
  type WingSide,
} from './plane-damage';
import { GEAR_LEVELS, GearRig, type GearScenes } from './gear-rig';
import { CONTROL_NODE, ControlRig, type ControlThrows, type Deflections } from './control-surfaces';
import { groundShadowMaterial } from './ground-shadow';
import { hideBehind, markPlane } from './frame-alpha';
import { setCoverLikeScreen } from './tone-mapping';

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
export const TEXTURE_ANISOTROPY = 8;

/** Klucz w userData: mesha nie zwęglać (tarcza śmigła zmieniłaby się w czarny krąg). */
export const NO_CHAR_KEY = '__noChar';

/** Animacja śmigła niezależna od budowy modelu. */
export interface PropAnimator {
  /** `angleRad` = przyrost obrotu w tej klatce, `blur01` = 0 łopaty ostre … 1 rozmyta tarcza. */
  update(angleRad: number, blur01: number, dtS: number): void;
}

/** Uszkodzenia jednego samolotu (etap G5). */
export interface PlaneDamage {
  /** Poziomy stref ze snapshotu (null = sprawny); poziom 3 skrzydła chowa jego końcówkę i pokazuje kikut. */
  setLevels(levels: readonly number[] | null): void;
  isTorn(side: WingSide): boolean;
  /** Urwana końcówka jako osobny obiekt, wyśrodkowany na sobie; `offset` = jej miejsce w układzie samolotu. */
  looseWing(side: WingSide): { object: Group; offset: Vector3 } | null;
  /** Podmienia samolot na wrak stojący na ziemi (podstawa w y = 0); false = brak modelu wraku. */
  showWreck(): boolean;
  /** Znów cały i czysty. */
  restore(): void;
}

export interface LodPlane {
  root: Group;
  prop: PropAnimator;
  damage: PlaneDamage | null;
  /** 0 = podwozie schowane, 1 = wysunięte. */
  setGear: (gearFrac: number) => void;
  /** Wychyla stery; bez węzłów sterów w pliku nic nie robi. */
  setControls: (deflections: Deflections) => void;
  /** Cień na gruncie `ground` (n·p = w); siła 0 = bez cienia. */
  setGroundShadow: (ground: Vector4, strength: number) => void;
}

/** Skrajne punkty skrzydeł [m] w układzie samolotu: stąd ciągną się smugi pary. */
export type WingTips = Record<WingSide, Vector3>;

const AXIS_Z = new Vector3(0, 0, 1);
/** Poszycie z maską uszkodzeń; łopaty śmigła i szyby jej nie mają. */
const PAINTED = /^(airframe|prop_spinner|wing_|aileron_|elevator|rudder|flap_|slat_)/;

/**
 * Składa samolot z wczytanego pliku: `scene` jest tylko czytana (wspólna dla wszystkich samolotów tego
 * typu), geometria, tekstury i materiał poszycia są współdzielone; własne są jedynie materiały śmigła.
 * `gearScenes` = pliki podwozia; schowane, dopóki nikt nie zawoła `setGear`. `throws` = pełne wychylenia sterów.
 */
export function buildLodPlane(
  scene: Object3D,
  kit: DamageKit | null = null,
  gearScenes: GearScenes | null = null,
  throws: ControlThrows | null = null,
): LodPlane {
  const root = new Group();
  const lod = new LOD();
  root.add(lod);

  const blades: Object3D[] = [];
  const spinning: Object3D[] = [];
  const bladeMats: Material[] = [];
  const discs: Object3D[] = [];
  const discMats: Material[] = [];
  const gear = new GearRig(gearScenes);
  const controls = new ControlRig(throws);

  LOD_DISTANCES_M.forEach((distanceM, level) => {
    const suffix = `_lod${String(level)}`;
    const group = new Group();
    for (const source of scene.children) {
      if (!source.name.endsWith(suffix)) continue;
      const node = source.clone(true);
      group.add(node);
      if (node.name.startsWith('prop_')) spinning.push(node);
      if (CONTROL_NODE.test(node.name)) controls.add(node);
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
    if (level < GEAR_LEVELS) gear.addLevel(group, level);
    lod.addLevel(group, distanceM, LOD_HYSTERESIS);
  });

  // zawsze „przezroczyste”, żeby przejście w tarczę nie przełączało wariantu shadera w locie
  for (const m of bladeMats) m.transparent = true;
  for (const m of [...bladeMats, ...discMats]) setCoverLikeScreen(m);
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
  const shadow = new Group();
  shadow.name = 'ground_shadow';
  shadow.visible = false;
  const shade = groundShadowMaterial();
  for (const source of scene.children) {
    if (!(source instanceof Mesh) || !PAINTED.test(source.name) || !source.name.endsWith('_lod2')) continue;
    const part = source.clone(true);
    part.material = shade;
    shadow.add(part);
  }
  gear.addLevel(shadow, 1, shade);
  for (const part of shadow.children) {
    part.name = `shadow_${part.name}`;
    part.frustumCulled = false; // leży na gruncie, a nie tam, gdzie siatka
    part.castShadow = part.receiveShadow = false;
    part.renderOrder = -0.5; // na nakładkach lotniska, pod dymem i kurzem
    part.userData[NO_CHAR_KEY] = true;
  }
  root.add(shadow);
  gear.pose(0);
  return {
    root,
    prop,
    damage: kit && buildDamage(scene, kit, root, lod, shadow),
    setGear: (gearFrac) => gear.pose(gearFrac),
    setControls: (deflections) => controls.pose(deflections),
    setGroundShadow(ground, strength) {
      shadow.visible = strength > 0 && lod.visible;
      if (!shadow.visible) return;
      (shade.uniforms.uGround!.value as Vector4).copy(ground);
      shade.uniforms.uStrength!.value = strength;
    },
  };
}

function buildDamage(scene: Object3D, kit: DamageKit, root: Group, lod: LOD, shadow: Group): PlaneDamage | null {
  const skin: Mesh[] = [];
  lod.traverse((o) => {
    if (o instanceof Mesh && PAINTED.test(o.name)) skin.push(o);
  });
  const source: unknown = skin[0]?.material;
  if (!(source instanceof MeshStandardMaterial)) return null;
  const state = createDamageUniforms();
  const paint = damageMaterial(source, kit.mask, state);
  for (const m of skin) m.material = paint;

  const torn: Record<WingSide, boolean> = { L: false, R: false };
  const outer = { L: [] as Object3D[], R: [] as Object3D[] };
  const stubs = {} as Record<WingSide, Group>;
  for (const side of WING_SIDES) {
    // lotka, slot i kawałek klapy za podziałem siedzą w końcówce skrzydła, więc odpadają razem z nią
    const parts = [`wing_${side}_outer`, `aileron_${side}`, `flap_${side}_outer`, `slat_${side}`];
    outer[side] = [...skin, ...shadow.children].filter((m) => parts.some((p) => m.name.includes(p)));
    stubs[side] = damageParts(kit, paint, `stub_${side}`);
    stubs[side].visible = false;
    root.add(stubs[side]);
  }
  const showStubs = (): void => {
    for (const side of WING_SIDES) stubs[side].visible = torn[side] && lod.visible;
  };
  let wreck: Group | null = null;

  return {
    setLevels(levels) {
      state.uLevels.value.forEach((_, i, v) => (v[i] = levels?.[i] ?? 0));
      for (const side of WING_SIDES) {
        const now = isWingTorn(levels, side);
        if (now === torn[side]) continue;
        torn[side] = now;
        for (const o of outer[side]) o.visible = !now;
        showStubs();
      }
    },
    isTorn: (side) => torn[side],
    looseWing(side) {
      // własny, zamrożony stan: czysty samolot po respawnie nie odświeży leżącego kawałka
      const own = createDamageUniforms();
      own.uLevels.value = [...state.uLevels.value];
      const object = damageParts(kit, damageMaterial(source, kit.mask, own), `tip_${side}`);
      const tip = object.children[0];
      if (!(tip instanceof Mesh)) return null;
      const geometry = tip.geometry as BufferGeometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const offset = (geometry.boundingBox ?? new Box3()).getCenter(new Vector3());
      for (const child of object.children) child.position.sub(offset);
      return { object, offset };
    },
    showWreck() {
      wreck ??= damageParts(kit, paint, 'wreck_body', 'wreck_inner', 'wreck_wing_L', 'wreck_wing_R');
      if (wreck.children.length === 0) return false;
      root.add(wreck);
      wreck.visible = true;
      for (const o of wreck.children) {
        // skrzydło urwane w powietrzu leży gdzie indziej
        const side = WING_SIDES.find((s) => o.name.startsWith(`wreck_wing_${s}`));
        o.visible = !side || !torn[side];
      }
      lod.visible = false;
      state.uChar.value = 1;
      showStubs();
      return true;
    },
    restore() {
      if (wreck) wreck.visible = false;
      lod.visible = true;
      state.uChar.value = 0;
      showStubs();
    },
  };
}

/** Końcówki skrzydeł z siatki najdokładniejszego poziomu; null, gdy model ich nie ma. */
export function wingTipsOf(scene: Object3D): WingTips | null {
  const tip = (side: WingSide): Vector3 | null => {
    const node = scene.getObjectByName(`wing_${side}_outer_lod0`);
    if (!(node instanceof Mesh)) return null;
    const pos = (node.geometry as BufferGeometry).getAttribute('position');
    const best = new Vector3();
    for (let i = 0; i < pos.count; i++)
      if (Math.abs(pos.getX(i)) > Math.abs(best.x)) best.fromBufferAttribute(pos, i);
    return best;
  };
  const [L, R] = [tip('L'), tip('R')];
  return L && R ? { L, R } : null;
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

/** Numery stref trafień w wierzchołkach poszycia i części z zestawu uszkodzeń. Raz na wczytany plik. */
export function tagDamageZones(scenes: (Object3D | null)[], zones: readonly HitZone[]): void {
  const toBody = new Matrix4();
  for (const scene of scenes)
    for (const o of scene?.children ?? []) {
      if (!(o instanceof Mesh) || !(PAINTED.test(o.name) || /^(stub_|tip_)/.test(o.name))) continue;
      o.updateMatrix();
      addZoneAttribute(o.geometry as BufferGeometry, zones, toBody.copy(o.matrix));
    }
}

/** Ustawienia materiałów, których glTF nie wyraża. Raz na wczytany plik. */
export function prepareLodScene(scene: Object3D): void {
  scene.traverse((o) => {
    if (!(o instanceof Mesh) || !(o.material instanceof MeshStandardMaterial)) return;
    const m = o.material;
    if (!m.transparent) markPlane(m);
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
      hideBehind(m);
    } else if (m.name === 'prop_disc') {
      m.depthWrite = false;
      m.forceSinglePass = true;
    }
  });
}
