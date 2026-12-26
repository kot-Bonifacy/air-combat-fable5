"""Fale morza: modyfikator Ocean → zapętlona animacja nachyleń tafli i piany na grzbietach, kafel bez szwów.

    blender --background --python-exit-code 1 --python tools/blender/waves.py -- render --work <katalog> [--part 0/2]
    blender --background --python-exit-code 1 --python tools/blender/waves.py -- pack --work <katalog> [--preview <katalog>]

`render` można puścić w kilku częściach naraz (każda liczy co n-tą klatkę), `pack` składa je w dwa pliki:

- `waves-v1.webp`: szary atlas klatek, trzy pasma jedno pod drugim: nachylenie wzdłuż x gry, wzdłuż z gry, piana.
  Trzy pasma zamiast RGB, bo WebP zapisuje barwę w połowie rozdzielczości. Nachylenia są w odchyleniach
  standardowych (±WAVE_RANGE), siłę fal ustala shader.
- `foam-v1.webp`: r = koronka piany, g = podmuchy wiatru (duże łagodne plamy).

Wymiary atlasu powtarza `packages/client/src/water-waves.ts`; pilnuje ich `scripts/waves-atlas.test.ts`.
"""

import argparse
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
OUT = os.path.join(ROOT, "assets", "textures", "water")

WAVE_TILE_PX = 256
WAVE_FRAMES = 32
WAVE_COLS = 8
WAVE_RANGE = 4.0

SIM_M = 100  # bok kafla w symulacji
LOOP_S = 6.4  # długość pętli dla kafla tej wielkości
SUPER = 2  # nadpróbkowanie renderu
SLOPE_SCALE, OFFSET = 1.0, 8.0  # emisja nie może być ujemna

ap = argparse.ArgumentParser()
ap.add_argument("mode", choices=("render", "pack"))
ap.add_argument("--work", required=True)
ap.add_argument("--part", default="0/1")
ap.add_argument("--preview")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :])
os.makedirs(args.work, exist_ok=True)


def exr_path(step):
    return os.path.join(args.work, f"fale-{step:03d}.exr")


def render():
    part, parts = map(int, args.part.split("/"))
    bpy.ops.wm.read_homefile(use_empty=True)
    sc = bpy.context.scene
    bpy.ops.mesh.primitive_plane_add()
    sea = bpy.context.object
    ocean = sea.modifiers.new("fale", "OCEAN")
    ocean.geometry_mode = "GENERATE"
    ocean.spatial_size = SIM_M
    ocean.resolution = ocean.viewport_resolution = 16  # 256 oczek na kafel
    ocean.repeat_x = ocean.repeat_y = 2
    ocean.spectrum = "PHILLIPS"
    ocean.wind_velocity = 5.2  # najdłuższe fale ok. 1/5 kafla
    ocean.wave_scale_min = 1.6  # krótsze nie mieszczą się ani w pikselach, ani w odstępie klatek
    ocean.wave_alignment = 0.05
    ocean.wave_direction = 0.0
    ocean.damping = 0.6
    ocean.depth = 200
    ocean.wave_scale = 0.45
    ocean.choppiness = 1.3
    ocean.random_seed = 7
    ocean.use_foam = True
    ocean.foam_layer_name = "piana"
    ocean.foam_coverage = 0.4

    mat = bpy.data.materials.new("dane")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    new, link = nt.nodes.new, nt.links.new
    geo, normal = new("ShaderNodeNewGeometry"), new("ShaderNodeSeparateXYZ")
    link(geo.outputs["Normal"], normal.inputs[0])
    foam, foam_xyz = new("ShaderNodeAttribute"), new("ShaderNodeSeparateColor")
    foam.attribute_name = "piana"
    link(foam.outputs["Color"], foam_xyz.inputs[0])
    joined = new("ShaderNodeCombineColor")
    for axis, sign in (("X", -1.0), ("Y", -1.0)):
        div, shift = new("ShaderNodeMath"), new("ShaderNodeMath")
        div.operation = "DIVIDE"
        link(normal.outputs[axis], div.inputs[0])
        link(normal.outputs["Z"], div.inputs[1])
        shift.operation = "MULTIPLY_ADD"
        link(div.outputs[0], shift.inputs[0])
        shift.inputs[1].default_value, shift.inputs[2].default_value = sign * SLOPE_SCALE, OFFSET
        link(shift.outputs[0], joined.inputs["Red" if axis == "X" else "Green"])
    link(foam_xyz.outputs["Red"], joined.inputs["Blue"])
    emit, surface = new("ShaderNodeEmission"), new("ShaderNodeOutputMaterial")
    link(joined.outputs[0], emit.inputs["Color"])
    link(emit.outputs[0], surface.inputs["Surface"])
    sea.data.materials.append(mat)

    bpy.context.view_layer.update()
    ev = sea.evaluated_get(bpy.context.evaluated_depsgraph_get())
    co = np.empty(len(ev.data.vertices) * 3, np.float32)
    ev.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    print("INFO siatka", len(co), co.min(0), co.max(0), [a.name for a in ev.data.attributes])
    center = np.round((co.min(0) + co.max(0)) / 2)
    ev.data.polygons[0].use_smooth or print("INFO siatka bez wygładzania")

    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type, cam.data.ortho_scale = "ORTHO", SIM_M
    cam.location = (center[0], center[1], 50)
    sc.collection.objects.link(cam)
    sc.camera = cam
    sc.render.engine = "CYCLES"
    sc.cycles.device = "GPU"
    sc.cycles.samples = 4
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 0
    sc.cycles.pixel_filter_type = "BOX"
    sc.view_settings.view_transform = "Raw"
    sc.render.resolution_x = sc.render.resolution_y = WAVE_TILE_PX * SUPER
    sc.render.image_settings.file_format = "OPEN_EXR"
    sc.render.image_settings.color_depth = "32"
    for step in range(part, 2 * WAVE_FRAMES, parts):  # dwie pętle: druga przechodzi płynnie w pierwszą
        ocean.time = 20 + step * LOOP_S / WAVE_FRAMES
        sc.render.filepath = exr_path(step)
        bpy.ops.render.render(write_still=True)


