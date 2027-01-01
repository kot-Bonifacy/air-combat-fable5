import { Quaternion } from 'three';
import { FRAME_ALPHA_GLSL } from './frame-alpha';

// Rozmycie ruchu z samego obrotu kamery (docs/grafika-v3-rtx.md, etap W3): przy beczce i szybkim zakręcie rozmywa się krajobraz,
// a samoloty zostają ostre, bo to w nie się celuje.

/** Czas otwarcia migawki [s]: poniżej pół klatki filmowej, więc efekt jest słaby i nie zależy od liczby klatek na sekundę. */
const SHUTTER_S = 1 / 130;
/** Obrót w jednej klatce, który jest już skokiem kamery (zmiana oglądanego samolotu, przewinięcie powtórki) [rad]. */
const CUT_RAD = 0.35;
const SAMPLES = 8;
/** Najdłuższa smuga jako część szerokości ekranu. */
const LONGEST = 0.014;

const REST = new Quaternion();

/** Obrót, o który kamera zdążyła się przekręcić przy otwartej migawce; `out` = brak obrotu, gdy nie ma czego rozmywać. */
export function shutterTurn(before: Quaternion, now: Quaternion, dtS: number, out: Quaternion): Quaternion {
  out.copy(before).invert().multiply(now);
  if (dtS <= 0 || dtS > 0.1 || out.angleTo(REST) > CUT_RAD) return out.identity();
  if (out.w < 0) out.set(-out.x, -out.y, -out.z, -out.w); // krótsza droga
  const share = SHUTTER_S / dtS;
  // `slerp` nie wychodzi poza 1, a przy 160 klatkach na sekundę migawka jest dłuższa niż klatka
  const half = Math.acos(Math.min(1, out.w));
  if (half < 1e-6) return out.identity();
  const k = Math.sin(half * share) / Math.sin(half);
  return out.set(out.x * k, out.y * k, out.z * k, Math.cos(half * share));
}

/** `blurred(światło, piksel, kierunek)`: średnia wzdłuż drogi, którą przebył ten punkt; `dir` w układzie kamery, z = -1. */
export const MOTION_BLUR_GLSL = /* glsl */ `
  ${FRAME_ALPHA_GLSL}
  uniform mat3 uTurn;
  uniform bool uMoving;
  vec3 blurred(vec4 center, ivec2 pixel, vec3 dir) {
    if (!uMoving || isPlane(center.a)) return center.rgb;
    vec3 was = uTurn * dir;
    vec2 size = vec2(textureSize(uFrame, 0));
    vec2 path = (dir.xy - was.xy / -was.z) / uView * 0.5 * size;
    float px = length(path);
    if (px < 0.8) return center.rgb;
    path *= min(1.0, ${LONGEST.toFixed(3)} * size.x / px);
    vec3 sum = center.rgb;
    float n = 1.0;
    float shift = dither();
    for (int i = 0; i < ${String(SAMPLES)}; i++) {
      ivec2 p = pixel + ivec2(round(path * ((float(i) + shift) / ${SAMPLES.toFixed(1)} - 0.5)));
      vec4 t = texelFetch(uFrame, clamp(p, ivec2(0), ivec2(size) - 1), 0);
      if (isPlane(t.a)) continue; // samolot nie zostawia smugi na niebie
      sum += min(t.rgb, 1000.0);
      n += 1.0;
    }
    return sum / n;
  }
`;
