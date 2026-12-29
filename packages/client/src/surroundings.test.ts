import { Group, Layers, Mesh, MeshStandardMaterial, ShaderChunk, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { installCloudShadow } from './cloud-shadow';
import { QUALITY_PRESETS } from './graphics-quality';
import { prepareGlass } from './plane-glass';
import { installSurroundings, reflectSurroundings, showInReflections } from './surroundings';

const compiled = (m: MeshStandardMaterial): WebGLProgramParametersWithUniforms => {
  const shader = { uniforms: {}, vertexShader: 'void main() {}', fragmentShader: '#include <common>\n#include <lights_fragment_begin>\n#include <lights_fragment_maps>\nvoid main() {}' };
  m.onBeforeCompile(shader as WebGLProgramParametersWithUniforms, {} as WebGLRenderer);
  return shader as WebGLProgramParametersWithUniforms;
};

describe('odbicia otoczenia', () => {
  it('odbicie z mapy nieba zostaje dla poziomów bez kostki i dla pozostałych materiałów', () => {
    installCloudShadow();
    installSurroundings();
    const chunk = ShaderChunk.lights_fragment_maps;
    expect(chunk.match(/getIBLRadiance\( geometryViewDir, geometryNormal, material\.roughness \)/g)).toHaveLength(2);
    expect(chunk.match(/surroundingsSeen/g)).toHaveLength(1);
    expect((chunk.match(/#if/g) ?? []).length).toBe((chunk.match(/#endif/g) ?? []).length);
    expect(chunk).toContain('iblIrradiance += getIBLIrradiance'); // światło rozproszone bez zmian (D6)
  });

  it('nie gubi wcześniejszych zmian shadera', () => {
    const m = new MeshStandardMaterial();
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = 'inny';
    };
    reflectSurroundings(m);
    const shader = compiled(m);
    expect(shader.vertexShader).toBe('inny');
    expect(shader.uniforms).toHaveProperty('uSurroundings');
    expect(m.defines).toHaveProperty('SURROUNDINGS');
  });

  it('szyba ma rysy, odbicia i przygaszanie chmurami naraz', () => {
    const m = new MeshStandardMaterial({ transparent: true });
    prepareGlass(m);
    const { uniforms, fragmentShader } = compiled(m);
    expect(Object.keys(uniforms)).toEqual(expect.arrayContaining(['uSurroundings', 'uSurroundingsPx', 'uVeilOn']));
    expect(fragmentShader).toContain('glassScratches(');
    expect(m.fog).toBe(false);
  });

  it('kostkę rysują tylko „wysoka” i „ultra”', () => {
    expect(Object.values(QUALITY_PRESETS).map((p) => p.surroundingsPx)).toEqual([0, 0, 128, 256]);
  });

  it('obiekt w odbiciach dalej widzi zwykła kamera', () => {
    const [group, part] = [new Group(), new Mesh()];
    group.add(part);
    showInReflections(group);
    expect(part.layers.test(new Layers())).toBe(true);
    expect(part.layers.mask).toBeGreaterThan(1);
  });
});
