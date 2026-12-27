import { Color, RepeatWrapping, type Texture, TextureLoader } from 'three';

// Fale na brzegu (docs/grafika-v3-rtx.md, W6). Morze (water.ts) rysuje grzywę, która dochodzi do linii brzegu, a grunt
// (island-material.ts) to, jak woda wbiega na piasek, cofa się i zostawia mokry ślad. Obie strony biorą chwilę z tej samej
// funkcji, więc fala przechodzi z jednej na drugą bez skoku.

/** Barwa piany na wodzie i na piasku. */
export const FOAM_LIGHT = new Color(0xe9efec);

/** Fale na sekundę. */
const WAVES_PER_S = 0.075;

/** Faza 0..1: przy 1 grzywa dotyka brzegu, zaraz potem (0) woda wbiega na piasek. `ragged` = szum, który łamie linię fali. */
export const SURF_GLSL = /* glsl */ `
  float surfNoise(sampler2D foam, vec2 p, float time, vec2 dx, vec2 dy) {
    return textureGrad(foam, p / 97.0 + time * 0.004, dx / 97.0, dy / 97.0).g;
  }
  float surfPhase(float ragged, float time) {
    return fract(time * ${WAVES_PER_S.toFixed(4)} + ragged * 0.6);
  }
`;

/** Koronka piany: R = drobna, G = szerokie plamy. */
export function loadFoam(): Texture {
  const foam = new TextureLoader().load('/textures/water/foam-v1.webp');
  foam.wrapS = foam.wrapT = RepeatWrapping;
  return foam;
}
