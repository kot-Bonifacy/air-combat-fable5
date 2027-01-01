import { ShaderChunk, ShaderLib, UniformsUtils, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CLOUD_LAYERS_M, CLOUD_MAP_PX, cloudShadow, COVER, installCloudShadow, paintCloudMap } from './cloud-shadow';
import { CLOUD_FIELD_HALF_M, FIELD_M } from './cloud-volume';
import { type CloudPuff, driftClouds, placeClouds } from './clouds';
import { SUN_DIR } from './island-light';
import { lensWetness } from './lens-drops';

/** Kłąb z pełnym kryciem w środku i pustym brzegiem. */
const cover = Uint8Array.from({ length: COVER.w * COVER.h * COVER.count }, (_, i) => {
  const [x, y] = [(i % COVER.w) / COVER.w - 0.5, (Math.floor(i / COVER.w) % COVER.h) / COVER.h - 0.5];
  return Math.hypot(x, y) < 0.42 ? 255 : 0;
});
const puff = (x: number, y: number, z: number, sizeM = 1000): CloudPuff => ({ position: new Vector3(x, y, z), sizeM, coverRadiusM: 0 });
/** Prześwit [0..1] w kanale mapy; na brzegu zawija się jak tekstura. */
const at = (map: Uint8Array, channel: number, x: number, z: number): number => {
  const cell = (v: number): number => ((Math.floor(((v + CLOUD_FIELD_HALF_M) / FIELD_M) * CLOUD_MAP_PX) % CLOUD_MAP_PX) + CLOUD_MAP_PX) % CLOUD_MAP_PX;
  return map[(cell(z) * CLOUD_MAP_PX + cell(x)) * 4 + channel]! / 255;
};
const leanM = (heightM: number): [number, number] => [(SUN_DIR.x / SUN_DIR.y) * heightM, (SUN_DIR.z / SUN_DIR.y) * heightM];

describe('mapa cieni chmur', () => {
  it('cień pada po przeciwnej stronie niż słońce, a odbicie jest dokładnie pod kłębem', () => {
    CLOUD_LAYERS_M.forEach((heightM, layer) => {
      const map = paintCloudMap([puff(500, heightM, -300)], cover);
      const [x, z] = leanM(heightM);
      expect(at(map, layer, 500 - x, -300 - z)).toBe(0);
      expect(at(map, layer, 500 + x, -300 + z)).toBe(1);
      expect(at(map, layer, 500, -300)).toBe(1); // słońce stoi 25° nad horyzontem: pod samą chmurą jest jasno
      expect(at(map, 2 + layer, 500, -300)).toBe(0);
      expect(at(map, 1 - layer, 500 - x, -300 - z)).toBe(1); // druga warstwa nic o tym kłębie nie wie
    });
  });

  it('kłąb na brzegu pola rzuca cień także po drugiej stronie, bo pole się zawija', () => {
    const map = paintCloudMap([puff(CLOUD_FIELD_HALF_M - 100, 720, 0)], cover);
    expect(at(map, 2, CLOUD_FIELD_HALF_M - 100, 0)).toBe(0);
    expect(at(map, 2, -CLOUD_FIELD_HALF_M + 200, 0)).toBe(0);
  });

  it('przesunięta z dryfem zgadza się z położeniem kłębów po dwudziestu minutach', () => {
    const [before, after] = [placeClouds(), placeClouds()];
    for (let i = 0; i < 12; i++) driftClouds(after, 100);
    const [a, b] = [paintCloudMap(before, cover), paintCloudMap(after, cover)];
    let wrong = 0;
    const n = 4000;
    for (let i = 0; i < n; i++) {
      const [x, z] = [((i * 0.618) % 1) * FIELD_M, ((i * 0.755) % 1) * FIELD_M];
      if (Math.abs(at(a, i % 4, x, z) - at(b, i % 4, x + 11 * 1200, z + 6 * 1200)) > 0.5) wrong++;
    }
    expect(wrong / n).toBeLessThan(0.02); // tylko piksele na ostrym brzegu próbnego kłębu
  });

  it('dociera do materiałów three, a ich kopie uniformów widzą każdą zmianę', () => {
    installCloudShadow();
    expect(ShaderChunk.lights_fragment_begin).toContain('directLight.color *= cloudSun(');
    expect(ShaderChunk.lights_fragment_maps).toContain('cloudMirror(');
    for (const name of ['standard', 'physical', 'lambert'] as const) {
      const own = UniformsUtils.clone(ShaderLib[name].uniforms) as typeof cloudShadow.uniforms;
      expect(own.uCloudState.value).toBe(cloudShadow.uniforms.uCloudState.value);
      expect(own.uCloudMap.value).toBe(cloudShadow.uniforms.uCloudMap.value);
    }
  });
});

describe('krople na obiektywie', () => {
  it('przybywa ich w gęstej chmurze, a poza nią schną do zera', () => {
    let wet = 0;
    for (let t = 0; t < 2; t += 0.1) wet = lensWetness(wet, 1, 0.1);
    expect(wet).toBe(1);
    expect(lensWetness(0, 0.2, 0.1)).toBe(0); // na samym brzegu chmury jeszcze nic
    for (let t = 0; t < 4; t += 0.1) wet = lensWetness(wet, 0, 0.1);
    expect(wet).toBe(0);
  });
});
