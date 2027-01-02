import {
  type ColorSpace,
  DataArrayTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { createRng, type Terrain } from '@air-combat/shared';
import type { QualityPreset } from './graphics-quality';
import { RELIEF_HALF_M } from './island-relief';
import type { MapFiles } from './map-files';

// Tekstury wyspy (docs/grafika-v3-rtx.md, etapy W4 i W5): mapy całej wyspy i tablice materiałów z bliska. Pliki budują
// tools/blender/island_relief.py i ground_textures.py; górny wiersz obrazu = najmniejsze z, więc wszędzie `flipY = false`.

/** Kolejność = warstwa w tablicach tekstur. Bok kafla [m] i średnia barwa (sRGB) z `ground.json`. */
export const GROUND_MATERIALS = [
  { name: 'grass', tileM: 45, color: [74, 80, 44] },
  { name: 'earth', tileM: 18, color: [106, 85, 63] },
  { name: 'scree', tileM: 9, color: [112, 106, 98] },
  { name: 'basalt', tileM: 11, color: [74, 69, 65] },
  { name: 'wetsand', tileM: 20, color: [99, 86, 70] },
  { name: 'sand', tileM: 22, color: [160, 143, 115] },
  { name: 'snow', tileM: 14, color: [190, 193, 198] },
] as const;

export type GroundPreset = Pick<QualityPreset, 'groundTextures' | 'groundBumps'>;

export interface GroundTextures {
  /** Barwa materiałów. */
  color: DataArrayTexture;
  /** RG = normalna, B = szorstkość, A = wysokość; null = poziom bez wypukłości z bliska. */
  bumps: DataArrayTexture | null;
  /** Normalna wyspy: R = x, A = z. */
  normal: Texture;
  /** R = skała, G = piarg (nisko: rośliny na piasku), A = wilgoć. */
  masks: Texture;
  /** R = ile słońca widać, A = odsłonięcie nieba. */
  light: Texture;
}


function smooth<T extends Texture>(texture: T, colorSpace: ColorSpace = NoColorSpace, anisotropy = 1): T {
  texture.colorSpace = colorSpace;
  texture.flipY = false;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

const pixel = (r: number, g: number, b: number, a: number): Texture =>
  smooth(new DataTexture(new Uint8Array([r, g, b, a]), 1, 1));

/** Wygląd wyspy do czasu wczytania plików (i gdy się nie wczytają): średnie barwy i pochylenie z siatki gry. */
export function plainGround(terrain: Terrain): GroundTextures {
  const cells = (2 * RELIEF_HALF_M) / terrain.gridSpacingM;
  const first = (terrain.gridN - 1 - cells) / 2;
  const slopes = new Uint8Array(cells * cells * 4);
  const n = new Vector3();
  for (let iz = 0; iz < cells; iz++)
    for (let ix = 0; ix < cells; ix++) {
      const h = (dx: number, dz: number): number => terrain.nodeHeightM(first + ix + dx, first + iz + dz);
      const [a, b, c, d] = [h(0, 0), h(1, 0), h(0, 1), h(1, 1)];
      n.set(a + c - b - d, 2 * terrain.gridSpacingM, a + b - c - d).normalize();
      slopes.set([127.5 + 127.5 * n.x, 0, 0, 127.5 + 127.5 * n.z].map(Math.round), (iz * cells + ix) * 4);
    }
  const colors = new Uint8Array(GROUND_MATERIALS.flatMap((m) => [...m.color, 255]));
  return {
    color: smooth(new DataArrayTexture(colors, 1, 1, GROUND_MATERIALS.length), SRGBColorSpace),
    bumps: null,
    normal: smooth(new DataTexture(slopes, cells, cells)),
    masks: pixel(0, 0, 0, 0),
    light: pixel(255, 255, 255, 255),
  };
}

export function disposeGround(textures: Partial<GroundTextures>): void {
  for (const texture of Object.values(textures) as (Texture | null)[]) texture?.dispose();
}

async function decode(url: string): Promise<ImageBitmap> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
  // to dane, a nie zdjęcia: przeglądarka nie może ruszać barw ani mnożyć ich przez alfę
  return createImageBitmap(await response.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}

/** Obraz idzie od razu na kartę, a kopia w pamięci znika (mapa 8192² to 256 MB). */
async function islandMap(renderer: WebGLRenderer, url: string, anisotropy: number, onFile: () => void): Promise<Texture> {
  const image = await decode(url);
  const texture = smooth(new Texture(image), NoColorSpace, anisotropy);
  renderer.initTexture(texture);
  image.close();
  onFile();
  return texture;
}

async function materialArray(
  renderer: WebGLRenderer,
  part: string,
  colorSpace: ColorSpace,
  anisotropy: number,
  onFile: () => void,
): Promise<DataArrayTexture> {
  let array: DataArrayTexture | null = null;
  // pobieranie i rozpakowanie z wyprzedzeniem o jeden obraz: osiem obrazów 4K naraz to pół gigabajta
  const open = (layer: number): Promise<ImageBitmap> | null => {
    const material = GROUND_MATERIALS[layer];
    const image = material ? decode(`/textures/ground/${material.name}-${part}-v1.avif`) : null;
    image?.catch(() => {}); // błąd zgłosi `await` niżej
    return image;
  };
  let next = open(0);
  for (let layer = 0; next; layer++) {
    const following = open(layer + 1);
    const image = await next;
    next = following;
    if (!array) {
      array = smooth(new DataArrayTexture(null, image.width, image.height, GROUND_MATERIALS.length), colorSpace, anisotropy);
      array.wrapS = array.wrapT = RepeatWrapping;
      array.source.dataReady = false; // sam przydział pamięci, warstwy dochodzą niżej
      renderer.initTexture(array);
    }
    array.generateMipmaps = layer === GROUND_MATERIALS.length - 1; // raz, po ostatniej warstwie
    renderer.copyTextureToTexture(new Texture(image), array, null, new Vector3(0, 0, layer));
    image.close();
    onFile();
  }
  return array!;
}

export type IslandMaps = Pick<GroundTextures, 'normal' | 'masks' | 'light'>;
export type GroundLook = Pick<GroundTextures, 'color' | 'bumps'>;

/** Tyle razy `loadIslandMaps` i `loadGroundLook` razem wołają `onFile`. */
export const groundFileCount = ({ groundBumps }: GroundPreset): number => 3 + GROUND_MATERIALS.length * (groundBumps ? 2 : 1);

/** Rzeźba, maski i światło całej wyspy: najmniejsze pliki, a dają prawie cały wygląd z daleka. */
export async function loadIslandMaps(
  renderer: WebGLRenderer,
  files: Pick<MapFiles, 'normals' | 'masks' | 'light'>,
  { groundTextures: size }: GroundPreset,
  onFile: () => void,
): Promise<IslandMaps> {
  // mapa rzeźby ma dwa razy więcej pikseli na bok niż materiały
  const mapPx = Math.min(2 * size, renderer.capabilities.maxTextureSize / 1024 >= 8 ? 8 : 4);
  const sharp = size > 1 ? 8 : 1; // odczyty pod małym kątem na zintegrowanej karcie dużo kosztują
  const [normal, masks, light] = await Promise.all([
    islandMap(renderer, files.normals(mapPx), sharp, onFile),
    islandMap(renderer, files.masks, sharp, onFile),
    islandMap(renderer, files.light, sharp, onFile),
  ]);
  return { normal, masks, light };
}

/** Materiały z bliska. */
export async function loadGroundLook(renderer: WebGLRenderer, preset: GroundPreset, onFile: () => void): Promise<GroundLook> {
  const size = `${String(preset.groundTextures)}k`;
  const [color, bumps] = await Promise.all([
    materialArray(renderer, `color-${size}`, SRGBColorSpace, preset.groundTextures > 1 ? 8 : 2, onFile),
    preset.groundBumps ? materialArray(renderer, `detail-${size}`, NoColorSpace, 8, onFile) : null,
  ]);
  return { color, bumps };
}

/** Szum gradientowy powtarzający się co `NOISE_CELLS` oczek: kanały RG mają oczka dwa razy większe niż BA. */
export const NOISE_CELLS = 32;
export function noiseTexture(): DataTexture {
  const px = 256;
  const data = new Uint8Array(px * px * 4);
  const rng = createRng(0x15a7d);
  for (let c = 0; c < 4; c++) {
    const cells = c < 2 ? NOISE_CELLS : 2 * NOISE_CELLS;
    const angles = Array.from({ length: cells * cells }, () => rng() * 2 * Math.PI);
    const pull = (ix: number, iz: number, x: number, z: number): number => {
      const a = angles[(iz % cells) * cells + (ix % cells)]!;
      return Math.cos(a) * (x - ix) + Math.sin(a) * (z - iz);
    };
    const ease = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
    for (let j = 0; j < px; j++)
      for (let i = 0; i < px; i++) {
        const [x, z] = [((i + 0.5) * cells) / px, ((j + 0.5) * cells) / px];
        const [ix, iz] = [Math.floor(x), Math.floor(z)];
        const [u, v] = [ease(x - ix), ease(z - iz)];
        const near = pull(ix, iz, x, z) * (1 - u) + pull(ix + 1, iz, x, z) * u;
        const far = pull(ix, iz + 1, x, z) * (1 - u) + pull(ix + 1, iz + 1, x, z) * u;
        data[(j * px + i) * 4 + c] = Math.round(127.5 + 127.5 * Math.min(1, Math.max(-1, 1.5 * (near * (1 - v) + far * v))));
      }
  }
  const texture = smooth(new DataTexture(data, px, px));
  texture.wrapS = texture.wrapT = RepeatWrapping;
  return texture;
}
