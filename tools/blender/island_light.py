"""Światło wyspy (etap G4): słońce z cieniem góry i odsłonięcie nieba, 2048 × 2048 px na kwadrat ±4 320 m.

    blender --background --python-exit-code 1 --python tools/blender/island_light.py [-- --preview katalog]

Heightmapę i kierunek słońca bierze wprost z kodu gry (`tools/export-island.ts`), a obok tekstury zapisuje ich skrót,
którego pilnuje `scripts/island-light.test.ts`. Barwa (szarość) = nasłonecznienie z cieniem, alfa = odsłonięcie nieba.
Siatka gry ma oczka 48 m, więc do wypieku dochodzi drobna rzeźba: żłobienia spływające ze zboczy. Zmienia tylko światło,
kształt wyspy zostaje.
"""

import argparse
import json
import os
import subprocess
import sys
import tempfile

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from planekit import smoothstep

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
OUT = os.path.join(ROOT, "assets", "textures", "terrain")
ap = argparse.ArgumentParser()
ap.add_argument("--preview", help="katalog na podgląd PNG")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])

PX = 2048
STEP_M = 4  # oczko siatki wypieku
SUN_ANGLE = np.radians(1.5)  # miękki brzeg cienia

work = tempfile.mkdtemp(prefix="wyspa-")
subprocess.run(["node", "--import", "tsx", os.path.join("tools", "export-island.ts"), work], cwd=ROOT, check=True)
with open(os.path.join(work, "island.json"), encoding="utf8") as f:
    meta = json.load(f)
n, spacing, half = meta["n"], meta["spacingM"], meta["halfM"]
sun = np.array(meta["sunDir"])
nodes = np.fromfile(os.path.join(work, "heights.f32"), np.float32).reshape(n, n).astype(np.float64)  # [z, x]


def upsample(h, k):
    """Gładka powierzchnia (Catmull-Rom) przez węzły gry: światło bez załamań na trójkątach."""
    t = np.arange(k) / k
    w = 0.5 * np.stack([-t + 2 * t**2 - t**3, 2 - 5 * t**2 + 3 * t**3, t + 4 * t**2 - 3 * t**3, -(t**2) + t**3])
    for _ in range(2):  # raz wzdłuż każdej osi
        p = np.pad(h, ((1, 2), (0, 0)), "edge")
        m = h.shape[0]
        rows = sum(w[i][None, :, None] * p[i : i + m][:, None, :] for i in range(4))
        h = rows.reshape(m * k, -1)[: (m - 1) * k + 1].T
    return h


first = round((n - 1) / 2 - half / spacing)
crop = nodes[first : n - first, first : n - first]
base = upsample(crop, round(spacing / STEP_M))
size = base.shape[0]
axis = np.linspace(-half, half, size)
X, Z = np.meshgrid(axis, axis)


def gullies(h):
    """Żłobienia wzdłuż spadku: w każdej oktawie paski ułożone po stoku, a następna oktawa skręca za poprzednią."""
    gz, gx = np.gradient(h, STEP_M)
    slope = np.hypot(gx, gz)
    strength = smoothstep(0.10, 0.75, slope) * smoothstep(22, 120, h) * (0.55 + 0.45 * smoothstep(250, 600, h))
    total = np.zeros_like(h)
    rng = np.random.default_rng(11)
    for wave, amp in ((330, 15.0), (165, 8.5), (82, 4.0), (41, 1.8), (22, 0.8)):
        length = np.hypot(gx, gz) + 1e-3
        side_x, side_z = -gz / length, gx / length  # w poprzek stoku
        cell = wave * 1.0
        u, v = (X + half) / cell, (Z + half) / cell
        iu, iv = np.floor(u).astype(np.int32), np.floor(v).astype(np.int32)
        cells = int(2 * half / cell) + 4
        jitter = rng.random((cells, cells, 2))
        wave_sum, slope_sum, weights = 0.0, 0.0, 1e-6
        for dv in (-1, 0, 1):
            for du in (-1, 0, 1):
                j = jitter[iv + dv + 1, iu + du + 1]
                px, pz = (u - (iu + du + j[..., 0])) * cell, (v - (iv + dv + j[..., 1])) * cell
                w = np.exp(-2.2 * (px * px + pz * pz) / (cell * cell))
                phase = (px * side_x + pz * side_z) * (2 * np.pi / wave)
                wave_sum = wave_sum + w * np.cos(phase)
                slope_sum = slope_sum - w * np.sin(phase)
                weights = weights + w
        total += amp * strength * wave_sum / weights
        k = amp * strength * slope_sum / weights * (2 * np.pi / wave)
        gx, gz = gx + k * side_x, gz + k * side_z
    return h + total


