import { Color, type DataTexture, ShaderChunk, ShaderLib, Vector4 } from 'three';
import { atmosphere, SKY_MAP_SIZE, skyMap, tinted } from './atmosphere';
import { shared } from './cloud-shadow';
import { CLEAR_M } from './cloud-volume';
import { SUN_DIR } from './island-light';

// Niebo i mgła wspólne dla wszystkich materiałów. Barwy liczy `atmosphere.ts`, tu są ich odczyty na karcie.

const f = (v: number): string => v.toFixed(6);
const sunAcross = Math.hypot(SUN_DIR.x, SUN_DIR.z);
const [MAP_W, MAP_H] = SKY_MAP_SIZE;

/** Ciepła poświata wokół tarczy słońca (duże krople, których model nie ma); samą tarczę rysuje sun-flare.ts. */
const AUREOLE = 'vec3(1.0, 0.78, 0.45) * (0.5 * pow(s, 260.0) + 0.3 * pow(s, 24.0))';
/** Załamanie nieba na linii horyzontu rozłożone na tyle (sinus kąta), żeby nie było widać krawędzi. */
const HORIZON_SOFTNESS = 0.06;

/** Jedyna funkcja nieba: kopuła, odbicie w wodzie, mapa otoczenia i barwa mgły. Poniżej horyzontu trwa barwa horyzontu. */
export const SKY_GLSL = /* glsl */ `
  uniform sampler2D skyMap;
  const vec3 SKY_SUN = vec3(${SUN_DIR.toArray().map(f).join(', ')});
  vec3 skyAt(vec3 dir) {
    float up = min(0.5 * (dir.y + sqrt(dir.y * dir.y + ${f(HORIZON_SOFTNESS ** 2)})), 1.0);
    float across = dot(dir.xz, vec2(${f(SUN_DIR.x / sunAcross)}, ${f(SUN_DIR.z / sunAcross)})) / max(length(dir.xz), 1e-4);
    vec2 uv = sqrt(vec2(max(0.5 - 0.5 * across, 0.0), 1.0 - sqrt(1.0 - up))); // jak skyMapUv w atmosphere.ts
    uv = uv * vec2(${f((MAP_W - 1) / MAP_W)}, ${f((MAP_H - 1) / MAP_H)}) + vec2(${f(0.5 / MAP_W)}, ${f(0.5 / MAP_H)});
    float s = max(dot(dir, SKY_SUN), 0.0);
    return textureLod(skyMap, uv, 0.0).rgb + ${AUREOLE};
  }
`;

export function skyUniforms(): { skyMap: { value: DataTexture } } {
  return { skyMap: { value: skyMap() } };
}

/** Barwa wnętrza chmury: światło rozproszone tyle razy, że nie ma już kierunku. */
export const CLOUD_INSIDE = tinted(atmosphere().sun, 0.42).add(tinted(atmosphere().sky, 0.18));
/**
 * Mgła wokół kamery, która wleciała w chmurę z obrazków (w = gęstość [1/m], 0 poza chmurą). Same obrazki gasną z bliska, więc bez
 * niej ze środka chmury widziałoby się na „niskiej” wszystko, a na „wysokiej” nic. Bryły (cloud-march.ts) mają ją we własnej gęstości.
 */
export const mist = shared(new Vector4(CLOUD_INSIDE.r, CLOUD_INSIDE.g, CLOUD_INSIDE.b, 0));
/** Najdłuższa droga w chmurze [m]: dalej i tak nic nie widać, a niebo nie ma odległości. */
const MIST_REACH_M = 500;
export const MIST_GLSL = /* glsl */ `
  uniform vec4 uMist;
  float mistPass(float meters) {
    float t = clamp((meters - ${f(CLEAR_M[0])}) / ${f(CLEAR_M[1] - CLEAR_M[0])}, 0.0, 1.0); // gęstnieje jak bryły: smoothstep po drodze
    return exp(-uMist.w * (${f(CLEAR_M[1] - CLEAR_M[0])} * t * t * t * (1.0 - 0.5 * t) + clamp(meters - ${f(CLEAR_M[1])}, 0.0, ${f(MIST_REACH_M)})));
  }
`;
/** To samo co `mistPass`; `density` [1/m]. */
export function mistPass(meters: number, density: number): number {
  const [from, full] = CLEAR_M;
  const t = Math.min(Math.max((meters - from) / (full - from), 0), 1);
  return Math.exp(-density * ((full - from) * t ** 3 * (1 - 0.5 * t) + Math.min(Math.max(meters - full, 0), MIST_REACH_M)));
}

/**
 * Zasięg mgły [m] nad samą wodą i na wysokości `FOG_CLEAR_M` (średnia z kamery i oglądanego punktu): w górze powietrze jest
 * czystsze. Na krańcu morza (55 km) mgła musi być pełna, inaczej widać krawędź tafli.
 */
const FOG_REACH_LOW_M = 9_500;
const FOG_REACH_HIGH_M = 26_000;
const FOG_CLEAR_M = 2_000;
/** Krótkie fale rozpraszają się mocniej, więc dal najpierw niebieszczeje, a dopiero potem znika. */
const FOG_CHANNELS = [0.8, 1, 1.5] as const;

