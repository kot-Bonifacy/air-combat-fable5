import { type Color, DoubleSide, FrontSide, ShaderMaterial, type Texture } from 'three';
import { CLOUD_SHADOW_GLSL, cloudShadow } from './cloud-shadow';
import { FIRE_LIGHT_GLSL, fireUniforms } from './fire-light';
import { type GroundSurvey, NODES_GLSL, PIXEL_M } from './ground-survey';
import { SUN_DIR } from './island-light';
import { CUTOUT_GLSL } from './plant-material';
import { fogUniforms } from './sky-shader';
import { FADE_FROM, type Growth, type Spread } from './undergrowth-layout';
import { WIND_GLSL, windUniforms } from './wind';

// Wygląd trawy, paproci i kamyków (docs/grafika-v3-rtx.md, etap W11). Miejsce, barwę i światło kępa bierze z mapy gruntu
// (ground-survey.ts), a gdy maleje na końcu zasięgu, wtapia się w łąkę o tej samej barwie. Atlas buduje tools/blender/undergrowth.py.

const f = (v: number): string => v.toFixed(5);
const linear = (rgb: readonly number[]): string => `vec3(${rgb.map((v) => f(((v / 255 + 0.055) / 1.055) ** 2.4)).join(', ')})`;

/** Atlas: pola kart trawy [px] i średnia barwa zieleni w wierszach, te same liczby co w undergrowth.py (`MEAN`). */
const ATLAS = { w: 2048, h: 1536, cell: 256, margin: 4 } as const;
const CARD_MEAN = [
  [76, 86, 40], // łąka
  [84, 90, 44], // wysoka trawa
  [76, 86, 40], // kwiaty
  [118, 112, 72], // wydmy
] as const;
/** Średnia barwa `boulders-v2-color` (`BASALT` w boulders.py). */
const STONE_MEAN = [74, 69, 65] as const;

