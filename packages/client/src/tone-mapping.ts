import type { Material, WebGLProgramParametersWithUniforms } from 'three';
import { hideBehind } from './frame-alpha';

// Barwy między buforem HDR a ekranem (docs/grafika-v3-rtx.md, etap W1). Scena rysuje się w świetle liniowym, a na barwy
// ekranu zamienia ją dopiero ostatni przebieg (render-pipeline.ts).

/** Khronos PBR Neutral z ekspozycją 1: ściska prześwietlenia, a barwy malowania samolotów zostawia prawie bez zmian. */
export const TONE_MAPPING_GLSL = /* glsl */ `
  vec3 toneMapped(vec3 c) {
    float low = min(c.r, min(c.g, c.b));
    c -= low < 0.08 ? low - 6.25 * low * low : 0.04;
    float peak = max(c.r, max(c.g, c.b));
    if (peak < 0.76) return c;
    float squeezed = 1.0 - 0.0576 / (peak - 0.52);
    // rozżarzone żółknie, zanim zbieleje; sama biel dawałaby ogień różowy
    float hot = smoothstep(0.55, 0.85, (c.r - c.b) / peak);
    vec3 white = squeezed * mix(vec3(1.0), vec3(1.0, 0.82, 0.30), hot);
    return mix(white, c * squeezed / peak, 1.0 / (0.15 * (peak - squeezed) + 1.0));
  }
`;

/** Siła krzywej kontrastu i jasność ekranu, która się nie zmienia: ciemniejsze trochę ciemnieją, jaśniejsze jaśnieją. */
const CONTRAST = 0.5;
const CONTRAST_PIVOT = 0.23;
/** Barwa, przez którą mnożą się najjaśniejsze miejsca. */
const WARM_LIGHT = 'vec3(1.01, 1.0, 0.965)';

/**
 * Korekcja barw gotowego obrazu, w barwach ekranu. Ekspozycja jest stała: automatyczna ściemniałaby obraz w pościgu pod słońce.
 */
export const COLOR_GRADE_GLSL = /* glsl */ `
  vec3 graded(vec3 c) {
    c += ${CONTRAST.toFixed(2)} * c * (1.0 - c) * (c - ${CONTRAST_PIVOT.toFixed(2)});
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    return c * mix(vec3(1.0), ${WARM_LIGHT}, smoothstep(0.45, 1.0, luma));
  }
`;

/** Szum gradientowy (Jimenez 2014) w [0, 1): rozbija pasy, w które mało bitów na kanał dzieli łagodne przejścia. */
export const DITHER_GLSL = /* glsl */ `
  float dither() {
    return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  }
`;

/** Jasność ekranu, na której dym i smugacze mają wyglądać dokładnie jak przy mieszaniu na ekranie: niebo i jasna ziemia. */
const BACKDROP = 0.6;
/**
 * Wzmocnienie światła, które ogień i błyski dodają do tła. Kwadrat barwy bez niego byłby na ciemnym morzu słabszy niż
 * dodawanie na ekranie; dobrane na zrzutach `ogienlufy`, `dym` i `trafienie`.
 */
const GLOW_GAIN = 2.5;
/** O tyle razy jaśniejszy od swojej barwy ekranowej jest rozżarzony ogień. */
const FIRE_GAIN = 1.5;

/**
 * Dla efektów z barwami ekranowymi (atlasy z Blendera, `ScreenColor`). `sceneLight` odwraca `toneMapped` i sRGB, a krycie
 * trzeba przeliczyć osobno: ta sama alfa w świetle liniowym dałaby ciemny dym rzadszy, a jasny gęstszy niż na ekranie.
 * Wzory krycia przyjmują, że światło to kwadrat barwy ekranowej.
 */
export const SCREEN_COLOR_GLSL = /* glsl */ `
  // \`full\` = 0 pomija rozjaśnienie ponad biel kartki: światło 2 pod cienkim kryciem świeciłoby mocniej niż ta barwa na ekranie
  vec3 sceneLight(vec3 screen, float full) {
    vec3 c = min(sRGBTransferEOTF(vec4(max(screen, 0.0), 1.0)).rgb, vec3(0.96)); // biel ekranu to światło ok. 2
    float squeezed = max(c.r, max(c.g, c.b));
    if (squeezed > 0.76) {
      float peak = mix(squeezed, 0.0576 / (1.0 - squeezed) + 0.52, full);
      c = max(squeezed + (c - squeezed) * (0.15 * (peak - squeezed) + 1.0), 0.0) * peak / squeezed;
    }
    float low = min(c.r, min(c.g, c.b));
    return c + (low < 0.04 ? 0.4 * sqrt(low) - low : 0.04);
  }
  // krycie w świetle liniowym, które na tle BACKDROP wygląda jak \`cover\` na ekranie; \`shade\` = jasność ekranowa barwy
  float linearCover(float cover, float shade) {
    const float B = ${BACKDROP.toFixed(2)};
    return cover * (2.0 * B + cover * (shade - B)) / (shade + B);
  }
  float screenShade(vec3 light) {
    return sqrt(min(dot(light, vec3(0.2126, 0.7152, 0.0722)), 1.0));
  }
  // barwa ekranowa wymnożona przez krycie → to samo w świetle liniowym (mieszanie ONE, ONE_MINUS_SRC_ALPHA);
  // co wystaje ponad krycie, tylko świeci
  vec4 screenOver(vec4 premultiplied) {
    float cover = clamp(premultiplied.a, 0.0, 1.0);
    vec3 solid = min(premultiplied.rgb, vec3(cover));
    vec3 screen = solid / max(cover, 1e-4);
    vec3 light = sceneLight(screen, cover * cover);
    // rozżarzone (czerwień pełna, niebieskiego mało) świeci mocniej niż biel, więc ma poświatę
    light *= 1.0 + ${FIRE_GAIN.toFixed(1)} * smoothstep(0.8, 1.0, screen.r) * smoothstep(0.25, 0.6, screen.r - screen.b);
    float a = linearCover(cover, screenShade(light));
    vec3 glow = premultiplied.rgb - solid;
    return vec4(light * a + ${GLOW_GAIN.toFixed(1)} * glow * glow, a);
  }
`;

/** Dopisuje do shadera materiału three przeliczenie krycia: cień i smuga gaszą tło tak, jak na ekranie. */
export function coverLikeScreen(shader: Pick<WebGLProgramParametersWithUniforms, 'fragmentShader'>): void {
  shader.fragmentShader = SCREEN_COLOR_GLSL + shader.fragmentShader.replace(
    '#include <fog_fragment>',
    `#include <fog_fragment>
    gl_FragColor.a = linearCover(gl_FragColor.a, screenShade(gl_FragColor.rgb));`,
  );
}

/** Jak wyżej, dla materiału bez innych zmian w shaderze. `clone()` gubi tę zmianę, więc wołać na gotowej kopii. */
export function setCoverLikeScreen(material: Material): void {
  material.onBeforeCompile = coverLikeScreen;
  material.customProgramCacheKey = () => 'cover-like-screen';
  hideBehind(material);
}