height = gullies(base)

# --- scena: x gry → x, z gry → −y, wysokość → z
bpy.ops.wm.read_homefile(use_empty=True)
sc = bpy.context.scene
mesh = bpy.data.meshes.new("wyspa")
mesh.vertices.add(size * size)
mesh.vertices.foreach_set("co", np.stack([X, -Z, height], -1).astype(np.float32).ravel())
i = (np.arange(size - 1)[:, None] * size + np.arange(size - 1)[None]).ravel()
quads = np.stack([i, i + size, i + size + 1, i + 1], -1).astype(np.int32)
mesh.loops.add(quads.size)
mesh.loops.foreach_set("vertex_index", quads.ravel())
mesh.polygons.add(len(quads))
mesh.polygons.foreach_set("loop_start", np.arange(0, quads.size, 4, dtype=np.int32))
mesh.update(calc_edges=True)
mesh.polygons.foreach_set("use_smooth", np.ones(len(quads), bool))
white = bpy.data.materials.new("biel")
white.use_nodes = True
white.node_tree.nodes.clear()
diffuse, surface = white.node_tree.nodes.new("ShaderNodeBsdfDiffuse"), white.node_tree.nodes.new("ShaderNodeOutputMaterial")
diffuse.inputs["Color"].default_value = (1, 1, 1, 1)
white.node_tree.links.new(diffuse.outputs[0], surface.inputs["Surface"])
mesh.materials.append(white)
sc.collection.objects.link(bpy.data.objects.new("wyspa", mesh))

from mathutils import Vector  # noqa: E402

lamp = bpy.data.objects.new("slonce", bpy.data.lights.new("slonce", "SUN"))
lamp.data.angle = SUN_ANGLE
lamp.rotation_euler = Vector((sun[0], -sun[2], sun[1])).to_track_quat("Z", "Y").to_euler()
sc.collection.objects.link(lamp)
sc.world = bpy.data.worlds.new("niebo")
sc.world.use_nodes = True
sky = sc.world.node_tree.nodes["Background"]
sky.inputs[0].default_value = (1, 1, 1, 1)

cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
cam.data.type, cam.data.ortho_scale = "ORTHO", 2 * half
cam.data.clip_end = 10_000
cam.location = (0, 0, 5000)
sc.collection.objects.link(cam)
sc.camera = cam

prefs = bpy.context.preferences.addons["cycles"].preferences
for kind in ("OPTIX", "CUDA", "HIP", "ONEAPI", "METAL"):
    try:
        prefs.compute_device_type = kind
    except TypeError:
        continue
    prefs.get_devices()
    if any(d.type == kind for d in prefs.devices):
        for d in prefs.devices:
            d.use = d.type == kind
        break
sc.render.engine = "CYCLES"
sc.cycles.device = "GPU"
sc.cycles.use_denoising = True
sc.cycles.max_bounces = 0  # samo światło bezpośrednie
sc.render.resolution_x = sc.render.resolution_y = PX
sc.render.image_settings.file_format = "OPEN_EXR"


