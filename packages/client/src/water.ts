import {
  Color,
  DataTexture,
  LinearFilter,
  Mesh,
  PlaneGeometry,
  RepeatWrapping,
  RGFormat,
  ShaderMaterial,
  TextureLoader,
  Vector3,
} from 'three';
import type { Terrain } from '@air-combat/shared';
import { paintShoreMap, SHORE_DEPTH_M, SHORE_MAP_HALF_M, SHORE_MAP_PX, SHORE_REACH_M } from './shore-map';
import { fogUniforms, SKY_GLSL, skyUniforms } from './sky-shader';
import { loadWaves, WAVE_FRAMES, WAVE_RANGE, WAVE_SQUARE_RANGE, waveFrame } from './water-waves';

// Morze: płaska siatka, a fale tylko w świetle. Kilka wielkości fal z jednej animacji z Blendera (water-waves.ts),
// odbicie analitycznego nieba (bez planar reflection), droga blasku pod słońcem, piana na grzbietach w podmuchach
// i piaszczyste dno prześwitujące przy brzegu.

const OCEAN_SIZE_M = 44_000;
export const OCEAN_COLOR = 0x1b4256;

/**
 * Wielkości fal: bok kafla [m], kąt względem wiatru [rad], odchylenie nachylenia. Boki są niewspółmierne, a kąty
 * różne, żeby nie układały się w kratę. Bez `setDetail(true)` trzecia jest tylko blisko kamery, a czwartej nie ma;
 * z nim czwarta jest tylko blisko.
 */
const WAVES = [
  { tileM: 613, turn: 0.95, slope: 0.05 },
  { tileM: 137, turn: 1.45, slope: 0.085 },
  { tileM: 19, turn: 0.55, slope: 0.095 },
  { tileM: 4.3, turn: 1.2, slope: 0.07 },
] as const;
/** Wariancja nachylenia zmarszczek mniejszych niż wszystkie fale: szerokość blasku słońca z bliska. */
const RIPPLE_VARIANCE = 0.0022;

const FOAM_COLOR = 0xe9efec;
const SEABED_COLOR = 0xc9b78c;
/** Barwa światła przechodzącego przez cienki grzbiet fali. */
const CREST_COLOR = 0x2f8f8c;

export interface Water {
  mesh: Mesh;
  /** Animacja: czas [s] + pozycja kamery do odbicia. */
  update(elapsedS: number, cameraPos: Vector3): void;
  setDetail(on: boolean): void;
}

const f = (v: number): string => v.toFixed(5);

/**
 * Drobne fale i-tej wielkości tylko blisko kamery: zanikają od `fromM`, dwa razy dalej już ich nie ma. Pochodne liczone
 * przed gałęzią if, bo wewnątrz automatyczne są nieokreślone.
 */
const nearWaveGlsl = (i: number, fromM: number): string => {
  const { tileM, turn, slope } = WAVES[i]!;
  const [c, s] = [f(Math.cos(turn)), f(Math.sin(turn))];
  return /* glsl */ `
    float awayM = distance(uCameraPos, vWorldPos);
    const mat2 toTile = mat2(${c}, -${s}, ${s}, ${c});
    vec2 nearUv = toTile * p / ${f(tileM)};
    vec2 nearDx = dFdx(nearUv), nearDy = dFdy(nearUv);
    if (awayM < ${f(2 * fromM)}) {
      float from = floor(uFrames[${i}]);
      vec2 near = mix(
        textureGrad(uWaves, vec3(nearUv, from), nearDx, nearDy).xy,
        textureGrad(uWaves, vec3(nearUv, mod(from + 1.0, ${f(WAVE_FRAMES)})), nearDx, nearDy).xy,
        uFrames[${i}] - from
      ) * 2.0 - 1.0;
      // wektor z lewej strony macierzy = obrót z powrotem do świata
      tilt2 += near * toTile * ${f(WAVE_RANGE * slope)} * smoothstep(${f(2 * fromM)}, ${f(fromM)}, awayM);
    }
  `;
};

/** Odczyt i-tej wielkości fal: nachylenie w świecie i wariancja fal zgubionych w mipmapie. */
const waveGlsl = (i: number): string => {
  const { tileM, turn, slope } = WAVES[i]!;
  const [c, s] = [f(Math.cos(turn)), f(Math.sin(turn))];
  return /* glsl */ `
    vec4 wave${i} = waveAt(vec2(${c} * p.x + ${s} * p.y, ${c} * p.y - ${s} * p.x) / ${f(tileM)}, uFrames[${i}]);
    vec2 tilt${i} = (wave${i}.xy * 2.0 - 1.0) * ${f(WAVE_RANGE)};
    float lost${i} = max(0.5 * (wave${i}.w * ${f(WAVE_SQUARE_RANGE)} - dot(tilt${i}, tilt${i})), 0.0) * ${f(slope * slope)};
    tilt${i} = vec2(${c} * tilt${i}.x - ${s} * tilt${i}.y, ${s} * tilt${i}.x + ${c} * tilt${i}.y) * ${f(slope)};
  `;
};

