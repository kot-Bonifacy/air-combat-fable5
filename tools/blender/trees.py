"""Drzewa lasu (docs/grafika-v2-blender.md, etap G1): 7 sylwetek z Poly Haven → LOD0, LOD1 i impostory.

    blender --background --python-exit-code 1 --python tools/blender/trees.py [-- --preview <katalog>]

Źródła w `assets-src/trees/` to skany zmniejszone dawniej do ok. 1 % trójkątów: pnie i układ gałęzi są dobre, ale
z koron zostały strzępy, a gałązki straciły alfę (maski `*_alpha.png` dociągnięte z Poly Haven). Korony powstają więc
od nowa: z gałązek źródła renderujemy karty całych gałęzi, a karty rozstawiamy tam, gdzie źródło ma listowie.

Wynik w `assets/models/trees/`: `trees-v1.glb` (węzły `<drzewo>_lod0/1`, jeden materiał i atlas) oraz atlas impostorów
`trees-v1-impostor.webp` (barwa z alfą) i `trees-v1-impostor-normal.webp` (normalne drzewa, układ gry).
Atlas impostorów: 16 kolumn; klatka = drzewo · 24 + wysokość kamery · 8 + azymut.
"""

import math
import os
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from planekit import decimate, delete_faces, dilate, join, select_only, to_linear, to_srgb, tri_count  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
SRC = os.path.join(ROOT, "assets-src", "trees")
OUT = os.path.join(ROOT, "assets", "models", "trees")
TMP = tempfile.mkdtemp(prefix="trees-")
ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
PREVIEW = ARGS[ARGS.index("--preview") + 1] if "--preview" in ARGS else None

ATLAS = 1024
CARD_W, CARD_H = 256, 512
BARK_X, BARK_W = 768, 85
AZIMUTHS = 8
ELEVATIONS_DEG = (5, 35, 70)  # te same wartości w packages/client/src/forest.ts
FRAME_PX = 128
FRAME_COLS = 16

# `top`: wysokość najwyższego drzewa gatunku [m]; `twigs`: wycinki tekstury gałązek (x0, y0, x1, y1, nasada x, y) w px
# od lewego GÓRNEGO rogu i kierunek gałązki w obrazie [stopnie od pionu, dodatnie w prawo].
SPECIES = {
    "fir": {
        "top": 26,
        "leaf": "twig",
        "twigs": [
            (316, 408, 662, 792, 493, 790, 0),
            (650, 462, 980, 852, 808, 850, 0),
            (668, 38, 964, 378, 828, 376, 0),
            (198, 44, 430, 322, 315, 320, 0),
        ],
        "tint": (0.42, 0.56, 0.42),
        "bark": "fir_tree_01_bark_diff",
        "bark_tint": (0.95, 0.9, 0.85),
    },
    "pine": {
        "top": 31,
        "leaf": "twig",
        "twigs": [(34, 40, 228, 456, 140, 452, 0), (664, 344, 956, 534, 672, 487, 68)],
        "tint": (0.52, 0.66, 0.44),
        "bark": "pine_tree_01_bark_diff",
        "bark_tint": (1.15, 0.92, 0.74),
    },
    "broadleaf": {
        "top": 19,
        "leaf": "leaves",
        "twigs": [(570, 40, 884, 684, 728, 680, 0)],
        "tint": (0.56, 0.56, 0.36),
        "bark": "tree_small_02_diff",
        "bark_tint": (0.9, 0.88, 0.84),
    },
}


def image_array(img):
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(h, w, 4)  # wiersz 0 = dół obrazu


def save(name, rgba, path=None, fmt="PNG", quality=90):
    h, w = rgba.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=True)
    img.alpha_mode = "CHANNEL_PACKED"  # bez mnożenia barwy przez alfę: brzeg liści nie ciemnieje
    img.pixels.foreach_set(np.clip(rgba, 0, 1).astype(np.float32).ravel())
    img.filepath_raw = path or os.path.join(TMP, name + ".png")
    img.file_format = fmt
    img.save(quality=quality)
    return img


