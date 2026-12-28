"""Ślad po rozbiciu na ziemi (docs/grafika-v3-rtx.md, etap W12): krater i wypalona plama.

    blender --background --python-exit-code 1 --python tools/blender/crater.py [-- --preview katalog]

Wynik w `assets/models/ground/`:
  crater-v1.glb          `crater` (wał ziemi z bryłami, uderzenie nosem) i `scorch` (bruzda i spalenizna pod wrakiem, lot wzdłuż +Z);
                         bok 24 m, wysokość = metry NAD gruntem, więc gra dodaje do niej wysokość terenu pod każdym wierzchołkiem
  crater-v1-color.avif   barwa sRGB i krycie (lewa połowa: krater, prawa: spalenizna)
  crater-v1-detail.avif  RG = normalna względem gruntu (R: +X, G: +Z), B = szorstkość, alfa = żar (0 zimny, 1 świeci)

Dna nie da się wgłębić w rysowany teren, więc głębię udaje normalna policzona z prawdziwego, głębokiego profilu.
"""

import argparse
import os
import sys
from concurrent.futures import ThreadPoolExecutor

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import planekit as pk
from planekit import smoothstep, to_srgb
from scankit import SPARE, halve_covered, save_avif
from tornkit import noise

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
OUT = os.path.join(ROOT, "assets", "models", "ground")
ap = argparse.ArgumentParser()
ap.add_argument("--preview", default="")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
SIDE = 24.0
RES = 1024
rng = np.random.default_rng(4)