export function undergrowthMaterial(
  growth: Growth,
  { map, detail }: { map: Texture; detail: Texture },
  light: { ambient: Color; sun: Color },
  survey: GroundSurvey,
  { fullM, reachM }: Spread,
): ShaderMaterial {
  const leafy = growth !== 'stone';
  return new ShaderMaterial({
    name: `undergrowth_${growth}`,
    fog: true,
    side: leafy ? DoubleSide : FrontSide,
    forceSinglePass: true,
    alphaToCoverage: leafy,
    defines: { [growth.toUpperCase()]: '', ...(leafy && { LEAFY: '' }) },
    uniforms: {
      ...fogUniforms(),
      ...cloudShadow.uniforms,
      ...fireUniforms,
      ...windUniforms,
      ...survey.uniforms,
      uMap: { value: map },
      uDetail: { value: detail },
      ambientColor: { value: light.ambient },
      sunColor: { value: light.sun },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      #include <logdepthbuf_pars_vertex>
      uniform sampler2D uGround, uGroundMore;
      attribute vec2 iPatch; // środek kwadratu
      attribute vec4 aRoot; // miejsce w kwadracie, zasięg, losowa liczba
      varying vec2 vUv;
      varying vec3 vN, vWorld;
      varying vec3 vLit; // słońce, niebo, wysokość w kępie 0..1
      flat varying vec4 vTone; // barwa, przez którą mnoży się obraz; A = ile zostaje własnej barwy
      varying vec3 vFire; // światło ognia
      flat varying vec3 vBase; // barwa gruntu do pomnożenia przez samą jasność obrazu
      ${CLOUD_SHADOW_GLSL}
      ${FIRE_LIGHT_GLSL}
      ${NODES_GLSL}
      ${WIND_GLSL}
      const vec3 SUN = vec3(${SUN_DIR.toArray().map(f).join(', ')});
      const vec3 CARD_MEAN[4] = vec3[4](${CARD_MEAN.map(linear).join(', ')});
      const vec3 STONE_MEAN = ${linear(STONE_MEAN)};
      const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
      float hash(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * 0.1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      /** Plamy o wielkości ok. jednego oczka, 0..1. */
      float blotch(vec2 p) {
        vec2 i = floor(p), t = p - i;
        t = t * t * (3.0 - 2.0 * t);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), t.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), t.x), t.y);
      }
      /** Wielkość kępy tam, gdzie rośnie ich ułamek \`share\`: przy zerze nie ma żadnej, przy jedynce stoją wszystkie. */
      float grows(float chance, float share) { return smoothstep(0.9 * chance, 0.9 * chance + 0.1, share); }
      void main() {
        gl_Position = vec4(0.0, 0.0, 2.0, 1.0); // poza kadrem, dopóki nie wiadomo, że tu coś rośnie
        // ten sam wzór kwadratu w ośmiu ułożeniach
        float own = hash(iPatch), angle = floor(own * 4.0) * PI * 0.5, side = fract(own * 4.0) < 0.5 ? -1.0 : 1.0;
        mat2 turn = mat2(cos(angle), -sin(angle), sin(angle), cos(angle));
        vec2 root = iPatch + turn * vec2(aRoot.x * side, aRoot.y);
        vec3 foot = groundAt(root);
        float away = distance(cameraPosition, foot);
        float life = 1.0 - smoothstep(${f(FADE_FROM)}, 1.0, away / aRoot.z);
        if (life <= 0.01) return;
        // numer piksela ze współrzędnych świata: liczony od rogu mapy zmieniałby się po jej przesunięciu i kępa na granicy by przeskoczyła
        ivec2 at = ivec2(floor(root / ${f(PIXEL_M)}) - round(uWindow.xy / ${f(PIXEL_M)}));
        vec4 ground = texelFetch(uGround, at, 0), more = texelFetch(uGroundMore, at, 0);
        float seed = fract(aRoot.w + own * 7.0), chance = fract(seed * 13.7);
        vec3 off = vec3(turn * position.xz, position.y).xzy; // bez odbicia: obracałoby ścianki kamieni na lewą stronę
        vN = vec3(turn * normal.xz, normal.y).xzy;
        vUv = uv;
        float gust = gustAt(root);

        #ifdef GRASS
          float weight = max(-1.6 * more.b, ground.a);
          bool dune = weight > ground.a;
          life *= grows(chance, smoothstep(0.1, 0.85, weight));
          if (life <= 0.01) return;
          float tall = smoothstep(0.5, 0.72, blotch(root / 31.0)), bloom = blotch(root / 17.0 + 40.0) - more.a; // w lesie kwiatów nie ma
          int row = dune ? 3 : bloom > 0.6 && chance < 0.8 * (bloom - 0.5) ? 2 : seed < tall ? 1 : 0;
          // na jednej polanie rośnie jeden gatunek kwiatów
          float column = row == 2 ? floor(4.0 * fract(blotch(floor(root / 60.0)) * 7.0)) : floor(4.0 * fract(seed * 5.3));
          vUv = vec2((column + uv.x) / 4.0, (float(row) * ${f(ATLAS.cell)} + mix(1.0, ${f(ATLAS.cell - ATLAS.margin)}, uv.y)) / ${f(ATLAS.h)});
          float size = (0.85 + 0.55 * fract(seed * 3.1)) * (dune ? 1.15 : 1.0);
          // rzadsze kępy z daleka są większe, więc łąka nie łysieje
          size *= 1.0 + 0.7 * smoothstep(${f(fullM)}, ${f(reachM)}, away);
          off *= size * vec3(mix(0.5, 1.0, life), life, mix(0.5, 1.0, life));
          vLit.z = 1.0 - uv.y;
          // na skraju ziemi i skały trawa jest zielona, a nie brązowa jak grunt pod nią
          vec3 base = dune ? mix(ground.rgb, vec3(0.17, 0.15, 0.065), 0.75) : mix(vec3(0.062, 0.1, 0.018), ground.rgb, max(smoothstep(0.3, 0.9, ground.a), smoothstep(350.0, 500.0, foot.y)));
          vTone = vec4(base / CARD_MEAN[row] * (0.85 + 0.3 * fract(seed * 9.1)) * (0.92 + 0.16 * gust), row == 2 ? 1.0 : 0.0);
          vBase = vTone.rgb * CARD_MEAN[row] / dot(CARD_MEAN[row], LUMA);
          float bend = vLit.z * vLit.z * size * life;
        #endif
        #ifdef FERN
          // paprocie stoją w cieniu drzew i na skraju zagajników, w płatach
          float shade = smoothstep(0.05, 0.3, more.a) * smoothstep(0.3, 0.5, blotch(root / 13.0 + 9.0));
          life *= grows(chance, shade * ground.a);
          if (life <= 0.01) return;
          float size = 0.9 + 0.7 * fract(seed * 3.1);
          off *= size * life;
          vLit.z = clamp(0.25 + length(off) * 1.1, 0.0, 1.0);
          vTone = vec4(vec3(2.2, 2.0, 1.4) * (0.85 + 0.4 * fract(seed * 9.1)), 0.0);
          float bend = 0.5 * off.y;
        #endif
        #ifdef STONE
          float pile = smoothstep(0.25, 0.75, blotch(root / 7.0)); // leżą grupami
          life *= grows(chance, more.b * mix(0.25, 1.0, pile));
          if (life <= 0.01) return;
          float size = 0.22 + 0.8 * pow(fract(seed * 3.1), 3.0);
          off *= size * life;
          vLit.z = 1.0;
          vTone = vec4(mix(vec3(1.35), ground.rgb / STONE_MEAN, 0.6) * (0.8 + 0.4 * fract(seed * 9.1)), 0.0);
          const float bend = 0.0;
        #endif

        vec3 world = foot + off;
        world.y += dot(groundLean, off.xz); // szeroka kępa leży na stoku, a nie wisi nad nim jednym końcem
        #ifdef LEAFY
          world.xz += WIND * bend * (0.04 + 0.2 * gust + 0.05 * sin(uWindTime * 3.1 + seed * 40.0));
        #endif
        vWorld = world;
        float clouds = cloudSun(foot);
        vLit.x = more.r * clouds;
        #ifndef GRASS
          // mapa ma słońce razem z pochyleniem gruntu, a paproć i kamień mają własne ścianki
          vLit.x /= max(dot(normalize(vec3(-groundLean.x, 1.0, -groundLean.y)), SUN), 0.3);
        #endif
        vLit.y = more.g;
        vFire = fireGlow(world, vec3(0.0));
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
      uniform vec3 ambientColor, sunColor;
      varying vec2 vUv;
      varying vec3 vN, vWorld;
      varying vec3 vLit;
      flat varying vec4 vTone;
      flat varying vec3 vBase;
      varying vec3 vFire;
      const vec3 SUN = vec3(${SUN_DIR.toArray().map(f).join(', ')});
      const float SOFTER = 0.6; // trochę mniejsza mipmapa: pojedyncze źdźbła migotały przy najmniejszym ruchu
      ${CUTOUT_GLSL}
      void main() {
        vec4 t = texture2D(uMap, vUv, SOFTER);
        #ifdef LEAFY
          #ifdef GRASS
            float far;
          #endif
          float a = cutout(t.a, vUv * vec2(${f(ATLAS.w)}, ${f(ATLAS.h)}));
          #ifdef GRASS
            // z daleka źdźbła są węższe od piksela: miękki brzeg zamiast ostrego, bo tło ma tę samą barwę, a ostry migocze
            vec2 texels = fwidth(vUv * vec2(${f(ATLAS.w)}, ${f(ATLAS.h)}));
            far = smoothstep(0.5, 1.8, max(texels.x, texels.y));
            a = mix(a, smoothstep(0.12, 0.8, t.a), far);
            // karta widziana z kantu to jasna kreska, więc znika na rzecz sąsiednich
            a *= smoothstep(0.12, 0.34, abs(dot(normalize(vN), normalize(cameraPosition - vWorld))));
          #endif
          if (a <= 0.02) discard;
        #else
          const float a = 1.0;
        #endif
        #include <logdepthbuf_fragment>
        vec4 d = texture2D(uDetail, vUv, SOFTER + 0.7);
        vec3 color = t.rgb * vTone.rgb;
        #ifdef GRASS
          color = mix(color, vBase * dot(t.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.6); // odcień bliżej gruntu niż skanu
        #endif
        // płatki zostają żółte, pomarańczowe i białe, zieleń bierze barwę łąki
        float petal = vTone.a * smoothstep(0.95, 1.25, max(t.r, t.b * 1.3) / max(t.g, 1e-3));
        color = mix(color, t.rgb * 1.3, petal);
        float own = mix(0.5, 1.0, d.a);
        #ifdef GRASS
          own = mix(own, 0.8, 0.6 * far);
        #endif
        vec3 toCamera = normalize(cameraPosition - vWorld);
        #ifdef GRASS
          own *= mix(0.55, 1.2, vLit.z); // przy ziemi źdźbła zasłaniają się nawzajem
          own *= 2.1; // średnia jasność taka jak gruntu (gfx-shots --trawa)
          float against = max(-dot(toCamera, SUN), 0.0);
          float sun = own * (0.85 + 0.5 * (d.g - 0.5)) + d.b * (0.25 + 1.1 * against * against * against) * vLit.z;
          float sky = own;
        #else
          vec3 n = normalize(vN);
          #ifdef LEAFY
            own *= mix(0.45, 1.0, vLit.z);
            float facing = dot(n, SUN), against = max(-dot(toCamera, SUN), 0.0);
            float sun = max(facing * 0.85 + 0.15, 0.0) * own + d.b * (0.35 * max(-facing, 0.0) + 0.5 * against * against * against) * vLit.z;
          #else
            float sun = max(dot(n, SUN), 0.0) * own;
          #endif
          float sky = own * (0.8 + 0.3 * n.y);
        #endif
        vec3 light = color * (ambientColor * sky * vLit.y + sunColor * sun * vLit.x + vFire * own);
        light += 0.05 * dot(ambientColor, vec3(0.3333)) * vLit.y * own; // odbicie nieba, jak na gruncie
        gl_FragColor = vec4(light, a);
        #include <fog_fragment>
      }
    `,
  });
}
