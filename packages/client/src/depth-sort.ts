import type { WebGLRenderer } from 'three';

// Three (r184) sortuje obiekty po głębi PO projekcji, a przy odwróconym buforze głębi ta wartość maleje
// z odległością. Bez tej poprawki przezroczyste rysują się od najbliższych (dalekie chmury na wierzchu wybuchu),
// a nieprzezroczyste od najdalszych, więc karta liczy piksele, które za chwilę zasłoni coś bliższego.
// Porównania są kopią funkcji z WebGLRenderLists; zmieniony jest tylko znak `z`.

export interface SortItem {
  id: number;
  groupOrder: number;
  renderOrder: number;
  material: { id: number };
  materialVariant: number;
  z: number;
}

export const opaqueNearFirst = (a: SortItem, b: SortItem): number =>
  a.groupOrder - b.groupOrder ||
  a.renderOrder - b.renderOrder ||
  a.material.id - b.material.id ||
  a.materialVariant - b.materialVariant ||
  b.z - a.z ||
  a.id - b.id;

export const transparentFarFirst = (a: SortItem, b: SortItem): number =>
  a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || a.z - b.z || a.id - b.id;

/** Wołać tylko dla renderera z odwróconym buforem głębi. */
export function fixReversedDepthSort(renderer: WebGLRenderer): void {
  renderer.setOpaqueSort(opaqueNearFirst);
  renderer.setTransparentSort(transparentFarFirst);
}
