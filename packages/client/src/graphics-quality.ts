// Presety jakości grafiki (docs/grafika-v2-blender.md §4): wybór w poczekalni, zapis w localStorage,
// czysto lokalny (bez protokołu).

export const GRAPHICS_QUALITIES = ['low', 'medium', 'high', 'ultra'] as const;
export type GraphicsQuality = (typeof GRAPHICS_QUALITIES)[number];

/** Dla nowoczesnych kart dedykowanych; na zintegrowanej gracz wybiera niską (decyzja usera 2026-12-27). */
const DEFAULT_QUALITY: GraphicsQuality = 'high';
const QUALITY_STORAGE_KEY = 'air-combat:quality';

export interface QualityPreset {
  /** Górna granica pikseli renderu na piksel CSS — ekran HiDPI (2×) liczyłby 4× więcej pikseli. */
  maxPixelRatio: number;
  /** Bufor obrazu z 16 bitami na kanał zamiast 32 bitów na piksel. */
  hdr: boolean;
  /** Poświata wokół tego, co jaśniejsze od białej kartki w słońcu. */
  bloom: boolean;
  /** Cienie w zakamarkach i promienie słońca: 0 = brak, 1 = oszczędne, 2 = pełna jakość. */
  depthEffects: 0 | 1 | 2;
  /** Rozmycie ruchu przy obrocie kamery; gracz może je wyłączyć. */
  motionBlur: boolean;
  /** Liczba drzew na wyspie. */
  treeCount: number;
  /** Szczegóły drzew, krzewów i głazów: wiersz w `PLANT_DETAIL` (forest-layout.ts). */
  plantDetail: 0 | 1 | 2 | 3;
  /** Trawa, paprocie i kamyki wokół kamery: wiersz w `UNDERGROWTH` (undergrowth-layout.ts), 0 = brak. */
  undergrowth: 0 | 1 | 2;
  /** Rozstaw węzłów rysowanego gruntu [m]. */
  terrainStepM: 48 | 24 | 12;
  /** Bok tekstur gruntu z bliska [tys. px]; mapa wypukłości wyspy ma dwa razy więcej. Od 2 wzór się nie powtarza. */
  groundTextures: 1 | 2 | 4;
  /** Wypukłości, szorstkość i połysk gruntu z bliska. */
  groundBumps: boolean;
  /** Najdrobniejsze fale i ostrzejsze odczyty tafli pod małym kątem. */
  waterDetail: boolean;
  /** Chmury: 0 = obrazki, 1 = bryły liczone oszczędnie, 2 = bryły w pełnej jakości. */
  clouds: 0 | 1 | 2;
  /** Bok mapy cienia oglądanego samolotu [px]; 0 = bez cieni. */
  shadowMapPx: number;
  /** Bok ściany kostki z wyspą, morzem i chmurami odbitymi w samolotach [px]; 0 = odbija się samo niebo. */
  surroundingsPx: 0 | 128 | 256;
  /** Atlasy poszycia samolotów [tys. px]. */
  planeTextures: 2 | 4;
  /** Mnożnik liczby kłębów dymu i odłamków. */
  effectDensity: number;
}

export const QUALITY_PRESETS: Record<GraphicsQuality, QualityPreset> = {
  low: { maxPixelRatio: 1, hdr: false, bloom: false, depthEffects: 0, motionBlur: false, treeCount: 5_000, plantDetail: 0, undergrowth: 0, terrainStepM: 48, groundTextures: 1, groundBumps: false, waterDetail: false, clouds: 0, shadowMapPx: 0, surroundingsPx: 0, planeTextures: 2, effectDensity: 0.5 },
  medium: { maxPixelRatio: 1.5, hdr: true, bloom: true, depthEffects: 0, motionBlur: false, treeCount: 12_000, plantDetail: 1, undergrowth: 0, terrainStepM: 48, groundTextures: 2, groundBumps: false, waterDetail: true, clouds: 0, shadowMapPx: 1024, surroundingsPx: 0, planeTextures: 2, effectDensity: 1 },
  high: { maxPixelRatio: 2, hdr: true, bloom: true, depthEffects: 1, motionBlur: false, treeCount: 25_000, plantDetail: 2, undergrowth: 1, terrainStepM: 24, groundTextures: 2, groundBumps: true, waterDetail: true, clouds: 1, shadowMapPx: 2048, surroundingsPx: 128, planeTextures: 2, effectDensity: 1 },
  // reszta dochodzi w kolejnych etapach (docs/grafika-v3-rtx.md §4.1)
  ultra: { maxPixelRatio: 2, hdr: true, bloom: true, depthEffects: 2, motionBlur: true, treeCount: 50_000, plantDetail: 3, undergrowth: 2, terrainStepM: 12, groundTextures: 4, groundBumps: true, waterDetail: true, clouds: 2, shadowMapPx: 4096, surroundingsPx: 256, planeTextures: 4, effectDensity: 1 },
};

function isQuality(raw: string | null): raw is GraphicsQuality {
  return (GRAPHICS_QUALITIES as readonly (string | null)[]).includes(raw);
}

export function loadGraphicsQuality(): GraphicsQuality {
  try {
    const raw = localStorage.getItem(QUALITY_STORAGE_KEY);
    return isQuality(raw) ? raw : DEFAULT_QUALITY;
  } catch {
    return DEFAULT_QUALITY; // localStorage niedostępny (tryb prywatny)
  }
}

export function saveGraphicsQuality(quality: GraphicsQuality): void {
  try {
    localStorage.setItem(QUALITY_STORAGE_KEY, quality);
  } catch {
    /* localStorage niedostępny (tryb prywatny) — pomiń */
  }
}

/** pixelRatio renderera dla presetu i ekranu; nigdy powyżej natywnego. */
export function pixelRatioFor(quality: GraphicsQuality, devicePixelRatio: number): number {
  return Math.min(devicePixelRatio || 1, QUALITY_PRESETS[quality].maxPixelRatio);
}