def render(name, sun_w, sky_w, samples):
    lamp.data.energy = sun_w
    sky.inputs[1].default_value = sky_w
    sc.cycles.samples = samples
    sc.render.filepath = os.path.join(work, name + ".exr")
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(sc.render.filepath)
    px = np.empty(PX * PX * 4, np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(PX, PX, 4)[..., 0]  # wiersz 0 = dół obrazu = największe z


direct = render("slonce", np.pi, 0.0, 64)
open_sky = render("niebo", 0.0, 1.0, 128)

# --- kontrola: cień policzony niezależnie, marszem po heightmapie w stronę słońca
grid = height[::-1]  # wiersz 0 = największe z, jak w obrazie
land = grid > 1.0
step = np.arange(1, 400)
flat = sun[[0, 2]] / np.hypot(sun[0], sun[2])
rise = sun[1] / np.hypot(sun[0], sun[2])
rows, cols = np.nonzero(land)
pick = np.random.default_rng(3).choice(len(rows), 20_000, replace=False)
rows, cols = rows[pick], cols[pick]
x0, z0, y0 = axis[cols], -axis[rows], grid[rows, cols]
lit = np.ones(len(rows), bool)
for s in step * 8.0:
    c = np.clip(np.rint((x0 + flat[0] * s + half) / STEP_M).astype(int), 0, size - 1)
    r = np.clip(np.rint((z0 + flat[1] * s + half) / STEP_M).astype(int), 0, size - 1)
    lit &= height[r, c] <= y0 + rise * s + 1.0
gz, gx = np.gradient(height, STEP_M)
normal = np.stack([-gx, np.ones_like(gx), -gz], -1)
normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
lambert = np.maximum(normal @ sun, 0)[::-1][rows, cols]
expected = lambert * lit
baked = direct[np.clip((rows * PX) // size, 0, PX - 1), np.clip((cols * PX) // size, 0, PX - 1)]
shadow = float(((lambert > 0.05) & (baked < 0.3 * lambert)).mean())
agree = float((np.abs(baked - expected) < 0.12).mean())
print(f"INFO cień rzucany {shadow:.1%} lądu, zgodność z niezależnym rachunkiem {agree:.1%}")
if agree < 0.9:
    raise SystemExit("wypiek nie zgadza się z rachunkiem — sprawdź osie i siłę słońca")

pixels = np.empty((PX, PX, 4), np.float32)
pixels[..., :3] = np.clip(direct, 0, 1)[..., None]
sky_on_ground = np.clip(open_sky, 0.1, 1)  # nigdy 0: WebP podmienia barwę pod zerową alfą
pixels[..., 3] = np.rint(sky_on_ground * 63) / 63  # 6 bitów, bo alfa jest bezstratna
sea = grid[(np.arange(PX) * size) // PX][:, (np.arange(PX) * size) // PX] < -20
pixels[sea] = (0.4, 0.4, 0.4, 1)  # dna nie widać; jednolite pole mniej waży


def save(path, data, fmt, quality=90):
    img = bpy.data.images.new("out", PX, PX, alpha=True)
    img.colorspace_settings.name = "Non-Color"
    img.alpha_mode = "CHANNEL_PACKED"
    img.pixels.foreach_set(data.astype(np.float32).ravel())
    img.file_format = fmt
    img.save(filepath=path, quality=quality)
    print("INFO", path, os.path.getsize(path) // 1024, "KB")


save(os.path.join(OUT, "island-light-v1.webp"), pixels, "WEBP", 84)
with open(os.path.join(OUT, "island-light.json"), "w", encoding="utf8", newline="\n") as f:
    f.write(json.dumps({"key": meta["key"]}) + "\n")
if args.preview:
    for name, layer in (("slonce", pixels[..., 0]), ("niebo", pixels[..., 3])):
        save(os.path.join(args.preview, name + ".png"), np.dstack([layer] * 3 + [np.ones_like(layer)]), "PNG")
