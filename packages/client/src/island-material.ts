import { type Color, type IUniform, ShaderMaterial, type Texture } from 'three';
import { CLOUD_SHADOW_GLSL, cloudShadow } from './cloud-shadow';
import { FOREST_SHADOW_HALF_M } from './forest-layout';
import { GROUND_MATERIALS, type GroundTextures, NOISE_CELLS, noiseTexture } from './ground-textures';
import { MAX_CLEARINGS, NODES_GLSL } from './ground-survey';
import { SUN_DIR } from './island-light';
import { RELIEF_HALF_M, SHORE_PLANTS_BELOW_M } from './island-relief';
import { FIRE_LIGHT_GLSL, fireUniforms } from './fire-light';
import { fogUniforms, SKY_GLSL } from './sky-shader';
import { SHORE_REACH_M } from './shore-map';
import { FOAM_LIGHT, SURF_GLSL } from './surf';

// Wygląd gruntu wyspy (docs/grafika-v3-rtx.md, etapy W5 i W6). Co gdzie leży, mówią maski z erozji, wysokość n.p.m. i pochylenie;
// trzy najsilniejsze materiały w pikselu mieszają się według wysokości ze swoich tekstur, więc kamienie wystają z trawy.

const f = (v: number): string => v.toFixed(6);
/** Od tej odległości [m] wypukłości z tekstur słabną, a za drugą znikają: są tam mniejsze od piksela. */
const BUMPS_FADE_M = [900, 1800] as const;

/** Odbicie nieba od gruntu, w ułamku światła rozproszonego. */
const SKY_SHEEN = 0.055;
/** Ile barwy zostaje nasiąkniętemu piaskowi. */
const SOAKED = 0.6;
/** Tony materiałów względem tekstur: piasek ma barwę, do której dobrano pas startowy i stanowisko z menu. */
const TONE: Record<string, readonly [number, number, number]> = {
  basalt: [1.32, 1.32, 1.24],
  earth: [0.72, 0.95, 0.92], // tekstura jest rudawa, a góra ma nie mieć barwy rdzy
  grass: [1.0, 1.12, 0.68],
  scree: [1.0, 1.0, 0.92],
  wetsand: [1.22, 1.28, 1.2], // z mokrym suchym piaskiem (SOAKED) ma tę samą barwę, więc granicy nie widać
  sand: [0.72, 0.72, 0.72],
};

const layerOf = (name: (typeof GROUND_MATERIALS)[number]['name']): string =>
  String(GROUND_MATERIALS.findIndex((m) => m.name === name));

