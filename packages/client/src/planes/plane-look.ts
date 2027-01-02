import type { ControlThrows } from '../control-surfaces';
import type { LicenseName } from '../menu/credits';

/** Dzieło, którego autora wymieniamy na ekranie „Autorzy”. */
export interface PlaneSource {
  /** Tytuł i autor w oryginalnym brzmieniu, bez tłumaczenia. */
  title: string;
  author: string;
  url: string;
  license: LicenseName;
}

/**
 * Wszystko, czym samolot różni się na ekranie i w głośnikach; lot i broń są w JSON w `shared`. Jak dodać nowy: docs/nowy-samolot.md.
 * Pliki modelu pochodzą z tools/blender: gotowe osie, skala, nazwy węzłów i LOD-y, więc niczego się tu nie koryguje.
 */
export interface PlaneLook {
  /** Model; ścieżka od katalogu `assets/`. */
  url: string;
  /** Maska (.webp) i siatki (.glb) uszkodzeń z damage.py, bez rozszerzenia. */
  damageUrl: string;
  /** Odłamki poszycia z debris.py. */
  debrisUrl: string;
  /** Podwozie: materiał, wnęki i postawa z gear.py (`-v1`), ruchome części z gear_parts.py (`-parts-v1`). */
  gearUrl: string;
  /** Atlas 4K dla „ultra” w tym samym układzie UV (`<adres>-color-4k.avif`…); bez niego zostaje 2K z modelu. */
  fineUrl?: string;
  /** Pełne wychylenia sterów; bez nich stery są nieruchome. */
  throws?: ControlThrows;
  /**
   * Wyloty luf MODELU w układzie samolotu [m], dla uzbrojenia podstawowego w kolejności z JSON: stąd wychodzą błysk i smugacze.
   * Fizyka strzela z punktów w JSON; te są tylko dla oka. W pliku to węzły `muzzle_*` (pilnuje test).
   */
  muzzlesM: readonly (readonly [number, number, number])[];
  /** Pętla silnika w `assets/audio/`. `gain` wyrównuje głośność nagrań, `rate` ich obroty. */
  engine: { file: string; gain: number; rate: number };
  /** Ton grzechotu karabinów. */
  gunRate: number;
  /** Mnożnik odległości kamery w menu: większa rozpiętość potrzebuje szerszego kadru. */
  menuDistance: number;
  /** Osiągi na ekranie „Samoloty”, na mocy bojowej; zgodność z fizyką pilnuje scripts/plane-facts.test.ts. */
  facts: {
    /** Prędkość na 3000 m [km/h]. */
    speedKmh: number;
    /** Pełny zakręt na 500 m [s]; mniej = lepiej. */
    turnS: number;
    /** Wznoszenie przy ziemi [m/s]. */
    climbMs: number;
  };
  modelSource: PlaneSource;
  engineSource: PlaneSource;
}
