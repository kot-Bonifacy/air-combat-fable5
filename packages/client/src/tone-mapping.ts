import type { Color } from 'three';

/**
 * Odpowiednik `NeutralToneMapping` z three (Khronos PBR Neutral, ekspozycja 1) po stronie CPU.
 * Mgła i tło są w three nakładane PO tone mappingu, a niebo i woda przechodzą przez niego w shaderze.
 * Żeby horyzont zlewał się z mgłą, jej barwa musi być barwą nieba po tym samym przekształceniu.
 * Zmienia `color` (liniowy) w miejscu.
 */
export function applyNeutralToneMapping(color: Color): Color {
  const startCompression = 0.8 - 0.04;
  const desaturation = 0.15;
  const x = Math.min(color.r, color.g, color.b);
  const offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color.r -= offset;
  color.g -= offset;
  color.b -= offset;
  const peak = Math.max(color.r, color.g, color.b);
  if (peak < startCompression) return color;
  const d = 1 - startCompression;
  const newPeak = 1 - (d * d) / (peak + d - startCompression);
  color.multiplyScalar(newPeak / peak);
  const g = 1 - 1 / (desaturation * (peak - newPeak) + 1);
  color.r += (newPeak - color.r) * g;
  color.g += (newPeak - color.g) * g;
  color.b += (newPeak - color.b) * g;
  return color;
}
