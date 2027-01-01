import { type Color, DoubleSide, FrontSide, ShaderMaterial, type Texture, Vector3 } from 'three';
import { CLOUD_SHADOW_GLSL, cloudShadow } from './cloud-shadow';
import { FIRE_LIGHT_GLSL, fireUniforms } from './fire-light';
import { FOREST_SHADOW_HALF_M, LEVEL_BLEND, TREE_NAMES } from './forest-layout';
import { SUN_DIR } from './island-light';
import { RELIEF_HALF_M } from './island-relief';
import { fogUniforms } from './sky-shader';
import { WIND_GLSL, windUniforms } from './wind';

// Wygląd drzew, krzewów i głazów (docs/grafika-v3-rtx.md, etap W10): liście przepuszczają słońce, wnętrze korony i dół lasu są
// w cieniu, a poziomy szczegółów przenikają się piksel po pikselu. Modele i atlasy budują tools/blender/flora.py i boulders.py.

/** Układ atlasu obrazków, te same liczby co w tools/blender/flora.py. */
const FRAME_COLS = 16;
const FRAME_AZIMUTHS = 8;
const FRAME_ELEVATIONS_DEG = [5, 35, 70] as const;
const FRAMES_PER_TREE = FRAME_AZIMUTHS * FRAME_ELEVATIONS_DEG.length;
const FRAME_ROWS = Math.ceil((TREE_NAMES.length * FRAMES_PER_TREE) / FRAME_COLS);

const f = (v: number): string => v.toFixed(5);
/** Odbicie nieba w ułamku światła rozproszonego, jak na gruncie (island-material.ts). */
const SHEEN = 0.05;

export interface PlantLight {
  ambient: Color;
  sun: Color;
  sunDir: Vector3;
}

/** Współrzędne wierzchołków są zapisane jako ułamek tylu metrów (`packed` w forest.ts); najwyższa sosna ma 31 m. */
export const PACKED_RANGE_M = 36;

/** To, co rośliny wiedzą o miejscu, w którym stoją; wspólne dla wszystkich materiałów. */
export interface PlantSite {
  /** Światło wypieczone na gruncie (`GroundTextures.light`): R słońce z cieniem góry, A odsłonięcie nieba. */
  uLight: { value: Texture };
  /** Cienie lasu na gruncie (forest-shadow.ts): R cień słońca, G korony nad gruntem. */
  uForest: { value: Texture };
}

/** Odcinek odległości, na którym widać dany poziom: `x` = tu się zaczyna (0 = od kamery), `y` = tu kończy [m]. */
export type LevelRange = { value: { x: number; y: number } };

const siteUniforms = (light: PlantLight, site: PlantSite): Record<string, { value: unknown }> => ({
  ...fogUniforms(),
  ...cloudShadow.uniforms,
  ...fireUniforms,
  ...windUniforms,
  ...site,
  ambientColor: { value: light.ambient },
  sunColor: { value: light.sun },
});