def twig_mask(alpha, twigs):
    """Zostawia z maski same gałązki: w prostokąty wycinków wchodzą też rogi sąsiednich elementów atlasu."""
    keep = np.zeros(alpha.shape, bool)
    for x0, y0, x1, y1, *_ in twigs:
        box = alpha[1024 - y1 : 1024 - y0, x0:x1] > 0.5
        best = np.zeros_like(box)
        left = box.copy()
        while left.sum() > best.sum():  # największa spójna plama
            blob = np.zeros_like(box)
            blob[tuple(np.argwhere(left)[len(np.argwhere(left)) // 2])] = True
            size = 0
            while blob.sum() != size:
                size = blob.sum()
                for _ in range(12):
                    grown = blob.copy()
                    for ax, sh in ((0, 1), (0, -1), (1, 1), (1, -1)):
                        grown |= np.roll(blob, sh, ax)
                    blob = grown & box
            left &= ~blob
            if blob.sum() > best.sum():
                best = blob
        keep[1024 - y1 : 1024 - y0, x0:x1] |= best
    return keep


# --- karty gałęzi --------------------------------------------------------------------------------------


def emission(name, img=None, attr=None):
    """Materiał świecący barwą tekstury × atrybutu wierzchołków; alfa z tekstury."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    out, emi = t.nodes.new("ShaderNodeOutputMaterial"), t.nodes.new("ShaderNodeEmission")
    color = None
    if attr:
        a = t.nodes.new("ShaderNodeAttribute")
        a.attribute_name = attr
        color = a.outputs["Color"]
    if img:
        tex = t.nodes.new("ShaderNodeTexImage")
        tex.image = img
        if color:
            mul = t.nodes.new("ShaderNodeVectorMath")
            mul.operation = "MULTIPLY"
            t.links.new(tex.outputs["Color"], mul.inputs[0])
            t.links.new(color, mul.inputs[1])
            color = mul.outputs[0]
        else:
            color = tex.outputs["Color"]
        cut, mix, clear = (t.nodes.new(f"ShaderNode{n}") for n in ("Math", "MixShader", "BsdfTransparent"))
        cut.operation = "GREATER_THAN"
        cut.inputs[1].default_value = 0.5
        t.links.new(tex.outputs["Alpha"], cut.inputs[0])
        t.links.new(cut.outputs[0], mix.inputs[0])
        t.links.new(clear.outputs[0], mix.inputs[1])
        t.links.new(emi.outputs[0], mix.inputs[2])
        t.links.new(mix.outputs[0], out.inputs[0])
    else:
        t.links.new(emi.outputs[0], out.inputs[0])
    t.links.new(color, emi.inputs[0])
    return m


def mesh(name, verts, faces, uvs, colors, material, normals=None):
    """Siatka z UV i barwą na wierzchołek (liniową), opcjonalnie z własnymi normalnymi."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    loops = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get("vertex_index", loops)
    me.uv_layers.new(name="uv").data.foreach_set("uv", np.asarray(uvs, np.float32)[loops].ravel())
    rgba = np.ones((len(verts), 4), np.float32)
    rgba[:, :3] = colors
    me.color_attributes.new("shade", "FLOAT_COLOR", "POINT").data.foreach_set("color", rgba.ravel())
    if normals is not None:
        me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
        me.normals_split_custom_set_from_vertices([tuple(n) for n in normals])
    me.materials.append(material)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def render(path, w, h, cam_matrix, scale, samples=64):
    sc = bpy.context.scene
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = scale  # dłuższy bok kadru
    cam.data.clip_start, cam.data.clip_end = 0.01, 4000
    cam.matrix_world = cam_matrix
    sc.collection.objects.link(cam)
    sc.camera = cam
    sc.render.engine = "CYCLES"
    sc.cycles.device = "GPU"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = False
    sc.cycles.transparent_max_bounces = 64
    sc.cycles.pixel_filter_type = "BOX"
    sc.cycles.filter_width = 1.0
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
    sc.view_settings.view_transform = "Raw"  # wynik liniowy
    sc.render.image_settings.file_format = "OPEN_EXR"
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.image_settings.color_depth = "16"
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)
    a = image_array(bpy.data.images.load(path, check_existing=False)).copy()
    alpha = a[..., 3:4]
    a[..., :3] = np.where(alpha > 1e-3, a[..., :3] / np.maximum(alpha, 1e-3), 0)  # EXR ma barwę × alfę
    return a


def twig_quads(sp, rng, variant):
    """Gałązki jednej karty: (nasada x, y, kierunek, długość, jasność, wycinek); karta x ∈ ±0,5, y ∈ 0..2."""
    kinds = SPECIES[sp]["twigs"]
    out = []
    if sp == "fir":  # pióropusz: boczne pędy naprzemiennie, najdłuższe w 1/3 gałęzi, czubek ostry
        for layer in range(2):
            for i in range(15):
                y = 0.04 + 1.5 * i / 14
                reach = 0.62 * (1 - 0.62 * (y / 1.55) ** 1.4) * min(1, 0.55 + y)
                for side in (-1, 1):
                    ang = side * (54 - 14 * y / 1.5 + rng.uniform(-9, 9))
                    length = reach * rng.uniform(0.9, 1.12) * (1 if layer else 0.82)
                    out.append((side * 0.01, y + rng.uniform(-0.04, 0.04), ang, length, 0.62 + 0.38 * layer, rng.integers(4)))
        out.append((0, 1.42, 0, 0.56, 1, 0))
    elif sp == "pine":  # pędzle igieł na końcach krótkich pędów, bliżej nasady rzadziej
        n = 66
        for i in range(n):
            t = i / (n - 1)
            y = 0.12 + 1.42 * rng.uniform(0, 1) ** 0.75
            half = 0.25 * math.sin(math.pi * min(1, (y + 0.12) / 1.7) ** 0.9)
            x = rng.uniform(-half, half)
            out.append((x, y, math.degrees(math.atan2(x * 2.0, 0.5)) + rng.uniform(-24, 24), rng.uniform(0.3, 0.42), 0.55 + 0.45 * t, rng.integers(2)))
    else:  # kępa liści: owal wypełniony pędami rozchodzącymi się od nasady
        n = 74
        for i in range(n):
            t = i / (n - 1)
            r, a = math.sqrt(rng.uniform(0, 1)), rng.uniform(0, 2 * math.pi)
            x, y = 0.27 * r * math.cos(a), 0.9 + 0.66 * r * math.sin(a)
            ang = math.degrees(math.atan2(x, y - 0.35)) + rng.uniform(-35, 35)
            out.append((x, y - 0.12, ang, rng.uniform(0.3, 0.42), 0.5 + 0.5 * t, 0))
    return out


def branch_card(sp, variant, twig_img):
    rng = np.random.default_rng(100 + variant)
    verts, faces, uvs, cols = [], [], [], []
    for k, (x, y, ang, length, shade, kind) in enumerate(twig_quads(sp, rng, variant)):
        x0, y0, x1, y1, sx, sy, base_deg = SPECIES[sp]["twigs"][kind]
        px = length / max(y1 - y0, x1 - x0)
        turn = math.radians(ang - base_deg)
        tone = shade * rng.uniform(0.85, 1.12)
        for cx, cy in ((x0, y1), (x1, y1), (x1, y0), (x0, y0)):
            dx, dy = (cx - sx) * px, (sy - cy) * px
            verts.append((x + dx * math.cos(turn) + dy * math.sin(turn), y - dx * math.sin(turn) + dy * math.cos(turn), k * 0.002))
            uvs.append((cx / 1024, 1 - cy / 1024))
            cols.append((tone,) * 3)
        n = len(verts)
        faces.append((n - 4, n - 3, n - 2, n - 1))
    # oś gałęzi
    w0, w1 = (0.012, 0.003) if sp == "fir" else (0.016, 0.006)
    top = 1.5 if sp == "fir" else 1.1
    o = mesh("card", verts, faces, uvs, cols, emission("twig", twig_img, "shade"))
    stem = mesh("stem", [(-w0, 0, 0.001), (w0, 0, 0.001), (w1, top, 0.001), (-w1, top, 0.001)], [(0, 1, 2, 3)], [(0, 0)] * 4, [(0.035, 0.024, 0.016)] * 4, emission("stem", attr="shade"))
    cam = Matrix.Translation((0, 1, 10))
    a = render(os.path.join(TMP, "card.exr"), CARD_W * 2, CARD_H * 2, cam, 2.0, 16)
    for x in (o, stem):
        bpy.data.objects.remove(x)
    a[..., :3] *= a[..., 3:4]
    a = a.reshape(CARD_H, 2, CARD_W, 2, 4).mean((1, 3))
    a[..., :3] /= np.maximum(a[..., 3:4], 1e-3)
    a[:, :3, 3] = a[:, -3:, 3] = a[-3:, :, 3] = a[:3, :, 3] = 0  # sąsiednie karty nie przeciekają w mipmapach
    return a


# --- źródła ---------------------------------------------------------------------------------------------


def load_species(sp):
    """[(nazwa, siatka drewna, punkty listowia [n,3])] w metrach, nasada pnia w (0,0,0); układ Blendera."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, sp + ".glb"))
    objs = sorted((o for o in set(bpy.data.objects) - before if o.type == "MESH"), key=lambda o: o.name)
    scale = SPECIES[sp]["top"] / max(o.dimensions.z for o in objs)
    trees = []
    for i, o in enumerate(objs):
        o.data.transform(Matrix.Scale(scale, 4) @ o.matrix_world)
        o.matrix_world = Matrix.Identity(4)
        me = o.data
        v = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", v)
        v = v.reshape(-1, 3)
        foot = v[v[:, 2] < v[:, 2].min() + 1.5]
        me.transform(Matrix.Translation((-foot[:, 0].mean(), -foot[:, 1].mean(), 0)))
        leaf = [k for k, m in enumerate(me.materials) if SPECIES[sp]["leaf"] in m.name][0]
        idx = np.empty(len(me.polygons), np.int32)
        me.polygons.foreach_get("material_index", idx)
        c = np.empty(len(me.polygons) * 3, np.float32)
        me.polygons.foreach_get("center", c)
        c = c.reshape(-1, 3)
        points = c[idx == leaf]
        # podstawa skanu (kawałek ściółki) i listowie poza siatką drewna
        delete_faces(o, np.flatnonzero((idx == leaf) | (c[:, 2] < 0.12)).tolist())
        name = sp + ("_" + "abc"[i] if len(objs) > 1 else "")
        o.name = name
        trees.append((name, o, points))
    return trees


# --- drzewo ---------------------------------------------------------------------------------------------


class Builder:
    """Zbiera karty korony i pień jednego drzewa."""

    def __init__(self):
        self.v, self.f, self.uv, self.n, self.c = [], [], [], [], []

    def grid(self, rows, uv_box, normal, shade):
        """`rows`: lista wierszy punktów od nasady do czubka; UV rozpięte na `uv_box`."""
        u0, v0, u1, v1 = uv_box
        base, w = len(self.v), len(rows[0])
        for i, row in enumerate(rows):
            for j, p in enumerate(row):
                self.v.append(p)
                self.uv.append((u0 + (u1 - u0) * j / (w - 1), v0 + (v1 - v0) * i / (len(rows) - 1)))
                self.n.append(normal(p))
                self.c.append(shade(p))
        for i in range(len(rows) - 1):
            for j in range(w - 1):
                a = base + i * w + j
                self.f.append((a, a + 1, a + w + 1, a + w))


def card_uv(sp, variant):
    x = list(SPECIES).index(sp) * CARD_W
    m = 2
    return ((x + m) / ATLAS, (variant * CARD_H + m) / ATLAS, (x + CARD_W - m) / ATLAS, ((variant + 1) * CARD_H - m) / ATLAS)


def crown_profile(points, height):
    """Promień korony źródła na 24 wysokościach (98. percentyl odległości od pnia)."""
    r = np.hypot(points[:, 0], points[:, 1])
    hs = np.linspace(points[:, 2].min(), height, 24)
    out = []
    for h in hs:
        near = np.abs(points[:, 2] - h) < height * 0.05
        out.append(np.percentile(r[near], 98) if near.sum() > 8 else np.nan)
    out = np.array(out)
    ok = ~np.isnan(out)
    return hs, np.interp(hs, hs[ok], out[ok])


def shade_fn(center, radii, low, top_dir):
    """Normalna = na zewnątrz korony (miękkie światło zamiast płaskich kart); wnętrze i dół ciemniejsze."""

    def normal(p):
        d = np.array([(p[k] - center[k]) / radii[k] for k in range(3)]) + np.array([0, 0, top_dir])
        return d / max(np.linalg.norm(d), 1e-3)

    def shade(p):
        d = np.linalg.norm([(p[k] - center[k]) / radii[k] for k in range(3)])
        up = (p[2] - low) / max(2 * radii[2], 1e-3)
        return (float(np.clip(0.42 + 0.5 * min(d, 1) ** 1.5 + 0.16 * up, 0.35, 1.0)),) * 3

    return normal, shade


def fir_crown(b, points, height, lod, rng, axis):
    """Okółki gałęzi złożonych w daszek: widać je i z boku, i z góry."""
    points = points - np.stack([*axis(points[:, 2]), np.zeros(len(points))], 1)
    hs, rs = crown_profile(points, height)
    low = max(hs[0], 0.16 * height)
    whorls, per = ((21, 5), (12, 4))[lod]
    wide = (0.36, 0.62)[lod]
    step = (height * 0.985 - low) / whorls
    for i in range(whorls):
        t = i / (whorls - 1)
        h = low + (height * 0.985 - low) * t ** 0.92
        cone = 0.3 + (height - h) * 0.27
        reach = min(np.interp(h, hs, rs) * 1.12, cone) * min(1, 0.72 + t * 2)
        stem = axis(h)
        for k in range(per if t < 0.9 else 3):
            a = 2 * math.pi * (k + 0.5 * (i % 2)) / (per if t < 0.9 else 3) + rng.uniform(-0.25, 0.25)
            length = reach * rng.uniform(0.8, 1.12)
            z = h + step * rng.uniform(-0.6, 0.6) * (t < 0.95)
            out, side = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
            droop = math.radians(8 + 24 * (1 - t) + rng.uniform(-9, 9))
            half = wide * max(length, 0.9) * (1 if lod == 0 else 1.05)
            rows = []
            for s in (0, 0.5, 1) if lod == 0 else (0, 1):
                mid = out * length * s * math.cos(droop) + np.array([*stem, z - length * s * math.sin(droop) + 0.12 * length * s * s])
                fold = np.array([0, 0, -(0.95, 1.15)[lod] * half * (0.35 + 0.65 * s)])
                rows.append([tuple(mid - side * half + fold), tuple(mid), tuple(mid + side * half + fold)])
            center = np.array([*stem, h - 0.35 * reach])
            normal, _ = shade_fn(center, (max(reach, 0.8),) * 3, low, 0.35)

            def shade(p, reach=reach, stem=stem):
                d = min(math.hypot(p[0] - stem[0], p[1] - stem[1]) / max(reach, 0.5), 1)
                return (0.45 + 0.42 * d + 0.13 * t,) * 3

            b.grid(rows, card_uv("fir", int(rng.integers(2))), normal, shade)


def spire(b, height, reach, stem):
    """Czubek jodły: dwie pionowe karty na krzyż, bo daszki gałęzi tam już nie sięgają."""
    normal, _ = shade_fn(np.array([*stem, height - 2 * reach]), (reach,) * 3, 0, 0.3)
    for a in (0.4, 0.4 + math.pi / 2):
        side = np.array([math.cos(a), math.sin(a), 0]) * reach * 0.55
        rows = [[tuple(np.array([*stem, z]) - side), tuple(np.array([*stem, z]) + side)] for z in (height - 2.4 * reach, height)]
        b.grid(rows, card_uv("fir", 0), normal, lambda p: (0.9,) * 3)


def kmeans(points, k, rng):
    p = points[rng.choice(len(points), min(len(points), 6000), replace=False)]
    c = p[rng.choice(len(p), k, replace=False)]
    for _ in range(14):
        near = np.argmin(((p[:, None] - c[None]) ** 2).sum(-1), 1)
        c = np.array([p[near == i].mean(0) if (near == i).any() else c[i] for i in range(k)])
    size = np.array([np.sqrt(((p[near == i] - c[i]) ** 2).sum(1).mean()) if (near == i).any() else 0 for i in range(k)])
    return c, size


def clump_crown(b, sp, points, lod, rng):
    """Kępy listowia tam, gdzie ma je źródło; każda to karty skrzyżowane wokół kierunku gałęzi."""
    lo, hi = np.percentile(points, 1, 0), np.percentile(points, 99, 0)
    center, radii = (lo + hi) / 2, (hi - lo) / 2
    k, grow = {"pine": ((46, 1.95), (20, 2.15)), "broadleaf": ((58, 1.75), (22, 1.95))}[sp][lod]
    normal, shade = shade_fn(center - np.array([0, 0, radii[2] * 0.25]), radii * 1.08, lo[2], 0.25)
    centers, sizes = kmeans(points, k, rng)
    typical = np.median(sizes)
    for c, s in zip(centers, sizes):
        s = float(np.clip(s, typical * 0.7, typical * 1.35)) * grow
        axis = np.array([c[0], c[1], 0.35 * math.hypot(c[0], c[1])]) if sp == "pine" else c - (center - np.array([0, 0, radii[2] * 0.7]))
        axis = axis / max(np.linalg.norm(axis), 1e-3) + rng.uniform(-0.3, 0.3, 3)
        axis /= np.linalg.norm(axis)
        flat = np.cross(axis, (0, 0, 1.0))
        flat /= max(np.linalg.norm(flat), 1e-3)
        upright = np.cross(flat, axis)
        roll = rng.uniform(-0.4, 0.4)
        for turn in (roll, roll + math.pi / 2):
            side = flat * math.cos(turn) + upright * math.sin(turn)
            bend = np.cross(axis, side) * s * 0.18
            half = s * (0.62 if sp == "pine" else 0.72)
            rows = []
            for q in (-1, 1) if lod else (-1, 0, 1):
                mid = c + axis * s * q + (bend if q == 0 else 0)
                rows.append([tuple(mid - side * half), tuple(mid + side * half)])
            b.grid(rows, card_uv(sp, int(rng.integers(2))), normal, shade)


def bark_uv(sp, angle, z, height):
    """Pasek kory w atlasie; u z sinusa kąta, więc bez szwu."""
    x0 = (BARK_X + list(SPECIES).index(sp) * BARK_W + 5) / ATLAS
    return np.stack([x0 + (BARK_W - 10) / ATLAS * (0.5 + 0.5 * np.sin(angle)), np.clip(z / height, 0.005, 0.995)], 1)


def trunk_axis(o, height):
    """Oś pnia źródła: funkcja wysokość → (x, y), i promień pnia na wysokości ok. 0,1 drzewa."""
    v = np.array([x.co[:] for x in o.data.vertices])
    hs, centers, radius, center = [], [], 0.25, np.zeros(2)
    for t in np.linspace(0, 1, 14):
        near = v[np.abs(v[:, 2] - t * height) < 0.04 * height]
        near = near[np.hypot(near[:, 0] - center[0], near[:, 1] - center[1]) < 0.03 * height]  # bez konarów
        if len(near) > 5:
            center = np.median(near[:, :2], 0)
            if 0.05 < t < 0.2:
                radius = float(np.median(np.hypot(*(near[:, :2] - center).T)))
        hs.append(t * height)
        centers.append(center)
    centers = np.array(centers)
    return lambda z: np.array([np.interp(z, hs, centers[:, 0]), np.interp(z, hs, centers[:, 1])]), min(radius, 0.016 * height)


def trunk(o, sp, lod, height):
    """Pień iglaka: rura po osi i grubości pnia źródła."""
    axis, radius = trunk_axis(o, height)
    sides, levels = ((6, (0, 0.03, 0.2, 0.45, 0.7, 0.96)), (4, (0, 0.45, 0.96)))[lod]
    verts, normals, angles = [], [], []
    for t in levels:
        x, y = axis(t * height)
        r = radius * (1.06 - t) * (1.4 if t == 0 else 1)
        for k in range(sides):
            a = 2 * math.pi * k / sides
            verts.append((x + r * math.cos(a), y + r * math.sin(a), t * height))
            normals.append((math.cos(a), math.sin(a), 0))
            angles.append(a)
    faces = [
        (i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k)
        for i in range(len(levels) - 1)
        for k in range(sides)
    ]
    verts = np.array(verts)
    return verts, faces, bark_uv(sp, np.array(angles), verts[:, 2], height), np.array(normals)


def boughs(o, sp, lod, height):
    """Pień i konary drzewa liściastego: siatka źródła, odchudzona."""
    d = o.copy()
    d.data = o.data.copy()
    bpy.context.scene.collection.objects.link(d)
    decimate(d, (420, 110)[lod])
    me = d.data
    me.validate()
    v, n = (np.empty(len(me.vertices) * 3, np.float32) for _ in range(2))
    me.vertices.foreach_get("co", v)
    me.vertex_normals.foreach_get("vector", n)
    v, n = v.reshape(-1, 3), n.reshape(-1, 3).copy()
    faces = [tuple(p.vertices) for p in me.polygons]
    bpy.data.objects.remove(d)
    return v, faces, bark_uv(sp, np.arctan2(n[:, 1], n[:, 0]), v[:, 2], height), n


def build_tree(name, sp, source, points, lod, material):
    rng = np.random.default_rng(sum(map(ord, name)))
    height = float(points[:, 2].max())
    b = Builder()
    if sp == "fir":
        axis, _ = trunk_axis(source, height)
        fir_crown(b, points, height, lod, rng, axis)
        spire(b, height, height * 0.05, axis(height * 0.97))
    else:
        clump_crown(b, sp, points, lod, rng)
    wv, wf, wuv, wn = (boughs if sp == "broadleaf" else trunk)(source, sp, lod, height)
    base = len(b.v)
    under = np.clip((np.percentile(points[:, 2], 5) - wv[:, 2]) / 3, 0, 1)  # pień w koronie jest w cieniu
    v = np.concatenate([np.array(b.v), wv])
    c = np.concatenate([np.array(b.c), np.repeat((0.5 + 0.4 * under)[:, None], 3, 1)])
    return mesh(f"{name}_lod{lod}", v, b.f + [tuple(i + base for i in f) for f in wf], np.concatenate([np.array(b.uv), wuv]), c, material, np.concatenate([np.array(b.n), wn])), height


# --- impostory ------------------------------------------------------------------------------------------


def render_impostors(trees, atlas_img):
    """Wszystkie klatki naraz: obrócone kopie LOD0 na siatce, jedna kamera, dwa przebiegi (barwa, normalne)."""
    rows = math.ceil(len(trees) * len(ELEVATIONS_DEG) * AZIMUTHS / FRAME_COLS)
    paint = emission("i_color", atlas_img, "shade")
    copies = []
    for t, (o, frame_m) in enumerate(trees):
        me = o.data
        n = np.empty(len(me.loops) * 3, np.float32)
        me.corner_normals.foreach_get("vector", n)
        n = n.reshape(-1, 3)
        rgba = np.ones((len(n), 4), np.float32)
        rgba[:, :3] = np.stack([n[:, 0], n[:, 2], -n[:, 1]], 1) * 0.5 + 0.5  # układ gry
        me.color_attributes.new("ndir", "FLOAT_COLOR", "CORNER").data.foreach_set("color", rgba.ravel())
        mid = Matrix.Translation((0, 0, -o["heightM"] / 2))
        for e, elev in enumerate(ELEVATIONS_DEG):
            for a in range(AZIMUTHS):
                i = t * len(ELEVATIONS_DEG) * AZIMUTHS + e * AZIMUTHS + a
                col, row = i % FRAME_COLS, i // FRAME_COLS
                # kamera w układzie gry: azymut od +Z ku +X; w Blenderze +Z gry to −Y
                az = 2 * math.pi * a / AZIMUTHS
                el = math.radians(elev)
                d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
                right = Vector((math.cos(az), math.sin(az), 0))
                up = d.cross(right)
                view = Matrix((right, up, d)).to_4x4()  # świat drzewa → kadr (x prawo, y góra, z ku kamerze)
                c = bpy.data.objects.new("i", me)
                c.matrix_world = Matrix.Translation((col + 0.5, rows - row - 0.5, 0)) @ Matrix.Scale(1 / frame_m, 4) @ view @ mid
                bpy.context.scene.collection.objects.link(c)
                copies.append(c)
        o.hide_render = True
    w, h = FRAME_COLS * FRAME_PX, rows * FRAME_PX
    cam = Matrix.Translation((FRAME_COLS / 2, rows / 2, 20))
    passes = []
    normal = emission_cutout_attr("i_normal", atlas_img, "ndir")
    for mat in (paint, normal):
        for o, _ in trees:
            o.data.materials[0] = mat
        passes.append(render(os.path.join(TMP, mat.name + ".exr"), w, h, cam, max(FRAME_COLS, rows), 64))
    for c in copies:
        bpy.data.objects.remove(c)
    return passes


def emission_cutout_attr(name, img, attr):
    """Świeci samym atrybutem, a tekstura daje tylko alfę."""
    m = emission(name, img, attr)
    t = m.node_tree
    emi = next(n for n in t.nodes if n.type == "EMISSION")
    a = next(n for n in t.nodes if n.type == "ATTRIBUTE")
    t.links.new(a.outputs["Color"], emi.inputs[0])
    return m


def main():
    bpy.ops.wm.read_homefile(use_empty=True)
    os.makedirs(OUT, exist_ok=True)
    sources = {sp: load_species(sp) for sp in SPECIES}
    for _, o, _ in (t for ts in sources.values() for t in ts):
        o.hide_render = True

    # atlas: 3 kolumny kart (gatunek), 2 wiersze (wariant), po prawej paski kory
    atlas = np.zeros((ATLAS, ATLAS, 4), np.float32)
    for s, (sp, spec) in enumerate(SPECIES.items()):
        diff = next(i for i in bpy.data.images if i.name.startswith(sp.replace("fir", "fir_tree_01_twig_diff").replace("pine", "pine_tree_01_twig_diff").replace("broadleaf", "tree_small_02_leaves_diff")))
        px = image_array(diff).copy()
        px[..., 3] = twig_mask(image_array(bpy.data.images.load(os.path.join(SRC, sp + "_alpha.png")))[..., 0], spec["twigs"])
        twig = save(sp + "_twig", px)
        for variant in range(2):
            card = branch_card(sp, variant, twig)
            card[..., :3] *= np.array(spec["tint"], np.float32)
            solid = card[..., 3] > 0.3
            card[..., :3] = dilate(card[..., :3], solid, 48)
            print(f"karta {sp} {variant}: krycie {float((card[..., 3] > 0.5).mean()):.2f}, barwa {to_srgb(card[solid][:, :3].mean(0)) * 255}")
            atlas[variant * CARD_H : (variant + 1) * CARD_H, s * CARD_W : (s + 1) * CARD_W] = card
        bark = to_linear(image_array(next(i for i in bpy.data.images if i.name.startswith(spec["bark"])))[..., :3])
        strip = bark[:, :: ATLAS // BARK_W + 1][:, :BARK_W]
        strip = np.concatenate([bark[k::4].reshape(256, 1024, 3) for k in range(4)])[:, np.linspace(0, 1023, BARK_W).astype(int)]
        x = BARK_X + s * BARK_W
        atlas[:, x : x + BARK_W, :3] = strip * np.array(spec["bark_tint"], np.float32)
        atlas[:, x : x + BARK_W, 3] = 1
    atlas[..., :3] = to_srgb(atlas[..., :3])
    atlas_img = save("trees_atlas", atlas)

    material = bpy.data.materials.new("tree")
    material.use_nodes = True
    nt = material.node_tree
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = atlas_img
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])

    exported, lod0 = [], []
    for sp, trees in sources.items():
        for name, source, points in trees:
            for lod in (0, 1):
                o, height = build_tree(name, sp, source, points, lod, material)
                v = np.array([x.co[:] for x in o.data.vertices])
                width = 2 * float(np.hypot(v[:, 0], v[:, 1]).max())
                # najwyższy rzut klatki: wysokość · cos + szerokość · sin kąta kamery
                need = max(height * math.cos(math.radians(e)) + width * math.sin(math.radians(e)) for e in ELEVATIONS_DEG)
                o["heightM"] = round(height, 3)
                o["frameM"] = round(max(need, width) * 1.03, 3)
                print(f"{o.name}: {tri_count(o)} trójkątów, {height:.1f} m, korona {width:.1f} m")
                exported.append(o)
                if lod == 0:
                    lod0.append((o, o["frameM"]))
            bpy.data.objects.remove(source)

    select_only(*exported)
    glb = os.path.join(OUT, "trees-v1.glb")
    bpy.ops.export_scene.gltf(
        filepath=glb,
        use_selection=True,
        export_yup=True,
        export_animations=False,
        export_extras=True,
        export_vertex_color="ACTIVE",
        export_image_format="WEBP",
        export_image_quality=88,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=12,
        export_draco_normal_quantization=8,
        export_draco_texcoord_quantization=12,
        export_draco_color_quantization=8,
    )
    if PREVIEW:
        for i, o in enumerate(exported):
            o.location = ((i // 2) * 15, 0, 34 * (1 - i % 2))
        mat = emission("p", atlas_img, "shade")
        for o in exported:
            o.data.materials[0] = mat
        cam = Matrix.Translation((45, -100, 33)) @ Matrix.Rotation(math.pi / 2, 4, "X")
        a = render(os.path.join(TMP, "p.exr"), 1700, 1100, cam, 110)
        a[..., :3] = to_srgb(a[..., :3] * 1.8) * a[..., 3:4] + 0.62 * (1 - a[..., 3:4])
        a[..., 3] = 1
        save("preview", a, os.path.join(PREVIEW, "trees.png"))
        save("atlas", np.concatenate([atlas[..., :3] * atlas[..., 3:4] + 0.6 * (1 - atlas[..., 3:4]), np.ones_like(atlas[..., :1])], -1), os.path.join(PREVIEW, "atlas.png"))
        for o in exported:
            o.location = (0, 0, 0)

    for o in exported:
        o.hide_render = True
    color, normal = render_impostors(lod0, atlas_img)
    solid = color[..., 3] > 0.25
    rgb = to_srgb(dilate(color[..., :3], solid, 12))
    nrm = dilate(normal[..., :3], solid, 12)
    nrm[~(np.abs(nrm).sum(-1) > 0)] = (0.5, 1, 0.5)
    out = {}
    out["trees-v1-impostor.webp"] = np.concatenate([rgb, color[..., 3:4]], -1)
    out["trees-v1-impostor-normal.webp"] = np.concatenate([nrm, np.ones_like(nrm[..., :1])], -1)
    for name, px in out.items():
        save(name, px, os.path.join(OUT, name), "WEBP", 86)
    if PREVIEW:
        a = out["trees-v1-impostor.webp"]
        save("ip", np.concatenate([a[..., :3] * a[..., 3:4] + 0.6 * (1 - a[..., 3:4]), np.ones_like(a[..., :1])], -1), os.path.join(PREVIEW, "impostor.png"))
        save("in", out["trees-v1-impostor-normal.webp"], os.path.join(PREVIEW, "impostor-normal.png"))
    for f in sorted(os.listdir(OUT)):
        print(f"{f}: {os.path.getsize(os.path.join(OUT, f)) / 1024:.0f} KB")


main()
