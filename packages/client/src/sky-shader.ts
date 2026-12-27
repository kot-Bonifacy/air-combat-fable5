import { Color, ShaderChunk, type Vector3 } from 'three';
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

/**
 * Mgła wszystkich materiałów, własnych i z three. Miesza mniej więcej barwy ekranu (pierwiastki światła po odjęciu progu tone
 * mappingu): zwykła średnia w świetle liniowym chowałaby ciemny samolot wyraźnie wcześniej, a dalekie morze czerwieniała.
 * Wołać przed skompilowaniem pierwszego materiału.
 */
export function installFog(): void {
  ShaderChunk.fog_pars_fragment = /* glsl */ `
    #ifdef USE_FOG
      uniform vec3 fogColor;
      uniform float fogNear, fogFar;
      varying float vFogDepth;
      // to, co tone mapping odejmie od najsłabszej składowej (tone-mapping.ts), i odwrotność
      float fogToe(vec3 c) {
        float low = min(c.r, min(c.g, c.b));
        return low < 0.08 ? low - 6.25 * low * low : 0.04;
      }
      vec3 inFog(vec3 light) {
        float fog = smoothstep(fogNear, fogFar, vFogDepth);
        // blask słońca na wodzie gaśnie w mgle jak zwykła biel, choć jest wielokrotnie jaśniejszy
        light = clamp(light, 0.0, 1.0 + 0.1 / (fog * fog + 1e-4));
        vec3 c = mix(sqrt(light - fogToe(light)), sqrt(fogColor - fogToe(fogColor)), fog);
        c *= c;
        float low = min(c.r, min(c.g, c.b));
        return c + (low < 0.04 ? 0.4 * sqrt(low) - low : 0.04);
      }
    #endif
  `;
  ShaderChunk.fog_fragment = /* glsl */ `
    #ifdef USE_FOG
      gl_FragColor.rgb = inFog(gl_FragColor.rgb);
    #endif
  `;
}

/** Uniformy mgły three — wartości wpisuje renderer z `scene.fog` (materiał z `fog: true`). */
export function fogUniforms(): Record<string, { value: Color | number }> {
  return { fogColor: { value: new Color() }, fogNear: { value: 0 }, fogFar: { value: 0 } };
}