/** Barwa i światło w miejscu rośliny, liczone w wierzchołkach. */
const SITE_VERTEX_GLSL = /* glsl */ `
  uniform sampler2D uLight, uForest;
  uniform vec2 uRange;
  attribute vec4 iPlace; // podstawa i skala
  attribute vec4 iLook; // cosinus i sinus obrotu, jasność, numer modelu
  varying vec3 vSite; // słońce, niebo, blask odbity
  varying vec3 vTint;
  flat varying vec2 vShare;
  varying vec3 vFire; // światło ognia
  ${CLOUD_SHADOW_GLSL}
  ${FIRE_LIGHT_GLSL}
  const vec2 SUN_LEAN = vec2(${f(SUN_DIR.x / SUN_DIR.y)}, ${f(SUN_DIR.z / SUN_DIR.y)});
  vec3 turn(vec3 v) { return vec3(v.x * iLook.x + v.z * iLook.y, v.y, v.z * iLook.x - v.x * iLook.y); }
  /** Udział dalszego poziomu przy progu, jak \`farShare\` w forest-layout.ts. */
  float farShare(float away, float limit) {
    return clamp((away / max(limit, 0.001) - ${f(1 - LEVEL_BLEND)}) / ${f(2 * LEVEL_BLEND)}, 0.0, 1.0);
  }
  /** Ile tej rośliny rysuje ten poziom: piksele o szumie od x do y. false = nic. */
  bool visibleHere() {
    float away = distance(cameraPosition, iPlace.xyz);
    vShare = vec2(farShare(away, uRange.y), uRange.x > 0.0 ? farShare(away, uRange.x) : 1.0);
    return vShare.x < vShare.y;
  }
  /** \`h\` = wysokość nad podstawą [m], \`tall\` = wysokość całej rośliny [m]. */
  void lightSite(float h, float tall) {
    // promień słońca, który mija ten punkt, trafia w grunt trochę dalej: tam jest zapisany cień góry
    vec4 baked = textureLod(uLight, (iPlace.xz - SUN_LEAN * h) / ${f(2 * RELIEF_HALF_M)} + 0.5, 0.0);
    // gęstość koron w promieniu kilkunastu metrów, trochę w stronę słońca: im głębiej w lesie, tym ciemniej przy ziemi
    float wide = log2(24.0 * float(textureSize(uForest, 0).x) / ${f(2 * FOREST_SHADOW_HALF_M)});
    float crowd = textureLod(uForest, (iPlace.xz + SUN_LEAN * 5.0) / ${f(2 * FOREST_SHADOW_HALF_M)} + 0.5, wide).g;
    float deep = crowd * (1.0 - smoothstep(0.15, 0.95, h / max(tall, 14.0)));
    float foot = tall > 6.0 ? smoothstep(-0.5, 5.0, h) : 1.0;
    vFire = 0.6 * fireGlow(vec3(iPlace.x, iPlace.y + h, iPlace.z), vec3(0.0));
    vSite.x = baked.r * (1.0 - 0.75 * deep) * cloudSun(vec3(iPlace.x, iPlace.y + h, iPlace.z));
    vSite.y = baked.a * (1.0 - 0.4 * deep) * mix(0.6, 1.0, foot);
    vSite.z = 1.0 + 0.35 * (1.0 - baked.r); // w cieniu góry dochodzi światło odbite od zboczy, jak na gruncie
    // obok jasności też odcień: jedne drzewa są żółtsze, inne chłodniejsze
    float hue = fract(iLook.z * 37.0) - 0.5;
    vTint = iLook.z * vec3(1.0 + 0.22 * hue, 1.0, 1.0 - 0.3 * hue);
  }
`;

const FRAGMENT_COMMON_GLSL = /* glsl */ `
  uniform vec3 ambientColor, sunColor;
  varying vec3 vFire;
  varying vec3 vSite;
  varying vec3 vTint;
  flat varying vec2 vShare;
  const vec3 SUN = vec3(${SUN_DIR.toArray().map(f).join(', ')});
  const vec3 ROCK_TONE = vec3(1.32, 1.32, 1.24); // jak bazalt w gruncie (TONE w island-material.ts)
  /** Równomierny szum ekranowy [0..1): dwa poziomy tej samej rośliny dzielą się pikselami bez dziur i bez podwójnego rysowania. */
  float screenNoise() { return fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))); }
  /** Odbicie nieba od liści i kory. Tone mapping tyle odejmuje, więc bez tego ciemne pnie w cieniu są fioletowe. */
  vec3 sheen() { return vec3(${f(SHEEN)} * dot(ambientColor, vec3(0.3333)) * vSite.y); }
  bool otherLevel(float noise) { return noise < vShare.x || noise >= vShare.y; }
`;

