import { type Color, ShaderMaterial, type Texture } from 'three';
import { FOREST_SHADOW_HALF_M } from './forest-layout';
import { GROUND_MATERIALS, type GroundTextures, NOISE_CELLS, noiseTexture } from './ground-textures';
import { SUN_DIR } from './island-light';
import { RELIEF_HALF_M } from './island-relief';
import { fogUniforms } from './sky-shader';

// Wygląd gruntu wyspy (docs/grafika-v3-rtx.md, etap W5). Co gdzie leży, mówią maski z erozji, wysokość n.p.m. i pochylenie;
// trzy najsilniejsze materiały w pikselu mieszają się według wysokości ze swoich tekstur, więc kamienie wystają z trawy.

const f = (v: number): string => v.toFixed(6);
/** Od tej odległości [m] wypukłości z tekstur słabną, a za drugą znikają: są tam mniejsze od piksela. */
const BUMPS_FADE_M = [900, 1800] as const;

/** Odbicie nieba od gruntu, w ułamku światła rozproszonego. */
const SKY_SHEEN = 0.055;
/** Tony materiałów względem tekstur: piasek ma barwę, do której dobrano pas startowy i stanowisko z menu. */
const TONE: Record<string, readonly [number, number, number]> = {
  basalt: [1.4, 1.33, 1.17],
  cinder: [0.92, 1.12, 0.95],
  earth: [0.84, 0.94, 0.98],
  grass: [1.0, 1.12, 0.68],
  scree: [1.0, 1.0, 0.92],
  wetsand: [1.3, 1.25, 1.15],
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
  uniform vec3 ambientColor, sunColor;
  varying vec3 vWorldPos;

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

  void main() {
    #include <logdepthbuf_fragment>
    vec3 p = vWorldPos;
    vec3 dx = dFdx(p), dy = dFdy(p);
    vec2 at = p.xz / ${f(2 * RELIEF_HALF_M)} + 0.5;
    vec2 lean = texture(uNormal, at).ra * 2.0 - 1.0;
    vec3 n = normalize(vec3(lean.x, sqrt(max(0.02, 1.0 - dot(lean, lean))), lean.y));
    vec2 baked = texture(uLight, at).ra; // słońce z cieniem góry, odsłonięcie nieba
    // cień lasu gasi słońce, a pod koronami jest też mniej nieba
    float shade = texture(uForest, p.xz / ${f(2 * FOREST_SHADOW_HALF_M)} + 0.5).r;
    vec4 mid = noise(p.xz, 72.0), fine = noise(p.xz, 15.0);
    #ifdef ROAM
      vec4 broad = noise(p.xz, 240.0);
    #else
      const vec4 broad = vec4(0.0); // oszczędność: jeden odczyt mniej
    #endif
    vec3 toCamera = cameraPosition - p;
    float away = length(toCamera);
    toCamera /= away;

    // --- co tu leży; na plaży i w głębokim śniegu nie ma co liczyć skał
    float bent = 13.0 * mid.x + 4.5 * fine.x;
    float snow = smoothstep(730.0, 900.0, p.y + 3.0 * bent) * smoothstep(0.5, 0.78, n.y);
    float sand = 1.0 - smoothstep(12.0, 26.0, p.y + 0.3 * bent);
    float left = (1.0 - snow) * (1.0 - sand);
    float shore = 0.0, lava = 0.0, damp = 0.0;
    most = vec4(0.0);
    which = ivec4(0);
    if (left > 0.0) {
      vec4 mask = textureLod(uMasks, at, max(0.0, log2(max(length(dx), length(dy)) / ${f((2 * RELIEF_HALF_M) / 2048)})));
      // maska ma piksel 4 m, więc sama dałaby rozmyte plamy: szum strzępi jej granice
      float torn = 0.16 * mid.w + 0.2 * fine.z + 0.1 * fine.x;
      vec3 kind = smoothstep(0.32, 0.68, mask.rgb + torn * smoothstep(0.02, 0.2, mask.rgb));
      float rock = kind.r, cinder = kind.b * (1.0 - kind.r), scree = kind.g * (1.0 - kind.b);
      float bare = max(max(rock, cinder), scree);
      // ziemia prześwituje na stromiznach, w plamach na łące i ponad granicą traw
      float earth = max(0.8 * (1.0 - smoothstep(0.55, 0.88, n.y + 0.1 * fine.y)), 0.55 * smoothstep(0.15, 0.7, mid.z));
      earth = (1.0 - bare) * max(earth, smoothstep(480.0, 640.0, p.y + 2.0 * bent));
      put(${layerOf('grass')}, max(0.0, 1.0 - bare - earth) * left);
      put(${layerOf('earth')}, earth * left);
      put(${layerOf('scree')}, scree * left);
      put(${layerOf('cinder')}, cinder * left);
      put(${layerOf('basalt')}, rock * left);
      lava = rock * kind.b * left;
      damp = mask.a * left;
    }
    if (sand > 0.0) {
      shore = 1.0 - smoothstep(1.2, 3.5, p.y);
      put(${layerOf('wetsand')}, sand * shore);
      put(${layerOf('sand')}, sand * (1.0 - shore));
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

    albedo *= mix(vec3(1.0), vec3(0.56, 0.52, 0.51), lava); // świeższa lawa jest prawie czarna
    albedo *= mix(vec3(1.0), vec3(0.52, 0.62, 0.5), damp);
    albedo *= 1.0 + 0.10 * broad.x + 0.07 * mid.y;

    // --- światło
    #ifdef BUMPS
      n = normalize(n + 0.9 * push / total);
    #endif
    float facing = max(dot(n, SUN), 0.0);
    float sun = baked.x * (1.0 - 0.9 * shade);
    // w cieniu góry dochodzi światło odbite od jasnych zboczy i morza; jaśniejsza jest ta strona nieba, po której stoi słońce
    float bounce = 1.0 + 0.35 * (1.0 - baked.x);
    float sky = baked.y * bounce * (1.0 - 0.45 * shade) * (0.82 + 0.18 * n.y + 0.22 * dot(n, vec3(SUN.x, 0.0, SUN.z)));
    vec3 light = albedo * (ambientColor * sky + sunColor * sun * facing);
    // każda powierzchnia odbija ok. 4 % nieba, a tone mapping tyle odejmuje: bez tego ciemne skały w cieniu są granatowe
    light += ${f(SKY_SHEEN)} * dot(ambientColor, vec3(0.3333)) * sky;
    #ifdef BUMPS
      // zagłębienia między kamieniami widzą mniej nieba
      light *= 0.84 + 0.16 * smoothstep(0.0, 0.5, relief);
      // połysk: mokra skała i śnieg pod słońce
      float shiny = max(mix(rough, 0.34, 0.8 * damp * (which.x == ${layerOf('basalt')} ? 1.0 : 0.35)), 0.3);
      shiny = mix(mix(shiny, mix(0.9, 0.42, shore), sand), 0.42, snow);
      float a2 = shiny * shiny * shiny * shiny;
      vec3 halfway = normalize(SUN + toCamera);
      float nh = max(dot(n, halfway), 0.0), nv = max(dot(n, toCamera), 0.05);
      float spread = nh * nh * (a2 - 1.0) + 1.0;
      float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(toCamera, halfway), 0.0), 5.0);
      float visibility = 0.5 / mix(2.0 * facing * nv, facing + nv, shiny * shiny);
      light += sunColor * sun * facing * min(a2 / (spread * spread) * visibility * fresnel, 6.0)
        * smoothstep(0.8, 0.45, shiny); // trawa i kamienie zasłaniają się same, więc matowe nie błyszczą
    #endif
    gl_FragColor = vec4(light, 1.0);
    #include <fog_fragment>
  }
`;

export interface IslandMaterial {
  readonly material: ShaderMaterial;
  use(textures: GroundTextures): void;
  /** Przesunięcia kafli i trzeci materiał w pikselu; bez nich shader jest o połowę tańszy. */
  setRich(on: boolean): void;
}

export function createIslandMaterial(
  light: { ambient: Color; sun: Color },
  forestShadow: Texture,
  textures: GroundTextures,
): IslandMaterial {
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
      uColor,
      uBumps,
      uNormal,
      uMasks,
      uLight,
      uForest: { value: forestShadow },
      uNoise: { value: noiseTexture() },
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
  };
}