def load(step):
    img = bpy.data.images.load(exr_path(step))
    n = WAVE_TILE_PX * SUPER
    px = np.empty(n * n * 4, np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    # wiersz 0 obrazu = dół = najmniejsze y Blendera = największe z gry; po odwróceniu wiersz rośnie z z gry
    px = px.reshape(n, n, 4)[::-1, :, :3]
    px = px.reshape(WAVE_TILE_PX, SUPER, WAVE_TILE_PX, SUPER, 3).mean((1, 3))
    return np.stack([px[..., 0] - OFFSET, -(px[..., 1] - OFFSET), px[..., 2]], -1)  # z gry = −y Blendera


def save(path, data, quality):
    """`data` [wiersz od góry, kolumna, kanał 0..1]."""
    h, w, channels = data.shape
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = data if channels == 3 else data[..., :1]
    img = bpy.data.images.new("out", w, h, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(rgba[::-1].ravel())
    img.file_format = "PNG" if path.endswith(".png") else "WEBP"
    img.save(filepath=path, quality=quality)
    print("INFO", path, os.path.getsize(path) // 1024, "KB")


def smooth_noise(n, sigma, rng, stretch=1.0):
    """Szum bez szwów o gładkości `sigma` pikseli (`stretch` = wydłużenie wzdłuż x), odchylenie 1."""
    fy, fx = np.meshgrid(np.fft.fftfreq(n), np.fft.fftfreq(n), indexing="ij")
    keep = np.exp(-2 * (np.pi * sigma) ** 2 * ((fx * stretch) ** 2 + fy**2))
    out = np.fft.ifft2(np.fft.fft2(rng.standard_normal((n, n))) * keep).real
    return (out - out.mean()) / out.std()


def cells(n, count, rng, warp):
    """Koronka: cienkie ścianki między komórkami Voronoi (różnica odległości do dwóch najbliższych punktów)."""
    points = rng.random((count, 2)) * n
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    x, y = x + warp[0], y + warp[1]
    best = np.full((2, n, n), 1e9, np.float32)
    for px, py in points:
        dx = np.abs(x - px) % n
        dy = np.abs(y - py) % n
        d = np.hypot(np.minimum(dx, n - dx), np.minimum(dy, n - dy))
        best[1] = np.minimum(best[1], np.maximum(best[0], d))
        best[0] = np.minimum(best[0], d)
    return (best[1] - best[0]) / (n / np.sqrt(count))


def foam_texture(n=512):
    rng = np.random.default_rng(5)
    warp = [smooth_noise(n, 9, rng) * 7 for _ in range(2)]
    fine = [w * 0.6 + smooth_noise(n, 4, rng) * 2.5 for w in warp]
    big = np.clip(1 - cells(n, 110, rng, warp) / 0.32, 0, 1) ** 1.4
    small = np.clip(1 - cells(n, 700, rng, fine) / 0.4, 0, 1) ** 1.3
    patches = 1 / (1 + np.exp(-1.6 * smooth_noise(n, 22, rng)))  # gdzie piana jest gęsta, a gdzie prawie jej nie ma
    grain = 0.12 * smooth_noise(n, 0.8, rng)
    lace = np.clip((0.75 * big + 0.55 * small) * (0.35 + 0.9 * patches) + 0.25 * patches + grain * patches, 0, 1)
    gusts = 0.6 * smooth_noise(n, 30, rng, 2.5) + 0.4 * smooth_noise(n, 11, rng, 3.0) + 0.18 * smooth_noise(n, 4, rng, 3.0)
    gusts = np.clip(0.5 + 0.2 * gusts / gusts.std(), 0, 1)
    return np.stack([lace, gusts, gusts], -1).astype(np.float32)


def pack():
    raw = np.stack([load(step) for step in range(2 * WAVE_FRAMES)])  # [klatka, z, x, kanał]
    raw[..., :2] -= raw[..., :2].mean((0, 1, 2))
    # przejście drugiej pętli w pierwszą; wagi cos/sin zachowują wysokość fal w połowie drogi
    turn = (np.arange(WAVE_FRAMES) / WAVE_FRAMES * np.pi / 2)[:, None, None, None]
    head, tail = raw[:WAVE_FRAMES], raw[WAVE_FRAMES:]
    loop = tail * np.cos(turn) + head * np.sin(turn)
    loop[..., 2:] = (tail * np.cos(turn) ** 2 + head * np.sin(turn) ** 2)[..., 2:]

    rms = np.sqrt((loop[..., :2] ** 2).mean((0, 1, 2)))
    print("INFO nachylenia rms", rms, "piana średnio", loop[..., 2].mean(), "p99", np.quantile(loop[..., 2], 0.99))
    slopes = loop[..., :2] / np.sqrt((rms**2).mean())
    foam = np.clip(loop[..., 2] / np.quantile(loop[..., 2], 0.999), 0, 1)
    print("INFO obcięte nachylenia", (np.abs(slopes) > WAVE_RANGE).mean())

    # kontrola: szew kafla i szew pętli nie gorsze niż zwykły sąsiad
    s = slopes
    seam = np.abs(s[:, :, 0] - s[:, :, -1]).mean() / np.abs(np.diff(s, axis=2)).mean()
    seam_z = np.abs(s[:, 0] - s[:, -1]).mean() / np.abs(np.diff(s, axis=1)).mean()
    seam_t = np.abs(s[0] - s[-1]).mean() / np.abs(np.diff(s, axis=0)).mean()
    print(f"INFO szwy względem sąsiadów: x {seam:.2f}, z {seam_z:.2f}, czas {seam_t:.2f}; "
          f"zmiana między klatkami {np.abs(np.diff(s, axis=0)).mean():.2f} rms")
    if max(seam, seam_z, seam_t) > 1.25:
        raise SystemExit("widoczny szew w animacji fal")

    bands = [0.5 + 0.5 * s[..., 0] / WAVE_RANGE, 0.5 + 0.5 * s[..., 1] / WAVE_RANGE, foam]
    rows = WAVE_FRAMES // WAVE_COLS
    n = WAVE_TILE_PX
    sheet = np.concatenate([b.reshape(rows, WAVE_COLS, n, n).swapaxes(1, 2).reshape(rows * n, WAVE_COLS * n) for b in bands])
    os.makedirs(OUT, exist_ok=True)
    save(os.path.join(OUT, "waves-v1.webp"), np.clip(sheet, 0, 1)[..., None], 90)
    lace = foam_texture()
    save(os.path.join(OUT, "foam-v1.webp"), lace, 82)
    if args.preview:
        for name, band in (("nx", bands[0]), ("nz", bands[1]), ("piana", bands[2])):
            save(os.path.join(args.preview, f"fale-{name}.png"), np.tile(band[0], (2, 2))[..., None], 90)
        save(os.path.join(args.preview, "koronka.png"), np.tile(lace[..., 0], (2, 2))[..., None], 90)
        save(os.path.join(args.preview, "podmuchy.png"), np.tile(lace[..., 1], (2, 2))[..., None], 90)


render() if args.mode == "render" else pack()