/** Normalna z mapy na dowolnej siatce: kierunki U i V z pochodnych ekranu, bez stycznych w pliku. */
const BUMP_GLSL = /* glsl */ `
  vec3 bumped(vec3 n, vec3 at, vec2 uv, vec2 slope) {
    vec3 dx = dFdx(at), dy = dFdy(at);
    vec2 du = dFdx(uv), dv = dFdy(uv);
    vec3 a = cross(dy, n), b = cross(n, dx);
    vec3 t = a * du.x + b * dv.x, s = a * du.y + b * dv.y;
    float size = inversesqrt(max(max(dot(t, t), dot(s, s)), 1e-12));
    return normalize(n + (t * slope.x + s * slope.y) * size);
  }
`;

/**
 * Próg wycięcia, który na każdej mipmapie zostawia tyle samo gałązki, zmierzony na gotowym atlasie („Wynik W9”): prawie stały.
 * Podnoszenie alfy z odległością zlewało rzadkie igły w pełne płaty, a sama alfa jako krycie prześwitywała przez całą koronę.
 */
export const CUTOUT_GLSL = /* glsl */ `
  float cutout(float alpha, vec2 texel) {
    vec2 dx = dFdx(texel), dy = dFdy(texel);
    float mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
    float limit = 0.47 - 0.03 * clamp(mip - 3.0, 0.0, 4.0);
    return clamp((alpha - limit) / max(fwidth(alpha), 0.0001) + 0.5, 0.0, 1.0);
  }
`;

const texelsOf = (map: Texture): [number, number] => {
  const { width, height } = map.image as { width: number; height: number };
  return [width, height];
};

/** `tall` = wysokość każdego modelu [m]; `leaves` = drzewa i krzewy; `fine` = wypukłości z mapy i trzepot liści, czyli to, co widać tylko
 * z bliska; `plain` = bez mapy szczegółów, dla zintegrowanej karty. */
