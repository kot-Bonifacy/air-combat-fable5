// Presety jakości grafiki (docs/grafika-v2-blender.md §4): wybór w poczekalni, zapis w localStorage,
// czysto lokalny (bez protokołu). Na razie steruje limitem rozdzielczości; cienie i gęstość lasu
// dojdą do tej samej tabeli w etapach G1/G3.

export const GRAPHICS_QUALITIES = ['low', 'medium', 'high'] as const;
export type GraphicsQuality = (typeof GRAPHICS_QUALITIES)[number];

const DEFAULT_QUALITY: GraphicsQuality = 'medium';
const QUALITY_STORAGE_KEY = 'air-combat:quality';

interface QualityPreset {
  /** Górna granica pikseli renderu na piksel CSS — ekran HiDPI (2×) liczyłby 4× więcej pikseli. */
  maxPixelRatio: number;
}

const PRESETS: Record<GraphicsQuality, QualityPreset> = {
  low: { maxPixelRatio: 1 },
  medium: { maxPixelRatio: 1.5 },
  high: { maxPixelRatio: 2 },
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
  return Math.min(devicePixelRatio || 1, PRESETS[quality].maxPixelRatio);
}
