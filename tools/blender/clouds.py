"""Atlas chmur (etap G4): 8 kłębów z objętości, każdy oświetlony osobno z 6 stron.

    blender --background --python-exit-code 1 --python tools/blender/clouds.py -- render --part 0/2 --work katalog
    blender --background --python-exit-code 1 --python tools/blender/clouds.py -- pack --work katalog [--preview plik.png]

Części renderu są niezależne; `pack` składa `assets/textures/fx/clouds-v1.webp` (2048 × 1280, pola 512 × 320, 4 × 2).
Górna połowa: R/G/B = światło z prawej, od kamery, z góry; dolna: z lewej, zza chmury, z dołu. Alfa = krycie.
Światło jest zapisane jako pierwiastek (dokładniejsze cienie), a najważniejszy kierunek w G, bo WebP najmniej je psuje.
Gra miesza sześć obrazów wg kierunku słońca (`clouds.ts`), więc chmura jest dobrze oświetlona z każdej strony.
"""

import argparse
import os
import sys

import bpy
import numpy as np
import openvdb

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from planekit import smoothstep

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
ap = argparse.ArgumentParser()
ap.add_argument("mode", choices=["render", "pack"])
ap.add_argument("--work", required=True)
ap.add_argument("--part", default="0/1")
ap.add_argument("--samples", type=int, default=64)
ap.add_argument("--preview")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :])
WORK = os.path.abspath(args.work)
os.makedirs(WORK, exist_ok=True)

VARIANTS, COLS, W, H = 8, 4, 512, 320
VOXEL = 1 / 128
BOX = np.array([2.0, 1.6, 1.25])  # szerokość, głębokość, wysokość pola (w Blenderze x, y, z)
# skąd świeci słońce, w układzie kamery patrzącej wzdłuż +y
LIGHTS = {"prawa": (1, 0, 0), "kamera": (0, -1, 0), "gora": (0, 0, 1), "lewa": (-1, 0, 0), "tyl": (0, 1, 0), "dol": (0, 0, -1)}
# najjaśniejsza wartość zapisana jako 255; ta sama liczba w `clouds.ts`
LIGHT_MAX = 0.7


def noise(shape, cell, rng):
    """Szum wartości: losowa kratka powiększona gładko do siatki."""
    grid = rng.standard_normal([int(np.ceil(s / cell)) + 3 for s in shape]).astype(np.float32)
    for axis, s in enumerate(shape):
        u = np.arange(s) / cell
        i = u.astype(int)
        t = (u - i).astype(np.float32)
        t = t * t * (3 - 2 * t)
        t = t.reshape([-1 if a == axis else 1 for a in range(3)])
        grid = np.take(grid, i, axis) * (1 - t) + np.take(grid, i + 1, axis) * t
    return grid