/** `sunIrradiance` = natężenie słońca w jednostkach sceny (biała matowa powierzchnia × π). */
export function createOceanWater(terrain: Terrain, sunIrradiance: number): Water {
  const foamMap = new TextureLoader().load('/textures/water/foam-v1.webp');
  foamMap.wrapS = foamMap.wrapT = RepeatWrapping;

  const shore = new DataTexture(paintShoreMap(terrain), SHORE_MAP_PX, SHORE_MAP_PX, RGFormat);
  shore.minFilter = shore.magFilter = LinearFilter;
  shore.needsUpdate = true;

  // uniformy animowane trzymane w lokalnych stałych (uniknięcie indeksowania
  // material.uniforms — strict noUncheckedIndexedAccess daje tam `| undefined`)
  const uTime = { value: 0 };
  const uCameraPos = { value: new Vector3() };
  const uFrames = { value: WAVES.map(() => 0) };

  const material = new ShaderMaterial({
    fog: true,
    // bez polygonOffset: przy odwróconej głębi odsuwałby taflę i odsłaniał dno, przesuwając linię brzegu
    uniforms: {
      ...skyUniforms(),
      ...fogUniforms(),
      uWaves: loadWaves(4),
      uFoam: { value: foamMap },
      uShore: { value: shore },
      uFrames,
      uCameraPos,
      uTime,
      uSunIrradiance: { value: sunIrradiance },
      waterColor: { value: new Color(OCEAN_COLOR) },
      seabedColor: { value: new Color(SEABED_COLOR) },
      crestColor: { value: new Color(CREST_COLOR) },
      foamColor: { value: new Color(FOAM_COLOR) },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      #include <fog_pars_vertex>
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
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      #include <fog_pars_fragment>
      uniform sampler2DArray uWaves;
      uniform sampler2D uFoam, uShore;
      uniform float uFrames[${WAVES.length}];
      uniform vec3 waterColor, seabedColor, crestColor, foamColor, uCameraPos;
      uniform float uTime, uSunIrradiance;
      varying vec3 vWorldPos;
      ${SKY_GLSL}

      vec4 waveAt(vec2 uv, float frame) {
        float from = floor(frame);
        return mix(
          texture(uWaves, vec3(uv, from)),
          texture(uWaves, vec3(uv, mod(from + 1.0, ${f(WAVE_FRAMES)}))),
          frame - from
        );
      }

      void main() {
        #include <logdepthbuf_fragment>
        vec2 p = vWorldPos.xz;
        ${waveGlsl(0)}
        ${waveGlsl(1)}
        #ifdef WATER_DETAIL
          ${waveGlsl(2)}
          ${nearWaveGlsl(3, 75)}
        #else
          vec2 tilt2 = vec2(0.0);
          float lost2 = ${f(WAVES[2].slope ** 2)};
          ${nearWaveGlsl(2, 200)}
        #endif

        // podmuchy: plamy mocniej i słabiej zmarszczonej wody, wolno sunące z wiatrem
        float gust = 0.6 * texture2D(uFoam, vec2(0.8 * p.x + 0.6 * p.y, 0.8 * p.y - 0.6 * p.x) / 4300.0 - vec2(uTime * 0.0012, 0.0)).g
          + 0.4 * texture2D(uFoam, vec2(0.6 * p.x + 0.8 * p.y, 0.6 * p.y - 0.8 * p.x) / 1270.0 - vec2(uTime * 0.004, 0.0)).g;
        gust = smoothstep(0.1, 0.9, gust);
        float rough = mix(0.65, 1.2, gust);

        vec2 tilt = tilt0 + (tilt1 + tilt2) * rough; // nachylenie tafli dh/dx, dh/dz
        float variance = ${f(RIPPLE_VARIANCE)} * rough + lost0 + (lost1 + lost2) * rough * rough;
        vec3 N = normalize(vec3(-tilt.x, 1.0, -tilt.y));
        vec3 V = normalize(uCameraPos - vWorldPos);
        float cosV = max(dot(N, V), 0.02);

        // Fresnel uśredniony po falach zbyt małych na piksel (Bruneton i in. 2010): morze przy horyzoncie jest
        // ciemniejsze od nieba, bo widać głównie stoki zwrócone do patrzącego
        float sigma = sqrt(variance);
        float fresnel = 0.02 + 0.98 * pow(1.0 - cosV, 5.0 * exp(-2.69 * sigma)) / (1.0 + 22.7 * pow(sigma, 1.5));
        vec3 R = reflect(-V, N);
        vec3 reflected = skyGradient(min(abs(R.y) + sigma, 1.0)); // woda odbija TYLKO niebo (nigdy „pod siebie")

        // woda: jaśniejsza na stokach zwróconych do słońca, zielonkawa w cienkich grzbietach
        float crest = 0.45 * wave0.z + 0.55 * wave1.z;
        float facing = dot(N, sunDir) - sunDir.y;
        vec3 body = waterColor * 0.85 * (1.0 + 2.2 * facing) * mix(1.06, 0.94, gust);
        body += crestColor * 0.3 * max(crest - 0.45, 0.0);

        // grzywacze: tylko najostrzejsze grzbiety i tylko w podmuchach
        float lace = texture2D(uFoam, p / 31.0).r;
        float foam = smoothstep(0.66, 0.95, crest + 0.22 * (gust - 0.5)) * smoothstep(0.1, 0.6, lace) * 0.8;

        vec2 shoreUv = p / ${f(2 * SHORE_MAP_HALF_M)} + 0.5;
        vec2 dx = dFdx(p), dy = dFdy(p);
        if (all(lessThan(abs(shoreUv - 0.5), vec2(0.5)))) {
          vec2 shore = textureLod(uShore, shoreUv, 0.0).rg * vec2(${f(SHORE_REACH_M)}, ${f(SHORE_DEPTH_M)});
          // dno widać przez wodę, która najszybciej gasi czerwień; nad płytkim dnem tańczą smugi światła
          vec3 clear = exp(-shore.y * vec3(0.45, 0.13, 0.12));
          vec3 seabed = seabedColor * (0.75 + 0.7 * wave1.z * exp(-0.3 * shore.y));
          body = mix(body, seabed, clear);
          if (shore.x < 60.0) {
            // piana: stały postrzępiony pas przy piasku i fale, które nadchodzą, rosną i gasną
            float a = textureGrad(uFoam, p / 97.0 + uTime * 0.004, dx / 97.0, dy / 97.0).g;
            float b = textureGrad(uFoam, p.yx / 41.0 - uTime * 0.007, dx.yx / 41.0, dy.yx / 41.0).r;
            float rag = 0.6 * (a - 0.5) + 0.5 * (b - 0.45);
            float d = shore.x + rag * 9.0;
            // z daleka pas się rozmywa i blednie, zamiast migotać albo robić się grubym konturem
            float soft = 1.5 + sqrt(length(dx) * length(dy));
            float surf = 1.0 - smoothstep(3.5 - soft, 3.5 + soft, d);
            float phase = fract(uTime * 0.075 + a * 0.6);
            float behind = d - 30.0 * (1.0 - phase); // za grzbietem zostaje rzednąca koronka
            float line = 1.0 - smoothstep(1.2, 1.2 + 1.5 * soft, abs(behind));
            float trail = smoothstep(0.0, 1.5, behind) * (1.0 - smoothstep(2.0, 13.0, behind)) * b;
            surf = max(surf, (line * (0.45 + 0.9 * b) + 0.7 * trail) * smoothstep(0.0, 0.5, phase));
            surf *= smoothstep(60.0, 40.0, shore.x);
            foam = max(foam, clamp(surf, 0.0, 1.0) * 0.85 * min(1.0, 4.5 / soft));
          }
        }
        vec3 col = mix(body, reflected, fresnel);

        // słońce: ile zmarszczek w tym pikselu ma nachylenie odbijające je prosto w oko
        vec3 H = normalize(V + sunDir);
        vec2 miss = -H.xz / H.y - tilt;
        float glints = exp(-0.5 * dot(miss, miss) / variance) / (2.0 * PI * variance);
        float sunFresnel = 0.02 + 0.98 * pow(1.0 - max(dot(H, V), 0.0), 5.0);
        col += sunColor * uSunIrradiance * sunFresnel * glints / (4.0 * max(cosV, 0.12) * pow(H.y, 4.0));

        col = mix(col, foamColor, foam);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });

  const mesh = new Mesh(new PlaneGeometry(OCEAN_SIZE_M, OCEAN_SIZE_M), material);
  mesh.name = 'ocean';
  mesh.rotation.x = -Math.PI / 2;
  return {
    mesh,
    update: (elapsedS, cameraPos) => {
      uTime.value = elapsedS;
      WAVES.forEach(({ tileM }, i) => (uFrames.value[i] = waveFrame(elapsedS, tileM)));
      uCameraPos.value.copy(cameraPos);
    },
    setDetail: (on) => {
      material.defines = on ? { WATER_DETAIL: '' } : {};
      material.needsUpdate = true;
    },
  };
}