def fast_noise(p, *rest):
    """`noise` w kawałkach na kilku wątkach."""
    p = p.reshape(-1, 3)
    with ThreadPoolExecutor(6) as pool:
        return np.concatenate(list(pool.map(lambda q: noise(q, *rest), np.array_split(p, max(1, len(p) // 100_000)))))


def fbm(x, z, scale, seed, octaves=5):
    return fast_noise(np.stack([x, z, np.zeros_like(x)], -1), scale, seed, octaves).reshape(x.shape)


def rays(x, z, seed, stretch):
    """Promieniste smugi wyrzuconej ziemi, 0..1."""
    r, a = np.hypot(x, z), np.arctan2(x, z)
    p = np.stack([np.cos(a) * 3.2, np.sin(a) * 3.2, r / stretch], -1)
    return fast_noise(p, 0.55, seed, 4).reshape(x.shape)


def crater(x, z):
    """(wysokość prawdziwa, wysokość rysowana, świeża ziemia, spalenizna, krycie) w metrach od środka."""
    warp = 1 + 0.30 * (fbm(x, z, 3.4, 3, 3) - 0.5)
    r = np.hypot(x, z) * warp
    rim = np.exp(-(((r - 3.7) / np.where(r < 3.7, 0.75, 1.35)) ** 2))
    lumps = fbm(x, z, 0.9, 7)
    bowl = -1.7 * np.clip(1 - (r / 3.4) ** 2, 0, 1) ** 0.8
    ray = rays(x, z, 11, 9.0)
    throw = smoothstep(0.48, 0.66, ray) * smoothstep(9.5, 4.0, r) * smoothstep(2.5, 4.2, r)
    true = 0.85 * rim * (0.55 + 0.9 * lumps) + bowl + 0.16 * throw + 0.12 * (lumps - 0.5) * smoothstep(8, 4, r)
    drawn = 0.05 + 0.85 * rim * (0.55 + 0.9 * lumps) + 0.10 * throw
    soil = np.clip(rim * 1.1 + throw * 0.9, 0, 1) * smoothstep(1.8, 3.6, r)
    burnt = smoothstep(4.1, 1.6, r + 1.4 * (lumps - 0.5)) + 0.85 * smoothstep(9.8, 3.8, r + 5.0 * (ray - 0.5) + 2.2 * (lumps - 0.5))
    cover = np.maximum(smoothstep(11.2, 6.2, r + 6.0 * (ray - 0.5) + 2.5 * (lumps - 0.5)) * 0.92, np.maximum(throw * 0.95, smoothstep(5.8, 4.6, r)))
    return true, drawn, soil, np.clip(burnt, 0, 1), cover


def scorch(x, z):
    """Samolot przyszorował brzuchem: bruzda od −Z, na końcu rozlane i wypalone paliwo."""
    lumps, wide = fbm(x, z, 0.8, 21), fbm(x, z, 3.0, 23, 3)
    path = 0.5 * np.sin(z * 0.35) * smoothstep(0, -9, z)
    s = np.abs(x - path) * (1 + 0.5 * (wide - 0.5))
    trail = smoothstep(-11.3, -8.0, z + 2 * (lumps - 0.5)) * smoothstep(1.5, -1.0, z)
    groove = trail * smoothstep(1.05, 0.55, s)
    banks = trail * np.exp(-(((s - 1.35) / 0.42) ** 2))
    pool = np.hypot(x / 4.6, (z - 1.2) / 5.4) * (1 + 1.1 * (wide - 0.5)) + 0.35 * (lumps - 0.5)
    ray = rays(x, z - 1.2, 27, 7.0)
    burnt = np.clip(smoothstep(1.15, 0.55, pool) + 0.55 * smoothstep(1.75, 0.8, pool + 1.1 * (ray - 0.5)), 0, 1)
    true = -0.45 * groove + 0.40 * banks * (0.5 + lumps) + 0.10 * (lumps - 0.5) * burnt
    drawn = 0.05 + 0.32 * banks * (0.5 + lumps) + 0.03 * lumps * burnt
    soil = np.clip(banks * 1.1 + groove * 0.75, 0, 1)
    cover = np.maximum(smoothstep(1.85, 0.95, pool + 1.1 * (ray - 0.5)) * 0.94, np.maximum(groove, banks) * smoothstep(0.35, 0.7, lumps + 0.25))
    return true, drawn, soil, burnt, cover


def paint(shape, seed):
    """Obraz barwy i danych; wiersz 0 = góra obrazu = +Z."""
    n = RES * 2
    g = ((np.arange(n) + 0.5) / n - 0.5) * SIDE
    x, z = np.meshgrid(g, -g)
    true, _, soil, burnt, cover = shape(x, z)
    grain, patch, fine = fbm(x, z, 0.30, seed), fbm(x, z, 1.7, seed + 2), fbm(x, z, 0.09, seed + 4, 3)
    true = true + 0.10 * (grain - 0.5) + 0.03 * (fine - 0.5)
    fresh = np.array([0.112, 0.074, 0.046]) * (0.55 + 0.9 * grain + 0.5 * (fine - 0.5))[..., None]
    char = np.array([0.020, 0.018, 0.017]) * (0.5 + 1.0 * grain)[..., None]
    ash = np.array([0.20, 0.19, 0.18]) * (0.6 + 0.8 * fine)[..., None]
    b = np.clip(burnt - 0.72 * soil * (0.6 + 0.8 * patch), 0, 1)[..., None]
    rgb = fresh * (1 - b) + char * b
    grey = (smoothstep(0.56, 0.74, patch * 0.7 + grain * 0.3) * smoothstep(0.55, 0.95, burnt) * 0.55 * (1 - soil))[..., None]
    rgb = rgb * (1 - grey) + ash * grey
    step = SIDE / n
    dz, dx = np.gradient(true, step)
    slope = np.stack([-dx, dz], -1)  # wiersze idą ku −Z
    slope *= smoothstep(0.0, 0.25, cover)[..., None]  # poza śladem płasko: plik mniejszy o połowę
    normal = slope / np.sqrt(1 + (slope**2).sum(-1, keepdims=True))
    rough = 0.95 - 0.25 * b[..., 0] * smoothstep(0.5, 0.8, patch)
    ember = smoothstep(0.62, 0.80, grain * 0.6 + fine * 0.4) * smoothstep(0.75, 1.0, burnt) * (1 - soil) * smoothstep(0.35, 0.6, patch)
    edge = smoothstep(1.0, 0.93, np.maximum(np.abs(x), np.abs(z)) / (SIDE / 2))
    cover = np.clip(cover, 0, 1) * edge
    color = halve_covered(np.concatenate([rgb, SPARE + cover[..., None] * (1 - SPARE)], -1).astype(np.float32))
    detail = np.concatenate([normal / 2 + 0.5, rough[..., None], SPARE + ember[..., None] * (1 - SPARE)], -1).astype(np.float32)
    detail = (detail[::2, ::2] + detail[1::2, ::2] + detail[::2, 1::2] + detail[1::2, 1::2]) / 4
    color[..., :3] = to_srgb(color[..., :3])
    return color, detail


def uv_of(x, z, half):
    return (np.clip(x / SIDE + 0.5, 0.002, 0.998) + half) / 2, np.clip(z / SIDE + 0.5, 0.002, 0.998)


def surface(name, points, faces, shape, half, mat):
    x, z = points.T
    y = shape(x[None], z[None])[1][0]
    y = np.where(np.maximum(np.abs(x), np.abs(z)) > SIDE * 0.47, 0.0, y)
    v = np.stack([x, y, z], -1)
    o = pk.mesh_from(name, v.tolist(), faces, mat)
    if pk.face_centers(o)[1][:, 1].mean() < 0:
        o.data.flip_normals()
    return with_uv(o, half)


def with_uv(o, half):
    me = o.data
    u = me.uv_layers[0]
    u.name = "UVMap"
    co = np.array([v.co[:] for v in me.vertices])
    vi = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get("vertex_index", vi)
    a, b = uv_of(co[vi, 0], -co[vi, 1], half)
    u.uv.foreach_set("vector", np.stack([a, b], -1).astype(np.float32).ravel())
    return o


def clods(mat):
    """Bryły ziemi na wale i wokół niego."""
    out = []
    for k in range(26):
        a, r = 2.4 * k + rng.uniform(-0.3, 0.3), rng.uniform(3.0, 5.0) if k < 16 else rng.uniform(5, 9.5)
        x, z, size = r * np.sin(a), r * np.cos(a), rng.uniform(0.16, 0.42) * (1 if k < 16 else 0.7)
        y = crater(np.array([[x]]), np.array([[z]]))[1][0, 0]
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=1)
        o = bpy.context.object
        o.data.materials.append(mat)
        co = np.array([v.co[:] for v in o.data.vertices]) * rng.uniform(0.6, 1.25, (len(o.data.vertices), 3)) * size * [1, 1, 0.7]
        co += pk.blend((x, y + size * 0.25, z))
        o.data.vertices.foreach_set("co", co.astype(np.float32).ravel())
        if not o.data.uv_layers:
            o.data.uv_layers.new(name="UVMap")
        # barwa z wału, żeby bryła nie trafiła na przezroczysty brzeg
        with_uv(o, 0)
        uv = np.empty(len(o.data.loops) * 2, np.float32)
        o.data.uv_layers[0].uv.foreach_get("vector", uv)
        uv = uv.reshape(-1, 2) - [uv_of(x, z, 0)] + [uv_of(3.7 * np.sin(a), 3.7 * np.cos(a), 0)]
        o.data.uv_layers[0].uv.foreach_set("vector", uv.astype(np.float32).ravel())
        out.append(o)
    return out


def polar():
    """Kolista siatka: gęsta na wale, rzadka na brzegu; ostatni pierścień dochodzi do kwadratu tekstury."""
    radii, n = [0.8, 1.7, 2.4, 2.9, 3.3, 3.7, 4.1, 4.6, 5.3, 6.4, 8.2, 11.6], 36
    pts, faces = [(0.0, 0.0)], [(0, 1 + (k + 1) % n, 1 + k) for k in range(n)]
    for i, r in enumerate(radii):
        pts += [(r * np.sin(2 * np.pi * (k + 0.5 * (i % 2)) / n), r * np.cos(2 * np.pi * (k + 0.5 * (i % 2)) / n)) for k in range(n)]
        if i:
            a, b = 1 + (i - 1) * n, 1 + i * n
            for k in range(n):
                j = (k + 1) % n
                faces += [(a + k, a + j, b + k), (a + j, b + j, b + k)] if i % 2 else [(a + k, b + j, b + k), (a + k, a + j, b + j)]
    return np.array(pts), faces


def lattice():
    x = np.array([-11.8, -8, -5.5, -3.8, -2.6, -1.9, -1.4, -0.9, -0.4, 0.1, 0.6, 1.1, 1.6, 2.2, 3.2, 4.6, 6.6, 9, 11.8])
    z = np.linspace(-11.8, 11.8, 21)
    pts = np.array([(a, b) for b in z for a in x])
    w = len(x)
    return pts, [(j * w + i, (j + 1) * w + i, (j + 1) * w + i + 1, j * w + i + 1) for j in range(len(z) - 1) for i in range(w - 1)]


bpy.ops.wm.read_homefile(use_empty=True)
halves = [paint(crater, 31), paint(scorch, 47)]
color, detail = (np.concatenate([h[k] for h in halves], 1) for k in (0, 1))
os.makedirs(OUT, exist_ok=True)
save_avif(os.path.join(OUT, "crater-v1-color.avif"), color, 72)
save_avif(os.path.join(OUT, "crater-v1-detail.avif"), detail, 66)

mat = bpy.data.materials.new("crater")
hole = pk.join([surface("crater", *polar(), crater, 0, mat), *clods(mat)], "crater")
patch = surface("scorch", *lattice(), scorch, 1, mat)
for o in (hole, patch):
    pk.smooth(o, 50)
    up = pk.face_centers(o)[1][:, 1]
    print("INFO", o.name, pk.tri_count(o), "trójkątów, w dół patrzy", int((up < -0.2).sum()))
pk.select_only(hole, patch)
path = os.path.join(OUT, "crater-v1.glb")
bpy.ops.export_scene.gltf(
    filepath=path, use_selection=True, export_yup=True, export_animations=False, export_materials="NONE",
    export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
    export_draco_position_quantization=12, export_draco_normal_quantization=8, export_draco_texcoord_quantization=12,
)
print("INFO crater-v1.glb", os.path.getsize(path) // 1024, "KB")
if args.preview:
    os.makedirs(args.preview, exist_ok=True)
    a = color[..., 3:]
    shown = np.concatenate([color[..., :3] * a + np.array([0.36, 0.38, 0.24]) * (1 - a), detail[..., :3]], 0)
    img = bpy.data.images.new("p", shown.shape[1], shown.shape[0])
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.dstack([shown, np.ones(shown.shape[:2], np.float32)])[::-1].astype(np.float32).ravel())
    img.filepath_raw, img.file_format = os.path.join(args.preview, "krater.png"), "PNG"
    img.save()
