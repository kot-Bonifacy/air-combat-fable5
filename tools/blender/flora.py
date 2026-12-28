"""Drzewa i krzewy z bliska (docs/grafika-v3-rtx.md, etap W9): 7 drzew i 3 krzewy ze skanów Poly Haven (CC0).

    blender --background --python-exit-code 1 --python tools/blender/flora.py [-- --cache <katalog>] [--preview <katalog>] [--reuse]

Skany (ok. 2,3 GB) skrypt pobiera sam i trzyma poza repo. Skan drzewa składa się z tysięcy kopii kilku gałązek:
  1. każdą gałązkę renderujemy z góry do atlasu (barwa, normalna, ile światła przepuszcza, własny cień),
  2. w siatce drzewa odczytujemy położenie każdej kopii,
  3. drzewo w grze to te same gałązki jako wygięte karty w tych samych miejscach, a do tego pień i konary ze skanu.
Dalsze poziomy zastępują grupy gałązek jedną większą, tak by krycie korony zostało takie samo.

Wynik w `assets/models/trees/`:
  trees-near-v2.glb     `<drzewo>_near`, tylko na „wysoką” i „ultra”
  trees-v2.glb          `<drzewo>_mid`, `<drzewo>_far`
  bushes-v2.glb         `<krzew>_near/_mid/_far`
  flora-v2-color-<1k|2k>.avif    barwa sRGB i alfa wycięcia
  flora-v2-detail-<1k|2k>.avif   RG normalna karty (Y w górę obrazu), B przepuszczanie światła, alfa własny cień
  trees-v2-impostor.avif, trees-v2-impostor-shape.avif   klatki dalekich drzew: barwa z alfą; normalna z głębią w alfie

Barwa wierzchołków to dane, nie kolor: R ugięcie pnia, G wychylenie konaru, B trzepot liścia (0 sztywne, 1 najluźniejsze),
A ile nieba widać (0 wnętrze korony, 1 na zewnątrz).
Atlas impostorów: 16 kolumn; klatka = drzewo · 24 + wysokość kamery · 8 + azymut, jak w G1.
"""

import argparse
import math
import os
import pickle
import re
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from planekit import decimate, dilate, select_only, srgb, to_linear, to_srgb, tri_count, weld  # noqa: E402
from scankit import CACHE, Geo, build, fetch, find_copies, halve, halve_covered, load_objects, merged, realize, save_avif  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
OUT = os.path.join(ROOT, "assets", "models", "trees")
TMP = tempfile.mkdtemp(prefix="flora-")
ap = argparse.ArgumentParser()
ap.add_argument("--cache", default=CACHE, help="katalog na skany")
ap.add_argument("--preview", help="katalog na podglądy")
ap.add_argument("--reuse", action="store_true", help="atlas z poprzedniego przebiegu (przy pracy nad kształtem drzew)")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])

ATLAS = 2048
SUPER = 2  # atlas renderuje się w tylokrotnie większej rozdzielczości
BARK_W = 256
GAP = 10
AZIMUTHS = 8
ELEVATIONS_DEG = (5, 35, 70)  # te same wartości w packages/client/src/forest.ts
FRAME_PX = 128
FRAME_COLS = 16

# `top`: wysokość najwyższego drzewa gatunku [m]; `color`, `bark_color`: docelowa średnia barwa sRGB (jak w lesie z G1, żeby
# las pasował do gruntu); `px`: piksele atlasu na metr skanu; `shadow`: zasięg własnego cienia gałązki [m skanu];
# `through`: ile światła przepuszcza jedna warstwa liści; `clusters`, `bough_px`: na ile konarów podzielić koronę i ile
# pikseli względem `px` ma gęsty konar dla dalszych poziomów
TREES = {
    "fir": {
        "asset": "fir_tree_01",
        "top": 26,
        "trees": {f"fir_{k}": f"fir_tree_01_{k}_LOD1" for k in "abc"},
        "twigs": [f"fir_tree_01_twig_{k}" for k in ("main_a", "main_b", "main_c", "tip_a", "tip_b", "tip_c", "tip_d")],
        "copies": "_LOD1",
        "leaf": "twig",
        "wood": ("bark", "dead_branches"),
        "trunk": "trunk",
        "bark": "fir_tree_01_bark",
        "color": (45, 60, 28),
        "bark_color": (72, 63, 53),
        "px": 225,
        "shadow": 0.12,
        "clusters": 260,
        "bough_px": 0.5,
        "through": 0.72,
    },
    "pine": {
        "asset": "pine_tree_01",
        "top": 31,
        "trees": {f"pine_{k}": f"pine_tree_01_{k}_LOD2" for k in "abc"},
        "twigs": [f"pine_tree_01_twig_{k}" for k in "abcdef"],
        "copies": "_LOD2",
        "leaf": "twig",
        "wood": ("bark", "dead_branches"),
        "trunk": "trunk",
        "bark": "pine_tree_01_bark",
        "color": (56, 63, 34),
        "bark_color": (72, 56, 43),
        "px": 600,
        "shadow": 0.06,
        "clusters": 300,
        "bough_px": 0.5,
        "through": 0.72,
    },
    "broadleaf": {
        "asset": "tree_small_02",
        "top": 19,
        "trees": {"broadleaf": "tree_small_02_LOD1"},
        "twigs": [f"tree_small_02_leaves_{k}_LOD0" for k in "abcd"],
        "copies": "_LOD1",
        "leaf": "leaves",
        "wood": ("branches",),
        "trunk": "trunk",
        "bark": "tree_small_02_branches",
        "color": (60, 74, 31),
        "bark_color": (98, 87, 75),
        "px": 1150,
        "shadow": 0.05,
        "clusters": 260,
        "bough_px": 0.5,
        "through": 0.7,
    },
}
# `sprigs`: (siatka, ile gałązek z niej wyciąć); 1 = cała siatka jest gałązką
BUSHES = {
    "bush_a": {
        "asset": "searsia_burchellii",
        "mesh": "searsia_burchellii_large_LOD0",
        "sprigs": [("searsia_burchellii_small_LOD0", 5)],
        "color": (62, 66, 38),
        "px": 330,
        "shadow": 0.05,
        "through": 0.72,
    },
    "bush_b": {
        "asset": "searsia_lucida",
        "mesh": "searsia_lucida_a_LOD0",
        "sprigs": [("searsia_lucida_f_LOD0", 1), ("searsia_lucida_g_LOD0", 1), ("searsia_lucida_e_LOD0", 3)],
        "color": (74, 84, 46),
        "px": 330,
        "shadow": 0.05,
        "through": 0.72,
    },
    "bush_c": {
        "asset": "othonna_cerarioides",
        "mesh": "othonna_cerarioides_a_LOD0",
        "sprigs": [("othonna_cerarioides_f_LOD0", 1), ("othonna_cerarioides_g_LOD0", 1), ("othonna_cerarioides_e_LOD0", 2)],
        "color": (64, 80, 52),
        "px": 400,
        "shadow": 0.04,
        "through": 0.65,
    },
}
SPECIES = {**TREES, **BUSHES}
BARKS = list(TREES)


def frame_of(axis, up):
    """Macierz 3×3 (kolumny X, Y, Z) układu gałązki: Y wzdłuż `axis`, Z możliwie blisko `up`."""
    y = axis / np.linalg.norm(axis)
    x = np.cross(y, up)
    if np.linalg.norm(x) < 1e-3:
        x = np.cross(y, (1.0, 0.3, 0))
    x /= np.linalg.norm(x)
    return np.stack([x, y, np.cross(x, y)], 1)


