import { Color, type Vector3 } from 'three';
import { SUN_DIR } from './island-light';

// Niebo i mgła wspólne dla własnych shaderów świata (world.ts, water.ts).

/** Kolor horyzontu nieba (subtelnie ciepły, złota godzina lekka). */
export const HORIZON_COLOR = 0xddd8c6;
const ZENITH_COLOR = 0x3472b4;
const SUN_GLOW_COLOR = new Color(0xffe7b8);

/** Gradient nieba z poblaskiem słońca — wspólny dla kopuły, odbicia w wodzie i mapy otoczenia. */
export const SKY_GLSL = /* glsl */ `
  uniform vec3 zenithColor, horizonColor, sunColor, sunDir;
  vec3 skyGradient(float up) {
    return mix(horizonColor, zenithColor, pow(up, 0.6));
  }
  vec3 skyAt(vec3 dir) {
    float up = clamp(dir.y, 0.0, 1.0);
    vec3 c = skyGradient(up);
    // atmosferyczny poblask wokół słońca: ostry rdzeń + wąska ciepła aureola (stonowana);
    // gaśnie przy horyzoncie, bo mgła ma jedną barwę we wszystkich kierunkach
    float s = max(dot(dir, sunDir), 0.0);
    float glow = pow(s, 260.0) * 0.6 + pow(s, 16.0) * 0.16 + pow(s, 4.0) * 0.04;
    return c + sunColor * glow * smoothstep(0.0, 0.2, up);
  }
`;

export function skyUniforms(): Record<string, { value: Color | Vector3 }> {
  return {
    zenithColor: { value: new Color(ZENITH_COLOR) },
    horizonColor: { value: new Color(HORIZON_COLOR) },
    sunColor: { value: SUN_GLOW_COLOR },
    sunDir: { value: SUN_DIR },
  };
}

/** Uniformy mgły three — wartości wpisuje renderer z `scene.fog` (materiał z `fog: true`). */
export function fogUniforms(): Record<string, { value: Color | number }> {
  return { fogColor: { value: new Color() }, fogNear: { value: 0 }, fogFar: { value: 0 } };
}
