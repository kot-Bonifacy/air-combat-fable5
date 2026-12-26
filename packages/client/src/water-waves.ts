import {
  DataArrayTexture,
  ImageLoader,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
} from 'three';

// Animacja fal z Blendera (`tools/blender/waves.py`, modyfikator Ocean): zapętlone klatki nachylenia tafli i piany na
// grzbietach, kafel bez szwów. Wymiary pilnuje `scripts/waves-atlas.test.ts`.

export const WAVES_URL = '/textures/water/waves-v1.webp';
export const WAVE_TILE_PX = 256;
export const WAVE_FRAMES = 32;
export const WAVE_COLS = 8;
/** Nachylenia w pliku: ±tyle odchyleń standardowych. */
export const WAVE_RANGE = 4;
/** Zakres kanału alfa (kwadrat nachylenia) w tych samych jednostkach. */
export const WAVE_SQUARE_RANGE = 16;
/** Bok kafla w symulacji [m] i długość pętli [s]. Fale k razy większe płyną √k razy wolniej. */
const SIM_TILE_M = 100;
const LOOP_S = 6.4;

/** Klatka (z ułamkiem) dla kafla o boku `tileM` w chwili `timeS`. */
export function waveFrame(timeS: number, tileM: number): number {
  const loops = timeS / (LOOP_S * Math.sqrt(tileM / SIM_TILE_M));
  return (loops - Math.floor(loops)) * WAVE_FRAMES;
}

/**
 * Atlas (piksele RGBA obrazu, trzy pasma: nachylenie x, nachylenie z, piana) → warstwy RGBA: nachylenia, piana
 * i kwadrat nachylenia. Mipmapa uśrednia też kwadrat, więc shader wie, ile fal zniknęło w dali, i rozmywa o tyle blask słońca.
 */
export function unpackWaves(atlas: ArrayLike<number>): Uint8Array {
  const n = WAVE_TILE_PX;
  const width = n * WAVE_COLS;
  const band = width * n * (WAVE_FRAMES / WAVE_COLS) * 4;
  const toSlope = (2 * WAVE_RANGE) / 255;
  const out = new Uint8Array(n * n * WAVE_FRAMES * 4);
  let o = 0;
  for (let frame = 0; frame < WAVE_FRAMES; frame++) {
    const [col, row] = [frame % WAVE_COLS, Math.floor(frame / WAVE_COLS)];
    for (let y = 0; y < n; y++) {
      let i = ((row * n + y) * width + col * n) * 4;
      for (let x = 0; x < n; x++, i += 4, o += 4) {
        const [sx, sz] = [atlas[i]!, atlas[i + band]!];
        const [u, v] = [sx * toSlope - WAVE_RANGE, sz * toSlope - WAVE_RANGE];
        out[o] = sx;
        out[o + 1] = sz;
        out[o + 2] = atlas[i + 2 * band]!;
        out[o + 3] = Math.min(255, Math.round(((u * u + v * v) / WAVE_SQUARE_RANGE) * 255));
      }
    }
  }
  return out;
}

/** Do wczytania pliku tafla jest gładka. */
function flatWaves(): DataArrayTexture {
  const texture = new DataArrayTexture(new Uint8Array([128, 128, 0, 0]), 1, 1, 1);
  texture.needsUpdate = true;
  return texture;
}

export function loadWaves(anisotropy: number): { value: DataArrayTexture } {
  const holder = { value: flatWaves() };
  new ImageLoader().load(WAVES_URL, (image) => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [image.width, image.height];
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    const texture = new DataArrayTexture(unpackWaves(pixels), WAVE_TILE_PX, WAVE_TILE_PX, WAVE_FRAMES);
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = anisotropy;
    texture.needsUpdate = true;
    holder.value.dispose();
    holder.value = texture;
  });
  return holder;
}
