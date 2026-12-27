import type { IUniform, Material, Texture, WebGLProgramParametersWithUniforms } from 'three';

// Chmury z brył (cloud-march.ts) składają się raz, po wszystkim, co nieprzezroczyste. Dym, smugacze, szyby i śmigła rysują się
// później, więc każdy taki materiał sam przygasza się tym, co chmura ma przed nim. Dokłada to `hideBehind` (frame-alpha.ts).

/** Wspólne dla wszystkich materiałów; ustawia je cloud-march.ts w każdej klatce. */
export const veil = {
  uVeilOn: { value: false } as IUniform<boolean>,
  /** Czwarta składowa = ile widać przez całą chmurę. */
  uVeilClouds: { value: null } as IUniform<Texture | null>,
  /** Odległość początku i końca chmury [m]. */
  uVeilSpan: { value: null } as IUniform<Texture | null>,
};

/** `cloudsPass(prześwit całej chmury, początek i koniec, odległość)` = prześwit samej części przed tą odległością. */
export const CLOUDS_PASS_GLSL = /* glsl */ `
  float cloudsPass(float through, vec2 span, float meters) {
    return pow(max(through, 1e-3), clamp((meters - span.x) / max(span.y - span.x, 1.0), 0.0, 1.0));
  }
`;

const VEIL_GLSL = /* glsl */ `
  uniform bool uVeilOn;
  uniform highp sampler2D uVeilClouds, uVeilSpan;
  ${CLOUDS_PASS_GLSL}
  float cloudVeil() {
    if (!uVeilOn) return 1.0;
    vec2 at = gl_FragCoord.xy * 0.5 / vec2(textureSize(uVeilClouds, 0));
    float cover = 1.0 - cloudsPass(textureLod(uVeilClouds, at, 0.0).a, textureLod(uVeilSpan, at, 0.0).rg, 1.0 / gl_FragCoord.w);
    return 1.0 - cover * (1.2 + 0.3 * cover) / 1.5; // linearCover z tone-mapping.ts dla jasnej chmury
  }
`;

/** Dopisuje przygaszanie do gotowego shadera; `premultiplied` = barwa jest już wymnożona przez krycie. */
export function veilShader(shader: Pick<WebGLProgramParametersWithUniforms, 'fragmentShader' | 'uniforms'>, premultiplied: boolean): void {
  Object.assign(shader.uniforms, veil);
  // osobna funkcja, bo `main` może kończyć się wcześniejszym `return`
  shader.fragmentShader = `${shader.fragmentShader.replace(/void\s+main\s*\(\s*(void)?\s*\)/, 'void unveiled()')}
    ${VEIL_GLSL}
    void main() {
      unveiled();
      gl_FragColor${premultiplied ? '' : '.a'} *= cloudVeil();
    }
  `;
}

const veiled = new WeakSet<Material['onBeforeCompile']>();

/** Podpina przygaszanie do materiału razem z tym, co już zmieniało jego shader. Drugie wywołanie nic nie zmienia: szyba jest wspólna dla trzech siatek. */
export function addVeil(material: Material, premultiplied: boolean): void {
  if (veiled.has(material.onBeforeCompile)) return;
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    veilShader(shader, premultiplied);
  };
  veiled.add(material.onBeforeCompile);
  material.customProgramCacheKey = () => `${key()}|veil-${String(premultiplied)}`;
}
