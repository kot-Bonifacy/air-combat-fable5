"""Podgląd wyspy z gotowych plików (docs/grafika-v3-rtx.md, etap W4), oświetlonej wzorem, jakiego użyje gra.

    blender --background --python-exit-code 1 --python tools/blender/island_preview.py -- --out katalog [--views wyspa,dolina] [--grid 12]

Siatka to trójkąty gry z dodaną różnicą wysokości (`--grid`: 48, 24 albo 12 m), a wypukłości, maski, światło i tekstury
z bliska są brane wprost z `assets/textures/`. Bez drzew, chmur i obiektów na ziemi. Kadry jak w `tools/gfx-shots.mjs`.
"""

import argparse
import json
import os
import subprocess
import sys
import tempfile
import zlib

import bpy
import numpy as np
import OpenImageIO as oiio
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
TERRAIN = os.path.join(ROOT, "assets", "textures", "terrain")
GROUND = os.path.join(ROOT, "assets", "textures", "ground")
VIEWS = {  # kamera i cel w układzie gry, kąt widzenia w pionie
    "wyspa": ((-3600, 900, -4600), (0, 250, 0), 60),
    "wyspaslonce": ((3900, 700, 4300), (0, 300, 0), 60),
    "gorablisko": ((-1900, 900, -300), (0, 600, 100), 60),
    "goraslonce": ((1700, 900, 900), (0, 640, 60), 60),
    "dolina": ((-2400, 260, -1700), (-900, 260, -500), 60),
    "lawa": ((-1900, 700, 500), (-900, 380, 0), 60),
    "zbocze": ((1500, 300, 700), (900, 330, 300), 60),
    "zgory": ((0, 8000, 1), (0, 0, 0), 56),
}
ap = argparse.ArgumentParser()
ap.add_argument("--out", required=True)
ap.add_argument("--views", default=",".join(VIEWS))
ap.add_argument("--grid", type=int, default=12, choices=(12, 24, 48))
ap.add_argument("--size", default="1600x900")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :])
os.makedirs(args.out, exist_ok=True)
work = tempfile.mkdtemp(prefix="podglad-")
subprocess.run(["node", "--import", "tsx", os.path.join("tools", "export-island.ts"), work], cwd=ROOT, check=True)
with open(os.path.join(work, "island.json"), encoding="utf8") as f:
    meta = json.load(f)
half, spacing, sun = meta["halfM"], meta["spacingM"], meta["sunDir"]
nodes = np.fromfile(os.path.join(work, "heights.f32"), np.float32).reshape(meta["n"], meta["n"])

# --- siatka jak w grze: trójkąty 48 m plus różnica wysokości
first = round((meta["n"] - 1) / 2 - half / spacing)
crop = nodes[first : meta["n"] - first, first : meta["n"] - first]
n = 2 * half // args.grid + 1
pos = np.arange(n) * args.grid / spacing
cell = np.minimum(pos.astype(int), crop.shape[0] - 2)
frac = pos - cell
ix, iz = np.meshgrid(cell, cell)
fx, fz = np.meshgrid(frac, frac)
a, b, c, d = crop[iz, ix], crop[iz, ix + 1], crop[iz + 1, ix], crop[iz + 1, ix + 1]
drawn = np.where(fx + fz <= 1, a + fx * (b - a) + fz * (c - a), d + (1 - fx) * (c - d) + (1 - fz) * (b - d))
with open(os.path.join(TERRAIN, "island-height-v1.bin"), "rb") as f:
    offsets = np.frombuffer(zlib.decompress(f.read()), np.uint8).reshape(721, 721)
