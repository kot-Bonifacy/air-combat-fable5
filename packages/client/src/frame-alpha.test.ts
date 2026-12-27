import { describe, expect, it } from 'vitest';
import {
  CustomBlending,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderChunk,
  ShaderMaterial,
  SrcAlphaFactor,
  Texture,
  ZeroFactor,
} from 'three';
import { hideBehind, installPlaneMark, markPlane } from './frame-alpha';
import { createDamageUniforms, damageMaterial } from './plane-damage';

describe('czwarta składowa bufora obrazu', () => {
  it('przezroczysty materiał miesza barwę jak dotąd, a widoczność tła zmniejsza', () => {
    const m = hideBehind(new MeshBasicMaterial({ transparent: true }));
    expect([m.blending, m.blendSrc, m.blendDst]).toEqual([CustomBlending, SrcAlphaFactor, OneMinusSrcAlphaFactor]);
    expect([m.blendSrcAlpha, m.blendDstAlpha]).toEqual([ZeroFactor, OneMinusSrcAlphaFactor]);
  });

  it('nie zmienia własnego mieszania barw', () => {
    const m = hideBehind(new ShaderMaterial({ blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor }));
    expect(m.blendSrc).toBe(OneFactor);
  });

  it('przygasza się za chmurą także wtedy, gdy shader kończy się wcześniejszym `return`, i tylko raz', () => {
    const m = hideBehind(new ShaderMaterial({ blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor }));
    hideBehind(m);
    const shader = { uniforms: {}, fragmentShader: 'void main() { gl_FragColor = vec4(1.0); return; }' };
    m.onBeforeCompile(shader as never, null as never);
    expect(shader.fragmentShader.match(/void main\(\)/g)).toHaveLength(1);
    expect(shader.fragmentShader).toMatch(/unveiled\(\);\s+gl_FragColor \*= cloudVeil\(\);/);
    expect(shader.uniforms).toHaveProperty('uVeilOn');
    // przy zwykłym mieszaniu gaśnie samo krycie
    const plain = { uniforms: {}, fragmentShader: 'void main() {}' };
    hideBehind(new MeshBasicMaterial({ transparent: true })).onBeforeCompile(plain as never, null as never);
    expect(plain.fragmentShader).toContain('gl_FragColor.a *= cloudVeil();');
  });

  it('poszycie z uszkodzeniami zostaje oznaczone jako samolot, choć clone() gubi oznaczenie', () => {
    const source = new MeshStandardMaterial();
    markPlane(source);
    expect(source.clone().defines).not.toHaveProperty('FRAME_PLANE');
    expect(damageMaterial(source, new Texture(), createDamageUniforms()).defines).toHaveProperty('FRAME_PLANE');
  });

  it('fragment three, do którego dopisujemy oznaczenie, nadal ustala barwę piksela', () => {
    expect(ShaderChunk.opaque_fragment).toContain('gl_FragColor =');
    installPlaneMark();
    expect(ShaderChunk.opaque_fragment).toContain('FRAME_PLANE');
  });
});
