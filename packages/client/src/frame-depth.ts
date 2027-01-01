import { type PerspectiveCamera, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { createDepthUniforms, setDepth } from './scene-depth';

// Głębia sceny w środku klatki: po wszystkim, co nieprzezroczyste, a przed dymem. three kopiuje ją z bufora MSAA dopiero po
// ostatnim obiekcie, a chmury i dym potrzebują jej wcześniej. Pierwszy, kto poprosi, kopiuje; reszta klatki czyta to samo.

const uniforms = createDepthUniforms();
let known = false;

export const frameDepth = {
  /** Do materiału, który czyta głębię (`sceneDepthGlsl`). */
  uniforms,
  /** Nowa klatka: poprzednia głębia jest nieaktualna. */
  begin(): void {
    known = false;
  },
  /** Wołać w `onBeforeRender` siatki, która czyta głębię. */
  ensure(renderer: WebGLRenderer, camera: PerspectiveCamera): void {
    if (known) return;
    const target = renderer.getRenderTarget();
    if (!target?.depthTexture) return;
    known = true;
    resolve(renderer, target);
    setDepth(uniforms, target.depthTexture, camera);
  },
};

function resolve(renderer: WebGLRenderer, target: WebGLRenderTarget): void {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const own = renderer.properties.get(target) as { __webglFramebuffer: WebGLFramebuffer; __webglMultisampledFramebuffer: WebGLFramebuffer };
  renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, own.__webglMultisampledFramebuffer);
  renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, own.__webglFramebuffer);
  gl.blitFramebuffer(0, 0, target.width, target.height, 0, 0, target.width, target.height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
  renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  renderer.setRenderTarget(target);
}
