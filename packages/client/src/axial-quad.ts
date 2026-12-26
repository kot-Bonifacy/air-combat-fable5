import { DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, PlaneGeometry } from 'three';

// Wspólne dla smugaczy i płomieni z luf: jeden kwadrat na instancję, ustawiany w shaderze wzdłuż odcinka w świecie.

/** Kwadrat z buforami instancji po 4 liczby; `names` = nazwy atrybutów w shaderze. */
export function instancedQuad<K extends string>(
  capacity: number,
  names: readonly K[],
): { geometry: InstancedBufferGeometry; attrs: Record<K, InstancedBufferAttribute> } {
  const quad = new PlaneGeometry(1, 1);
  const geometry = new InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.setAttribute('position', quad.getAttribute('position'));
  const attrs = {} as Record<K, InstancedBufferAttribute>;
  for (const name of names) {
    const a = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    a.setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, a);
    attrs[name] = a;
  }
  geometry.instanceCount = 0;
  return { geometry, attrs };
}

/** Wysyła na kartę tylko `count` pierwszych instancji. */
export function uploadInstances(
  geometry: InstancedBufferGeometry,
  attrs: Record<string, InstancedBufferAttribute>,
  count: number,
): void {
  geometry.instanceCount = count;
  if (count === 0) return;
  for (const a of Object.values(attrs)) {
    a.clearUpdateRanges();
    a.addUpdateRange(0, count * 4);
    a.needsUpdate = true;
  }
}

/** Ile metrów na metr odległości przypada na piksel ekranu — do najmniejszego rozmiaru w pikselach. */
export function pixelScale(fovDeg: number, viewportHeightPx: number): number {
  return (2 * Math.tan((fovDeg * Math.PI) / 360)) / Math.max(1, viewportHeightPx);
}