/** Udział mgły w barwie punktu [0..1] dla R, G, B. Trzecia potęga: w zasięgu walki prawie czysto (wróg widoczny jak dotąd). */
export function fogAmount(distanceM: number, meanHeightM: number): [number, number, number] {
  const clear = Math.min(Math.max(meanHeightM / FOG_CLEAR_M, 0), 1);
  const x = distanceM / (FOG_REACH_LOW_M + (FOG_REACH_HIGH_M - FOG_REACH_LOW_M) * clear);
  const [r, g, b] = FOG_CHANNELS.map((k) => 1 - Math.exp(-(x ** 3) * k)) as [number, number, number];
  return [r, g, b];
}

/** To, co tone mapping odejmie od najsłabszej składowej (tone-mapping.ts). */
const TOE_GLSL = /* glsl */ `
  float fogToe(vec3 c) {
    float low = min(c.r, min(c.g, c.b));
    return low < 0.08 ? low - 6.25 * low * low : 0.04;
  }
`;

/** Udział mgły i jej barwa (pierwiastek, bez progu tone mappingu); `to` = od kamery do punktu, w osiach świata. */
const AMOUNT_GLSL = /* glsl */ `
  vec3 fogAmountOf(vec3 to, float cameraY) {
    float fogClear = clamp((cameraY + 0.5 * to.y) / ${f(FOG_CLEAR_M)}, 0.0, 1.0);
    float fogX = length(to) / mix(${f(FOG_REACH_LOW_M)}, ${f(FOG_REACH_HIGH_M)}, fogClear);
    return 1.0 - exp(-fogX * fogX * fogX * vec3(${FOG_CHANNELS.map(f).join(', ')}));
  }
  vec3 fogHazeOf(vec3 to) {
    vec3 haze = skyAt(to / max(length(to), 1e-3));
    return sqrt(haze - fogToe(haze));
  }
`;
const MIX_GLSL = /* glsl */ `
  vec3 throughFog(vec3 light, vec3 amount, vec3 haze) {
    // blask słońca na wodzie gaśnie w mgle jak zwykła biel, choć jest wielokrotnie jaśniejszy
    light = clamp(light, 0.0, 1.0 + 0.1 / (amount.g * amount.g + 1e-4));
    vec3 c = mix(sqrt(light - fogToe(light)), haze, amount);
    c *= c;
    float low = min(c.r, min(c.g, c.b));
    return c + (low < 0.04 ? 0.4 * sqrt(low) - low : 0.04);
  }
`;

/** Mgła przebiegu na całym ekranie, który nie ma wierzchołków (chmury z brył): `inAir(światło, wektor od kamery, wysokość kamery)`. */
export const AIR_GLSL = /* glsl */ `
  ${SKY_GLSL}
  ${TOE_GLSL}
  ${AMOUNT_GLSL}
  ${MIX_GLSL}
  vec3 inAir(vec3 light, vec3 to, float cameraY) {
    return throughFog(light, fogAmountOf(to, cameraY), fogHazeOf(to));
  }
`;

/**
 * Mgła wszystkich materiałów, własnych i z three: barwa nieba za punktem, liczona w wierzchołkach. Miesza mniej więcej barwy
 * ekranu (pierwiastki światła po odjęciu progu tone mappingu): zwykła średnia w świetle liniowym chowałaby ciemny samolot
 * wyraźnie wcześniej, a dalekie morze czerwieniała. Wołać przed skompilowaniem pierwszego materiału.
 */
export function installFog(): void {
  ShaderChunk.fog_pars_vertex = /* glsl */ `
    #ifdef USE_FOG
      varying vec3 vFogAmount, vFogHaze;
      ${SKY_GLSL}
      ${TOE_GLSL}
      ${AMOUNT_GLSL}
      ${MIST_GLSL}
    #endif
  `;
  ShaderChunk.fog_vertex = /* glsl */ `
    #ifdef USE_FOG
      vec3 fogTo = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz; // od kamery do punktu, w osiach świata
      vFogAmount = fogAmountOf(fogTo, cameraPosition.y);
      vFogHaze = fogHazeOf(fogTo);
      if (uMist.w > 0.0) {
        float seen = mistPass(length(fogTo));
        vec3 both = 1.0 - seen * (1.0 - vFogAmount);
        vFogHaze = (seen * vFogAmount * vFogHaze + (1.0 - seen) * sqrt(uMist.rgb - fogToe(uMist.rgb))) / max(both, 1e-4);
        vFogAmount = both;
      }
    #endif
  `;
  ShaderChunk.fog_pars_fragment = /* glsl */ `
    #ifdef USE_FOG
      varying vec3 vFogAmount, vFogHaze;
      ${TOE_GLSL}
      ${MIX_GLSL}
      vec3 inFog(vec3 light) { return throughFog(light, vFogAmount, vFogHaze); }
    #endif
  `;
  ShaderChunk.fog_fragment = /* glsl */ `
    #ifdef USE_FOG
      gl_FragColor.rgb = inFog(gl_FragColor.rgb);
    #endif
  `;
  for (const { uniforms } of Object.values(ShaderLib))
    if ('fogColor' in uniforms) Object.assign(uniforms, skyUniforms(), { uMist: { value: mist } });
}

/**
 * Uniformy mgły dla materiału z `fog: true`. Trzy ostatnie wpisuje renderer z `scene.fog`, więc muszą istnieć, choć shader ich
 * nie czyta: sama obecność `scene.fog` włącza mgłę.
 */
export function fogUniforms(): Record<string, { value: Color | DataTexture | Vector4 | number }> {
  return { ...skyUniforms(), uMist: { value: mist }, fogColor: { value: new Color() }, fogNear: { value: 0 }, fogFar: { value: 0 } };
}
