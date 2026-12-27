// Presety jakości grafiki (docs/grafika-v2-blender.md §4): wybór w poczekalni, zapis w localStorage,
// czysto lokalny (bez protokołu).

export const GRAPHICS_QUALITIES = ['low', 'medium', 'high'] as const;
export type GraphicsQuality = (typeof GRAPHICS_QUALITIES)[number];

/** Dla nowoczesnych kart dedykowanych; na zintegrowanej gracz wybiera niską (decyzja usera 2026-12-27). */
const DEFAULT_QUALITY: GraphicsQuality = 'high';
const QUALITY_STORAGE_KEY = 'air-combat:quality';

export interface QualityPreset {
  /** Górna granica pikseli renderu na piksel CSS — ekran HiDPI (2×) liczyłby 4× więcej pikseli. */
  maxPixelRatio: number;
  /** Liczba drzew na wyspie. */
  treeCount: number;
  /** Druga, oddalona skala tekstur terenu: rozbija powtarzalny wzór, ale podwaja odczyty tekstur. */
  terrainDetail: boolean;
  /** Najdrobniejsze fale i ostrzejsze odczyty tafli pod małym kątem. */
  waterDetail: boolean;
  /** Bok mapy cienia oglądanego samolotu [px]; 0 = bez cieni. */
  shadowMapPx: number;
  /** Mnożnik liczby kłębów dymu i odłamków. */
  effectDensity: number;
}

export const QUALITY_PRESETS: Record<GraphicsQuality, QualityPreset> = {
  low: { maxPixelRatio: 1, treeCount: 5_000, terrainDetail: false, waterDetail: false, shadowMapPx: 0, effectDensity: 0.5 },
  medium: { maxPixelRatio: 1.5, treeCount: 12_000, terrainDetail: true, waterDetail: true, shadowMapPx: 1024, effectDensity: 1 },
  high: { maxPixelRatio: 2, treeCount: 16_000, terrainDetail: true, waterDetail: true, shadowMapPx: 2048, effectDensity: 1 },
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