export function plantMaterial(
  { map, detail }: { map: Texture; detail: Texture },
  light: PlantLight,
  site: PlantSite,
  range: LevelRange,
  tall: readonly number[],
  { leaves, fine, plain }: { leaves: boolean; fine: boolean; plain: boolean },
): ShaderMaterial {
  return new ShaderMaterial({
    fog: true,
    side: leaves ? DoubleSide : FrontSide,
    forceSinglePass: true,
    alphaToCoverage: leaves && !plain, // samo krycie próbek kosztuje zintegrowaną kartę 2 ms
    defines: { ...(plain && { PLAIN: '' }), ...(leaves && { LEAVES: '' }), ...(fine && { BUMPS: '', ...(leaves && { FLUTTER: '' }) }) },
    uniforms: {
      ...siteUniforms(light, site),
      uRange: range,
      uMap: { value: map },
      uDetail: { value: detail },
      uTexels: { value: texelsOf(map) },
      uTall: { value: tall },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      #include <logdepthbuf_pars_vertex>
      uniform float uTall[${String(tall.length)}];
      varying vec2 vUv;
      varying vec3 vN, vWorld;
      ${SITE_VERTEX_GLSL}
      ${WIND_GLSL}
      #ifdef LEAVES
        attribute vec4 color;
        varying vec2 vLeaf; // ile nieba widać z tego miejsca korony, wysokość nad ziemią
      #endif
      void main() {
        if (!visibleHere()) {
          gl_Position = vec4(0.0, 0.0, 2.0, 1.0); // poza kadrem: tę roślinę rysuje w całości inny poziom
          return;
        }
        vec3 world = turn(position * ${f(PACKED_RANGE_M)}) * iPlace.w + iPlace.xyz;
        float h = world.y - iPlace.y;
        #ifdef LEAVES
          float tall = uTall[int(iLook.w + 0.5)] * iPlace.w;
          lightSite(h, tall);
          world = swayed(world, iPlace.xyz, color.rgb, tall);
          vLeaf = vec2(color.a, h);
        #else
          lightSite(h, 1.0);
        #endif
        vUv = uv;
        vN = turn(normal);
        vWorld = world;
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <logdepthbuf_vertex>
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D uMap, uDetail;
      uniform vec2 uTexels;
      varying vec2 vUv;
      varying vec3 vN, vWorld;
      ${FRAGMENT_COMMON_GLSL}
      ${CUTOUT_GLSL}
      #ifdef BUMPS
        ${BUMP_GLSL}
      #endif
      #ifdef LEAVES
        varying vec2 vLeaf;
      #endif
      void main() {
        vec4 t = texture2D(uMap, vUv);
        #ifdef LEAVES
          #ifdef PLAIN
            const float a = 1.0;
            if (t.a < 0.44 || otherLevel(screenNoise())) discard;
          #else
            float a = cutout(t.a, vUv * uTexels);
            if (a <= 0.0 || otherLevel(screenNoise())) discard;
          #endif
        #else
          float a = 1.0;
          if (otherLevel(screenNoise())) discard;
        #endif
        #include <logdepthbuf_fragment>
        #ifdef PLAIN
          vec4 d = vec4(0.5, 0.5, 0.4, 0.6); // średnie z mapy
        #else
          vec4 d = texture2D(uDetail, vUv);
        #endif
        vec3 toCamera = normalize(cameraPosition - vWorld);
        vec3 n = normalize(vN);
        #ifdef BUMPS
          n = bumped(n, vWorld, vUv, d.xy * 2.0 - 1.0);
        #endif
        #ifdef LEAVES
          float through = d.b, open = vLeaf.x, own = mix(0.45, 1.0, d.a);
          float facing = dot(n, SUN);
          // wnętrze korony stoi w cieniu własnych gałęzi
          float reach = smoothstep(0.1, 0.75, open);
          float against = max(-dot(toCamera, SUN), 0.0);
          float glow = 0.35 * max(-facing, 0.0) + 0.9 * against * against * against * against;
          float sun = (max(facing * 0.85 + 0.15, 0.0) * own + through * glow) * reach;
          vec3 sky = ambientColor * (0.75 + 0.35 * n.y) * open * own * 1.25;
        #else
          t.rgb *= ROCK_TONE;
          float sun = max(dot(n, SUN), 0.0);
          vec3 sky = ambientColor * (0.8 + 0.3 * n.y) * d.a;
        #endif
        gl_FragColor = vec4(t.rgb * vTint * (sky * vSite.y * vSite.z + sunColor * sun * vSite.x + vFire) + sheen(), a);
        #include <fog_fragment>
      }
    `,
  });
}

/** Klatka atlasu dla kierunku `d` w układzie drzewa: skąd ją zrobiono (D), jej prawo (R) i góra (U), oraz pole w atlasie. */
export const FRAME_GLSL = /* glsl */ `
  const vec2 GRID = vec2(${FRAME_COLS.toFixed(1)}, ${FRAME_ROWS.toFixed(1)});
  void pickFrame(vec3 d, float kind, float blur, out vec3 D, out vec3 R, out vec3 U, out vec2 cell) {
    float az = floor(atan(d.x, d.z) / PI2 * ${FRAME_AZIMUTHS.toFixed(1)} + 0.5 + blur);
    float up = degrees(asin(clamp(d.y, -1.0, 1.0))) + 20.0 * blur;
    float row = step(${((FRAME_ELEVATIONS_DEG[0] + FRAME_ELEVATIONS_DEG[1]) / 2).toFixed(1)}, up) + step(${((FRAME_ELEVATIONS_DEG[1] + FRAME_ELEVATIONS_DEG[2]) / 2).toFixed(1)}, up);
    float e = radians(row < 0.5 ? ${FRAME_ELEVATIONS_DEG[0].toFixed(1)} : row < 1.5 ? ${FRAME_ELEVATIONS_DEG[1].toFixed(1)} : ${FRAME_ELEVATIONS_DEG[2].toFixed(1)}), a = az * PI2 / ${FRAME_AZIMUTHS.toFixed(1)};
    D = vec3(sin(a) * cos(e), sin(e), cos(a) * cos(e));
    R = vec3(cos(a), 0.0, -sin(a));
    U = cross(D, R);
    float index = kind * ${FRAMES_PER_TREE.toFixed(1)} + row * ${FRAME_AZIMUTHS.toFixed(1)} + mod(az + ${FRAME_AZIMUTHS.toFixed(1)}, ${FRAME_AZIMUTHS.toFixed(1)});
    cell = vec2(mod(index, GRID.x), floor(index / GRID.x));
  }
  vec2 frameUv(vec2 cell, vec2 at) {
    vec2 uv = (cell + vec2(clamp(at.x, 0.01, 0.99), 1.0 - clamp(at.y, 0.01, 0.99))) / GRID;
    return vec2(uv.x, 1.0 - uv.y);
  }
`;

/** Bok klatki, wysokość i promień korony każdego drzewa [m], w kolejności `TREE_NAMES`. */
export type TreeFrames = readonly { frameM: number; heightM: number; radiusM: number }[];

/**
 * Obrazek dalekiego drzewa. `deep`: promień kamery trafia w powierzchnię zapisaną jako głębia, więc przy obrocie obraz się
 * przesuwa jak bryła; bez tego (na „niskiej”) jest płaski.
 */
export function impostorMaterial(
  { map, shape }: { map: Texture; shape: Texture },
  frames: TreeFrames,
  light: PlantLight,
  site: PlantSite,
  range: LevelRange,
  deep: boolean,
): ShaderMaterial {
  return new ShaderMaterial({
    fog: true,
    alphaToCoverage: true,
    defines: deep ? { DEEP: '' } : {},
    uniforms: {
      ...siteUniforms(light, site),
      uRange: range,
      uMap: { value: map },
      uShape: { value: shape },
      uTexels: { value: texelsOf(map) },
      uFrames: { value: frames.map((t) => new Vector3(t.frameM, t.heightM, t.radiusM)) },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      #include <logdepthbuf_pars_vertex>
      uniform vec3 uFrames[${String(frames.length)}];
      varying vec3 vFrom, vRay;
      flat varying vec3 vLook; // obrót i numer drzewa
      flat varying vec3 vSunLocal;
      #ifndef DEEP
        ${FRAME_GLSL}
        varying vec2 vAt;
        flat varying vec2 vCell;
      #endif
      ${SITE_VERTEX_GLSL}
      ${WIND_GLSL}
      vec3 unturn(vec3 v) { return vec3(v.x * iLook.x - v.z * iLook.y, v.y, v.z * iLook.x + v.x * iLook.y); }
      void main() {
        if (!visibleHere()) {
          gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
          return;
        }
        vec3 frame = uFrames[int(iLook.w + 0.5)] * iPlace.w;
        vec3 center = iPlace.xyz + vec3(0.0, 0.5 * frame.y, 0.0);
        vec3 d = normalize(cameraPosition - center);
        // płaszczyzna zawsze przodem do kamery
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), d) + vec3(1e-5, 0.0, 0.0));
        // kwadrat klatki jest w większości pusty, więc płat obejmuje samo drzewo: walec o promieniu korony widziany pod tym kątem
        float wide = 2.1 * frame.z, high = frame.y * length(d.xz) + 2.1 * frame.z * abs(d.y);
        vec3 off = right * position.x * wide + cross(d, right) * position.y * high;
        vFrom = unturn(cameraPosition - center) / frame.x;
        vRay = unturn(center + off - cameraPosition) / frame.x;
        vLook = vec3(iLook.xy, iLook.w);
        vSunLocal = unturn(vec3(${SUN_DIR.toArray().map(f).join(', ')}));
        #ifndef DEEP
          vec3 D, R, U;
          pickFrame(normalize(vFrom), iLook.w, 0.0, D, R, U, vCell);
          vec3 p = vFrom - vRay * (dot(vFrom, D) / dot(vRay, D));
          vAt = vec2(dot(p, R), dot(p, U)) + 0.5;
        #endif
        float h = clamp(0.5 * frame.y + off.y, 0.0, frame.y);
        lightSite(h, frame.y);
        vec3 world = center + off;
        world.xz += WIND * leanAt(iPlace.xz) * h;
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <logdepthbuf_vertex>
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D uMap, uShape;
      uniform vec2 uTexels;
      varying vec3 vFrom, vRay;
      flat varying vec3 vLook;
      #ifndef DEEP
        varying vec2 vAt;
        flat varying vec2 vCell;
      #endif
      ${FRAGMENT_COMMON_GLSL}
      ${CUTOUT_GLSL}
      ${FRAME_GLSL}
      flat varying vec3 vSunLocal; // kierunek słońca w układzie drzewa
      const float THROUGH = 0.5;
      void main() {
        float noise = screenNoise();
        if (otherLevel(noise)) discard;
        #ifndef DEEP
          vec2 cell = vCell, at = vAt;
        #else
          vec3 D, R, U;
          vec2 cell;
          // na granicy dwóch klatek piksele biorą raz jedną, raz drugą, więc przy obrocie drzewo nie przeskakuje
          pickFrame(normalize(vFrom), vLook.z, 0.3 * (fract(noise * 7.0) - 0.5), D, R, U, cell);
          vec3 p = vFrom - vRay * (dot(vFrom, D) / dot(vRay, D));
          vec2 at = vec2(dot(p, R), dot(p, U)) + 0.5;
          for (int i = 0; i < 2; i++) {
            float depth = textureLod(uShape, frameUv(cell, at), 2.0).a - 0.5; // wygładzona: skok głębi na krawędziach gałęzi rozrywałby obraz
            p = vFrom + vRay * ((depth - dot(vFrom, D)) / dot(vRay, D));
            at = vec2(dot(p, R), dot(p, U)) + 0.5;
          }
        #endif
        vec2 uv = frameUv(cell, at);
        // nachylenie z ciągłej części: na granicy klatek \`uv\` skacze i zwykły odczyt brałby najmniejszą mipmapę
        float texel = max(length(dFdx(vRay)), length(dFdy(vRay))) * uTexels.x / GRID.x;
        vec4 t = textureLod(uMap, uv, max(0.0, log2(texel)));
        // dobrane tak, żeby obrazek zasłaniał tyle samo co daleki poziom i miał tę samą jasność (gfx-shots --lod)
        #ifdef DEEP
          const float limit = 0.4, CARD_GAIN = 1.35;
        #else
          const float limit = 0.5, CARD_GAIN = 1.15;
        #endif
        float alpha = clamp((t.a - limit) / max(fwidth(t.a), 0.0001) + 0.5, 0.0, 1.0);
        if (alpha <= 0.0 || any(greaterThan(abs(at - 0.5), vec2(0.49)))) discard;
        #include <logdepthbuf_fragment>
        vec3 v = textureLod(uShape, uv, max(0.0, log2(texel))).rgb * 2.0 - 1.0;
        vec3 n = normalize(vec3(v.x * vLook.x + v.z * vLook.y, v.y, v.z * vLook.x - v.x * vLook.y));
        float facing = dot(n, SUN);
        float sun = max(facing * 0.85 + 0.15, 0.0) + THROUGH * (0.35 * max(-facing, 0.0) + 0.9 * pow(max(dot(normalize(vRay), vSunLocal), 0.0), 4.0));
        // jasność wyrównana do dalekiego poziomu (gfx-shots --lod)
        gl_FragColor = vec4(t.rgb * vTint * CARD_GAIN * (ambientColor * (0.75 + 0.35 * n.y) * 1.25 * vSite.y * vSite.z + sunColor * sun * vSite.x) + sheen(), alpha);
        #include <fog_fragment>
      }
    `,
  });
}
