import { AddEquation, CustomBlending, FrontSide, type MeshStandardMaterial, OneFactor, OneMinusSrcAlphaFactor } from 'three';
import { hideBehind } from './frame-alpha';
import { reflectSurroundings } from './surroundings';

// Szyba kabiny (docs/grafika-v3-rtx.md, etap W17): odbija otoczenie, a pod słońce widać na niej drobne rysy od polerowania.
// Każda rysa świeci tylko wtedy, gdy leży w poprzek kierunku do odblasku, więc razem układają się w łuki wokół niego.

/** Szerokość rysy i bok kratki, w której leży jedna [m]. */
const SCRATCH_M = 0.0006;
const CELL_M = 0.05;
/** Z większej odległości, niż piksel ma tyle metrów, rys nie widać; zostaje sama poświata. */
const FINEST_PIXEL_M = 0.006;
const LAYERS = 4;

const f = (v: number): string => v.toFixed(5);

const SCRATCHES_GLSL = /* glsl */ `
  varying vec3 vGlassAt, vGlassUp, vGlassNose;
  float scratchHash(vec2 p) {
    vec3 q = fract(p.xyx * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  // halfway = kierunek w pół drogi między okiem a słońcem, w układzie samolotu
  float glassScratches(vec3 halfway) {
    // owiewka to z grubsza walec wzdłuż kadłuba: jedna oś biegnie do nosa, druga dookoła
    vec2 at = vec2(vGlassAt.z, 0.9 * atan(vGlassAt.x, vGlassAt.y));
    vec3 around = normalize(vec3(vGlassAt.y, -vGlassAt.x, 0.0));
    float pixelM = max(length(dFdx(vGlassAt)), length(dFdy(vGlassAt)));
    float seen = 1.0 - smoothstep(${f(FINEST_PIXEL_M / 2)}, ${f(FINEST_PIXEL_M)}, pixelM);
    if (seen <= 0.0) return 0.0;
    float wide = max(${f(SCRATCH_M)}, 0.7 * pixelM);
    float sum = 0.0;
    for (int i = 0; i < ${LAYERS}; i++) {
      float turn = 0.7 * float(i) + 0.3;
      mat2 grid = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
      vec2 p = grid * at / ${f(CELL_M)} + 17.0 * float(i);
      vec2 cell = floor(p), q = p - cell - 0.5;
      float a = 6.2831853 * scratchHash(cell);
      vec2 along = vec2(cos(a), sin(a));
      float across = dot(q, vec2(-along.y, along.x)) + 0.25 * (scratchHash(cell + 7.7) - 0.5);
      float line = 1.0 - smoothstep(0.5 * wide, wide, abs(across) * ${f(CELL_M)});
      line *= smoothstep(0.45, 0.2, abs(dot(q, along)));
      vec2 t = along * grid;
      float tilt = dot(t.x * vec3(0.0, 0.0, 1.0) + t.y * around, halfway) / 0.06;
      sum += line * exp(-tilt * tilt) * (0.3 + 0.7 * scratchHash(cell + 3.1));
    }
    return sum * seen * ${f(SCRATCH_M)} / wide;
  }
`;

/** Ustawia materiał szyby, którego glTF nie umie wyrazić. */
export function prepareGlass(m: MeshStandardMaterial): void {
  // Odbicia dodają się w całości, a tło gaśnie o `opacity` — zwykłe mieszanie alfą zgasiłoby odbicia
  // razem ze szkłem. Przy takim mieszaniu mgła dodałaby swoją barwę, więc szyba jej nie dostaje.
  m.side = FrontSide;
  m.blending = CustomBlending;
  m.blendEquation = AddEquation;
  m.blendSrc = OneFactor;
  m.blendDst = OneMinusSrcAlphaFactor;
  m.depthWrite = false;
  m.fog = false;
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGlassAt, vGlassUp, vGlassNose;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vGlassAt = position;
        vGlassUp = mat3(modelViewMatrix) * vec3(0.0, 1.0, 0.0);
        vGlassNose = mat3(modelViewMatrix) * vec3(0.0, 0.0, 1.0);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SCRATCHES_GLSL}`)
      .replace(
        '#include <lights_fragment_begin>',
        `#include <lights_fragment_begin>
        #if NUM_DIR_LIGHTS > 0
          {
            vec3 halfway = normalize(directLight.direction + geometryViewDir);
            float near = max(dot(geometryNormal, halfway), 0.0);
            vec3 up = normalize(vGlassUp), nose = normalize(vGlassNose);
            float scratches = glassScratches(vec3(dot(halfway, cross(up, nose)), dot(halfway, up), dot(halfway, nose)));
            // poświata: mikroskopijne rysy, których nie widać osobno
            float haze = 0.05 * pow(near, 60.0) + 0.012 * pow(near, 8.0);
            reflectedLight.directSpecular += directLight.color * step(0.0, dot(geometryNormal, directLight.direction)) * (haze + 0.6 * pow(near, 14.0) * scratches);
          }
        #endif`,
      )
      // światło odbija się od obu powierzchni pleksi
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\nif (uSurroundingsPx.x > 0.0) radiance *= 2.0;');
  };
  m.customProgramCacheKey = () => 'plane-glass';
  reflectSurroundings(m);
  hideBehind(m);
}
