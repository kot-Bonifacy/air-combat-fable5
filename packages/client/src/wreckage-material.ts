import { DoubleSide, type MeshStandardMaterial, MeshStandardMaterial as Standard, type Texture } from 'three';
import { SPARE_255 } from './blast-frames';
import { FOREST_SHADOW_HALF_M } from './forest-layout';
import { DECAL_PULL, groundLighting } from './ground-objects';
import { RELIEF_HALF_M } from './island-relief';
import type { PlantSite } from './plant-material';

// Odłamki samolotów (tools/blender/debris.py) i ślady po rozbiciu (tools/blender/crater.py); docs/grafika-v3-rtx.md, etap W12.

/**
 * Materiał odłamków z materiału poszycia tego samego samolotu (UV są wspólne). Blacha ma jedną warstwę: przód to farba, tył to
 * wnętrze. Barwa wierzchołka to dane: R = farba (0 = goły metal żeber), G = okopcenie.
 */
export function debrisMaterial(paint: MeshStandardMaterial): MeshStandardMaterial {
  const material = paint.clone();
  material.name = 'debris';
  material.side = DoubleSide;
  material.vertexColors = true;
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `float painted = vColor.r * float(gl_FrontFacing);
        diffuseColor.rgb = mix(vec3(0.20, 0.21, 0.19), diffuseColor.rgb, painted) * mix(1.0, 0.07, vColor.g);`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.55, roughnessFactor, painted) + 0.3 * vColor.g;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(0.6, metalnessFactor, painted) * (1.0 - vColor.g);');
  };
  material.customProgramCacheKey = () => 'debris';
  return material;
}

/** Ziemia z pliku jest cieplejsza niż grunt wyspy, a na wyspie jest szarobrązowa. */
const EARTH_TONE = 'vec3(0.85, 1.0, 1.08)';
/** Odbicie nieba, jak na gruncie: tone mapping tyle odejmuje, więc bez niego spalenizna w cieniu byłaby czarną dziurą. */
const SHEEN = 0.022;

/** `ember` 0..1 = ile żaru zostało w spaleniźnie; `site` = cień góry i drzew na gruncie (bez niego pełne słońce). */
export function craterMaterial(color: Texture, detail: Texture, ember: { value: number }, site?: PlantSite): MeshStandardMaterial {
  const material = new Standard({ map: color, transparent: true, depthWrite: false });
  material.name = 'crater';
  material.onBeforeCompile = (shader) => {
    groundLighting(shader, DECAL_PULL);
    if (site) {
      Object.assign(shader.uniforms, site);
      shader.fragmentShader = `uniform sampler2D uLight, uForest;\n${shader.fragmentShader}`.replace(
        '#include <lights_fragment_begin>',
        `#include <lights_fragment_begin>
        {
          vec2 place = (cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz).xz;
          vec2 baked = texture2D(uLight, place / ${(2 * RELIEF_HALF_M).toFixed(1)} + 0.5).ra;
          float seen = baked.x * (1.0 - 0.9 * texture2D(uForest, place / ${(2 * FOREST_SHADOW_HALF_M).toFixed(1)} + 0.5).r);
          reflectedLight.directDiffuse *= seen;
          reflectedLight.directSpecular *= seen;
        }`,
      );
    }
    shader.uniforms.uDetail = { value: detail };
    shader.uniforms.uEmber = ember;
    shader.fragmentShader = `uniform sampler2D uDetail;\nuniform float uEmber;\n${shader.fragmentShader}`
      .replace('#include <roughnessmap_fragment>', 'vec4 detail = texture2D(uDetail, vMapUv);\nfloat roughnessFactor = detail.b;')
      .replace('#include <alphatest_fragment>', `diffuseColor.rgb *= ${EARTH_TONE};
        diffuseColor.a = max(0.0, diffuseColor.a * 255.0 - ${SPARE_255.toFixed(1)}) / ${(255 - SPARE_255).toFixed(1)};`)
      // normalna względem gruntu, z głębią, której siatka nie ma: rysowanego terenu nie da się wgłębić
      .replace(
        '#include <normal_fragment_maps>',
        `vec2 slope = detail.rg * 2.0 - 1.0;
        vec3 level = normalize(vec3(slope.x, sqrt(max(0.05, 1.0 - dot(slope, slope))), slope.y));
        normal = normalize((viewMatrix * vec4(level, 0.0)).xyz + 0.6 * (normal - (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `float glow = max(0.0, detail.a * 255.0 - ${SPARE_255.toFixed(1)}) / ${(255 - SPARE_255).toFixed(1)} * uEmber;
        totalEmissiveRadiance += vec3(3.0, 0.55, 0.06) * glow * glow + ${SHEEN.toFixed(3)};`,
      );
  };
  material.customProgramCacheKey = () => `crater-${String(site !== undefined)}`;
  return material;
}
