import {
  DataTexture,
  FloatType,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  NearestFilter,
  RawShaderMaterial,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  Vector2,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { GRAVITY_MS2 } from '@air-combat/shared';
import { CAPILLARY_K, CASCADES, LOOP_S, paintSpectrum } from './water-spectrum';

// Falowanie liczone na karcie: amplitudy z water-spectrum.ts są co chwilę obracane w fazie i zamieniane odwrotną FFT na
// nachylenia, wysokość i ostrość grzbietów (Tessendorf 2004). Jedna skala fal to 8 przebiegów FFT po siatce n×n.

/** Prędkość fal danej skali [m/s]: im szybciej uciekają o piksel, tym częściej trzeba je liczyć. */
const DRIFT_MS = [8, 4, 1.5] as const;
/** Przesunięcie fali między przeliczeniami jako część wysokości kamery; ok. 1/3 piksela. */
const DRIFT_PER_HEIGHT = 0.0004;
/** Najwyżej tyle skal na klatkę, żeby koszt był równy. */
const MAX_PER_FRAME = 2;

/** Co ile sekund liczyć daną skalę, gdy kamera jest na `heightM`: nisko co klatkę, wysoko kilka razy rzadziej. */
export const refreshPeriodS = (cascade: number, heightM: number): number =>
  (Math.max(heightM, 0) * DRIFT_PER_HEIGHT) / DRIFT_MS[cascade]!;

/** Skale do przeliczenia w tej klatce, najbardziej spóźnione najpierw. `ageS` = czas od ostatniego przeliczenia. */
export function dueCascades(ageS: readonly number[], heightM: number): number[] {
  const late = ageS.map((age, i) => age - refreshPeriodS(i, heightM));
  return late
    .map((_, i) => i)
    .filter((i) => late[i]! >= 0)
    .sort((a, b) => late[b]! - late[a]!)
    .slice(0, MAX_PER_FRAME);
}

/** Podstawy kolejnych przebiegów FFT w jednej osi: same czwórki, a dla 128 na końcu dwójka. */
export function fftPlan(n: number): number[] {
  const plan: number[] = [];
  let left = n;
  for (; left >= 4; left /= 4) plan.push(4);
  if (left === 2) plan.push(2);
  else if (left !== 1) throw new Error(`rozmiar FFT nie jest potęgą dwójki: ${n}`);
  return plan;
}

/** Ściągnięcie wody ku grzbietom (ostre grzbiety, płaskie doliny) i typowa liczba falowa każdej skali [rad/m]. */
const CHOP = 1.25;
const TYPICAL_K = [30, 3.6, 0.42].map((lengthM) => (2 * Math.PI) / lengthM);
/** Jak szybko gaśnie ślad po ostrym grzbiecie [1/s]: tyle żyje piana za załamaną falą. */
const CREST_FADE = [0.035, 0.05, 0.3] as const;

const HEAD = /* glsl */ `
  precision highp float;
  precision highp int;
  precision highp sampler2D;
`;
const VERTEX = /* glsl */ `
  ${HEAD}
  in vec3 position;
  void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const pass = (fragmentShader: string, uniforms: Record<string, { value: unknown }>): RawShaderMaterial =>
  new RawShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: VERTEX,
    fragmentShader: HEAD + fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
  });

/** Dwie liczby zespolone na teksel: (nachylenie x + i·nachylenie z, wysokość + i·ostrość grzbietu). */
const evolvePass = () =>
  pass(
    /* glsl */ `
    uniform sampler2D uSpectrum;
    uniform float uStep, uTime;
    out vec4 result;
    void main() {
      ivec2 at = ivec2(gl_FragCoord.xy);
      int n = textureSize(uSpectrum, 0).x;
      vec2 k = vec2(at - n * ivec2(greaterThanEqual(at, ivec2(n / 2)))) * uStep;
      float size = length(k);
      float loop = ${((2 * Math.PI) / LOOP_S).toExponential(8)};
      float bend = size / ${CAPILLARY_K.toFixed(1)};
      float omega = floor(sqrt(${GRAVITY_MS2.toFixed(3)} * size * (1.0 + bend * bend)) / loop + 0.5) * loop;
      float c = cos(omega * uTime), s = sin(omega * uTime);
      vec4 a = texelFetch(uSpectrum, at, 0);
      vec2 h = vec2(a.x * c + a.y * s, a.y * c - a.x * s) + vec2(a.z * c - a.w * s, a.w * c + a.z * s);
      result = vec4(-k.y * h.x - k.x * h.y, k.x * h.x - k.y * h.y, h.x - size * h.y, h.y + size * h.x);
    }
  `,
    { uSpectrum: { value: null }, uStep: { value: 0 }, uTime: { value: 0 } },
  );

/** Jeden przebieg odwrotnej FFT metodą Stockhama (bez wstępnego przestawiania próbek). */
const fftPass = (radix: number) =>
  pass(
    /* glsl */ `
    uniform sampler2D uSource;
    uniform int uSpan;
    uniform bool uVertical;
    out vec4 result;
    vec4 from(ivec2 at, int o) { return texelFetch(uSource, uVertical ? ivec2(at.x, o) : ivec2(o, at.y), 0); }
    vec4 turned(vec4 v, vec2 w) {
      return vec4(v.x * w.x - v.y * w.y, v.x * w.y + v.y * w.x, v.z * w.x - v.w * w.y, v.z * w.y + v.w * w.x);
    }
    void main() {
      ivec2 at = ivec2(gl_FragCoord.xy);
      int o = uVertical ? at.y : at.x;
      int part = textureSize(uSource, 0).x / ${radix};
      int span = uSpan * ${radix};
      int first = (o / span) * uSpan + o % uSpan;
      float angle = ${(2 * Math.PI).toFixed(9)} * float(o % span) / float(span);
      vec2 w = vec2(cos(angle), sin(angle)), turn = w;
      result = from(at, first);
      for (int q = 1; q < ${radix}; q++) {
        result += turned(from(at, first + q * part), turn);
        turn = vec2(turn.x * w.x - turn.y * w.y, turn.x * w.y + turn.y * w.x);
      }
    }
  `,
    { uSource: { value: null }, uSpan: { value: 1 }, uVertical: { value: false } },
  );

/**
 * Pole dla shadera wody: nachylenia, ich kwadrat (mipmapa go uśrednia, więc wiadomo, ile fal zginęło w dali) i ślad po
 * grzbietach; osobno wysokość. Woda jest ściągnięta ku grzbietom, więc wartości czyta się z miejsca, skąd przypłynęła.
 */
const resolvePass = () =>
  pass(
    /* glsl */ `
    uniform sampler2D uRaw, uOld;
    uniform vec2 uTexel;
    uniform float uPull, uFade;
    layout(location = 0) out vec4 waves;
    layout(location = 1) out vec4 height;
    void main() {
      vec2 uv = gl_FragCoord.xy * uTexel;
      vec2 at = uv - texture(uRaw, uv).xy * uPull;
      at = uv - texture(uRaw, at).xy * uPull;
      vec4 raw = texture(uRaw, at);
      vec2 slope = raw.xy / max(1.0 - ${CHOP.toFixed(2)} * raw.w, 0.45);
      waves = vec4(slope, dot(slope, slope), max(raw.w, texture(uOld, uv).w - uFade));
      height = vec4(raw.z);
    }
  `,
    {
      uRaw: { value: null },
      uOld: { value: null },
      uTexel: { value: new Vector2() },
      uPull: { value: 0 },
      uFade: { value: 0 },
    },
  );

interface Cascade {
  spectrum: DataTexture;
  tileM: number;
  /** Bieżący i poprzedni wynik (ślad grzbietów powstaje z poprzedniego). */
  out: [WebGLRenderTarget, WebGLRenderTarget];
  waves: { value: Texture };
  height: { value: Texture };
  doneAtS: number;
}

export class WaterSim {
  readonly cascades: Cascade[];
  /** Wariancja nachylenia w jednej osi dla całej skali fal. */
  readonly slopeVariance: number[];
  private readonly evolve = evolvePass();
  private readonly resolve = resolvePass();
  private readonly fft = new Map([4, 2].map((radix) => [radix, fftPass(radix)]));
  private readonly quad = new FullScreenQuad();
  private readonly scratch: [WebGLRenderTarget, WebGLRenderTarget];
  private readonly raw: WebGLRenderTarget;
  private readonly works: boolean;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly n: number,
    anisotropy: number,
  ) {
    // bez zapisu do tekstur zmiennoprzecinkowych morze zostaje gładkie
    const full = renderer.extensions.has('EXT_color_buffer_float');
    this.works = full || renderer.extensions.has('EXT_color_buffer_half_float');
    const plain = { depthBuffer: false, format: RGBAFormat, wrapS: RepeatWrapping, wrapT: RepeatWrapping } as const;
    const exact = { ...plain, type: full ? FloatType : HalfFloatType, minFilter: NearestFilter, magFilter: NearestFilter };
    this.scratch = [new WebGLRenderTarget(n, n, exact), new WebGLRenderTarget(n, n, exact)];
    const smooth = { ...plain, type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter };
    this.raw = new WebGLRenderTarget(n, n, smooth);
    const spectra = CASCADES.map((_, i) => paintSpectrum(i, n));
    this.slopeVariance = spectra.map((s) => s.slopeVariance / 2);
    this.cascades = spectra.map(({ pixels, tileM }) => {
      const spectrum = new DataTexture(pixels, n, n, RGBAFormat, FloatType);
      spectrum.needsUpdate = true;
      const target = (): WebGLRenderTarget => {
        const t = new WebGLRenderTarget(n, n, {
          ...smooth,
          count: 2,
          minFilter: LinearMipmapLinearFilter,
          generateMipmaps: true,
        });
        t.textures[0]!.anisotropy = anisotropy;
        t.textures[1]!.format = RedFormat;
        return t;
      };
      const out: Cascade['out'] = [target(), target()];
      const [waves, height] = out[0].textures as [Texture, Texture];
      return { spectrum, tileM, out, waves: { value: waves }, height: { value: height }, doneAtS: -Infinity };
    });
  }

  /** Przelicza skale fal, które tego wymagają przy tej wysokości kamery; `all` = wszystkie. */
  update(timeS: number, cameraHeightM: number, all = false): void {
    if (!this.works) return;
    const ages = this.cascades.map((c) => timeS - c.doneAtS);
    const due = all || ages.includes(Infinity) ? ages.map((_, i) => i) : dueCascades(ages, cameraHeightM);
    if (!due.length) return;
    const { renderer } = this;
    const [target, autoClear] = [renderer.getRenderTarget(), renderer.autoClear];
    renderer.autoClear = false;
    for (const i of due) this.compute(i, timeS);
    renderer.setRenderTarget(target);
    renderer.autoClear = autoClear;
  }

  private draw(material: RawShaderMaterial, target: WebGLRenderTarget): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }

  private compute(i: number, timeS: number): void {
    const cascade = this.cascades[i]!;
    const evolve = this.evolve.uniforms;
    evolve['uSpectrum']!.value = cascade.spectrum;
    evolve['uStep']!.value = (2 * Math.PI) / cascade.tileM;
    evolve['uTime']!.value = timeS % LOOP_S;
    let [source, spare] = this.scratch;
    this.draw(this.evolve, source);

    const plan = fftPlan(this.n);
    for (const vertical of [false, true]) {
      let span = 1;
      plan.forEach((radix, p) => {
        const material = this.fft.get(radix)!;
        material.uniforms['uSource']!.value = source.texture;
        material.uniforms['uSpan']!.value = span;
        material.uniforms['uVertical']!.value = vertical;
        this.draw(material, vertical && p === plan.length - 1 ? this.raw : spare);
        [source, spare] = [spare, source];
        span *= radix;
      });
    }

    const [old, next] = cascade.out;
    const resolve = this.resolve.uniforms;
    resolve['uRaw']!.value = this.raw.texture;
    resolve['uOld']!.value = old.textures[0];
    (resolve['uTexel']!.value as Vector2).setScalar(1 / this.n);
    resolve['uPull']!.value = CHOP / (TYPICAL_K[i]! * cascade.tileM);
    resolve['uFade']!.value = Math.min(timeS - cascade.doneAtS, 10) * CREST_FADE[i]!;
    this.draw(this.resolve, next);
    cascade.out = [next, old];
    [cascade.waves.value, cascade.height.value] = next.textures as [Texture, Texture];
    cascade.doneAtS = timeS;
  }

  dispose(): void {
    for (const c of this.cascades) {
      c.spectrum.dispose();
      for (const t of c.out) t.dispose();
    }
    for (const t of [...this.scratch, this.raw]) t.dispose();
    for (const m of [this.evolve, this.resolve, ...this.fft.values()]) m.dispose();
    this.quad.dispose();
  }
}