def density(variant):
    """Kalafior z kul w trzech skalach, brzeg poszarpany szumem, spód lekko spłaszczony."""
    rng = np.random.default_rng(100 + variant)
    shape = tuple(np.rint(BOX / VOXEL).astype(int))
    axes = [((np.arange(s) + 0.5) / s - 0.5) * b for s, b in zip(shape, BOX)]
    inside = np.full(shape, -1.0, np.float32)  # odległość w głąb najbliższej kuli

    def ball(c, r):
        span = [slice(*np.clip(np.searchsorted(a, (v - r - 0.12, v + r + 0.12)), 0, len(a))) for a, v in zip(axes, c)]
        dx, dy, dz = (a[s] - v for a, s, v in zip(axes, span, c))
        d = r - np.sqrt(dx[:, None, None] ** 2 + dy[None, :, None] ** 2 + dz[None, None, :] ** 2)
        np.maximum(inside[tuple(span)], d, out=inside[tuple(span)])

    def around(c, r, count, scale):
        for _ in range(count):
            v = rng.normal(0, 1, 3)
            v /= np.linalg.norm(v)
            v[2] = abs(v[2]) if rng.random() < 0.8 else v[2]  # nowe kłęby rosną głównie w górę
            yield c + v * r * rng.uniform(0.75, 1.0), r * rng.uniform(*scale)

    heaps = rng.integers(4, 7)
    for k in range(heaps):
        x = (k + 0.5) / heaps * 2 - 1 + rng.uniform(-0.12, 0.12)
        r = 0.31 * (1 - 0.45 * x * x) * rng.uniform(0.8, 1.12)
        c = np.array([x * 0.58, rng.uniform(-0.18, 0.18), -0.2 + r * 0.55 + rng.uniform(-0.04, 0.12)])
        ball(c, r)
        for c1, r1 in around(c, r, 11, (0.3, 0.52)):
            ball(c1, r1)
            for c2, r2 in around(c1, r1, 7, (0.28, 0.5)):
                ball(c2, r2)
    for cell, amp in ((36, 0.028), (18, 0.022), (9, 0.016), (4.5, 0.010)):
        inside += amp * noise(shape, cell, rng)
    x, y, z = np.meshgrid(*axes, indexing="ij", sparse=True)
    bottom = -0.36 + 0.03 * noise((shape[0], shape[1], 1), 30, rng)
    out = smoothstep(-0.015, 0.06, inside) * smoothstep(0, 0.16, z - bottom)
    # nic nie dotyka krawędzi pola
    for a, half in ((x, BOX[0] / 2), (y, BOX[1] / 2), (z, BOX[2] / 2)):
        out = out * smoothstep(0.99, 0.86, np.abs(a) / half)
    return out.astype(np.float32)


def render():
    part, parts = map(int, args.part.split("/"))
    bpy.ops.wm.read_homefile(use_empty=True)
    sc = bpy.context.scene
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
    sc.cycles.samples = args.samples
    sc.cycles.use_denoising = True
    sc.cycles.volume_bounces = 12
    sc.cycles.max_bounces = 12
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y = W, H
    sc.render.image_settings.file_format = "OPEN_EXR"
    sc.render.image_settings.color_mode = "RGBA"
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.angle = np.pi, 0.35
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type, cam.data.ortho_scale = "ORTHO", BOX[0]
    cam.location, cam.rotation_euler = (0, -6, 0), (np.pi / 2, 0, 0)
    sc.collection.objects.link(cam)
    sc.camera = cam
    mat = bpy.data.materials.new("chmura")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out, vol = nt.nodes.new("ShaderNodeOutputMaterial"), nt.nodes.new("ShaderNodeVolumePrincipled")
    vol.inputs["Color"].default_value = (0.985, 0.985, 0.985, 1)
    vol.inputs["Density"].default_value = 26
    vol.inputs["Anisotropy"].default_value = 0.35
    vol.inputs["Density Attribute"].default_value = "density"
    nt.links.new(vol.outputs[0], out.inputs["Volume"])

    from mathutils import Vector

    for v in range(VARIANTS)[part::parts]:
        grid = openvdb.FloatGrid()
        grid.copyFromArray(density(v))
        grid.transform = openvdb.createLinearTransform([[VOXEL, 0, 0, 0], [0, VOXEL, 0, 0], [0, 0, VOXEL, 0], [*(-BOX / 2), 1]])
        grid.name = "density"
        grid.gridClass = openvdb.GridClass.FOG_VOLUME
        path = os.path.join(WORK, f"{v}.vdb")
        openvdb.write(path, grids=[grid])
        data = bpy.data.volumes.new(f"v{v}")
        data.filepath = path
        data.materials.append(mat)
        o = bpy.data.objects.new(f"v{v}", data)
        sc.collection.objects.link(o)
        for seed, (name, d) in enumerate(LIGHTS.items()):
            sc.cycles.seed = seed
            sun.rotation_euler = Vector(d).to_track_quat("Z", "Y").to_euler()
            sc.render.filepath = os.path.join(WORK, f"{v}-{name}.exr")
            bpy.ops.render.render(write_still=True)
        bpy.data.objects.remove(o)
        print("INFO chmura", v, flush=True)