height = drawn + (offsets[:: args.grid // 12, :: args.grid // 12].astype(np.float32) - 64) / 32

bpy.ops.wm.read_homefile(use_empty=True)
sc = bpy.context.scene
axis = np.linspace(-half, half, n)
X, Z = np.meshgrid(axis, axis)
mesh = bpy.data.meshes.new("wyspa")
i = (np.arange(n - 1)[:, None] * n + np.arange(n - 1)[None]).ravel()
tris = np.concatenate([np.stack([i, i + n, i + 1], -1), np.stack([i + 1, i + n, i + n + 1], -1)])
mesh.from_pydata(np.stack([X, -Z, height], -1).reshape(-1, 3), [], tris[(height.ravel()[tris] > -1).any(1)])
mesh.shade_smooth()

# --- shader


def prepared(folder, name, alpha=False, tiled=False):
    """AVIF → TIFF z mipmapami; alfa osobno, bo OSL w Blenderze jej nie zwraca. `tiled` = kafel 1K powtórzony 2 × 2, z którego
    shader czyta środek: okresowe zawijanie w OSL daje czerń, a ręczne zostawiałoby szwy."""
    target = os.path.join(work, name + ("-alfa" if alpha else "") + ".tif")
    if not os.path.exists(target):
        px = oiio.ImageBuf(os.path.join(folder, name + ".avif")).get_pixels(oiio.UINT8)
        px = np.repeat(px[..., 3:4], 3, 2) if alpha else px[..., :3]
        if tiled:
            side = px.shape[0] // 1024
            px = np.tile(px.reshape(1024, side, 1024, side, 3).mean((1, 3)).astype(np.uint8), (2, 2, 1))
        buf = oiio.ImageBuf(np.ascontiguousarray(px))
        spec = oiio.ImageSpec()
        spec.attribute("compression", "none")
        if not oiio.ImageBufAlgo.make_texture(oiio.MakeTxTexture, buf, target, spec):
            raise SystemExit(oiio.geterror())
    return target.replace("\\", "/")


with open(os.path.join(GROUND, "ground.json"), encoding="utf8") as f:
    ground = json.load(f)
arrays = {
    "NORMAL": prepared(TERRAIN, "island-normal-8k-v2"),
    "MASKS": prepared(TERRAIN, "island-masks-v2"),
    "LIGHT": prepared(TERRAIN, "island-light-v3"),
    "NORMAL_A": prepared(TERRAIN, "island-normal-8k-v2", alpha=True),
    "MASKS_A": prepared(TERRAIN, "island-masks-v2", alpha=True),
    "LIGHT_A": prepared(TERRAIN, "island-light-v3", alpha=True),
    "SUN": ", ".join(str(v) for v in sun),
    "SIZE": str(float(2 * half)),
}
OSL = """
color toLinear(color c) { return color(pow(c[0], 2.2), pow(c[1], 2.2), pow(c[2], 2.2)); }

shader wyspa(output closure color Out = 0) {
  vector sun = vector(SUN);
  vector p = vector(P[0], P[2], -P[1]);  // układ gry
  float mu = 0.5 + p[0] / SIZE, mv = 0.5 + p[2] / SIZE;
  float nx = 2 * (float) texture("NORMAL", mu, mv, "interp", "cubic") - 1;
  float nz = 2 * (float) texture("NORMAL_A", mu, mv, "interp", "cubic") - 1;
  vector n = normalize(vector(nx, sqrt(max(0.02, 1 - nx * nx - nz * nz)), nz));
  color m = texture("MASKS", mu, mv);
  float wet = texture("MASKS_A", mu, mv), lit = texture("LIGHT", mu, mv), sky = texture("LIGHT_A", mu, mv);
  float rock = m[0], scree = m[1], volcanic = m[2];

  float bent = 26 * noise("perlin", p / 70) + 9 * noise("perlin", p / 17);
  float snow = smoothstep(730, 900, p[1] + 3 * bent) * smoothstep(0.5, 0.78, n[1]);
  float sand = 1 - smoothstep(8, 26, p[1] + 0.15 * bent);
  float shore = 1 - smoothstep(1.2, 3.5, p[1]);
  float w[8];
  w[4] = rock;
  w[3] = volcanic * (1 - rock);
  w[2] = scree * (1 - volcanic);
  float bare = max(max(w[4], w[3]), w[2]);
  w[1] = (1 - bare) * max(0.8 * (1 - smoothstep(0.55, 0.88, n[1] + 0.2 * (float) noise("perlin", p / 13))), 0.55 * smoothstep(0.1, 0.5, noise("perlin", p / 38)));
  w[1] = max(w[1], (1 - bare) * smoothstep(480, 640, p[1]));
  w[0] = max(0, 1 - bare - w[1]);
  w[7] = snow;
  w[6] = sand * (1 - shore);
  w[5] = sand * shore;
  for (int k = 0; k < 7; k++) w[k] *= (1 - snow) * (k < 5 ? 1 - sand : 1);

  vector side = max(vector(fabs(n[0]), fabs(n[1]), fabs(n[2])) - 0.25, 0);
  side /= side[0] + side[1] + side[2];
  color col[8];
  vector dents[8];
  float h[8], top = 0;
MATERIALS_HERE  color albedo = 0;
  vector push = 0;
  float total = 0;
  for (int k = 0; k < 8; k++) {
    float g = max(0, h[k] - top + 0.4);
    if (h[k] <= 0) continue;
    albedo += col[k] * g;
    push += dents[k] * g;
    total += g;
  }
  albedo /= total;
  n = normalize(n + 0.9 * push / total);
  albedo *= mix(color(1), color(0.4, 0.35, 0.34), rock * volcanic);           // świeższa lawa jest prawie czarna
  albedo *= mix(color(1), color(0.52, 0.62, 0.5), wet * (1 - snow));
  albedo *= 1 + 0.16 * (float) noise("perlin", p / 240) + 0.1 * (float) noise("perlin", p / 75);
  float direct = lit * max(0, dot(n, sun));
  color light = color(1.62, 1.44, 1.2) * direct + color(0.44, 0.44, 0.46) * sky * (1 + 0.35 * (1 - lit));
  color seen = albedo * light;
  float far = distance(camera_position(), P);
  float x3 = pow(far / 16000, 3);  // mgła jak w sky-shader.ts
  color haze = color(exp(-0.8 * x3), exp(-x3), exp(-1.5 * x3));
  seen = seen * haze + color(0.62, 0.74, 0.9) * (1 - haze);
  Out = emission() * seen;
}
""".replace("camera_position()", 'transform("camera", "world", point(0))')
for key, value in arrays.items():
    OSL = OSL.replace(f'"{key}"', f'"{value}"')
OSL = OSL.replace("vector(SUN)", f"vector({arrays['SUN']})").replace("/ SIZE", "/ " + arrays["SIZE"])


# jeden odczyt na materiał, każdy z nazwą pliku wpisaną wprost: OSL nie czyta tekstur o nazwach z tablicy
SAMPLE = """
  h[K] = 0;
  if (w[K] >= 0.01) {
    color sum = 0;
    vector push = 0;
    float high = 0;
    for (int q = 0; q < 3; q++) {
      if (side[q] <= 0) continue;
      float s = (q == 0 ? p[2] : p[0]) / TILE, t = (q == 1 ? p[2] : -p[1]) / TILE;
      s = 0.25 + 0.5 * (s - floor(s));
      t = 0.25 + 0.5 * (t - floor(t));
      sum += side[q] * toLinear(texture("COLOR", s, t));
      color e = texture("DETAIL", s, t);
      float ex = 2 * e[0] - 1, ey = 2 * e[1] - 1;
      push += side[q] * (q == 0 ? vector(0, ey, ex) : (q == 1 ? vector(ex, 0, -ey) : vector(ex, ey, 0)));
      high += side[q] * (float) texture("HEIGHT", s, t);
    }
    col[K] = sum;
    dents[K] = push;
    h[K] = w[K] + 0.55 * high * min(1, 4 * w[K]);
    top = max(top, h[K]);
  }
"""
samples = ""
for k, m in enumerate(["grass", "earth", "scree", "cinder", "basalt", "wetsand", "sand", "snow"]):
    files = {part: prepared(GROUND, f"{m}-{part.lower()}-2k-v1", tiled=True) for part in ("COLOR", "DETAIL")}
    samples += SAMPLE.replace("[K]", f"[{k}]").replace("TILE", str(float(ground[m]["tileM"]))).replace("COLOR", files["COLOR"]).replace("DETAIL", files["DETAIL"]).replace("HEIGHT", prepared(GROUND, f"{m}-detail-2k-v1", alpha=True, tiled=True))
OSL = OSL.replace("MATERIALS_HERE", samples)


def emission_material(name, build):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.node_tree.nodes.clear()
    build(m.node_tree, m.node_tree.nodes.new("ShaderNodeOutputMaterial"))
    return m


def island_nodes(tree, out):
    text = bpy.data.texts.new("wyspa.osl")
    text.write(OSL)
    script = tree.nodes.new("ShaderNodeScript")
    script.script = text
    tree.links.new(script.outputs[0], out.inputs["Surface"])


def flat_nodes(color):
    def build(tree, out):
        e = tree.nodes.new("ShaderNodeEmission")
        e.inputs[0].default_value = (*color, 1)
        tree.links.new(e.outputs[0], out.inputs["Surface"])

    return build


sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"  # tekstury z plików w OSL działają tylko na procesorze
sc.cycles.shading_system = True  # OSL
mesh.materials.append(emission_material("wyspa", island_nodes))
sc.collection.objects.link(bpy.data.objects.new("wyspa", mesh))
bpy.ops.mesh.primitive_circle_add(vertices=64, radius=60_000, fill_type="NGON")
bpy.context.object.data.materials.append(emission_material("morze", flat_nodes((0.03, 0.12, 0.22))))
sc.world = bpy.data.worlds.new("niebo")
sc.world.use_nodes = True
sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.5, 0.66, 0.9, 1)
sc.view_settings.view_transform = "Standard"
sc.cycles.samples = 12
sc.cycles.use_denoising = False
sc.cycles.max_bounces = 0
sc.render.use_persistent_data = True
sc.render.resolution_x, sc.render.resolution_y = (int(v) for v in args.size.split("x"))
sc.render.image_settings.file_format = "JPEG"
sc.render.image_settings.quality = 92
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
cam.data.clip_start, cam.data.clip_end = 1, 100_000
cam.data.sensor_fit = "VERTICAL"
sc.collection.objects.link(cam)
sc.camera = cam
for name in args.views.split(","):
    eye, target, fov = VIEWS[name]
    under = height[np.abs(axis - eye[2]).argmin(), np.abs(axis - eye[0]).argmin()] if max(abs(eye[0]), abs(eye[2])) < half else 0
    eye = (eye[0], max(eye[1], float(under) + 60), eye[2])
    eye, target = (Vector((v[0], -v[2], v[1])) for v in (eye, target))
    cam.location = eye
    cam.rotation_euler = (target - eye).to_track_quat("-Z", "Y").to_euler()
    cam.data.angle = np.radians(fov)
    sc.render.filepath = os.path.join(os.path.abspath(args.out), name + ".jpg")
    bpy.ops.render.render(write_still=True)
    print("INFO", sc.render.filepath)