def kmeans(points, k, rng, weights=None, steps=16):
    w = np.ones(len(points)) if weights is None else weights
    k = min(k, len(points))
    c = points[rng.choice(len(points), k, replace=False, p=w / w.sum())]
    for _ in range(steps):
        near = nearest(points, c)
        total = np.bincount(near, w, k)
        moved = np.stack([np.bincount(near, w * points[:, i], k) for i in range(3)], 1)
        c = np.where(total[:, None] > 0, moved / np.maximum(total, 1e-9)[:, None], c)
    return c, nearest(points, c)


def nearest(points, centers):
    out = np.empty(len(points), int)
    for i in range(0, len(points), 20_000):
        out[i : i + 20_000] = np.argmin(((points[i : i + 20_000, None] - centers[None]) ** 2).sum(-1), 1)
    return out


# --- gałązki i atlas --------------------------------------------------------------------------------------


def cut_sprigs(geo, count, rng):
    """Gałązki krzewu w układzie karty: nasada w zerze, wzrost ku +Y. Dla `count` = 1 cała siatka."""
    groups = [np.ones(len(geo.size), bool)]
    if count > 1:
        c = geo.centers()
        _, near = kmeans(c, count, rng)
        groups = [near == i for i in range(count)]
    out = []
    root = np.array([0, 0, geo.v[:, 2].min()])
    for keep in groups:
        g = geo.faces(keep)
        axis = (g.centers().mean(0) - root) if count > 1 else np.array([0, 0, 1.0])
        axis /= np.linalg.norm(axis)
        # najszersza strona do kamery
        flat = g.v - np.outer(g.v @ axis, axis)
        side = np.linalg.svd(flat[:: max(1, len(flat) // 3000)] - flat.mean(0), full_matrices=False)[2][0]
        side = side - axis * (side @ axis)
        side /= np.linalg.norm(side)
        r = np.stack([side, axis, np.cross(side, axis)], 1)
        g.v = g.v @ r
        g.v -= np.array([np.median(g.v[:, 0]), g.v[:, 1].min(), np.median(g.v[:, 2])])
        out.append(g)
    return out


def shaders(mode, geo_mats, shadow_reach, through):
    """Materiały atlasu: świecą tym, co ma trafić do obrazu (`color`, `normal`, `shadow`, `light`)."""
    out = []
    for source in geo_mats:
        images = {}
        for n in source.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image:
                for kind in ("_diff", "_alpha", "_nor_gl"):
                    if kind in n.image.name:
                        images[kind] = n.image
        m = bpy.data.materials.new(f"{mode}_{source.name}")
        m.use_nodes = True
        t = m.node_tree
        t.nodes.clear()
        node, link = t.nodes.new, t.links.new
        uv = node("ShaderNodeAttribute")
        uv.attribute_name = "UVMap"

        def picture(kind, data=True):
            n = node("ShaderNodeTexImage")
            n.image = images[kind]
            if data:
                n.image.colorspace_settings.name = "Non-Color"
            link(uv.outputs["Vector"], n.inputs[0])
            return n.outputs["Color"]

        surface = node("ShaderNodeEmission")
        if mode == "color":
            link(picture("_diff", data=False), surface.inputs[0])
        elif mode == "normal":
            bump = node("ShaderNodeNormalMap")
            bump.uv_map = "UVMap"
            link(picture("_nor_gl"), bump.inputs["Color"])
            half = node("ShaderNodeVectorMath")
            half.operation = "MULTIPLY_ADD"
            half.inputs[1].default_value = half.inputs[2].default_value = (0.5,) * 3
            link(bump.outputs[0], half.inputs[0])
            link(half.outputs[0], surface.inputs[0])
        elif mode == "shadow":
            ao = node("ShaderNodeAmbientOcclusion")
            ao.samples = 8
            ao.inputs["Distance"].default_value = shadow_reach
            link(ao.outputs["AO"], surface.inputs[0])
        elif "_alpha" in images:
            surface = node("ShaderNodeBsdfTransparent")
            surface.inputs[0].default_value = (through,) * 3 + (1,)
        else:
            surface.inputs[0].default_value = (0, 0, 0, 1)
        end = node("ShaderNodeOutputMaterial")
        if "_alpha" in images:
            cut, mix, clear = node("ShaderNodeMath"), node("ShaderNodeMixShader"), node("ShaderNodeBsdfTransparent")
            cut.operation = "GREATER_THAN"
            cut.inputs[1].default_value = 0.5
            link(picture("_alpha"), cut.inputs[0])
            link(cut.outputs[0], mix.inputs[0])
            link(clear.outputs[0], mix.inputs[1])
            link(surface.outputs[0], mix.inputs[2])
            link(mix.outputs[0], end.inputs[0])
        else:
            link(surface.outputs[0], end.inputs[0])
        out.append(m)
    return out


def render(path, w, h, cam_matrix, scale, samples=16, clear=True, background=0.0):
    """Obraz liniowy RGBA, wiersz 0 = dół; `scale` = dłuższy bok kadru."""
    sc = bpy.context.scene
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = scale
    cam.data.clip_start, cam.data.clip_end = 0.01, 4000
    cam.matrix_world = cam_matrix
    sc.collection.objects.link(cam)
    sc.camera = cam
    sc.world = sc.world or bpy.data.worlds.new("w")
    sc.world.use_nodes = True
    bg = next(n for n in sc.world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (background,) * 3 + (1,)
    bg.inputs[1].default_value = 1
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.refresh_devices()
    for d in prefs.devices:
        d.use = d.type == "OPTIX"
    sc.render.engine = "CYCLES"
    sc.cycles.device = "GPU"
    sc.cycles.samples = samples
    sc.cycles.use_adaptive_sampling = False
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 0
    sc.cycles.transparent_max_bounces = 128
    sc.cycles.pixel_filter_type = "BOX"
    sc.cycles.filter_width = 1.0
    sc.render.film_transparent = clear
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
    sc.view_settings.view_transform = "Raw"
    sc.render.image_settings.file_format = "OPEN_EXR"
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.image_settings.color_depth = "16"
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)
    img = bpy.data.images.load(path, check_existing=False)
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    a = a.reshape(h, w, 4)
    if clear:  # EXR ma barwę × alfę
        a[..., :3] = np.where(a[..., 3:4] > 1e-3, a[..., :3] / np.maximum(a[..., 3:4], 1e-3), 0)
    return a


def pack(sizes, width, height):
    """Układa prostokąty półkami; None, gdy się nie mieszczą."""
    order = sorted(range(len(sizes)), key=lambda i: -sizes[i][1])
    at, x, y, shelf = [None] * len(sizes), 0, 0, 0
    for i in order:
        w, h = sizes[i][0] + GAP, sizes[i][1] + GAP
        if x + w > width:
            x, y, shelf = 0, y + shelf, 0
        shelf = max(shelf, h)
        if w > width or y + h > height:
            return None
        at[i] = (x + GAP // 2, y + GAP // 2)
        x += w
    return at


class Card:
    """Gałązka w atlasie: prostokąt w metrach skanu, jego UV i kształt powierzchni, na której leży."""

    def __init__(self, geo, px):
        self.px = px  # piksele atlasu na metr skanu
        self.lo, self.hi = geo.v.min(0), geo.v.max(0)
        c = geo.centers()
        self.points = c[:: max(1, len(c) // 4000)]
        self.uv = None

    def lift(self, x, y):
        """Średnia wysokość gałązki nad jej płaszczyzną w pobliżu (x, y)."""
        size = max(self.hi[0] - self.lo[0], self.hi[1] - self.lo[1])
        w = np.exp(-((self.points[:, 0] - x) ** 2 + (self.points[:, 1] - y) ** 2) / (0.16 * size) ** 2) + 1e-6
        return float((w * self.points[:, 2]).sum() / w.sum())


def bake_atlas(sprigs):
    """Renderuje wszystkie gałązki i korę do atlasu 2K; ustawia `card.uv`. Zwraca (barwa, dane), wiersz 0 = dół."""
    flat = [(sp, geo, card) for sp, items in sprigs.items() for geo, card in items]
    k = 1.6
    while True:  # największa skala, przy której wszystko się mieści
        sizes = [[math.ceil((c.hi[i] - c.lo[i]) * c.px * k) for i in (0, 1)] for _, _, c in flat]
        at = pack(sizes, ATLAS - BARK_W, ATLAS)
        if at:
            break
        k *= 0.985
    print(f"atlas: {len(flat)} gałązek, skala {k:.2f}")
    unit = 0.01  # piksel atlasu w metrach sceny
    objects, used = [], []
    for (sp, geo, card), (x, y), (w, h) in zip(flat, at, sizes):
        s = card.px * k * unit
        card.uv = (x / ATLAS, y / ATLAS, (x + w) / ATLAS, (y + h) / ATLAS)
        o = build("sprig", geo)
        o.scale = (s, s, s)
        o.location = (x * unit - card.lo[0] * s, y * unit - card.lo[1] * s, 0)
        objects.append((sp, s, o))
        used.append((sp, y, y + h, x, x + w))
    tall = ATLAS // len(BARKS)
    for i, sp in enumerate(BARKS):  # kora: wycinek 256 × 682 px, na wysokość ok. 1/2 tekstury skanu
        me = bpy.data.meshes.new("bark")
        x0, x1, y0, y1 = (v * unit for v in (ATLAS - BARK_W, ATLAS, i * tall, (i + 1) * tall))
        me.from_pydata([(x0, y0, 0), (x1, y0, 0), (x1, y1, 0), (x0, y1, 0)], [], [(0, 1, 2, 3)])
        u, v = 0.36, 0.36 * tall / BARK_W
        me.uv_layers.new(name="UVMap").data.foreach_set("uv", [0.1, 0, 0.1 + u, 0, 0.1 + u, v, 0.1, v])
        o = bpy.data.objects.new("bark", me)
        bpy.context.scene.collection.objects.link(o)
        me.materials.append(next(m for m in bpy.data.materials if m.name == SPECIES[sp]["bark"]))
        objects.append((sp, 1.0, o))
    bpy.context.view_layer.update()

    sources = [list(o.data.materials) for *_, o in objects]
    side = ATLAS * unit
    cam = Matrix.Translation((side / 2, side / 2, 50))
    passes = {}
    for mode in ("color", "normal", "shadow", "light"):
        ready = {}
        for (sp, s, o), mats in zip(objects, sources):
            key = (sp, s, tuple(m.name for m in mats))
            if key not in ready:
                ready[key] = shaders(mode, mats, SPECIES[sp]["shadow"] * s, SPECIES[sp]["through"])
            for i, m in enumerate(ready[key]):
                o.data.materials[i] = m
        n = ATLAS * SUPER
        a = render(os.path.join(TMP, mode + ".exr"), n, n, cam, side, 24, clear=mode != "light", background=1.0 if mode == "light" else 0.0)
        passes[mode] = a
    for *_, o in objects:
        bpy.data.objects.remove(o)

    alpha = passes["color"][..., 3:4]
    # światło, które przeszło przez gałązkę, bez światła, które ją ominęło
    light = np.clip((passes["light"][..., :1] - (1 - alpha)) / np.maximum(alpha, 1e-3), 0, 1)
    normal = passes["normal"][..., :3] * 2 - 1
    normal[..., :2] *= np.where(normal[..., 2:] < 0, -1, 1)  # spód liścia: karta i tak ma jedną stronę
    data = np.concatenate([normal[..., :2] * 0.5 + 0.5, light, alpha, passes["shadow"][..., :1]], -1)
    color = halve_covered(np.concatenate([passes["color"][..., :3], alpha], -1))
    weight = np.maximum(alpha, 1e-3)
    detail = halve(np.concatenate([data[..., :3] * weight, data[..., 4:] * weight, weight], -1))
    detail = detail[..., :4] / detail[..., 4:]

    def tone(region, target, mask):
        c = region[..., :3]
        region[..., :3] = c * np.array(srgb(*target), np.float32) / np.maximum(c[mask].mean(0), 1e-4)

    for sp in SPECIES:
        mask = np.zeros((ATLAS, ATLAS), bool)
        for name, y0, y1, x0, x1 in used:
            if name == sp:
                mask[y0:y1, x0:x1] = True
        rows, cols = np.flatnonzero(mask.any(1)), np.flatnonzero(mask.any(0))
        box = (slice(rows[0], rows[-1] + 1), slice(cols[0], cols[-1] + 1))
        part = color[box].copy()
        tone(part, SPECIES[sp]["color"], mask[box] & (part[..., 3] > 0.5))
        color[box] = np.where(mask[box][..., None], part, color[box])
        # w gęstych pędzlach igieł cień wychodzi dużo ciemniejszy niż na liściach; najjaśniejsze miejsca mają być odsłonięte
        shadow = detail[..., 3]
        shadow[mask] = np.clip(shadow[mask] / np.percentile(shadow[mask & (color[..., 3] > 0.5)], 90), 0, 1)
    for i, sp in enumerate(BARKS):
        box = (slice(i * tall, (i + 1) * tall), slice(ATLAS - BARK_W, ATLAS))
        tone(color[box], SPECIES[sp]["bark_color"], np.ones((tall, BARK_W), bool))
        detail[box][..., 2] = 0
        detail[box][..., 3] = 1
    solid = color[..., 3] > 0.35
    color[..., :3] = dilate(color[..., :3], solid, 24)
    detail = dilate(detail, solid, 24)
    print(f"atlas: krycie {solid.mean():.2f}, średnio przechodzi {detail[solid][:, 2].mean():.2f} światła")
    return color, detail


def bark_box(sp):
    i = BARKS.index(sp)
    tall = 1 / len(BARKS)
    m = 4 / ATLAS
    return (1 - BARK_W / ATLAS + m, i * tall + m, 1 - m, (i + 1) * tall - m)


# --- drzewo -----------------------------------------------------------------------------------------------


class Plant:
    """Skan rośliny rozłożony na gałązki, pień i konary; metry gry, nasada w zerze."""

    def __init__(self, name, sp, scale):
        self.name, self.sp, self.scale = name, sp, scale
        self.copies = []  # (numer karty, macierz 3×4)
        self.stems = []  # (oś [k,3], promień [k])
        self.trunk = None


def tube_of(points):
    """Oś i promień rurki z jej wierzchołków, od grubszego końca."""
    far = points[np.argmax(((points - points.mean(0)) ** 2).sum(1))]
    d = np.linalg.norm(points - far, axis=1)
    cuts = np.linspace(0, d.max() + 1e-6, 5)
    mids, radii = [], []
    for a, b in zip(cuts[:-1], cuts[1:]):
        p = points[(d >= a) & (d <= b)]
        if len(p) < 3:
            continue
        c = p.mean(0)
        axis = np.linalg.svd(p - c, full_matrices=False)[2][0]
        mids.append(c)
        radii.append(np.median(np.linalg.norm((p - c) - np.outer((p - c) @ axis, axis), axis=1)))
    if len(mids) < 2:
        return None
    ends = [far, points[np.argmax(d)]]
    mids, radii = np.array([ends[0], *mids, ends[1]]), np.array([radii[0], *radii, radii[-1]])
    if radii[:2].mean() < radii[-2:].mean():
        mids, radii = mids[::-1], radii[::-1]
    return mids, radii


def stems_of(geo):
    """Konary: każdy spójny kawałek to jedna rurka; najpierw najważniejsze."""
    if not len(geo.size):
        return []
    label = geo.parts()
    out = [tube_of(geo.v[label == i]) for i in range(label.max() + 1) if (label == i).sum() > 5]
    out = [t for t in out if t]
    out = [t for t in out if t[1].max() < 0.12 * np.linalg.norm(t[0][-1] - t[0][0])]  # bez kłód i sęków
    return sorted(out, key=lambda t: -np.linalg.norm(t[0][-1] - t[0][0]) * t[1].mean() ** 0.5)


def scan_trees(sp):
    """Czyta drzewa gatunku; zwraca (rośliny, siatki gałązek z pełnego skanu)."""
    s = TREES[sp]
    blend = fetch(s["asset"], "4k", args.cache)
    low = [re.sub("_LOD0$", "", n) + s["copies"] for n in s["twigs"]]
    objs = load_objects(blend, [*s["twigs"], *low, *s["trees"].values()])
    twigs = [realize(objs[n]) for n in s["twigs"]]
    parts = [Geo(objs[n].data) for n in low]
    whole = {name: Geo(objs[n].data) for name, n in s["trees"].items()}
    scale = s["top"] / max(np.ptp(g.v[:, 2]) for g in whole.values())
    plants = []
    for name, g in whole.items():
        foot = g.of(s["trunk"]).v
        foot = foot[foot[:, 2] < foot[:, 2].min() + 0.1 * np.ptp(foot[:, 2])]
        move = np.array([-np.median(foot[:, 0]), -np.median(foot[:, 1]), 0]) * scale
        p = Plant(name, sp, scale)
        for k, m in find_copies(g.of(s["leaf"]), parts):
            m = m * scale
            m[:, 3] += move
            p.copies.append((k, m))
        p.trunk = g.of(s["trunk"])
        p.trunk.v = p.trunk.v * scale + move
        wood = g.of(*(s["asset"] + "_" + w for w in s["wood"]))
        wood.v = wood.v * scale + move
        p.stems = stems_of(wood)
        print(f"{name}: {len(p.copies)} gałązek, {len(p.stems)} konarów")
        plants.append(p)
    for o in objs.values():
        o.hide_render = True
    return plants, twigs


def centers_of(copies, cards):
    return np.array([m @ np.append((cards[k].lo + cards[k].hi) / 2, 1) for k, m in copies])


def cut_boughs(plant, cards, twigs, rng, clusters, count=3):
    """Gęste konary: gałązki stojące obok siebie w skanie, w układzie karty (nasada w zerze, wzrost ku +Y)."""
    c = centers_of(plant.copies, cards)
    _, near = kmeans(c, clusters, rng)
    sizes = np.bincount(near)
    out = []
    for i in np.argsort(-sizes)[:: max(1, clusters // 12)][:count]:
        members = [plant.copies[j] for j in np.flatnonzero(near == i)]
        axis = np.mean([m[:, 1] for _, m in members], 0)
        r = frame_of(axis, np.mean([m[:, 2] for _, m in members], 0) + np.array([0, 0, 0.01]))
        g = merged([twigs[k].faces(np.ones(len(twigs[k].size), bool)).moved(m) for k, m in members])
        g.v = g.v @ r / plant.scale
        g.v -= np.array([np.median(g.v[:, 0]), g.v[:, 1].min(), np.median(g.v[:, 2])])
        out.append(g)
    return out


class Crown:
    """Gęstość listowia w siatce sześcianów: z niej wychodzi, ile nieba widać i w którą stronę korona jest najbliżej."""

    def __init__(self, plant, cards):
        pts, w = [], []
        for k, m in plant.copies:
            p = cards[k].points[:: max(1, len(cards[k].points) // 24)]
            pts.append(p @ m[:, :3].T + m[:, 3])
            size = cards[k].hi - cards[k].lo
            w.append(np.full(len(p), size[0] * size[1] * np.linalg.norm(m[:, 0]) ** 2 / len(p)))
        pts, w = np.concatenate(pts), np.concatenate(w)
        self.cell = np.ptp(pts[:, 2]) / 36
        self.lo = pts.min(0) - 3 * self.cell
        n = np.ceil((np.ptp(pts, axis=0)) / self.cell).astype(int) + 7
        grid = np.histogramdd((pts - self.lo) / self.cell, [np.arange(k + 1) for k in n], weights=w)[0]
        for ax in range(3):
            grid = 0.5 * grid + 0.25 * (np.roll(grid, 1, ax) + np.roll(grid, -1, ax))
        self.density = grid / self.cell**2 * 0.3  # ile światła zabiera przejście przez jeden sześcian (alfa zostawia dziury)
        soft = grid
        for _ in range(4):
            for ax in range(3):
                soft = 0.5 * soft + 0.25 * (np.roll(soft, 1, ax) + np.roll(soft, -1, ax))
        self.slope = np.stack(np.gradient(-soft), -1)
        self.mid = (pts.min(0) + pts.max(0)) / 2
        self.half = np.maximum((pts.max(0) - pts.min(0)) / 2, 0.2)

    def at(self, grid, p):
        i = np.floor((p - self.lo) / self.cell).astype(int)
        ok = ((i >= 0) & (i < grid.shape[:3])).all(-1)
        i = np.clip(i, 0, np.array(grid.shape[:3]) - 1)
        got = grid[i[..., 0], i[..., 1], i[..., 2]]
        return got * (ok if grid.ndim == 3 else ok[..., None])

    def sky(self, p):
        """Średnia widoczność nieba z punktów `p`, 0..1."""
        total, weight = np.zeros(len(p)), 0
        for up in (0.1, 0.45, 0.85):
            for a in range(8 if up < 0.8 else 4):
                turn = 2 * math.pi * (a + up) / (8 if up < 0.8 else 4)
                d = np.array([math.cos(turn) * math.sqrt(1 - up * up), math.sin(turn) * math.sqrt(1 - up * up), up])
                through = np.zeros(len(p))
                for k in range(1, 22):
                    through += self.at(self.density, p + d * self.cell * k)
                total += (0.35 + up) * np.exp(-through)
                weight += 0.35 + up
        return total / weight

    def normal(self, p):
        """Na zewnątrz korony: kula rozciągnięta na jej kształt i wypukłości prawdziwego listowia."""
        ball = (p - self.mid + np.array([0, 0, 0.3 * self.half[2]])) / self.half
        ball /= np.maximum(np.linalg.norm(ball, axis=1, keepdims=True), 1e-3)
        lump = self.at(self.slope, p)
        lump = lump / np.maximum(np.linalg.norm(lump, axis=1, keepdims=True), 1e-9)
        n = ball + 0.8 * lump + np.array([0, 0, 0.25])
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-3)


class Builder:
    def __init__(self, plant, crown, height, reach):
        self.plant, self.crown, self.height, self.reach = plant, crown, height, reach
        self.v, self.f, self.uv, self.leaf, self.n = [], [], [], [], []

    def tris(self):
        return sum(len(f) for f in self.f)

    def grid(self, p, uv, leaf, normal=None, wrap=False):
        """`p`: [wiersze, kolumny, 3]."""
        rows, cols = p.shape[:2]
        base = sum(len(v) for v in self.v)
        i = np.arange(rows * cols).reshape(rows, cols) + base
        right = np.roll(i, -1, 1) if wrap else i[:, 1:]
        left = i if wrap else i[:, :-1]
        a, b, c, d = left[:-1], right[:-1], right[1:], left[1:]
        self.f.append(np.concatenate([np.stack([a, b, c], -1).reshape(-1, 3), np.stack([a, c, d], -1).reshape(-1, 3)]))
        self.v.append(p.reshape(-1, 3))
        self.uv.append(uv.reshape(-1, 2))
        self.leaf.append(leaf.ravel())
        self.n.append(np.full((rows * cols, 3), np.nan) if normal is None else normal.reshape(-1, 3))

    def card(self, card, m, cols, rows, crossed=0.0):
        """`crossed`: grubość drugiej, prostopadłej karty względem szerokości pierwszej (0 = bez niej)."""
        x = np.linspace(card.lo[0], card.hi[0], cols)
        y = np.linspace(card.lo[1], card.hi[1], rows)
        X, Y = np.meshgrid(x, y)
        Z = np.vectorize(card.lift)(X, Y)
        u0, v0, u1, v1 = card.uv
        T = (Y - card.lo[1]) / (card.hi[1] - card.lo[1])
        uv = np.stack([u0 + (u1 - u0) * (X - card.lo[0]) / (card.hi[0] - card.lo[0]), v0 + (v1 - v0) * T], -1)
        mid = (card.lo[0] + card.hi[0]) / 2
        flat = np.stack([X, Y, Z], -1)
        for local in ([flat] + ([np.stack([np.full_like(X, mid), Y, (X - mid) * crossed], -1)] if crossed else [])):
            if local.shape[1] > 2 and local is not flat:
                local, own, leaf = local[:, [0, -1]], uv[:, [0, -1]], T[:, [0, -1]]
            else:
                own, leaf = uv, T
            self.grid(local @ m[:, :3].T + m[:, 3], own, leaf)

    def tube(self, sp, mids, radii, sides, leaf=0.0, length_uv=3.0):
        """Rura; kora odbija się w lustrze dookoła i wzdłuż, więc nie ma szwów."""
        along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(mids, axis=0), axis=1))])
        u0, v0, u1, v1 = bark_box(sp)
        rows, uvs, normals = [], [], []
        ref = np.array([0.3, 1.0, 0.1])
        for i, (c, r) in enumerate(zip(mids, radii)):
            t = mids[min(i + 1, len(mids) - 1)] - mids[max(i - 1, 0)]
            b = frame_of(t, ref)
            a = 2 * math.pi * np.arange(sides) / sides
            out = np.outer(np.cos(a), b[:, 0]) - np.outer(np.sin(a), b[:, 2])
            rows.append(c + out * np.asarray(r).reshape(-1, 1))
            normals.append(out)
            wave = lambda q: np.abs((q + 1) % 2 - 1)  # 0 → 1 → 0
            q = wave(along[i] / length_uv)
            uvs.append(np.stack([u0 + (u1 - u0) * wave(2 * np.arange(sides) / sides), np.full(sides, v0 + (v1 - v0) * q)], 1))
        n = len(rows)
        self.grid(np.array(rows), np.array(uvs), np.full((n, sides), leaf), np.array(normals), wrap=True)

    def finish(self, name, material):
        v, f = np.concatenate(self.v), np.concatenate(self.f)
        n = np.concatenate(self.n)
        bare = np.isnan(n[:, 0])
        n[bare] = self.crown.normal(v[bare])
        sky = self.crown.sky(v)
        side = np.hypot(v[:, 0], v[:, 1])
        flex = np.stack([np.clip(v[:, 2] / self.height, 0, 1) ** 1.6, np.clip(side / self.reach, 0, 1), np.concatenate(self.leaf), np.clip(0.12 + 1.05 * sky, 0, 1)], 1)
        me = bpy.data.meshes.new(name)
        me.from_pydata(v.tolist(), [], f.tolist())
        loops = np.empty(len(me.loops), np.int32)
        me.loops.foreach_get("vertex_index", loops)
        me.uv_layers.new(name="UVMap").data.foreach_set("uv", np.concatenate(self.uv)[loops].astype(np.float32).ravel())
        a = me.color_attributes.new("flex", "FLOAT_COLOR", "POINT")
        a.data.foreach_set("color", flex.astype(np.float32).ravel())
        me.color_attributes.active_color = a
        me.color_attributes.render_color_index = 0
        me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
        me.normals_split_custom_set_from_vertices(n.tolist())
        me.materials.append(material)
        o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(o)
        return o


def trunk_rings(geo, levels, sides):
    """Oś i promienie pnia iglaka na podanych wysokościach."""
    v = geo.v
    height = v[:, 2].max()
    mids, radii, c = [], [], np.zeros(2)
    for z in levels:
        near = v[np.abs(v[:, 2] - max(z, 1.6)) < 0.02 * height]  # niżej skan ma ściółkę i korzenie
        near = near[np.hypot(near[:, 0] - c[0], near[:, 1] - c[1]) < 0.05 * height]
        if len(near) > 6:
            c = np.median(near[:, :2], 0)
            r = float(np.median(np.hypot(*(near[:, :2] - c).T)))
        else:
            r = radii[-1] * 0.5 if radii else 0.2
        r = min(r, radii[-1] if radii else 0.016 * height)
        mids.append([*c, z])
        radii.append(r)
    radii = np.array(radii)
    radii *= 1 + 0.45 * np.exp(-np.maximum(np.array(levels), 0) / 0.35)  # nabiegi korzeni
    return np.array(mids), radii


def add_trunk(b, plant, level):
    sp = plant.sp
    if sp == "broadleaf":  # pień się rozgałęzia: siatka skanu, odchudzona
        o = build("trunk", plant.trunk)
        while o.data.materials:
            o.data.materials.pop()
        select_only(o)
        weld(o, 0.02)
        decimate(o, (520, 200, 90)[level])
        me = o.data
        v = np.array([p.co[:] for p in me.vertices])
        me.calc_loop_triangles()
        f = np.array([t.vertices[:] for t in me.loop_triangles])
        n = np.array([p.normal[:] for p in me.vertices])
        bpy.data.objects.remove(o)
        v[v[:, 2] < 0.25, 2] -= 0.6
        u0, v0, u1, v1 = bark_box(sp)
        turn = np.abs(np.arctan2(n[:, 1], n[:, 0])) / math.pi
        q = np.abs((v[:, 2] / 4 + 1) % 2 - 1)
        base = sum(len(x) for x in b.v)
        b.f.append(f + base)
        b.v.append(v)
        b.uv.append(np.stack([u0 + (u1 - u0) * turn, v0 + (v1 - v0) * q], 1))
        b.leaf.append(np.zeros(len(v)))
        b.n.append(n)
        return
    height = plant.trunk.v[:, 2].max()
    levels = [-0.5, 0.05, 0.6, 3, 6, 9, 12, 15, 18, 21, 24, 27, 30] if level == 0 else [-0.5, 0.4 * height, 0.75 * height] if level == 1 else [-0.5, 0.6 * height]
    levels = [z for z in levels if z < 0.93 * height] + [height * 0.985]
    sides = (8, 5, 3)[level]
    b.tube(sp, *trunk_rings(plant.trunk, levels, sides), sides)


def add_stems(b, stems, sp, count, points, sides=3):
    for mids, radii in stems[:count]:
        pick = np.linspace(0, len(mids) - 1, points).round().astype(int)
        r = radii[pick].copy()
        r[-1] *= 0.35
        b.tube(sp, mids[pick], np.maximum(r, 0.012), sides)


NEAR_TRIS, MID_TRIS, FAR_TRIS = 5900, 2900, 480


def grid_for(card):
    """Kolumny i wiersze karty z bliska: duże gałązki są złożone w daszek, drobne płaskie."""
    size = (card.hi - card.lo)[:2].max() * card.world
    return (3, 2) if size > 1.0 and card.fold else (2, 2)


def near_tree(plant, crown, cards, height, reach, material):
    b = Builder(plant, crown, height, reach)
    add_trunk(b, plant, 0)
    add_stems(b, plant.stems, plant.sp, 46 if plant.sp != "broadleaf" else 60, 4)
    sizes = [grid_for(cards[k]) for k, _ in plant.copies]
    cost = np.array([(c - 1) * (r - 1) * 2 for c, r in sizes])
    area = np.array([np.prod((cards[k].hi - cards[k].lo)[:2]) * np.linalg.norm(m[:, 0]) ** 2 for k, m in plant.copies])
    rng = np.random.default_rng(3)
    # gdy gałązek jest za dużo, odpadają te z ciemnego środka korony
    value = crown.sky(centers_of(plant.copies, cards)) * rng.uniform(0.6, 1, len(cost)) * area**0.25
    order = np.argsort(-value)
    keep = order[np.cumsum(cost[order]) <= NEAR_TRIS - b.tris()]
    grow = min((area.sum() / area[keep].sum()) ** 0.35, 1.25)
    for i in keep:
        k, m = plant.copies[i]
        m = m.copy()
        m[:, :3] *= grow
        b.card(cards[k], m, *sizes[i])
    spare = NEAR_TRIS - b.tris()
    if len(keep) == len(cost):  # rzadkie drzewo: gałązki zdwojone i obrócone wokół własnej osi
        for i in rng.permutation(np.repeat(np.arange(len(cost)), 2)):
            spare -= cost[i]
            if spare < 0:
                break
            k, m = plant.copies[i]
            a = rng.uniform(0.5, 1.1) * rng.choice((-1, 1))
            turn = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
            m = np.c_[m[:, :3] @ turn * rng.uniform(0.8, 1.05), m[:, 3] + rng.normal(0, 0.12, 3)]
            b.card(cards[k], m, *sizes[i])
    print(f"{plant.name}: zostaje {len(keep)} z {len(cost)} gałązek, powiększone {grow:.2f}")
    return b.finish(f"{plant.name}_near", material)


def grouped_tree(plant, crown, cards, boughs, height, reach, material, level, grow):
    """Dalszy poziom: grupa gałązek zastąpiona jednym gęstym konarem na dwóch skrzyżowanych kartach."""
    b = Builder(plant, crown, height, reach)
    add_trunk(b, plant, level)
    if level == 1:
        add_stems(b, plant.stems, plant.sp, 14, 3)
    each = 6 if plant.sp == "fir" else 4
    count = ((MID_TRIS, FAR_TRIS)[level - 1] - b.tris()) // each
    c = centers_of(plant.copies, cards)
    area = np.array([np.prod((cards[k].hi - cards[k].lo)[:2]) * np.linalg.norm(m[:, 0]) ** 2 for k, m in plant.copies])
    rng = np.random.default_rng(11 + level)
    flatten = np.array([1, 1, 1.0 if plant.sp == "broadleaf" else 1.8])  # konary iglaków są płaskie
    _, near = kmeans(c * flatten, count, rng, area)
    for i in np.unique(near):
        members = np.flatnonzero(near == i)
        w = area[members] / area[members].sum()
        mats = np.array([plant.copies[j][1] for j in members])
        center = (c[members] * w[:, None]).sum(0)
        out = np.array([*center[:2], 0]) / max(np.hypot(*center[:2]), 0.1)
        axis = (mats[:, :, 1] * w[:, None]).sum(0) + 0.15 * out
        r = frame_of(axis, (mats[:, :, 2] * w[:, None]).sum(0) + np.array([0, 0, 0.02]))
        card = boughs[int(rng.integers(len(boughs)))]
        own = np.sqrt(area[members].max()) / 2
        # osobna wielkość wzdłuż i w poprzek konaru, ale bez rozciągania igieł ponad miarę
        spread = np.sqrt((((c[members] - center) @ r) ** 2 * w[:, None]).sum(0)) + own * np.array([1, 1, 0.45])
        mean = math.sqrt(spread[0] * spread[1])
        size = np.clip(spread[:2], 0.72 * mean, 1.4 * mean) / ((card.hi - card.lo)[:2] / 2) * grow
        m = np.zeros((3, 4))
        m[:, :3] = r * np.array([*size, size.mean()])
        m[:, 3] = center - m[:, :3] @ ((card.lo + card.hi) / 2)
        thick = float(np.clip(spread[2] / mean, 0.3, 1)) * size[0] / size.mean()
        b.card(card, m, 3 if plant.sp == "fir" else 2, 2, crossed=thick)
    return b.finish(f"{plant.name}_{('mid', 'far')[level - 1]}", material)


# --- krzewy -----------------------------------------------------------------------------------------------


def scan_bush(name):
    s = BUSHES[name]
    blend = fetch(s["asset"], "2k", args.cache)
    objs = load_objects(blend, [s["mesh"], *(n for n, _ in s["sprigs"])])
    rng = np.random.default_rng(5)
    sprigs = [g for n, k in s["sprigs"] for g in cut_sprigs(realize(objs[n]), k, rng)]
    g = realize(objs[s["mesh"]])
    for o in objs.values():
        o.hide_render = True
    g.v -= np.array([np.median(g.v[:, 0]), np.median(g.v[:, 1]), np.percentile(g.v[:, 2], 0.5)])
    plant = Plant(name, name, 1.0)
    leaves = g.of("_leaves")
    plant.leaves = leaves.centers()
    plant.stems = stems_of(g.of(s["asset"]).faces(~np.isin(g.mat, [i for i, m in enumerate(g.mats) if "_leaves" in m.name])))
    print(f"{name}: {len(plant.leaves)} ścian liści, {len(plant.stems)} pędów, {g.v[:, 2].max():.1f} m")
    return plant, sprigs


def bush_mesh(plant, cards, material, level, grow, crown=None):
    """Krzew: kępy liści ze skanu zastąpione gałązkami rosnącymi od środka krzewu na zewnątrz."""
    budget = (1500, 420, 110)[level]
    height = plant.leaves[:, 2].max()
    reach = np.percentile(np.hypot(plant.leaves[:, 0], plant.leaves[:, 1]), 98)
    stems = (24, 6, 0)[level]
    rng = np.random.default_rng(40 + level)
    count = (budget - stems * (18, 6, 0)[level]) // 4
    centers, near = kmeans(plant.leaves, count, rng)
    root = np.array([0, 0, -0.25 * height])
    copies = []
    for i in np.unique(near):
        p = plant.leaves[near == i]
        c = p.mean(0)
        spread = math.sqrt(((p - c) ** 2).sum(1).mean()) + 0.04 * height
        axis = (c - root) / np.linalg.norm(c - root) + rng.uniform(-0.25, 0.25, 3)
        k = int(rng.integers(len(cards)))
        half = (cards[k].hi - cards[k].lo)[:2] / 2
        s = grow * spread / math.sqrt(half[0] * half[1])
        turn = rng.uniform(0, 2 * math.pi)
        m = np.zeros((3, 4))
        m[:, :3] = frame_of(axis, np.array([math.cos(turn), math.sin(turn), 0.2])) * s
        m[:, 3] = c - m[:, :3] @ ((cards[k].lo + cards[k].hi) / 2)
        reach_down = c[2] - np.abs(m[2, :3]) @ np.array([*half, half[0]])
        m[2, 3] += max(-0.3 - reach_down, 0)  # gałązki nad ziemią, a nie pod nią
        copies.append((k, m))
    plant.copies = copies
    crown = crown or Crown(plant, cards)
    b = Builder(plant, crown, height, reach)
    add_stems(b, plant.stems, "broadleaf", stems, 4 if level == 0 else 2)
    for k, m in copies:
        b.card(cards[k], m, 2, 2, crossed=1.0)
    return b.finish(f"{plant.name}_{('near', 'mid', 'far')[level]}", material), crown


# --- podgląd, krycie i impostory --------------------------------------------------------------------------


def emission(name, atlas, value):
    """Świeci wartością z `value(tree)`, wycięte alfą atlasu."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    node, link = t.nodes.new, t.links.new
    tex, cut, mix, clear, emi, out = (node(f"ShaderNode{k}") for k in ("TexImage", "Math", "MixShader", "BsdfTransparent", "Emission", "OutputMaterial"))
    tex.image = atlas
    cut.operation = "GREATER_THAN"
    cut.inputs[1].default_value = 0.4
    link(tex.outputs["Alpha"], cut.inputs[0])
    link(cut.outputs[0], mix.inputs[0])
    link(clear.outputs[0], mix.inputs[1])
    link(emi.outputs[0], mix.inputs[2])
    link(mix.outputs[0], out.inputs[0])
    link(value(t, tex), emi.inputs[0])
    return m


def shaded_color(t, tex):
    """Barwa z atlasu przyciemniona tam, gdzie z rośliny nie widać nieba."""
    a, mul = t.nodes.new("ShaderNodeAttribute"), t.nodes.new("ShaderNodeVectorMath")
    a.attribute_name = "flex"
    mul.operation = "SCALE"
    t.links.new(tex.outputs["Color"], mul.inputs[0])
    t.links.new(a.outputs["Alpha"], mul.inputs["Scale"])
    return mul.outputs[0]


def attribute(name):
    def value(t, _):
        a = t.nodes.new("ShaderNodeAttribute")
        a.attribute_name = name
        return a.outputs["Color"]

    return value


def height_above_frame(t, _):
    """Wysokość punktu nad płaszczyzną klatki, 0..1 (w scenie klatek kamera patrzy wzdłuż −Z)."""
    g, x, add = t.nodes.new("ShaderNodeNewGeometry"), t.nodes.new("ShaderNodeSeparateXYZ"), t.nodes.new("ShaderNodeMath")
    add.inputs[1].default_value = 0.5
    t.links.new(g.outputs["Position"], x.inputs[0])
    t.links.new(x.outputs["Z"], add.inputs[0])
    return add.outputs[0]


def row_picture(objects, material, px_per_m, samples=8):
    """Rośliny w rzędzie, widok z boku; zwraca (obraz, granice kolumn w pikselach)."""
    hidden = {o: o.hide_render for o in bpy.context.scene.objects}
    for o in hidden:
        o.hide_render = True
    x, cols, h = 0.0, [], 0.0
    for o in objects:
        lo, hi = np.array(o.bound_box).min(0), np.array(o.bound_box).max(0)
        o.location = (x - lo[0] + 0.5, 0, 0)
        cols.append((x, x + hi[0] - lo[0] + 1))
        x = cols[-1][1]
        h = max(h, hi[2])
        o.hide_render = False
        o.data.materials[0] = material
    w, ht = math.ceil(x * px_per_m / 2) * 2, math.ceil((h + 0.5) * px_per_m / 2) * 2
    cam = Matrix.Translation((x / 2, -200, ht / px_per_m / 2)) @ Matrix.Rotation(math.pi / 2, 4, "X")
    a = render(os.path.join(TMP, "row.exr"), w, ht, cam, max(w, ht) / px_per_m, samples)
    for o, was in hidden.items():
        o.hide_render = was
    for o in objects:
        o.location = (0, 0, 0)
    return a, [(int(p * px_per_m), int(q * px_per_m)) for p, q in cols]


def coverage(objects, material, px_per_m=10):
    """Dla każdej rośliny: ile zasłania i jak jasna jest jej zasłaniająca część."""
    a, cols = row_picture(objects, material, px_per_m)
    seen = np.array([a[:, p:q, 3].sum() for p, q in cols])
    return seen, np.array([(a[:, p:q, :3].mean(-1) * a[:, p:q, 3]).sum() for p, q in cols]) / seen


def match_coverage(make, near, material, start):
    """Dobiera wielkość kart dalszego poziomu tak, żeby roślina z boku zasłaniała tyle samo co z bliska, i wyrównuje jasność."""
    want, bright = coverage(near, material)
    grow = np.full(len(near), start)
    for step in range(4):
        objs = [make(i, g) for i, g in enumerate(grow)]
        seen, light = coverage(objs, material)
        ratio = want / seen
        if step == 3 or np.abs(ratio - 1).max() < 0.03:
            print("krycie względem bliskiego:", (1 / ratio).round(2), "powiększenie:", grow.round(2), "jasność:", (light / bright).round(2))
            for o, k in zip(objs, bright / light):
                a = np.empty(len(o.data.vertices) * 4, np.float32)
                o.data.color_attributes["flex"].data.foreach_get("color", a)
                a[3::4] = np.clip(a[3::4] * k, 0, 1)
                o.data.color_attributes["flex"].data.foreach_set("color", a)
            return objs
        for o in objs:
            bpy.data.objects.remove(o)
        grow = np.clip(grow * ratio**0.8, 0.5, 3)


def render_impostors(trees, atlas):
    """Wszystkie klatki naraz: obrócone kopie na siatce, jedna kamera, trzy przebiegi (barwa, normalne, głębia)."""
    rows = math.ceil(len(trees) * len(ELEVATIONS_DEG) * AZIMUTHS / FRAME_COLS)
    hidden = [o for o in bpy.context.scene.objects if not o.hide_render]
    for o in hidden:
        o.hide_render = True
    copies = []
    for t, o in enumerate(trees):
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
                az, el = 2 * math.pi * a / AZIMUTHS, math.radians(elev)
                d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
                right = Vector((math.cos(az), math.sin(az), 0))
                view = Matrix((right, d.cross(right), d)).to_4x4()
                c = bpy.data.objects.new("i", me)
                c.matrix_world = Matrix.Translation((col + 0.5, rows - row - 0.5, 0)) @ Matrix.Scale(1 / o["frameM"], 4) @ view @ mid
                bpy.context.scene.collection.objects.link(c)
                copies.append(c)
    cam = Matrix.Translation((FRAME_COLS / 2, rows / 2, 20))
    passes = []
    for name, value in (("i_color", shaded_color), ("i_normal", attribute("ndir")), ("i_depth", height_above_frame)):
        m = emission(name, atlas, value)
        for o in trees:
            o.data.materials[0] = m
        passes.append(render(os.path.join(TMP, name + ".exr"), FRAME_COLS * FRAME_PX, rows * FRAME_PX, cam, max(FRAME_COLS, rows), 48))
    for c in copies:
        bpy.data.objects.remove(c)
    for o in trees:
        o.data.color_attributes.remove(o.data.color_attributes["ndir"])
    for o in hidden:
        o.hide_render = False
    return passes


# --- zapis ------------------------------------------------------------------------------------------------


def export(objs, path, material):
    for o in objs:
        o.data.materials[0] = material
        o.location = (0, 0, 0)
        o.data.color_attributes.active_color = o.data.color_attributes["flex"]
    select_only(*objs)
    bpy.ops.export_scene.gltf(
        filepath=path,
        use_selection=True,
        export_yup=True,
        export_animations=False,
        export_extras=True,
        export_vertex_color="ACTIVE",
        export_active_vertex_color_when_no_material=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=13,
        export_draco_normal_quantization=8,
        export_draco_texcoord_quantization=12,
        export_draco_color_quantization=8,
    )
    print(f"{os.path.basename(path)}: {os.path.getsize(path) // 1024} KB, {sum(tri_count(o) for o in objs)} trójkątów")


def picture(path, linear):
    """Podgląd PNG na szarym tle; `linear`: wiersz 0 = dół."""
    a = np.clip(linear[..., 3:4], 0, 1)
    img = np.concatenate([to_srgb(linear[..., :3]) * a + 0.62 * (1 - a), np.ones_like(a)], -1)
    im = bpy.data.images.new("p", img.shape[1], img.shape[0])
    im.pixels.foreach_set(img.astype(np.float32).ravel())
    im.filepath_raw, im.file_format = path, "PNG"
    im.save()


def main():
    bpy.ops.wm.read_homefile(use_empty=True)
    os.makedirs(OUT, exist_ok=True)
    plants, sprigs = {}, {}
    rng = np.random.default_rng(21)
    for sp, s in TREES.items():
        plants[sp], twigs = scan_trees(sp)
        cards = [Card(g, s["px"]) for g in twigs]
        boughs = cut_boughs(plants[sp][0], cards, twigs, rng, s["clusters"])
        sprigs[sp] = [*zip(twigs, cards), *((g, Card(g, s["px"] * s["bough_px"])) for g in boughs)]
        for _, c in sprigs[sp]:
            c.world, c.fold = plants[sp][0].scale, sp != "broadleaf"
    for name in BUSHES:
        plant, cut = scan_bush(name)
        plants[name] = [plant]
        sprigs[name] = [(g, Card(g, BUSHES[name]["px"])) for g in cut]
        for _, c in sprigs[name]:
            c.world, c.fold = 1.0, False

    saved = os.path.join(args.cache, "flora-atlas.pickle")
    if args.reuse and os.path.exists(saved):
        with open(saved, "rb") as f:
            color, detail, uvs = pickle.load(f)
        for sp, items in sprigs.items():
            for (_, c), uv in zip(items, uvs[sp]):
                c.uv = uv
    else:
        color, detail = bake_atlas(sprigs)
        with open(saved, "wb") as f:
            pickle.dump((color, detail, {sp: [c.uv for _, c in items] for sp, items in sprigs.items()}), f)

    atlas = bpy.data.images.new("atlas", ATLAS, ATLAS, alpha=True, float_buffer=True, is_data=True)
    atlas.pixels.foreach_set(color.astype(np.float32).ravel())
    atlas.alpha_mode = "CHANNEL_PACKED"
    atlas.pack()
    look = emission("look", atlas, shaded_color)
    plain = bpy.data.materials.new("flora")

    near, mid, far = [], [], []
    trees = [p for sp in TREES for p in plants[sp]]
    crowns, sizes = {}, {}
    for p in trees:
        cards = [c for _, c in sprigs[p.sp]][: len(TREES[p.sp]["twigs"])]
        crowns[p.name] = Crown(p, cards)
        c = centers_of(p.copies, cards)
        sizes[p.name] = (float(c[:, 2].max()) + 0.5, float(np.percentile(np.hypot(c[:, 0], c[:, 1]), 98)))
        near.append(near_tree(p, crowns[p.name], cards, *sizes[p.name], look))

    def grouped(level):
        def make(i, grow):
            p = trees[i]
            cards = [c for _, c in sprigs[p.sp]]
            n = len(TREES[p.sp]["twigs"])
            return grouped_tree(p, crowns[p.name], cards[:n], cards[n:], *sizes[p.name], look, level, grow)

        return make

    mid = match_coverage(grouped(1), near, look, 1.1)
    far = match_coverage(grouped(2), near, look, 1.1)

    bushes = [plants[n][0] for n in BUSHES]
    bush_near, bush_crowns = [], []
    for p in bushes:
        o, crown = bush_mesh(p, [c for _, c in sprigs[p.sp]], look, 0, 2.0)
        bush_near.append(o)
        bush_crowns.append(crown)
    bush_rest = [match_coverage(lambda i, g, lv=lv: bush_mesh(bushes[i], [c for _, c in sprigs[bushes[i].sp]], look, lv, g, bush_crowns[i])[0], bush_near, look, 1.6) for lv in (1, 2)]

    for group in (near, mid, far, bush_near, *bush_rest):
        for o in group:
            v = np.array([p.co[:] for p in o.data.vertices])
            height, width = float(v[:, 2].max()), 2 * float(np.hypot(v[:, 0], v[:, 1]).max())
            # najwyższy rzut klatki: wysokość · cos + szerokość · sin kąta kamery
            need = max(height * math.cos(math.radians(e)) + width * math.sin(math.radians(e)) for e in ELEVATIONS_DEG)
            o["heightM"], o["frameM"] = round(height, 3), round(max(need, width) * 1.03, 3)
            print(f"{o.name}: {tri_count(o)} trójkątów, {height:.1f} m, korona {width:.1f} m")

    if args.preview:
        for name, group, px in (("near", near, 24), ("mid", mid, 24), ("far", far, 24), ("bushes", [*bush_near, *bush_rest[0], *bush_rest[1]], 60)):
            picture(os.path.join(args.preview, f"flora-{name}.png"), row_picture(group, look, px, 24)[0] * np.array([1.6, 1.6, 1.6, 1]))

    shown = render_impostors(near, atlas)
    solid = shown[0][..., 3] > 0.25
    paint = np.concatenate([to_srgb(dilate(shown[0][..., :3], solid, 12)), shown[0][..., 3:4]], -1)
    shape = dilate(np.concatenate([shown[1][..., :3], shown[2][..., :1]], -1), solid, 12)
    if args.preview:
        picture(os.path.join(args.preview, "flora-impostor.png"), shown[0])

    export(near, os.path.join(OUT, "trees-near-v2.glb"), plain)
    export([*mid, *far], os.path.join(OUT, "trees-v2.glb"), plain)
    export([*bush_near, *bush_rest[0], *bush_rest[1]], os.path.join(OUT, "bushes-v2.glb"), plain)
    save_avif(os.path.join(OUT, "trees-v2-impostor.avif"), paint[::-1], 70)
    save_avif(os.path.join(OUT, "trees-v2-impostor-shape.avif"), shape[::-1], 70)
    small, small_detail = halve_covered(color), halve(detail)
    for label, c, d, quality in (("2k", color, detail, 72), ("1k", small, small_detail, 62)):
        save_avif(os.path.join(OUT, f"flora-v2-color-{label}.avif"), np.concatenate([to_srgb(c[..., :3]), c[..., 3:4]], -1)[::-1], quality)
        save_avif(os.path.join(OUT, f"flora-v2-detail-{label}.avif"), d[::-1], quality - 4)


main()
