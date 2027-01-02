import { WebGLRenderer } from 'three';
import { fixReversedDepthSort } from '../depth-sort';
import { loadGraphicsQuality, saveGraphicsQuality, type GraphicsQuality } from '../graphics-quality';

// Renderer i wybór poziomu grafiki.

/**
 * Bufor głębi. Zwykły (24 bity, zasięg 30 km) migocze na styku brzegu z oceanem. Odwrócony usuwa to bez
 * zapisu głębi w shaderze, więc karta odrzuca zasłonięte piksele przed ich policzeniem (na zintegrowanym
 * Radeonie klatka bez lasu krótsza o 11–32%). Bez EXT_clip_control zostaje logarytmiczny.
 * `?depth=log|plain|reversed` (tylko DEV) wymusza tryb do porównań w tools/gfx-shots.mjs.
 */
function pickDepthMode(): string {
  const forced = import.meta.env.DEV ? new URLSearchParams(location.search).get('depth') : null;
  if (forced) return forced;
  const probe = document.createElement('canvas').getContext('webgl2');
  const supported = probe?.getExtension('EXT_clip_control') != null;
  probe?.getExtension('WEBGL_lose_context')?.loseContext(); // zwolnij kontekst próbny od razu
  return supported ? 'reversed' : 'log';
}

/** Rzuca wyjątek, gdy przeglądarka nie ma WebGL. */
export function createRenderer(): WebGLRenderer {
  const depthMode = pickDepthMode();
  const renderer = new WebGLRenderer({
    // na ekran trafia tylko gotowy obraz; krawędzie i głębia są w buforze z render-pipeline.ts
    antialias: false,
    depth: false,
    logarithmicDepthBuffer: depthMode === 'log',
    reversedDepthBuffer: depthMode === 'reversed',
  });
  if (depthMode === 'reversed') fixReversedDepthSort(renderer);
  renderer.shadowMap.enabled = true; // o cieniach decyduje preset (`shadowMapPx` = 0 → żadnego przebiegu)
  return renderer;
}

/** Tyle [ms] po ostatnim naciśnięciu: przebudowa sceny zatrzymuje grę na sekundy, więc poziomy mijane po drodze się pomija. */
export const QUALITY_SETTLE_MS = 700;

/** Poziom grafiki na ekranie i ten wybrany w ustawieniach: gra przechodzi na niego dopiero, gdy gracz przestanie zmieniać. */
export class QualitySwitch {
  private shown = loadGraphicsQuality();
  private wanted = this.shown;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** `cover` zasłania scenę; samą przebudowę (`rebuild`) zaczyna potem ekran wczytywania przez `apply`. */
  constructor(
    private readonly cover: () => void,
    private readonly rebuild: (quality: GraphicsQuality) => void,
  ) {}

  /** Poziom, na którym gra rysuje. */
  get current(): GraphicsQuality {
    return this.shown;
  }

  /** Poziom z ustawień. */
  get chosen(): GraphicsQuality {
    return this.wanted;
  }

  get pending(): boolean {
    return this.shown !== this.wanted;
  }

  choose(quality: GraphicsQuality): void {
    saveGraphicsQuality(quality);
    this.wanted = quality;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.settle(), QUALITY_SETTLE_MS);
  }

  /** Gracz skończył wybierać: wyszedł z ustawień albo zaczyna mecz. */
  settle(): void {
    clearTimeout(this.timer);
    if (this.pending) this.cover();
  }

  /** Przebudowuje scenę, na sekundy zatrzymując stronę. */
  apply(quality = this.wanted): void {
    this.shown = this.wanted = quality;
    this.rebuild(quality);
  }
}
