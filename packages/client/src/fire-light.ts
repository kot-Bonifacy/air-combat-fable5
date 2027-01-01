import { type IUniform, ShaderChunk, ShaderLib, Vector3, Vector4 } from 'three';
import { shared } from './cloud-shadow';

// Światło ognia i wybuchów na wszystkim wokół (docs/grafika-v3-rtx.md, etap W13): gruncie, wodzie, lesie, samolotach i dymie.
// Ogień jest kulą o znanym promieniu i jasności, więc jego światło ma tę samą miarę co słońce: 1,9 = biała kartka w pełnym słońcu.

/** Najwięcej ogni świecących naraz; przy większej liczbie zostają najsilniejsze. */
export const MAX_FIRE_LIGHTS = 8;
/** Dalej niż tyle promieni kuli światła już nie widać. */
const REACH_RADII = 16;
/** Barwa światła rozżarzonej sadzy. */
const FIRE_HUE = new Vector3(1, 0.5, 0.17);

const uFires = { value: shared(Array.from({ length: MAX_FIRE_LIGHTS }, () => new Vector4())) };
const uFireLight = { value: shared(Array.from({ length: MAX_FIRE_LIGHTS }, () => new Vector3())) };
// liczba musi jechać razem z obiektem, bo three klonuje uniformy swoich shaderów, a liczbę skopiowałby raz na zawsze
const state = shared(new Vector4());

/** Wspólne uniformy; własny materiał z `FIRE_LIGHT_GLSL` musi je mieć u siebie. */
export const fireUniforms: Record<string, IUniform> = { uFires, uFireLight, uFireState: { value: state } };

interface Fire {
  at: Vector3;
  radiusM: number;
  light: number;
  rank: number;
}
const wanted: Fire[] = [];
let used = 0;

export const fireLights = {
  /** Ile ogni liczy karta; na „niskiej” mniej, bo każdy kosztuje na całym gruncie w kadrze. */
  limit: MAX_FIRE_LIGHTS,
  /** Wołać przed zgłoszeniem ogni danej klatki. */
  begin(): void {
    used = 0;
  },
  /** Kula ognia o jasności `light` w punkcie świata. */
  add(at: Vector3, radiusM: number, light: number, camera: Vector3): void {
    if (light <= 0.01 || radiusM <= 0) return;
    const fire = (wanted[used++] ??= { at: new Vector3(), radiusM: 0, light: 0, rank: 0 });
    fire.at.copy(at);
    fire.radiusM = radiusM;
    fire.light = light;
    fire.rank = (light * radiusM ** 2) / (at.distanceToSquared(camera) + 400);
  },
  /** Wpisuje najsilniejsze do uniformów. */
  commit(): void {
    const all = wanted.slice(0, used).sort((a, b) => b.rank - a.rank);
    const n = Math.min(all.length, this.limit);
    for (let i = 0; i < n; i++) {
      const { at, radiusM, light } = all[i]!;
      uFires.value[i]!.set(at.x, at.y, at.z, radiusM);
      uFireLight.value[i]!.copy(FIRE_HUE).multiplyScalar(light);
    }
    state.x = n;
  },
  get count(): number {
    return state.x;
  },
};

/** `fireGlow(punkt, normalna)`: światło ogni na powierzchni, w tej samej mierze co słońce. Normalna zerowa = ze wszystkich stron. */
export const FIRE_LIGHT_GLSL = /* glsl */ `
  uniform vec4 uFires[${String(MAX_FIRE_LIGHTS)}]; // środek i promień kuli
  uniform vec3 uFireLight[${String(MAX_FIRE_LIGHTS)}];
  uniform vec4 uFireState;
  vec3 fireGlow(vec3 p, vec3 n) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < ${String(MAX_FIRE_LIGHTS)}; i++) {
      if (float(i) >= uFireState.x) break;
      vec3 to = uFires[i].xyz - p;
      float r = uFires[i].w, away = max(length(to), 0.001), x = away / (${REACH_RADII.toFixed(1)} * r);
      if (x >= 1.0) continue;
      // duża kula oświetla też to, co jest lekko odwrócone
      float wrap = min(r / away, 1.0) * 0.6;
      float facing = dot(n, n) > 0.0 ? max(dot(n, to) / away + wrap, 0.0) / (1.0 + wrap) : 0.4;
      sum += uFireLight[i] * (facing * r * r / (away * away + 0.4 * r * r) * (1.0 - x) * (1.0 - x));
    }
    return sum;
  }
`;

/** Światło ognia we wszystkich materiałach three ze światłem. Wołać przed skompilowaniem pierwszego materiału. */
export function installFireLight(): void {
  ShaderChunk.lights_pars_begin += FIRE_LIGHT_GLSL;
  ShaderChunk.lights_fragment_begin += /* glsl */ `
    #if defined( RE_IndirectDiffuse )
      if (uFireState.x > 0.0) {
        vec3 fireAt = cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz;
        irradiance += PI * fireGlow(fireAt, inverseTransformDirection(geometryNormal, viewMatrix));
      }
    #endif
  `;
  for (const { uniforms } of Object.values(ShaderLib)) if ('directionalLights' in uniforms) Object.assign(uniforms, fireUniforms);
}