def load(name):
    img = bpy.data.images.load(os.path.join(WORK, name + ".exr"))
    px = np.empty(W * H * 4, np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return px.reshape(H, W, 4)


def spread(rgb, a):
    """Barwa bez krycia, a poza chmurą barwa najbliższego brzegu (filtrowanie nie wciąga tam czerni)."""
    color, weight = rgb * a[..., None], a.copy()
    levels = [(color, weight)]
    while min(levels[-1][1].shape) > 5:
        c, w = levels[-1]
        c, w = np.pad(c, ((0, c.shape[0] % 2), (0, c.shape[1] % 2), (0, 0))), np.pad(w, ((0, w.shape[0] % 2), (0, w.shape[1] % 2)))
        levels.append((sum(c[i::2, j::2] for i in (0, 1) for j in (0, 1)), sum(w[i::2, j::2] for i in (0, 1) for j in (0, 1))))
    c, w = levels.pop()
    fill = c / np.maximum(w, 1e-6)[..., None]
    for c, w in reversed(levels):
        up = np.repeat(np.repeat(fill, 2, 0), 2, 1)[: w.shape[0], : w.shape[1]]
        k = np.clip(w * 4, 0, 1)[..., None]
        fill = up * (1 - k) + c / np.maximum(w, 1e-6)[..., None] * k
    return fill


def pack():
    rows = VARIANTS // COLS
    atlas = np.zeros((H * rows * 2, W * COLS, 4), np.float32)
    names = list(LIGHTS)
    peak = []
    for v in range(VARIANTS):
        maps = [load(f"{v}-{name}") for name in names]
        # odszumianie nie rusza krycia, więc uśredniamy je z sześciu renderów
        a = np.clip(np.mean([m[..., 3] for m in maps], 0), 0, 1)
        for part in (0, 1):
            straight = np.stack([m[..., :3].mean(-1) / np.maximum(m[..., 3], 0.02) for m in maps[part * 3 : part * 3 + 3]], -1)
            if part == 1:  # pod słońce: jaśniejszy środek i słabsza obwódka, bo nakładające się kłęby dawały kontury
                straight[..., 1] = 0.10 + 0.55 * straight[..., 1]
            peak.append(np.percentile(straight[a > 0.5], 99.5))
            row = part * rows + v // COLS
            y = atlas.shape[0] - (row + 1) * H  # pole 0 w lewym górnym rogu
            x = (v % COLS) * W
            cell = atlas[y : y + H, x : x + W]
            cell[..., :3] = np.sqrt(np.clip(spread(straight, a) / LIGHT_MAX, 0, 1))
            cell[..., 3] = 2 / 255 + a * 253 / 255  # WebP gubi barwę pod zerową alfą
        print(f"INFO {v}: krycie {float((a > 0.5).mean()):.0%} pola, najjaśniej {max(peak[-2:]):.2f}")
    path = os.path.join(ROOT, "assets", "textures", "fx", "clouds-v1.webp")
    img = bpy.data.images.new("chmury", atlas.shape[1], atlas.shape[0], alpha=True)
    img.colorspace_settings.name = "Non-Color"
    img.alpha_mode = "CHANNEL_PACKED"
    img.pixels.foreach_set(atlas.ravel())
    img.file_format = "WEBP"
    img.save(filepath=path, quality=90)
    print("INFO", path, os.path.getsize(path) // 1024, "KB")
    if args.preview:  # słońce z prawej u góry, na tle nieba
        top, a = atlas[H * rows :], (atlas[H * rows :, :, 3:] - 2 / 255) * 255 / 253
        lit = top[..., 0:1] ** 2 * 0.45 + top[..., 1:2] ** 2 * 0.3 + top[..., 2:3] ** 2 * 0.25
        rgb = np.sqrt(np.clip(lit * 1.1 * a + np.array([0.25, 0.38, 0.55]) * (1 - a), 0, 1))
        view = bpy.data.images.new("p", rgb.shape[1], rgb.shape[0])
        view.colorspace_settings.name = "Non-Color"
        view.pixels.foreach_set(np.dstack([rgb, np.ones_like(a)]).astype(np.float32).ravel())
        view.file_format = "PNG"
        view.save(filepath=args.preview)


if args.mode == "render":
    render()
else:
    pack()
