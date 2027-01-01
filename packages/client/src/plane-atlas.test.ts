import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Texture } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { PlaneAtlas, setPlaneTextures } from './plane-mesh';

/** Samolot z teksturami 2K i pobieranie 4K, które kończy się dopiero na żądanie. */
function make() {
  const coarse = { name: '2k' };
  const material = new MeshStandardMaterial({ map: new Texture(coarse), normalMap: new Texture(coarse) });
  material.roughnessMap = material.metalnessMap = material.aoMap = new Texture(coarse);
  const skin = new Mesh(new BoxGeometry(), material);
  skin.name = 'airframe_lod0';
  const waiting: { file: string; done: (ok: boolean) => void }[] = [];
  const atlas = new PlaneAtlas(new Group().add(skin), '/samolot', (file) =>
    new Promise((resolve, reject) => {
      waiting.push({ file, done: (ok) => { if (ok) resolve({ name: file } as unknown as ImageBitmap); else reject(new Error(file)); } });
    }),
  );
  const shown = () => [material.map, material.roughnessMap, material.normalMap].map((t) => (t!.image as { name: string }).name);
  const finish = (ok = true) => { for (const w of waiting.splice(0)) w.done(ok); };
  return { atlas, waiting, shown, finish };
}
const COARSE = ['2k', '2k', '2k'];
const FINE = ['color', 'orm', 'normal'].map((k) => `/samolot-${k}-4k.avif`);

describe('atlas 4K samolotu', () => {
  afterEach(() => {
    setPlaneTextures(2);
  });

  it('pobiera się tylko na „ultra” i wraca do 2K po zmianie poziomu', async () => {
    const { atlas, waiting, shown, finish } = make();
    await atlas.refresh();
    expect(waiting).toHaveLength(0);
    setPlaneTextures(4);
    const loading = atlas.refresh();
    finish();
    await loading;
    expect(shown()).toEqual(FINE);
    setPlaneTextures(2);
    await atlas.refresh();
    expect(shown()).toEqual(COARSE);
  });

  it('spóźnione pobieranie nie wstawia 4K po zejściu z „ultra”', async () => {
    const { atlas, shown, finish } = make();
    setPlaneTextures(4);
    const loading = atlas.refresh();
    setPlaneTextures(2);
    await atlas.refresh();
    finish();
    await loading;
    expect(shown()).toEqual(COARSE);
  });

  it('po nieudanym pobraniu zostaje 2K, a następna próba działa', async () => {
    const { atlas, shown, finish } = make();
    setPlaneTextures(4);
    const loading = atlas.refresh();
    finish(false);
    await loading;
    expect(shown()).toEqual(COARSE);
    const again = atlas.refresh();
    finish();
    await again;
    expect(shown()).toEqual(FINE);
  });
});
