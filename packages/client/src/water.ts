import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Mesh,
  ShaderMaterial,
  type Texture,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { CLOUD_SHADOW_GLSL, cloudShadow } from './cloud-shadow';
import { FIRE_LIGHT_GLSL, fireUniforms, MAX_FIRE_LIGHTS } from './fire-light';
import { SHORE_DEPTH_M, SHORE_MAP_HALF_M, SHORE_REACH_M } from './shore-map';
import { fogUniforms, SKY_GLSL } from './sky-shader';
import { FOAM_LIGHT, SURF_GLSL } from './surf';
import { WaterSim } from './water-sim';
import { CASCADES, FULL_GRID } from './water-spectrum';

// Morze: fale z prawdziwego spektrum liczone na karcie (water-sim.ts) w trzech skalach. Blisko kamery siatka naprawdę
// faluje, dalej fale są tylko w świetle, a te za małe na piksel poszerzają blask słońca. Barwa wody prawie nie zależy od
// nachylenia, bo z powietrza fale widać w odbitym niebie. Do tego piana na łamiących się grzbietach i piaszczyste dno.

export const OCEAN_COLOR = 0x1b4256;
/** Światło wracające z głębi. Tone mapping odejmuje najsłabszą składową, więc bez zapasu czerwieni woda byłaby plastikowo niebieska. */
const BODY_COLOR = 0x354a62;
const SEABED_COLOR = 0xc9b78c;
/** Barwa światła przechodzącego przez cienki grzbiet fali. */
const CREST_COLOR = 0x2f8f8c;

/** Wariancja nachylenia w jednej osi zmarszczek krótszych niż najdrobniejsza skala fal (Cox i Munk 1954). */
const RIPPLE_VARIANCE = 0.009;
/** Tuż przy kamerze połowę zmarszczek pokazuje ta sama najdrobniejsza skala, tyle razy pomniejszona: słońce iskrzy się w nich. */
const RIPPLE_SHRINK = 6.7;
/** Tarcza słońca w odbiciu jest prześwietlona; osłabiona, żeby w blasku było widać fale. */
const GLINT_GAIN = 0.3;

/**
 * Drugi wycinek tej samej skali fal, obrócony o `turn` [rad] i przesunięty. Udział wycinków zmienia się płynnie po morzu,
 * więc z wysokości nie widać kraty powtórzeń; suma kwadratów udziałów = 1, żeby fale nigdzie nie malały.
 */
const PATCHES = [
  { turn: 0.19, shift: [0.37, 0.61] },
  { turn: -0.31, shift: [0.23, 0.79] },
] as const;

/** Port za falochronem (Site „harbor” w `tools/blender/ground.py`): łodzie stoją nieruchomo, więc fale ich nie zalewają. */
const HARBOUR = { x: 649, z: 2330, calmM: 75, openM: 150 };

/** Siatka tafli wokół kamery: pierścienie coraz rzadsze z odległością. */
const MESH_NEAR_M = 2;
const MESH_FAR_M = 62_000;
const MESH_DETAIL = { low: { rings: 150, sectors: 192 }, full: { rings: 260, sectors: 352 } } as const;

export interface Water {
  mesh: Mesh;
  /** Animacja: czas [s] i pozycja kamery. Wołać przed renderem, bo liczy fale na karcie. */
  update(elapsedS: number, cameraPos: Vector3): void;
  /** Przelicza wszystkie skale fal bez czekania na zegar (pomiar kosztu). */
  recompute(): void;
  setDetail(on: boolean): void;
}

const f = (v: number): string => v.toFixed(6);

