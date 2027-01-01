import {
  CustomBlending,
  type IUniform,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { atmosphere, tinted } from './atmosphere';
import { BLAST_GLSL } from './blast-frames';
import { CLOUD_SHADOW_GLSL, cloudShadow } from './cloud-shadow';
import { FIRE_LIGHT_GLSL, fireUniforms } from './fire-light';
import { hideBehind } from './frame-alpha';
import { frameDepth } from './frame-depth';
import { SUN_DIR } from './island-light';
import { sceneDepthGlsl } from './scene-depth';
import { fogUniforms } from './sky-shader';
import { SMOKE_NOISE_PX, smokeNoise } from './smoke-noise';
import { GROUND_AMBIENT, PAPER_WHITE } from './world';

// Wygląd wybuchów i smug (docs/grafika-v3-rtx.md, etap W13). Jeden shader, bo dym smugi i kłęby wybuchu muszą układać się razem od
// najdalszego. Obrazek (`iKind.w` = 0) bierze kształt i światło z atlasu z W12. Odcinek smugi (1) to kawałek rury o gęstości z szumu:
// promień liczy się w kilku krokach między płaszczyznami, które odcinek dzieli z sąsiadami, więc nie ma ani szwów, ani podwójnego dymu.

/** Tyle promieni od kamery smuga jest już pełna, a bliżej niż tyle nie ma jej wcale: przelot przez dym nie zalewa ekranu. */
const NEAR_RADII = [1.2, 2.6] as const;
/** Kłębów szumu na promień smugi. */
const NOISE_PER_RADIUS = 0.3;
/** Gęstość smugi, na którą patrzy się prosto wzdłuż niej, względem widzianej z boku. */
const END_ON = 0.3;
/** Jasność ognia w smudze względem tego z atlasu. */
const FLAME_GAIN = 5.5;

const f = (v: number): string => v.toFixed(4);

export interface EffectTextures {
  uBlastA: IUniform<Texture | null>;
  uBlastB: IUniform<Texture | null>;
  uBlastMotion: IUniform<Texture | null>;
}

/** Bufory instancji; te same nazwy zapisuje `Effects`. */
export const EFFECT_ATTRIBUTES = ['iA', 'iB', 'iNormalA', 'iNormalB', 'iTintA', 'iTintB', 'iSideA', 'iSideB', 'iKind'] as const;

export function effectsMaterial(renderer: WebGLRenderer, textures: EffectTextures): ShaderMaterial {
  return hideBehind(
    new ShaderMaterial({
      name: 'effects',
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      fog: true,
      uniforms: {
        ...textures,
        ...frameDepth.uniforms,
        ...cloudShadow.uniforms,
        ...fireUniforms,
        uNoise: { value: smokeNoise() },
        uSun: { value: tinted(atmosphere().sun, PAPER_WHITE - 0.44) },
        uAmbient: { value: GROUND_AMBIENT },
        ...fogUniforms(),
      },
      vertexShader: /* glsl */ `
        #include <common>
        #include <fog_pars_vertex>
        #include <logdepthbuf_pars_vertex>
        // Smuga: iA, iB = punkt i promień końca; iNormalA, iNormalB = płaszczyzna końca i gęstość [1/m]; iTintA = barwa i miejsce wzdłuż
        // smugi na początku; iTintB = żar na początku i końcu, –, miejsce na końcu; iSideA, iSideB = w bok; iKind = –, promień średni, –, 1.
        // Obrazek: iA = środek i bok; iB = obrót (> 9 = pion), klatka, ostatnia klatka, światło w atlasie; iNormalA = krycie, ogień; iTintA = barwa;
        // iSideA = niepusta część pola.
        attribute vec4 iA, iB, iNormalA, iNormalB, iTintA, iTintB, iSideA, iSideB, iKind;
        flat varying vec4 vA, vB, vNormalA, vNormalB, vTintA, vTintB, vKind;
        flat varying vec4 vFire; // światło ogni wokół; początek bryły (odległość)
        flat varying vec3 vFireSide, vSunSide; // obrazek: kierunki w jego układzie (prawo, góra, do kamery); smuga: w bok na obu końcach
        varying vec3 vRay; // od kamery, na metr odległości wzdłuż osi patrzenia
        varying vec2 vPatch;
        ${CLOUD_SHADOW_GLSL}
        ${FIRE_LIGHT_GLSL}
        const vec3 SUN = vec3(${SUN_DIR.toArray().map(f).join(', ')});
        vec3 toWorld(vec3 v) { return (vec4(v, 0.0) * viewMatrix).xyz; }

        void main() {
          vA = iA; vB = iB; vNormalA = iNormalA; vNormalB = iNormalB; vTintA = iTintA; vTintB = iTintB; vKind = iKind;
          vPatch = position.xy + 0.5;
          vSunSide = SUN;
          vFireSide = vec3(0.0);
          gl_Position = vec4(0.0, 0.0, 2.0, 1.0); // poza kadrem
          vec3 middle, corner; // środek w świecie, róg w układzie kamery
          float front;
          if (iKind.w > 0.5) {
            vec3 a = (viewMatrix * vec4(iA.xyz, 1.0)).xyz, b = (viewMatrix * vec4(iB.xyz, 1.0)).xyz;
            float R = max(iA.w, iB.w) * 1.08;
            float nearest = R * ${f(NEAR_RADII[0])};
            float za = -a.z, zb = -b.z;
            if (max(za, zb) < nearest) return;
            // koniec za kamerą: rysuje się tylko część przed nią
            vec3 a2 = za < nearest ? mix(a, b, (nearest - za) / (zb - za)) : a;
            vec3 b2 = zb < nearest ? mix(b, a, (nearest - zb) / (za - zb)) : b;
            za = -a2.z;
            zb = -b2.z;
            vec2 pa = a2.xy / za, pb = b2.xy / zb;
            float ra = R / (za - R) * sqrt(1.0 + dot(pa, pa)), rb = R / (zb - R) * sqrt(1.0 + dot(pb, pb));
            vec2 along = pb - pa;
            float len = length(along);
            along = len > 1e-5 ? along / len : vec2(1.0, 0.0);
            vec2 at = position.x < 0.0 ? pa - along * ra : pb + along * rb;
            at += vec2(-along.y, along.x) * position.y * 2.0 * max(ra, rb);
            float away = 0.5 * (za + zb);
            corner = vec3(at, -1.0) * away;
            front = max(min(za, zb) - R, 0.1);
            middle = 0.5 * (iA.xyz + iB.xyz);
            // liczby względem kamery: w shaderze pikseli metry na środku mapy nie gubią dokładności
            vA.xyz -= cameraPosition;
            vB.xyz -= cameraPosition;
            vFire.rgb = fireGlow(middle, vec3(0.0));
            vFireSide = iSideA.xyz;
            vSunSide = iSideB.xyz;
          } else {
            float size = iA.w;
            vPatch = mix(iSideA.xy, iSideA.zw, position.xy + 0.5);
            vec2 off = vPatch - 0.5;
            vec3 toEye = normalize(cameraPosition - iA.xyz);
            vec3 right, up;
            if (iB.x > 9.0) {
              up = vec3(0.0, 1.0, 0.0);
              right = normalize(cross(up, toEye) + vec3(1e-5, 0.0, 0.0));
            } else {
              vec3 x = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), y = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
              float c = cos(iB.x), s = sin(iB.x);
              right = x * c + y * s;
              up = y * c - x * s;
            }
            vec3 facing = cross(right, up);
            vSunSide = vec3(dot(SUN, right), dot(SUN, up), dot(SUN, facing));
            middle = iA.xyz;
            corner = (viewMatrix * vec4(middle + (right * off.x + up * off.y) * size, 1.0)).xyz;
            float away = -(viewMatrix * vec4(middle, 1.0)).z;
            front = max(away - 0.35 * size, 0.1);
            // tuż przed kamerą gaśnie: przelot przez wybuch nie zasłania całego ekranu (i nie zalewa słabej karty)
            vNormalA.x *= smoothstep(0.15, 0.8, distance(cameraPosition, middle) / size);
            vFire.rgb = 0.6 * fireGlow(middle, vec3(0.0));
            vec3 side = vec3(0.0, 1e-3, 0.0);
            for (int i = 0; i < int(uFireState.x); i++) {
              vec3 to = uFires[i].xyz - middle;
              side += to / (dot(to, to) + 1.0) * uFireLight[i].r * uFires[i].w * uFires[i].w;
            }
            side = normalize(side);
            vFireSide = vec3(dot(side, right), dot(side, up), dot(side, facing));
          }
          vKind.z = cloudSun(middle);
          vFire.a = front;
          vRay = toWorld(corner) / max(-corner.z, 1e-3);
          vec4 mvPosition = vec4(corner, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          // głębia przysunięta do początku bryły: co stoi w dymie, zasłania go dopiero shader, płynnie
          vec4 nearer = projectionMatrix * vec4(corner * (front / max(-corner.z, 1e-3)), 1.0);
          gl_Position.z = nearer.z / nearer.w * gl_Position.w;
          #include <logdepthbuf_vertex>
          #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
            vFragDepth = 1.0 + nearer.w;
          #endif
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        precision highp sampler3D;
        #include <common>
        #include <fog_pars_fragment>
        #include <logdepthbuf_pars_fragment>
        uniform sampler3D uNoise;
        uniform vec3 uSun, uAmbient;
        flat varying vec4 vA, vB, vNormalA, vNormalB, vTintA, vTintB, vKind;
        flat varying vec4 vFire;
        flat varying vec3 vFireSide, vSunSide;
        varying vec3 vRay;
        varying vec2 vPatch;
        const vec3 SUN = vec3(${SUN_DIR.toArray().map(f).join(', ')});
        ${sceneDepthGlsl(renderer)}
        ${BLAST_GLSL.replace('uniform sampler2D uBlastA', 'uniform highp sampler2D uBlastA')}

        /** Obrazek z atlasu: barwa wymnożona przez krycie. */
        vec4 blast(float limit) {
          Blast s = blastSample(vB.y, vB.z, vPatch);
          bool upright = vB.x > 9.0;
          // niebo świeci z góry i z boków, od ziemi trochę
          float sky = 0.67 * (s.plus.b + 0.6 * (s.plus.r + s.minus.r + s.plus.g + s.minus.g) + 0.3 * s.minus.b);
          vec3 around = uSun * vKind.z * sixWay(s, normalize(vSunSide)) + uAmbient * sky;
          around += vFire.rgb * (0.5 * sixWay(s, normalize(vFireSide)) + 0.3);
          float opacity = vNormalA.x;
          // grunt, woda i samolot wchodzą w kłąb stopniowo
          float soft = vA.w * 0.45;
          if (limit > vFire.a) opacity *= smoothstep(0.0, 1.0, (limit - vFire.a) / soft);
          if (upright) opacity *= smoothstep(0.03, 0.17, vPatch.y); // podstawa rozpływa się na ziemi
          vec3 smoke = vTintA.rgb * vB.w * around;
          vec3 fire = blastFire(s.heat) * vNormalA.y;
          // gęsty płomień zasłania to, co za nim; bez tego cienki ogień na tle nieba różowieje
          float cover = s.cover + (1.0 - s.cover) * 0.85 * smoothstep(0.02, 0.35, s.heat) * smoothstep(0.0, 0.25, s.cover);
          vec2 rim = min(vPatch, 1.0 - vPatch);
          opacity *= smoothstep(0.0, 0.07, min(rim.x, upright ? rim.x : rim.y)); // ruch klatek nie może odsłonić brzegu pola
          return vec4(smoke * s.cover + fire, cover) * opacity;
        }

        /** q w układzie smugi: w bok, w górę, wzdłuż; \`size\` = wielkość wzoru. */
        float patternAt(vec3 q, float along, float r, float size, float lod) {
          vec3 at = (q / sqrt(r * size) + vec3(0.0, 0.0, along / size)) * ${f(NOISE_PER_RADIUS)};
          float ragged = textureLod(uNoise, at, lod).r;
          #ifdef RELIEF
            ragged += 0.4 * (textureLod(uNoise, at * 2.7, lod + 1.4).r - 0.5);
          #endif
          return ragged;
        }
        // Wzór wzdłuż smugi jest stały, bo płynie z gazem, a smuga grubieje: stary dym przechodzi więc płynnie na wzór kilka razy większy.
        // Jeden dawał z daleka prążki w poprzek.
        float raggedAt(vec3 q, float along, float r, float lod) {
          float old = smoothstep(1.0, 2.4, r / vKind.y);
          float ragged = old < 1.0 ? patternAt(q, along, r, vKind.y, lod) : 0.0;
          return old > 0.0 ? mix(ragged, patternAt(q.yxz + 7.0, along, r, 3.2 * vKind.y, lod), old) : ragged;
        }
        /** Gęstość w miejscu oddalonym od osi o \`x\` promieni: brzeg wyszczerbiony, środek pełny. */
        float puffy(float x, float ragged) {
          return smoothstep(0.0, 0.5, 1.0 - x - 0.65 * (1.0 - ragged) + 0.09) * (0.55 + 0.9 * ragged);
        }

        vec4 trail(float limit, float pixel) {
          vec3 A = vA.xyz, B = vB.xyz, ray = vRay; // punkt na promieniu = ray * odległość wzdłuż osi patrzenia
          vec3 axis = normalize(B - A);
          float R = max(vA.w, vB.w) * 1.08;
          vec3 d = ray - axis * dot(ray, axis), o = axis * dot(A, axis) - A;
          float a = max(dot(d, d), 1e-7), b = dot(o, d), h = b * b - a * (dot(o, o) - R * R);
          if (h <= 0.0) return vec4(0.0);
          h = sqrt(h);
          float from = (-b - h) / a, to = (-b + h) / a;
          // płaszczyzny wspólne z sąsiednimi odcinkami
          float ka = dot(ray, vNormalA.xyz), ma = dot(A, vNormalA.xyz), kb = dot(ray, vNormalB.xyz), mb = dot(B, vNormalB.xyz);
          if (abs(ka) > 1e-6) { if (ka > 0.0) from = max(from, ma / ka); else to = min(to, ma / ka); } else if (ma > 0.0) return vec4(0.0);
          if (abs(kb) > 1e-6) { if (kb > 0.0) to = min(to, mb / kb); else from = max(from, mb / kb); } else if (mb < 0.0) return vec4(0.0);
          float nearest = R * ${f(NEAR_RADII[0])};
          from = max(from, nearest);
          // co leży przed całym odcinkiem, odrzuca sprzętowe porównanie głębi, osobno dla każdej próbki: brzeg samolotu zostaje gładki
          if (limit > vFire.a) to = min(to, limit);
          if (to <= from) return vec4(0.0);

          float stepZ = (to - from) / float(STEPS), stepM = stepZ * length(ray);
          float shift = 0.5 + 0.3 * (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5);
          vec3 side = SUN - axis * dot(SUN, axis);
          float slant = length(cross(normalize(ray), axis)); // 0 = patrzymy wzdłuż smugi
          float side2 = max(dot(side, side), 1e-3);
          float lod = max(log2(from * pixel * ${f(NOISE_PER_RADIUS * SMOKE_NOISE_PX)} / R), 0.0);
          float through = 1.0;
          vec3 light = vec3(0.0);
          for (int i = 0; i < STEPS; i++) {
            float t = from + (float(i) + shift) * stepZ;
            vec3 p = ray * t;
            float da = max(dot(p - A, vNormalA.xyz), 0.0), db = max(dot(B - p, vNormalB.xyz), 0.0);
            float u = da / max(da + db, 1e-5);
            vec3 q = p - mix(A, B, u);
            float r = mix(vA.w, vB.w, u), x = length(q) / r;
            float along = mix(vTintA.w, vTintB.w, u);
            vec3 e = normalize(mix(vFireSide, vSunSide, u)), g = cross(axis, e);
            mat3 own = mat3(e.x, g.x, axis.x, e.y, g.y, axis.y, e.z, g.z, axis.z);
            float ragged = raggedAt(own * q, along, r, lod);
            float heat = mix(vTintB.x, vTintB.y, u);
            float dense = mix(vNormalA.w, vNormalB.w, u) * puffy(x, ragged);
            dense *= smoothstep(nearest, R * ${f(NEAR_RADII[1])}, t);
            // wzdłuż smugi zebrałoby się jej kilkaset metrów i ścigany znikałby za byle dymkiem
            dense *= mix(${f(END_ON)}, 1.0, slant);
            if (dense <= 0.0) continue;
            // ile dymu jest między tym miejscem a słońcem: droga do brzegu rury
            float qs = dot(q, side);
            float out_ = (-qs + sqrt(qs * qs + side2 * max(r * r - dot(q, q), 0.0))) / side2;
            float shade = mix(vNormalA.w, vNormalB.w, u) * 0.75 * min(out_, 3.0 * r);
            #ifdef RELIEF
              shade += 1.6 * dense * r * raggedAt(own * (q + SUN * 0.3 * r), along, r, lod) * 0.5;
            #endif
            float sunny = 0.7 * exp(-shade) + 0.3 * exp(-0.25 * shade);
            float high = 0.5 + 0.5 * q.y / r;
            vec3 around = uSun * vKind.z * sunny * 0.62 + uAmbient * mix(0.35, 1.0, high) + vFire.rgb;
            vec3 glow = vTintA.rgb * around;
            if (heat > 0.0) glow += blastFire(clamp(heat * (1.35 - 0.6 * x) * (0.35 + 1.1 * ragged), 0.0, 1.0)) * ${f(FLAME_GAIN)};
            float pass = exp(-dense * stepM);
            light += through * (1.0 - pass) * glow;
            through *= pass;
          }
          return vec4(light, 1.0 - through);
        }

        void main() {
          #include <logdepthbuf_fragment>
          float limit = depthM(ivec2(gl_FragCoord.xy)), pixel = length(dFdx(vRay));
          gl_FragColor = vKind.w > 0.5 ? trail(limit, pixel) : blast(limit);
          // mgła jak w reszcie sceny, ale na barwie wymnożonej przez krycie
          float a = gl_FragColor.a;
          if (a < 0.002) discard;
          gl_FragColor.rgb = inFog(gl_FragColor.rgb / a) * a;
        }`,
    }),
  );
}
