import {
  CustomBlending,
  type Material,
  type MeshStandardMaterial,
  NormalBlending,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderChunk,
  SrcAlphaFactor,
  ZeroFactor,
} from 'three';
import { addVeil } from './cloud-veil';

// Czwarta składowa bufora HDR (docs/grafika-v3-rtx.md, etap W3): ile powierzchni z bufora głębi widać spod dymu, chmur i szyb.
// 1 = całą, 0 = nic. Dzięki temu cienie w zakamarkach nie rysują się na dymie, choć głębia o nim nie wie. Samolot ma tę wartość
// razy `PLANE_ALPHA`, po czym rozmycie ruchu poznaje, czego nie wolno rozmyć. Bufor „niskiej” nie ma tej składowej i jej nie czyta.

const PLANE_ALPHA = 100;

/** Odczyt: `seenThrough` = widoczna część powierzchni, `isPlane` = samolot (także na brzegu, po uśrednieniu próbek). */
export const FRAME_ALPHA_GLSL = /* glsl */ `
  bool isPlane(float alpha) { return alpha > 1.5; }
  float seenThrough(float alpha) { return clamp(isPlane(alpha) ? alpha / ${PLANE_ALPHA.toFixed(1)} : alpha, 0.0, 1.0); }
`;

/**
 * Materiał przezroczysty zasłania to, co za nim, także w czwartej składowej. Zwykłe mieszanie zostawiłoby tam 1. Nakładek
 * na grunt (pas, cienie) to nie dotyczy: leżą na powierzchni, więc zakamarki mają być widoczne także na nich.
 * Przy okazji materiał przygasza się chmurami, które ma przed sobą. Wołać po ustawieniu mieszania i `onBeforeCompile`.
 */
export function hideBehind<T extends Material>(material: T): T {
  if (material.blending === NormalBlending) {
    material.blending = CustomBlending;
    material.blendSrc = SrcAlphaFactor;
    material.blendDst = OneMinusSrcAlphaFactor;
  }
  material.blendSrcAlpha = ZeroFactor;
  material.blendDstAlpha = OneMinusSrcAlphaFactor;
  addVeil(material, material.blendSrc === OneFactor);
  return material;
}

/** Oznacza nieprzezroczysty materiał samolotu. `clone()` gubi oznaczenie, więc wołać na gotowej kopii. */
export function markPlane(material: MeshStandardMaterial): void {
  material.defines = { ...material.defines, FRAME_PLANE: '' };
}

/** Wołać przed skompilowaniem pierwszego materiału. */
export function installPlaneMark(): void {
  ShaderChunk.opaque_fragment += /* glsl */ `
    #if defined( FRAME_PLANE ) && defined( OPAQUE )
      gl_FragColor.a = ${PLANE_ALPHA.toFixed(1)};
    #endif
  `;
}