const FRAGMENT = /* glsl */ `
  precision highp sampler2DArray;
  #include <common>
  #include <logdepthbuf_pars_fragment>
  #include <fog_pars_fragment>
  uniform sampler2DArray uColor;
  #ifdef BUMPS
    uniform sampler2DArray uBumps;
  #endif
  uniform sampler2D uNormal, uMasks, uLight, uForest, uNoise;
  uniform sampler2D uFoam, uShore;
  uniform float uTime;
  uniform vec3 ambientColor, sunColor;
  varying vec3 vWorldPos;
  ${SKY_GLSL}
  ${SURF_GLSL}
  ${CLOUD_SHADOW_GLSL}
  ${FIRE_LIGHT_GLSL}

  const vec3 SUN = vec3(${SUN_DIR.toArray().map(f).join(', ')});
  const int MATERIALS = ${String(GROUND_MATERIALS.length)};
  const float PER_M[MATERIALS] = float[MATERIALS](${GROUND_MATERIALS.map((m) => f(1 / m.tileM)).join(', ')});
  const vec3 TONE[MATERIALS] = vec3[MATERIALS](${GROUND_MATERIALS.map((m) => `vec3(${(TONE[m.name] ?? [1, 1, 1]).map(f).join(', ')})`).join(', ')});
  // ile materiałów w pikselu; słabszych (i tych poniżej WEAK) nie czytamy.
  // STONES = jak mocno o granicy decyduje wysokość z tekstury, SEAM = szerokość przejścia
  #ifdef ROAM
    const int MIXED = 3;
    const float WEAK = 0.0, STONES = 1.1, SEAM = 0.13;
  #else
    const int MIXED = 2;
    const float WEAK = 0.15, STONES = 0.55, SEAM = 0.25;
  #endif

  // −1..1; w kanałach zw plamy są dwa razy mniejsze niż \`sizeM\`
  // (duże plamy bez mipmap: taniej, a z tak daleka, żeby migotały, i tak ich nie widać)
  vec4 noise(vec2 at, float sizeM) {
    vec2 uv = at / (sizeM * ${f(NOISE_CELLS)});
    return (sizeM > 50.0 ? textureLod(uNoise, uv, 0.0) : texture(uNoise, uv)) * 2.0 - 1.0;
  }

  // to samo wewnątrz \`if\`: zwykły odczyt kazałby karcie liczyć obie gałęzie, więc nachylenie tekstury podaje się z góry
  vec4 noiseIn(vec2 at, float sizeM, vec2 dx, vec2 dy) {
    float s = 1.0 / (sizeM * ${f(NOISE_CELLS)});
    return textureGrad(uNoise, at * s, dx * s, dy * s) * 2.0 - 1.0;
  }

  // najsilniejsze materiały w pikselu, od największej wagi
  vec4 most;
  ivec4 which;
  void put(int k, float v) {
    if (v > most.x) { most = vec4(v, most.xyz); which = ivec4(k, which.xyz); }
    else if (v > most.y) { most = vec4(most.x, v, most.yz); which = ivec4(which.x, k, which.yz); }
    else if (v > most.z) { most = vec4(most.xy, v, most.z); which = ivec4(which.xy, k, which.z); }
    else if (v > most.w) most.w = v;
  }

  struct Ground { vec3 color; vec4 bumps; };
  float bumpy; // 1 = pełne wypukłości z tekstur, 0 = za daleko

  Ground look(float layer, vec2 uv, vec2 dx, vec2 dy) {
    Ground g;
    g.color = textureGrad(uColor, vec3(uv, layer), dx, dy).rgb;
    g.bumps = vec4(0.5, 0.5, 0.9, 0.5);
    #ifdef BUMPS
      if (bumpy > 0.0) g.bumps = mix(g.bumps, textureGrad(uBumps, vec3(uv, layer), dx, dy), bumpy);
    #else
      // bez mapy wysokości wystają jaśniejsze miejsca
      g.bumps.a = clamp(1.7 * sqrt(g.color.g) - 0.35, 0.0, 1.0);
    #endif
    return g;
  }

#ifdef ROAM
  // powtórzenia wzoru: plamy wielkości kilku kafli mają różne przesunięcia tekstury, a na granicy przechodzą jedna w drugą
  Ground tile(float layer, vec2 uv, vec2 dx, vec2 dy, float roam) {
    float patchId = floor(roam);
    float edge = smoothstep(0.36, 0.64, roam - patchId);
    vec4 shift = fract(sin(vec4(patchId, patchId, patchId + 1.0, patchId + 1.0) * vec4(3.17, 7.31, 3.17, 7.31)) * 43.7);
    if (edge <= 0.0) return look(layer, uv + shift.xy, dx, dy);
    if (edge >= 1.0) return look(layer, uv + shift.zw, dx, dy);
    Ground a = look(layer, uv + shift.xy, dx, dy), b = look(layer, uv + shift.zw, dx, dy);
    return Ground(mix(a.color, b.color, edge), mix(a.bumps, b.bumps, edge));
  }
#endif

  /**
   * Woda wbiegająca na piasek. \`h\` = wysokość punktu jako ułamek zasięgu fali; x = mokra błyszcząca warstwa, y = piana.
   * Woda wbiega w sekundę z małym okładem, cofa się pięć, a piasek po niej matowieje do następnej fali.
   */
  vec2 swash(vec2 at, float h, float soft, vec2 dx, vec2 dy) {
    const float RISE = 0.1, FALL = 0.4;
    float phase = surfPhase(surfNoise(uFoam, at, uTime, dx, dy), uTime);
    float up = min(phase / RISE, 1.0), down = clamp((phase - RISE) / FALL, 0.0, 1.0);
    float front = 0.14 + 0.86 * up * (2.0 - up) * (1.0 - down * down * (3.0 - 2.0 * down));
    float under = smoothstep(-soft, soft, front - h);
    float since = fract(phase - RISE - FALL * (1.0 - 0.8 * h)); // ile czasu temu woda stąd zeszła
    float lace = textureGrad(uFoam, at / 11.0, dx / 11.0, dy / 11.0).r;
    float edge = (1.0 - smoothstep(0.02, 0.14 + soft, abs(front - 0.05 - h))) * (1.0 - 0.55 * down);
    float left = max(under * (0.75 - 0.5 * down), 0.45 * exp(-9.0 * since));
    float foam = max(edge * (0.35 + 0.9 * lace), left * smoothstep(0.42, 0.7, lace));
    float wet = max(under, exp(-3.5 * since));
    return vec2(wet, foam) * (1.0 - smoothstep(0.9, 1.05, h));
  }

  #ifdef SURVEY
    // zamiast obrazu: co tu leży i jak jest oświetlone, dla trawy i kamyków (ground-survey.ts)
    layout(location = 1) out highp vec4 surveyMore;
    uniform vec4 uClear[${String(MAX_CLEARINGS)}]; // tu nic nie rośnie: x, z, promień
    ${NODES_GLSL}
  #endif

  void main() {
    #ifdef SURVEY
      vec3 p = groundAt(vWorldPos.xz);
    #else
      #include <logdepthbuf_fragment>
      vec3 p = vWorldPos;
    #endif
    vec3 dx = dFdx(p), dy = dFdy(p);
    vec2 at = p.xz / ${f(2 * RELIEF_HALF_M)} + 0.5;
    vec2 lean = texture(uNormal, at).ra * 2.0 - 1.0;
    vec3 n = normalize(vec3(lean.x, sqrt(max(0.02, 1.0 - dot(lean, lean))), lean.y));
    vec2 baked = texture(uLight, at).ra; // słońce z cieniem góry, odsłonięcie nieba
    // cień lasu gasi słońce, a pod koronami jest też mniej nieba
    vec2 forest = texture(uForest, p.xz / ${f(2 * FOREST_SHADOW_HALF_M)} + 0.5).rg;
    float shade = forest.r;
    vec4 mid = noise(p.xz, 72.0), fine = noise(p.xz, 15.0);
    #ifdef ROAM
      vec4 broad = noise(p.xz, 240.0);
    #else
      const vec4 broad = vec4(0.0); // oszczędność: jeden odczyt mniej
    #endif
    vec3 toCamera = cameraPosition - p;
    float away = length(toCamera);
    toCamera /= away;

    // --- co tu leży; w głębokim śniegu nie ma co liczyć skał
    float bent = 13.0 * mid.x + 4.5 * fine.x;
    float cold = p.y + 3.0 * bent;
    // sam wierzchołek (1299 m) jest skuty cały, na stromiznach lodem; niżej wystaje z nich grunt, tym rzadziej, im wyżej
    float cap = smoothstep(1150.0, 1220.0, cold);
    float cling = 0.25 * smoothstep(930.0, 1200.0, cold);
    float snow = max(cap, smoothstep(730.0, 900.0, cold) * smoothstep(0.5 - cling, 0.78 - cling, n.y));
    float ice = cap * smoothstep(0.8, 0.6, n.y + 0.08 * fine.y);
    float left = 1.0 - snow;
    float sand = 0.0, soaked = 0.0, damp = 0.0, tufts = 0.0, weed = 0.0;
    vec2 wave = vec2(0.0); // mokra warstwa i piana
    float meadow = 0.0, stony = 0.0;
    most = vec4(0.0);
    which = ivec4(0);
    if (left > 0.0) {
      vec4 mask = textureLod(uMasks, at, max(0.0, log2(max(length(dx), length(dy)) / ${f((2 * RELIEF_HALF_M) / 2048)})));
      float plants = mask.g * (1.0 - smoothstep(${f(SHORE_PLANTS_BELOW_M - 20)}, ${f(SHORE_PLANTS_BELOW_M)}, p.y));
      mask.g -= plants;
      // maska ma piksel 4 m, więc sama dałaby rozmyte plamy: szum strzępi jej granice
      float torn = 0.16 * mid.w + 0.2 * fine.z + 0.1 * fine.x;
      vec2 kind = smoothstep(0.32, 0.68, mask.rg + torn * smoothstep(0.02, 0.2, mask.rg));
      float rock = kind.r, scree = kind.g;
      damp = mask.a * left;
      if (p.y < 32.0) {
        // łąka kończy się postrzępionym brzegiem, a dalej na piasku rosną osobne kępy; z daleka zlewają się w półprzezroczysty nalot
        float inland = smoothstep(12.0, 26.0, p.y + 0.3 * bent);
        sand = 1.0 - inland;
        if (plants > 0.06 || inland * sand > 0.0) { // na gołym piasku nie ma czego liczyć
          float blur = smoothstep(0.4, 2.5, length(dx) + length(dy));
          float leaf = noiseIn(p.xz, 1.7, dx.xz, dy.xz).w + 0.7 * noiseIn(p.xz + 31.0, 5.0, dx.xz, dy.xz).z;
          float ragged = 0.45 * fine.w + 0.3 * fine.z + 0.5 * leaf;
          float soft = 0.12 + 0.2 * blur;
          sand = 1.0 - smoothstep(-soft, soft, inland - 0.5 + 0.8 * ragged * min(1.0, 3.0 * inland) * min(1.0, 3.0 - 3.0 * inland));
          float few = 0.95 - plants; // próg szumu: im mniej roślin, tym wyższy
          tufts = smoothstep(few - 0.12 - 0.5 * blur, few + 0.2 + 0.5 * blur, 0.42 + 0.75 * leaf + 0.35 * fine.w) * smoothstep(0.06, 0.25, plants) * sand * left;
        }
      }
      if (sand < 1.0) {
        float bare = max(rock, scree);
        // ziemia prześwituje na stromiznach, w plamach na łące i ponad granicą traw
        float earth = max(0.8 * (1.0 - smoothstep(0.55, 0.88, n.y + 0.1 * fine.y)), 0.55 * smoothstep(0.15, 0.7, mid.z));
        earth = (1.0 - bare) * max(earth, 0.75 * smoothstep(560.0, 780.0, p.y + 2.0 * bent));
        float land = left * (1.0 - sand);
        meadow = max(0.0, 1.0 - bare - 0.7 * earth) * land;
        stony = scree * land;
        put(${layerOf('grass')}, max(0.0, 1.0 - bare - earth) * land);
        put(${layerOf('earth')}, earth * land);
        put(${layerOf('scree')}, scree * land);
      }
      put(${layerOf('basalt')}, rock * left);
      sand *= 1.0 - rock;
      float swept = 0.0;
      if (p.y < 6.0) {
        float seaM = (textureLod(uShore, at, 0.0).r * 2.0 - 1.0) * ${f(SHORE_REACH_M)}; // na lądzie ujemna; w zagłębieniach plaży fal nie ma
        float near = smoothstep(-48.0, -30.0, seaM);
        float reach = 1.2 + 0.45 * mid.y + 0.25 * fine.w; // jak wysoko [m] wbiegają tu fale
        float pixelM = length(dx) + length(dy);
        vec3 facet = cross(dx, dy);
        float slope = max(length(facet.xz) / max(abs(facet.y), 1e-6), 0.03);
        float h = max(p.y, 0.0) / reach;
        soaked = near * (1.0 - smoothstep(0.9, 2.1, h + 0.25 * fine.z));
        swept = near * (1.0 - smoothstep(0.7, 1.1, h));
        if (h < 1.05) wave = near * swash(p.xz, h, 0.03 + 0.5 * pixelM * slope / reach, dx.xz, dy.xz);
        // wodorosty: świeży wał nad zasięgiem fal i wyższy, rzadszy ze sztormu
        vec2 off = (p.y - vec2(1.3 * reach + 0.15, 2.0 * reach + 0.8)) / slope + 1.2 * fine.zw;
        vec2 lines = exp(-off * off / 0.35) * vec2(1.0, 0.6) + exp(-off * off / 5.0) * vec2(0.45, 0.25);
        float strands = noiseIn(p.xz, 0.9, dx.xz, dy.xz).w + 0.6 * noiseIn(p.xz, 3.1, dx.xz, dy.xz).w;
        weed = near * dot(lines, vec2(1.0)) * smoothstep(0.0, 0.35, strands - 0.1) * min(1.0, 0.8 / (0.3 + pixelM)) * sand;
      }
      put(${layerOf('wetsand')}, sand * swept * left);
      put(${layerOf('sand')}, sand * (1.0 - swept) * left);
    }
    if (snow > 0.0) put(${layerOf('snow')}, snow);

    // odjęta waga pierwszego pominiętego: zamiana miejsc w kolejności nie zostawia krawędzi
    most = max(most - max(most[MIXED], WEAK), 0.0);
    most.x = max(most.x, 1e-3); // choć jeden zostaje zawsze
    most /= most.x + most.y + most.z;

    // --- tekstury rzutowane z trzech stron; odjęty próg zostawia na łagodnym stoku sam rzut z góry
    #ifdef ROAM
      vec3 side = max(abs(n) - 0.28, 0.0);
      side /= side.x + side.y + side.z;
    #else
      // jeden rzut na piksel: trzy kosztowały zintegrowaną kartę 1,5 ms
      bool above = n.y > 0.62, across = abs(n.x) > abs(n.z);
      vec3 qx = above ? dx.xzy : across ? dx.zyx : dx, qy = above ? dy.xzy : across ? dy.zyx : dy;
      vec3 q = above ? p.xzy : across ? p.zyx : p;
      if (!above) { q.y = -q.y; qx.y = -qx.y; qy.y = -qy.y; }
    #endif
    vec3 colors[MIXED];
    vec4 bumps[MIXED];
    vec3 pushes[MIXED];
    float high[MIXED];
    float top = 0.0;
    bumpy = 1.0 - smoothstep(${f(BUMPS_FADE_M[0])}, ${f(BUMPS_FADE_M[1])}, away);
    for (int i = 0; i < MIXED; i++) {
      high[i] = 0.0;
      colors[i] = pushes[i] = vec3(0.0);
      bumps[i] = vec4(0.0);
      if (most[i] < 0.01) continue;
      int k = which[i];
      float layer = float(k), s = PER_M[k];
      #ifdef ROAM
      vec3 q = p * s, qx = dx * s, qy = dy * s;
      float roam = 6.0 * textureLod(uNoise, q.xz / ${f(2.2 * NOISE_CELLS)} + 0.13 * layer, 0.0).x;
      if (side.y > 0.0) {
        Ground g = tile(layer, q.xz, qx.xz, qy.xz, roam);
        colors[i] += side.y * g.color;
        bumps[i] += side.y * g.bumps;
        vec2 e = g.bumps.xy * 2.0 - 1.0;
        pushes[i] += side.y * vec3(e.x, 0.0, -e.y);
      }
      if (side.x > 0.0) {
        Ground g = tile(layer, vec2(q.z, -q.y), vec2(qx.z, -qx.y), vec2(qy.z, -qy.y), roam);
        colors[i] += side.x * g.color;
        bumps[i] += side.x * g.bumps;
        vec2 e = g.bumps.xy * 2.0 - 1.0;
        pushes[i] += side.x * vec3(0.0, e.y, e.x);
      }
      if (side.z > 0.0) {
        Ground g = tile(layer, vec2(q.x, -q.y), vec2(qx.x, -qx.y), vec2(qy.x, -qy.y), roam);
        colors[i] += side.z * g.color;
        bumps[i] += side.z * g.bumps;
        vec2 e = g.bumps.xy * 2.0 - 1.0;
        pushes[i] += side.z * vec3(e.x, e.y, 0.0);
      }
      #else
        Ground g = look(layer, q.xy * s, qx.xy * s, qy.xy * s);
        colors[i] = g.color;
        bumps[i] = g.bumps;
      #endif
      high[i] = most[i] + STONES * bumps[i].a * min(1.0, 4.0 * most[i]);
      top = max(top, high[i]);
    }
    vec3 albedo = vec3(0.0), push = vec3(0.0);
    float rough = 0.0, relief = 0.0, total = 0.0;
    for (int i = 0; i < MIXED; i++) {
      if (high[i] <= 0.0) continue;
      float g = max(0.0, high[i] - top + SEAM);
      albedo += TONE[which[i]] * colors[i] * g;
      push += pushes[i] * g;
      rough += bumps[i].b * g;
      relief += bumps[i].a * g;
      total += g;
    }
    albedo /= total;
    rough /= total;
    relief /= total;

    albedo *= mix(vec3(1.0), vec3(1.02, 0.92, 0.88), min(1.0, meadow) * smoothstep(300.0, 620.0, p.y)); // wysoko murawa jest niska i wyschnięta
    albedo *= mix(mix(vec3(1.0), vec3(0.52, 0.62, 0.5), damp), mix(vec3(1.0), vec3(0.76, 0.72, 0.67), min(1.0, 2.0 * damp)), sand);
    if (soaked > 0.0) {
      float byWetSand = 0.0; // barwa materiału „mokry piasek” ma już w sobie wilgoć
      for (int i = 0; i < MIXED; i++) if (which[i] == ${layerOf('wetsand')} && high[i] > 0.0) byWetSand = max(0.0, high[i] - top + SEAM) / total;
      albedo *= mix(1.0, ${f(SOAKED)}, soaked * sand * (1.0 - byWetSand));
    }
    albedo = mix(albedo, vec3(0.115, 0.108, 0.04) * (1.0 + 0.5 * mid.w + 0.35 * fine.x), 0.85 * tufts); // trawy na wydmach są wyschnięte
    albedo = mix(albedo, vec3(0.055, 0.04, 0.02), min(weed, 0.7));
    albedo *= mix(vec3(1.0), vec3(0.6, 0.77, 0.88), ice);
    albedo *= 1.0 - 0.12 * wave.x;
    albedo *= 1.0 + 0.10 * broad.x + 0.07 * mid.y;

    // --- światło
    #ifdef BUMPS
      n = normalize(n + (0.9 - 0.75 * wave.x) * push / total); // warstwa wody wygładza piasek
    #endif
    float facing = max(dot(n, SUN), 0.0);
    #ifdef SURVEY
      const float clouds = 1.0; // chmury płyną, więc dolicza je sama trawa
    #else
      float clouds = cloudSun(p);
    #endif
    float sun = baked.x * (1.0 - 0.9 * shade) * clouds;
    // w cieniu góry dochodzi światło odbite od jasnych zboczy i morza; jaśniejsza jest ta strona nieba, po której stoi słońce
    float bounce = 1.0 + 0.35 * (1.0 - baked.x);
    float sky = baked.y * bounce * (1.0 - 0.5 * forest.g) * (0.82 + 0.18 * n.y + 0.22 * dot(n, vec3(SUN.x, 0.0, SUN.z)));
    #ifdef SURVEY
      float open = 1.0;
      for (int i = 0; i < ${String(MAX_CLEARINGS)}; i++) open *= smoothstep(uClear[i].z, uClear[i].z + 1.5, distance(p.xz, uClear[i].xy));
      gl_FragColor = vec4(albedo, meadow * open);
      surveyMore = vec4(sun * facing, sky, (stony - tufts) * open, forest.g);
      return;
    #endif
    vec3 light = albedo * (ambientColor * sky + sunColor * sun * facing);
    if (uFireState.x > 0.0) light += albedo * fireGlow(p, n);
    // każda powierzchnia odbija ok. 4 % nieba, a tone mapping tyle odejmuje: bez tego ciemne skały w cieniu są granatowe
    light += ${f(SKY_SHEEN)} * dot(ambientColor, vec3(0.3333)) * sky;
    #ifdef BUMPS
      // zagłębienia między kamieniami widzą mniej nieba
      light *= 0.84 + 0.16 * smoothstep(0.0, 0.5, relief);
      // połysk: mokra skała i śnieg pod słońce
      float shiny = max(mix(rough, 0.34, 0.8 * damp * (which.x == ${layerOf('basalt')} ? 1.0 : 0.35)), 0.3);
      shiny = mix(mix(shiny, mix(0.9, 0.42, soaked), sand), 0.42 - 0.1 * ice, snow);
      shiny = mix(shiny, 0.2, wave.x * (1.0 - min(wave.y, 1.0)));
      float a2 = shiny * shiny * shiny * shiny;
      vec3 halfway = normalize(SUN + toCamera);
      float nh = max(dot(n, halfway), 0.0), nv = max(dot(n, toCamera), 0.05);
      float spread = nh * nh * (a2 - 1.0) + 1.0;
      float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(toCamera, halfway), 0.0), 5.0);
      float visibility = 0.5 / mix(2.0 * facing * nv, facing + nv, shiny * shiny);
      light += sunColor * sun * facing * min(a2 / (spread * spread) * visibility * fresnel, 6.0)
        * smoothstep(0.8, 0.45, shiny); // trawa i kamienie zasłaniają się same, więc matowe nie błyszczą
    #endif
    if (wave.x > 0.0) {
      float mirror = 0.02 + 0.98 * pow(1.0 - max(dot(n, toCamera), 0.0), 5.0);
      vec3 to = reflect(-toCamera, n);
      light = mix(light, skyAt(normalize(vec3(to.x, abs(to.y), to.z))), mirror * wave.x * (1.0 - min(wave.y, 1.0)));
    }
    light = mix(light, vec3(${FOAM_LIGHT.toArray().map(f).join(', ')}) * (0.4 + 0.6 * clouds), 0.85 * min(wave.y, 1.0)); // ta sama barwa co na wodzie
    gl_FragColor = vec4(light, 1.0);
    #include <fog_fragment>
  }
`;