/** Pierścienie o promieniach rosnących w stałym stosunku. */
export function waterDisc({ rings, sectors }: { rings: number; sectors: number }): BufferGeometry {
  const positions = new Float32Array((rings * sectors + 1) * 3);
  const index: number[] = [];
  const at = (ring: number, sector: number): number => 1 + ring * sectors + (sector % sectors);
  for (let r = 0; r < rings; r++) {
    const radius = MESH_NEAR_M * (MESH_FAR_M / MESH_NEAR_M) ** (r / (rings - 1));
    for (let s = 0; s < sectors; s++) {
      const angle = ((s + (r % 2) / 2) / sectors) * 2 * Math.PI; // co drugi pierścień o pół kroku: trójkąty bez smug
      positions.set([radius * Math.cos(angle), 0, radius * Math.sin(angle)], at(r, s) * 3);
      if (r === 0) index.push(0, at(0, s + 1), at(0, s));
      else {
        const [a, b, c, d] = [at(r - 1, s), at(r - 1, s + 1), at(r, s), at(r, s + 1)];
        if (r % 2) index.push(a, b, c, b, d, c);
        else index.push(a, d, c, a, b, d);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(index);
  return geometry;
}
const ringStep = (rings: number): number => (MESH_FAR_M / MESH_NEAR_M) ** (1 / (rings - 1)) - 1;

/** Wspólne dla obu shaderów: współrzędne wycinków fal i ich udziały. */
const PATCH_GLSL = /* glsl */ `
  uniform sampler2D uFoam;
  uniform float uTiles[${CASCADES.length}];
  ${PATCHES.map(({ turn }, i) => {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    return `const mat2 PATCH${i} = mat2(${f(c)}, ${f(s)}, ${f(-s)}, ${f(c)});`;
  }).join('\n')}
  ${PATCHES.map(
    ({ shift }, i) =>
      `vec2 patchUv${i}(vec2 p) { return PATCH${i} * p / uTiles[${i}] + vec2(${f(shift[0])}, ${f(shift[1])}); }`,
  ).join('\n')}
  vec2 patchShare(float noise) {
    float a = smoothstep(0.3, 0.7, noise) * 1.5707963;
    return vec2(cos(a), sin(a));
  }
  // plamy wiatru na dwóch wielkościach; te same szumy mieszają wycinki fal
  vec2 gustUv0(vec2 p) { return vec2(0.8 * p.x + 0.6 * p.y, 0.8 * p.y - 0.6 * p.x) / 4300.0; }
  vec2 gustUv1(vec2 p) { return vec2(0.6 * p.x + 0.8 * p.y, 0.6 * p.y - 0.8 * p.x) / 1270.0; }
  // przy brzegu duże fale się wygładzają, żeby tafla nie odsłaniała dna, a w porcie zostają małe
  float openSea(vec2 p, vec2 shore) {
    float harbour = smoothstep(${f(HARBOUR.calmM)}, ${f(HARBOUR.openM)}, distance(p, vec2(${f(HARBOUR.x)}, ${f(HARBOUR.z)})));
    return min(smoothstep(8.0, 90.0, shore.x), smoothstep(0.5, 5.0, shore.y)) * mix(0.15, 1.0, harbour);
  }
`;

const SHORE_GLSL = /* glsl */ `
  uniform sampler2D uShore;
  vec2 shoreAt(vec2 p) {
    vec2 uv = p / ${f(2 * SHORE_MAP_HALF_M)} + 0.5;
    if (any(greaterThan(abs(uv - 0.5), vec2(0.5)))) return vec2(${f(SHORE_REACH_M)}, ${f(SHORE_DEPTH_M)});
    vec2 map = textureLod(uShore, uv, 0.0).rg;
    return vec2(max(map.r * 2.0 - 1.0, 0.0) * ${f(SHORE_REACH_M)}, map.g * ${f(SHORE_DEPTH_M)});
  }
`;

/** Odczyt skali fal z dwóch wycinków: nachylenie, wariancja fal zgubionych w mipmapie i ślad grzbietów. */
const patchedWavesGlsl = (i: 0 | 1): string => /* glsl */ `
  vec4 a${i} = texture2D(uWaves${i}, p / uTiles[${i}]), b${i} = texture2D(uWaves${i}, patchUv${i}(p));
  vec2 part${i} = share${i} * share${i};
  float lost${i} = 0.5 * max(dot(part${i}, vec2(a${i}.z - dot(a${i}.xy, a${i}.xy), b${i}.z - dot(b${i}.xy, b${i}.xy))), 0.0);
  vec2 tilt${i} = share${i}.x * a${i}.xy + share${i}.y * (b${i}.xy * PATCH${i}); // wektor z lewej = obrót z powrotem
  float crest${i} = dot(share${i}, vec2(a${i}.w, b${i}.w));
`;

/** `sunLight` = barwa białej matowej powierzchni zwróconej do słońca. */
export function createOceanWater(shore: Texture, sunLight: Color, renderer: WebGLRenderer, foamMap: Texture): Water {
  // uniformy animowane trzymane w lokalnych stałych (uniknięcie indeksowania
  // material.uniforms — strict noUncheckedIndexedAccess daje tam `| undefined`)
  const uTime = { value: 0 };
  const uCameraPos = { value: new Vector3() };
  const uMeshStep = { value: 0 };

  const material = new ShaderMaterial({
    fog: true,
    // bez polygonOffset: przy odwróconej głębi odsuwałby taflę i odsłaniał dno, przesuwając linię brzegu
    uniforms: {
      ...fogUniforms(),
      ...cloudShadow.uniforms,
      ...fireUniforms,
      uFoam: { value: foamMap },
      uShore: { value: shore },
      uCameraPos,
      uTime,
      uMeshStep,
      sunColor: { value: sunLight },
      bodyColor: { value: new Color(BODY_COLOR) },
      seabedColor: { value: new Color(SEABED_COLOR) },
      crestColor: { value: new Color(CREST_COLOR) },
      foamColor: { value: FOAM_LIGHT },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      #include <fog_pars_vertex>
      uniform sampler2D uHeight0, uHeight1;
      uniform vec3 uCameraPos;
      uniform float uTime, uMeshStep;
      varying vec3 vWorldPos;
      ${PATCH_GLSL}
      ${SHORE_GLSL}
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec2 p = wp.xz;
        float awayM = length(position.xz);
        // fale krótsze niż dwa oczka siatki odpadają same: czyta się tak rozmytą mipmapę, jak rzadka jest siatka
        float stepM = max(awayM * uMeshStep, 0.05);
        vec2 lod = max(log2(stepM * float(textureSize(uHeight0, 0).x) / vec2(uTiles[0], uTiles[1])), 0.0);
        if (lod.x < 5.0) {
          vec2 share0 = patchShare(textureLod(uFoam, gustUv0(p), 1.0).g);
          vec2 share1 = patchShare(textureLod(uFoam, gustUv1(p), 1.0).g);
          float h = dot(share0, vec2(textureLod(uHeight0, p / uTiles[0], lod.x).r, textureLod(uHeight0, patchUv0(p), lod.x).r));
          if (lod.y < 5.0)
            h += dot(share1, vec2(textureLod(uHeight1, p / uTiles[1], lod.y).r, textureLod(uHeight1, patchUv1(p), lod.y).r));
          // kamera tuż nad wodą nie może wpaść pod grzbiet
          float room = mix(smoothstep(0.5, 5.0, uCameraPos.y), 1.0, smoothstep(10.0, 60.0, awayM));
          wp.y += h * room * openSea(p, shoreAt(p));
        }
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
      uniform sampler2D uWaves0, uWaves1, uWaves2;
      uniform float uSlopeVariance[${CASCADES.length}];
      uniform vec3 bodyColor, seabedColor, crestColor, foamColor, sunColor, uCameraPos;
      uniform float uTime;
      varying vec3 vWorldPos;
      ${PATCH_GLSL}
      ${SHORE_GLSL}
      ${SKY_GLSL}
      ${SURF_GLSL}
      ${CLOUD_SHADOW_GLSL}
      ${FIRE_LIGHT_GLSL}

      void main() {
        #include <logdepthbuf_fragment>
        vec2 p = vWorldPos.xz;
        vec2 dx = dFdx(p), dy = dFdy(p);
        float pixelM = sqrt(length(dx) * length(dy));

        // podmuchy: plamy mocniej i słabiej zmarszczonej wody, wolno sunące z wiatrem
        float noise0 = texture2D(uFoam, gustUv0(p)).g, noise1 = texture2D(uFoam, gustUv1(p)).g;
        float gust = smoothstep(0.1, 0.9, 0.6 * texture2D(uFoam, gustUv0(p) - vec2(uTime * 0.0012, 0.0)).g + 0.4 * noise1);
        float rough = mix(0.72, 1.18, gust);

        vec2 share0 = patchShare(noise0), share1 = patchShare(noise1);
        ${patchedWavesGlsl(0)}
        ${patchedWavesGlsl(1)}
        vec2 shore = shoreAt(p);
        float open = openSea(p, shore);
        tilt0 *= mix(0.25, 1.0, open);
        tilt1 *= mix(0.65, 1.0, open);

        // najdrobniejsze fale tylko tam, gdzie są większe od piksela
        float close = 1.0 - smoothstep(0.35, 1.1, pixelM);
        vec2 tilt2 = vec2(0.0);
        float lost2 = uSlopeVariance[2];
        vec2 uv2 = p / uTiles[2], dx2 = dx / uTiles[2], dy2 = dy / uTiles[2];
        if (close > 0.0) {
          vec4 c = textureGrad(uWaves2, uv2, dx2, dy2);
          tilt2 = c.xy * close;
          lost2 = mix(lost2, 0.5 * max(c.z - dot(c.xy, c.xy), 0.0), close * close);
        }

        float ripples = ${f(RIPPLE_VARIANCE)};
        float closest = 1.0 - smoothstep(0.05, 0.16, pixelM);
        if (closest > 0.0) {
          vec2 r = textureGrad(uWaves2, uv2.yx * ${f(RIPPLE_SHRINK)}, dx2.yx * ${f(RIPPLE_SHRINK)}, dy2.yx * ${f(RIPPLE_SHRINK)}).yx;
          tilt2 += r * closest;
          ripples *= 1.0 - 0.5 * closest * closest;
        }

        vec2 tilt = tilt0 + (tilt1 + tilt2) * rough; // nachylenie tafli dh/dx, dh/dz
        float variance = lost0 + (lost1 + lost2 + ripples) * rough * rough;
        vec3 N = normalize(vec3(-tilt.x, 1.0, -tilt.y));
        vec3 V = normalize(uCameraPos - vWorldPos);
        float cosV = max(dot(N, V), 0.02);

        // Fresnel uśredniony po falach zbyt małych na piksel (Bruneton i in. 2010): morze przy horyzoncie jest
        // ciemniejsze od nieba, bo widać głównie stoki zwrócone do patrzącego
        float sigma = sqrt(variance);
        float fresnel = 0.02 + 0.98 * pow(1.0 - cosV, 5.0 * exp(-2.69 * sigma)) / (1.0 + 22.7 * pow(sigma, 1.5));
        vec3 R = reflect(-V, N);
        float up = min(abs(R.y) + sigma, 1.0); // woda odbija TYLKO niebo (nigdy „pod siebie")
        vec3 reflected = skyAt(normalize(vec3(R.x, up, R.z)));
        if (uCloudState.w > 0.0) {
          // brzeg chmury jest ostry, więc w pełnych falach rozpadałby się na iskrzące piksele: liczą się tylko łagodne
          vec3 calm = reflect(-V, normalize(vec3(-0.35 * tilt.x, 1.0, -0.35 * tilt.y)));
          vec4 cloud = cloudMirror(vWorldPos, normalize(vec3(calm.x, abs(calm.y) + 0.5 * sigma, calm.z)));
          reflected = mix(reflected, cloud.rgb * vec3(0.8, 1.0, 1.02), 0.85 * cloud.a); // na błękicie zwykła szarość wyglądałaby fioletowo
        }
        float sunny = cloudSun(vWorldPos);

        // światło z głębi: prawie równe; stoki ku słońcu i cienkie grzbiety pod światło trochę jaśniejsze
        float facing = dot(N, SKY_SUN) - SKY_SUN.y;
        vec3 body = bodyColor * (1.0 + 1.5 * facing) * mix(1.12, 0.86, gust);
        float thin = max(vWorldPos.y, 0.0) * pow(max(dot(-V.xz, SKY_SUN.xz), 0.0), 3.0) * (1.0 - V.y);
        body += crestColor * 0.35 * thin * smoothstep(0.0, 0.25, crest1 + crest0);

        // grzywacze: tylko najostrzejsze grzbiety, częściej w podmuchach; piana gaśnie za falą, rozpadając się w koronkę
        float lace = mix(texture2D(uFoam, p / 19.0).r, 0.5, smoothstep(0.25, 1.0, pixelM)); // z daleka zwarta łata, nie konfetti
        float broken = 2.1 * crest0 + 0.62 * crest1 + 0.12 * (gust - 0.6); // długie fale przeważają: piana ciągnie się wzdłuż grzbietu
        float cover = smoothstep(0.31, 0.56, broken);
        float foam = smoothstep(1.0 - cover, 1.6 - cover, lace + 0.12) * (0.35 + 0.5 * cover);
        foam = max(foam, smoothstep(0.45, 0.7, broken) * (0.45 + 0.6 * lace)) * open * mix(1.0, 0.6, smoothstep(0.7, 2.5, pixelM));

        if (shore.y < ${f(SHORE_DEPTH_M)}) {
          // dno widać przez wodę, która najszybciej gasi czerwień; nad płytkim dnem tańczą smugi światła
          vec3 clear = exp(-shore.y * vec3(0.45, 0.13, 0.12));
          float dance = textureGrad(uFoam, (p + 40.0 * tilt1) / 17.0, dx / 17.0, dy / 17.0).r;
          vec3 seabed = seabedColor * (0.75 + 0.5 * dance * exp(-0.3 * shore.y));
          body = mix(body, seabed, clear);
          if (shore.x < 60.0) {
            // piana: stały postrzępiony pas przy piasku i fale, które nadchodzą, rosną i gasną
            float a = surfNoise(uFoam, p, uTime, dx, dy);
            float b = textureGrad(uFoam, p.yx / 41.0 - uTime * 0.007, dx.yx / 41.0, dy.yx / 41.0).r;
            float rag = 0.6 * (a - 0.5) + 0.5 * (b - 0.45);
            float d = shore.x + rag * 9.0;
            // z daleka pas się rozmywa i blednie, zamiast migotać albo robić się grubym konturem
            float soft = 1.5 + pixelM;
            float fizz = textureGrad(uFoam, p / 11.0 + uTime * 0.006, dx / 11.0, dy / 11.0).r;
            float surf = (1.0 - smoothstep(3.5 - soft, 3.5 + soft, d)) * mix(0.4 + 0.9 * smoothstep(0.3, 0.7, fizz), 0.85, min(1.0, pixelM));
            float phase = surfPhase(a, uTime);
            float behind = d - 30.0 * (1.0 - phase); // za grzbietem zostaje rzednąca koronka
            float line = 1.0 - smoothstep(1.2, 1.2 + 1.5 * soft, abs(behind));
            float trail = smoothstep(0.0, 1.5, behind) * (1.0 - smoothstep(2.0, 13.0, behind)) * b;
            surf = max(surf, (line * (0.45 + 0.9 * b) + 0.7 * trail) * smoothstep(0.0, 0.5, phase));
            surf *= smoothstep(60.0, 40.0, shore.x);
            foam = max(foam, clamp(surf, 0.0, 1.0) * 0.85 * min(1.0, 4.5 / soft));
          }
        }
        body *= 0.45 + 0.55 * sunny; // resztę światła w głębi daje niebo
        vec3 col = mix(body, reflected, fresnel);

        // słońce: ile zmarszczek w tym pikselu ma nachylenie odbijające je prosto w oko
        vec3 H = normalize(V + SKY_SUN);
        vec2 miss = -H.xz / H.y - tilt;
        float glints = exp(-0.5 * dot(miss, miss) / variance) / (2.0 * PI * variance);
        float sunFresnel = 0.02 + 0.98 * pow(1.0 - max(dot(H, V), 0.0), 5.0);
        col += sunny * sunColor * PI * ${f(GLINT_GAIN)} * sunFresnel * glints / (4.0 * max(cosV, 0.12) * pow(H.y, 4.0));

        col = mix(col, foamColor * (0.4 + 0.6 * sunny), foam);
        if (uFireState.x > 0.0) {
          // ogień oświetla wodę i pianę, a jego odbicie rozciąga się ku patrzącemu
          col += fireGlow(vWorldPos, N) * (0.12 + 0.7 * foam);
          for (int i = 0; i < ${String(MAX_FIRE_LIGHTS)}; i++) {
            if (float(i) >= uFireState.x) break;
            vec3 to = uFires[i].xyz - vWorldPos;
            float away = length(to), spread = uFires[i].w / away + 1.6 * sigma;
            float off = length(cross(vec3(R.x, up, R.z) / length(vec3(R.x, up, R.z)), to / away));
            float share = min(uFires[i].w / away, 1.0) / spread;
            col += uFireLight[i] * fresnel * share * share * exp(-off * off / (spread * spread));
          }
        }
        // tuż nad wodą całe dalekie morze mieści się w kilku pikselach: przymglone, żeby horyzont nie był kreską
        if (V.y < 0.03) col = mix(col, skyAt(-V), 0.8 * exp(-V.y * 170.0));
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }
    `,
  });

  const mesh = new Mesh(new BufferGeometry(), material);
  mesh.name = 'ocean';
  mesh.frustumCulled = false; // idzie za kamerą i sięga horyzontu
  let sim: WaterSim | null = null;
  let detailed: boolean | null = null;
  return {
    mesh,
    update: (elapsedS, cameraPos) => {
      uTime.value = elapsedS;
      uCameraPos.value.copy(cameraPos);
      mesh.position.set(cameraPos.x, 0, cameraPos.z);
      sim?.update(elapsedS, cameraPos.y);
    },
    recompute: () => sim?.update(uTime.value, 0, true),
    setDetail: (on) => {
      if (on === detailed) return;
      detailed = on;
      sim?.dispose();
      sim = new WaterSim(renderer, on ? FULL_GRID : FULL_GRID / 2, on ? 8 : 4);
      sim.cascades.forEach((c, i) => {
        material.uniforms[`uWaves${i}`] = c.waves;
        material.uniforms[`uHeight${i}`] = c.height;
      });
      material.uniforms['uTiles'] = { value: sim.cascades.map((c) => c.tileM) };
      material.uniforms['uSlopeVariance'] = { value: sim.slopeVariance };
      const detail = on ? MESH_DETAIL.full : MESH_DETAIL.low;
      mesh.geometry.dispose();
      mesh.geometry = waterDisc(detail);
      uMeshStep.value = Math.max(ringStep(detail.rings), (2 * Math.PI) / detail.sectors);
      material.needsUpdate = true;
    },
  };
}
