import type { DirectionalLight, Vector3 } from 'three';

// Cień samolotu na nim samym (docs/grafika-v2-blender.md, etap G3): jedna mapa cienia wokół oglądanego
// samolotu. Ziemia, woda i las mają własne shadery i jej nie czytają.

/** Połowa boku obszaru cienia [m] — najdalszy punkt modelu od środka to 6,2 m (końcówka skrzydła Zero). */
export const SHADOW_HALF_M = 7;
/** Tak daleko w stronę słońca inny samolot może jeszcze rzucić cień na oglądany [m]. */
const SHADOW_REACH_M = 100;
/**
 * Odsunięcie punktu próbkowania wzdłuż normalnej [m]: usuwa prążki cienia własnego. Zamiast `shadow.bias`,
 * bo jego znak zależy od tego, czy bufor głębi jest odwrócony.
 */
const NORMAL_BIAS_M = 0.02;

export interface PlaneShadow {
  /** Bok mapy cienia [px]; 0 = bez cieni: żadnego przebiegu, mapy ani kodu cienia w shaderach. */
  setMapSize(px: number): void;
  /**
   * Wołać co klatkę po ustawieniu pozycji samolotów; null = nie ma czego oglądać. Obszar jest przyklejony
   * dokładnie do samolotu (bez zaokrąglania do pikseli mapy), więc w locie po prostej cień nie drży.
   */
  follow(planePos: Vector3 | null): void;
}

export function createPlaneShadow(
  light: DirectionalLight,
  sunDir: Vector3,
  mapSizePx: number,
): PlaneShadow {
  const { shadow, target } = light;
  const box = shadow.camera;
  box.left = box.bottom = -SHADOW_HALF_M;
  box.right = box.top = SHADOW_HALF_M;
  box.near = 0;
  box.far = SHADOW_REACH_M + SHADOW_HALF_M;
  box.updateProjectionMatrix();
  shadow.normalBias = NORMAL_BIAS_M;

  const setMapSize = (px: number): void => {
    light.castShadow = px > 0;
    if (px === shadow.mapSize.x) return;
    shadow.map?.dispose(); // renderer utworzy nową w podanym rozmiarze
    shadow.map = null;
    shadow.mapSize.setScalar(px);
  };
  setMapSize(mapSizePx);

  return {
    setMapSize,
    follow(planePos) {
      if (!planePos) return;
      target.position.copy(planePos);
      light.position.copy(planePos).addScaledVector(sunDir, SHADOW_REACH_M);
    },
  };
}