export interface IslandMaterial {
  readonly material: ShaderMaterial;
  use(textures: GroundTextures): void;
  /** Przesunięcia kafli i trzeci materiał w pikselu; bez nich shader jest o połowę tańszy. */
  setRich(on: boolean): void;
  /** Ten sam shader, który zamiast obrazu zapisuje mapę gruntu (ground-survey.ts). */
  surveyMaterial(own: Record<string, IUniform>, vertexShader: string): ShaderMaterial;
  /** Zegar fal [s], ten sam co w `Water.update`. */
  setTime(elapsedS: number): void;
}

export function createIslandMaterial(
  light: { ambient: Color; sun: Color },
  forestShadow: { value: Texture },
  textures: GroundTextures,
  waves: { foam: Texture; shore: Texture },
): IslandMaterial {
  const uTime = { value: 0 };
  const uColor = { value: textures.color };
  const uBumps = { value: textures.bumps };
  const uNormal = { value: textures.normal };
  const uMasks = { value: textures.masks };
  const uLight = { value: textures.light };
  let rich = false;
  const material = new ShaderMaterial({
    fog: true,
    uniforms: {
      ...fogUniforms(),
      ...cloudShadow.uniforms,
      ...fireUniforms,
      uColor,
      uBumps,
      uNormal,
      uMasks,
      uLight,
      uForest: forestShadow,
      uNoise: { value: noiseTexture() },
      uFoam: { value: waves.foam },
      uShore: { value: waves.shore },
      uTime,
      ambientColor: { value: light.ambient },
      sunColor: { value: light.sun },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <logdepthbuf_vertex>
        #include <fog_vertex>
      }
    `,
    fragmentShader: FRAGMENT,
  });
  const redefine = (): void => {
    material.defines = { ...(rich && { ROAM: '' }), ...(uBumps.value && { BUMPS: '' }) };
    material.needsUpdate = true;
  };
  return {
    material,
    use(next) {
      uColor.value = next.color;
      uBumps.value = next.bumps;
      uNormal.value = next.normal;
      uMasks.value = next.masks;
      uLight.value = next.light;
      redefine();
    },
    setRich(on) {
      rich = on;
      redefine();
    },
    surveyMaterial: (own, vertexShader) =>
      new ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        defines: { ROAM: '', SURVEY: '' },
        uniforms: { ...material.uniforms, ...own },
        vertexShader,
        fragmentShader: FRAGMENT,
      }),
    setTime(elapsedS) {
      uTime.value = elapsedS;
    },
  };
}
