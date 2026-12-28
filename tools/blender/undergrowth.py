"""Trawa, paprocie i kamyki (docs/grafika-v3-rtx.md, etap W11) ze skanów Poly Haven (CC0).

    blender --background --python-exit-code 1 --python tools/blender/undergrowth.py [-- --cache <katalog>] [--preview <katalog>]

Skany (ok. 80 MB) skrypt pobiera sam i trzyma poza repo; kamyki powstają z `boulders-v2.glb`. Ok. 25 s. Wynik w `assets/models/undergrowth/`:
  undergrowth-v1.glb          `fern_<a..c>` (liście jako wygięte paski) i `stone_<a..d>` (dłuższy bok 1 m, tekstury `boulders-v2-*`)
  undergrowth-v1-color.avif   barwa sRGB i alfa wycięcia
  undergrowth-v1-detail.avif  RG normalna karty (Y w górę obrazu), B przepuszczanie światła, alfa własny cień

Atlas 2048 × 1536: u góry 4 × 4 pola po 512 × 256 px (karta trawy 1 × 0,5 m widziana z boku, korzenie na dolnej krawędzi); wiersze:
łąka, wysoka trawa, kwiaty, wydmy. Pod nimi pięć liści paproci. Karty ustawia gra (`undergrowth-layout.ts`).
"""

import argparse
import math
import os
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from planekit import decimate, dilate, select_only, srgb, to_srgb, tri_count  # noqa: E402
from scankit import CACHE, Geo, build, fetch, halve, halve_covered, load_objects, merged, realize, render, save_avif, shaders  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
OUT = os.path.join(ROOT, "assets", "models", "undergrowth")
TMP = tempfile.mkdtemp(prefix="undergrowth-")
ap = argparse.ArgumentParser()
ap.add_argument("--cache", default=CACHE, help="katalog na skany")
ap.add_argument("--preview", help="katalog na podglądy")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])

W, H = 2048, 1536
CELL = (512, 256)
MARGIN = 4  # pusty brzeg pola [px]
PX_PER_M = CELL[0]  # karta ma metr szerokości
UNIT = 0.01  # piksel atlasu w metrach sceny
SUPER = 2
# Średnia barwa zieleni w każdym wierszu; gra dzieli przez nią i mnoży przez barwę gruntu (`CARD_MEAN` w undergrowth-material.ts).
MEAN = {"meadow": (76, 86, 40), "tall": (84, 90, 44), "flowers": (76, 86, 40), "dune": (118, 112, 72)}

M1, M2 = "grass_medium_01", "grass_medium_02"
LOW = [(M1, f"_large_{k}_LOD0", 2.0) for k in "abc"] + [(M1, f"_mid_{k}_LOD0", 1.7) for k in "abc"] + [(M2, "_b", 1.6), (M2, "_c", 1.4)]
TALL = [(M1, f"_tall_{k}_LOD0", 1.4) for k in "abc"] + [(M2, "_e", 1.05), (M2, "_d", 1.4), (M1, "_mid_a_LOD0", 1.8)]
# wiersz: dla każdej kolumny (kępki tła, ile), (kępki dodatkowe, ile)
ROWS = {
    "meadow": [((LOW, 13), None)] * 4,
    "tall": [((LOW, 6), (TALL, 12))] * 4,
    "flowers": [
        ((LOW, 9), ([("celandine_01", f"_{k}_LOD0", 1.7) for k in "abcde"], 6)),
        ((LOW, 9), ([("flower_ursinia", f"_{k}_LOD0", 2.0) for k in "abc"], 2)),
        ((LOW, 8), ([("flower_heliophila", "_small_LOD0", 1.5)], 4)),
        ((LOW, 9), ([("dandelion_01", f"_{k}_LOD0", 2.1) for k in "abc"], 3)),
    ],
    "dune": [(([(M1, f"_tall_{k}_LOD0", 1.45) for k in "abc"] + [(M2, "_e", 1.1), (M1, "_mid_b_LOD0", 2.0)], 17), None)] * 4,
}
THROUGH = 0.72
SHADOW_M = 0.07  # zasięg własnego cienia [m karty]
FERNS = {"fern_a": ("fern_02_b", 13), "fern_b": ("fern_02_c", 12), "fern_c": ("fern_02_a", 7)}
FERN_SCALE = 1.35
FERN_ROWS = (0.0, 0.34, 0.7, 1.0)  # które przekroje liścia zostają
STONE_TRIS = 36


def load_scans():
    """Wszystkie potrzebne kępki; słownik (skan, końcówka nazwy) → siatka z nasadą w zerze."""
    wanted = {}
    for cells in ROWS.values():
        for cell in cells:
            for part in cell:
                for asset, name, _ in part[0] if part else []:
                    wanted.setdefault(asset, set()).add(name)
    out = {}
    for asset, names in sorted(wanted.items()):
        names = sorted(names)
        objs = load_objects(fetch(asset, "2k", args.cache, maps=("_diff", "_alpha", "_nor_gl")), [asset + n for n in names])
        for n in names:
            o = objs[asset + n]
            g = realize(o)
            g.v -= np.array([np.median(g.v[:, 0]), np.median(g.v[:, 1]), 0])
            out[asset, n] = g
            o.hide_render = True
    return out


def grass_card(scans, parts, rng):
    """Karta: kępki rozstawione w pasku metr na 0,24 m, obrócone tak, że wzrost idzie w górę obrazu, a głębokość ku kamerze."""
    high = (CELL[1] - 2 * MARGIN) / PX_PER_M
    wide = (CELL[0] - 2 * MARGIN) / PX_PER_M
    placed = []
    for part in parts:
        if not part:
            continue
        kinds, count = part
        for i in range(count):
            asset, name, size = kinds[rng.integers(len(kinds))]
            g = scans[asset, name]
            turn, size = rng.uniform(0, 2 * math.pi), size * rng.uniform(0.75, 1.15)
            c, s = math.cos(turn), math.sin(turn)
            v = (g.v @ np.array([[c, s, 0], [-s, c, 0], [0, 0, 1]])) * size
            v *= min(1, high / v[:, 2].max(), wide / np.ptp(v[:, 0]))
            lo, hi = -v[:, 0].min(), wide - v[:, 0].max()
            x = lo + (hi - lo) * np.clip((i + rng.uniform(0.1, 0.9)) / count, 0, 1)
            keep = v[g.corner[g.start], 2] > -0.02  # korzenie zostają pod ziemią
            copy = g.faces(keep)
            u = v[np.unique(g.corner[np.repeat(keep, g.size)])]
            copy.v = np.stack([u[:, 0] + x, np.maximum(u[:, 2], 0), -u[:, 1] + rng.uniform(-0.12, 0.12)], 1)
            placed.append(copy)
    return merged(placed)


def fern_strips():
    """Liście paproci: (przekroje [k, 2, 3], UV przekrojów w skanie, numer obrazu liścia) dla każdej rośliny i pola obrazów w skanie."""
    names = sorted({n for n, _ in FERNS.values()} | {"fern_02_d"})
    objs = load_objects(fetch("fern_02", "2k", args.cache, maps=("_diff", "_alpha", "_nor_gl")), names)
    boxes, plants = {}, {}
    for name in names:
        g = Geo(objs[name].data)
        label = g.parts()
        uv = np.zeros((len(g.v), 2), np.float32)
        uv[g.corner] = g.uv
        strips = []
        for i in range(label.max() + 1):
            k = np.flatnonzero(label == i)
            rows = np.unique(uv[k, 1].round(3))
            key = round(float(uv[k, 0].min()), 2)
            lo, hi = uv[k].min(0), uv[k].max(0)
            box = boxes.setdefault(key, [lo, hi])
            box[0], box[1] = np.minimum(box[0], lo), np.maximum(box[1], hi)
            near, far = (np.linalg.norm(g.v[k][np.abs(uv[k, 1] - r) < 2e-3].mean(0)) for r in (rows[0], rows[-1]))
            if near > far:
                rows = rows[::-1]
            at, tex = [], []
            for t in FERN_ROWS:
                r = k[np.abs(uv[k, 1] - rows[round(t * (len(rows) - 1))]) < 2e-3]
                ends = r[np.argmin(uv[r, 0])], r[np.argmax(uv[r, 0])]
                at.append(g.v[list(ends)])
                tex.append(uv[list(ends)])
            strips.append((np.array(at), np.array(tex), key))
        plants[name] = strips
        objs[name].hide_render = True
    return plants, boxes, objs[names[0]].data.materials[0]


def bake(cards, boxes, leaf):
    """Renderuje atlas; zwraca (barwa, dane, pola liści w UV atlasu). Wiersz 0 = dół."""
    objects = []  # (obiekt, wyschnięta)
    for (row, col), (kind, geo) in cards.items():
        s = PX_PER_M * UNIT
        o = build("card", geo)
        o.scale = (s, s, s)
        o.location = ((col * CELL[0] + MARGIN) * UNIT, (H - (row + 1) * CELL[1] + MARGIN) * UNIT, 0)
        objects.append((o, kind == "dune"))
    places = {}
    tall = (H - 4 * CELL[1]) // 3
    for i, (key, (lo, hi)) in enumerate(sorted(boxes.items())):  # liść leży poziomo: wzdłuż obrazu idzie jego V
        k = min((W / 2 - 14) / (hi[1] - lo[1]), (tall - 12) / (hi[0] - lo[0]))
        x0, y0 = (i % 2) * W / 2 + 7, (i // 2) * tall + 6
        x1, y1 = x0 + (hi[1] - lo[1]) * k, y0 + (hi[0] - lo[0]) * k
        me = bpy.data.meshes.new("frond")
        me.from_pydata([(x * UNIT, y * UNIT, 0) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))], [], [(0, 1, 2, 3)])
        # U skanu rośnie w dół obrazu, żeby liść był obrócony, a nie odbity
        me.uv_layers.new(name="UVMap").data.foreach_set("uv", [hi[0], lo[1], hi[0], hi[1], lo[0], hi[1], lo[0], lo[1]])
        me.materials.append(leaf)
        o = bpy.data.objects.new("frond", me)
        bpy.context.scene.collection.objects.link(o)
        objects.append((o, False))
        places[key] = (lo, k, x0, y1)
    bpy.context.view_layer.update()

    sources = [list(o.data.materials) for o, _ in objects]
    cam = Matrix.Translation((W * UNIT / 2, H * UNIT / 2, 50))
    passes = {}
    for mode in ("color", "normal", "shadow", "light"):
        ready = {}
        for (o, dry), mats in zip(objects, sources):
            for i, m in enumerate(mats):
                if (m.name, dry) not in ready:
                    ready[m.name, dry] = shaders(mode, [m], SHADOW_M * PX_PER_M * UNIT, THROUGH, dry)[0]
                o.data.materials[i] = ready[m.name, dry]
        light = mode == "light"
        passes[mode] = render(os.path.join(TMP, mode + ".exr"), W * SUPER, H * SUPER, cam, W * UNIT, 24, clear=not light, background=float(light))
    for o, _ in objects:
        bpy.data.objects.remove(o)

    alpha = passes["color"][..., 3:4]
    weight = np.maximum(alpha, 1e-3)
    light = np.clip((passes["light"][..., :1] - (1 - alpha)) / weight, 0, 1)
    normal = passes["normal"][..., :3] * 2 - 1
    normal[..., :2] *= np.where(normal[..., 2:] < 0, -1, 1)  # spód źdźbła: karta i tak ma jedną stronę
    data = np.concatenate([normal[..., :2] * 0.5 + 0.5, light, passes["shadow"][..., :1]], -1)
    color = halve_covered(np.concatenate([passes["color"][..., :3], alpha], -1))
    detail = halve(np.concatenate([data * weight, weight], -1))
    detail = detail[..., :4] / detail[..., 4:]

    def tone(box, target):
        part, solid = color[box], color[box][..., 3] > 0.5
        green = solid & (part[..., 1] > part[..., 2] * 1.3) & (part[..., 1] > 0.75 * part[..., 0])  # bez płatków
        part[..., :3] *= np.array(srgb(*target), np.float32) / part[green][:, :3].mean(0)
        shadow = detail[box][..., 3]
        shadow[...] = np.clip(shadow / np.percentile(shadow[solid], 90), 0, 1)
        print(f"  krycie {solid.mean():.2f}, zieleń {green.sum() / solid.sum():.2f}, przepuszcza {detail[box][..., 2][solid].mean():.2f}")

    for row, kind in enumerate(ROWS):
        for col in range(4):
            tone((slice(H - (row + 1) * CELL[1], H - row * CELL[1]), slice(col * CELL[0], (col + 1) * CELL[0])), MEAN[kind])
    tone((slice(0, H - 4 * CELL[1]), slice(0, W)), (62, 82, 34))
    solid = color[..., 3] > 0.35
    color[..., :3] = dilate(color[..., :3], solid, 24)
    return color, dilate(detail, solid, 24), places


def fern_mesh(name, strips, count, places, material):
    """Najwyżej `count` największych liści, każdy jako pasek z czterech przekrojów."""
    strips = sorted(strips, key=lambda s: -np.linalg.norm(s[0][-1].mean(0) - s[0][0].mean(0)))[:count]
    verts, faces, uvs, normals = [], [], [], []
    for at, tex, key in strips:
        lo, k, x0, y1 = places[key]
        first = len(verts)
        side = at[:, 1] - at[:, 0]
        along = np.gradient(at.mean(1), axis=0)
        n = np.cross(side, along)
        n *= np.where(n[:, 2:] < 0, -1, 1)
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6)
        for r in range(len(at)):
            for s in (0, 1):
                verts.append(at[r, s] * FERN_SCALE)
                uvs.append(((x0 + (tex[r, s, 1] - lo[1]) * k) / W, (y1 - (tex[r, s, 0] - lo[0]) * k) / H))
                m = n[r] + np.array([0, 0, 0.5])
                normals.append(m / np.linalg.norm(m))
        faces += [(first + 2 * r, first + 2 * r + 1, first + 2 * r + 3, first + 2 * r + 2) for r in range(len(at) - 1)]
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    corner = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get("vertex_index", corner)
    me.uv_layers.new(name="UVMap").data.foreach_set("uv", np.array(uvs, np.float32)[corner].ravel())
    me.normals_split_custom_set_from_vertices([tuple(v) for v in normals])
    me.materials.append(material)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def stones(material):
    """Kamyki z dalekich poziomów głazów: dłuższy bok 1 m, jedna trzecia wysokości w gruncie."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, "assets", "models", "trees", "boulders-v2.glb"))
    out = []
    for o in sorted(set(bpy.data.objects) - before, key=lambda o: o.name):
        if o.type != "MESH" or not o.name.endswith("_far"):
            o.hide_render = True
            continue
        me = o.data
        me.transform(o.matrix_world)
        o.matrix_world.identity()
        v = np.array([p.co[:] for p in me.vertices])
        low, high = v.min(0), v.max(0)
        size = (high - low)[:2].max()
        me.transform(Matrix.Scale(1 / size, 4) @ Matrix.Translation((-(low[0] + high[0]) / 2, -(low[1] + high[1]) / 2, -(low[2] + 0.33 * (high[2] - low[2])))))
        decimate(o, STONE_TRIS)
        me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
        o.name = me.name = "stone_" + o.name.split("_")[1]
        me.materials.clear()
        me.materials.append(material)
        out.append(o)
    return out


def main():
    bpy.ops.wm.read_homefile(use_empty=True)
    os.makedirs(OUT, exist_ok=True)
    rng = np.random.default_rng(11)
    scans = load_scans()
    cards = {(r, c): (kind, grass_card(scans, parts, rng)) for r, (kind, cells) in enumerate(ROWS.items()) for c, parts in enumerate(cells)}
    plants, boxes, leaf = fern_strips()
    color, detail, places = bake(cards, boxes, leaf)

    plain = bpy.data.materials.new("undergrowth")
    parts = [fern_mesh(name, plants[scan], count, places, plain) for name, (scan, count) in FERNS.items()] + stones(plain)
    for o in parts:
        print(f"{o.name}: {tri_count(o)} trójkątów, {[round(x, 2) for x in o.dimensions]} m")
    select_only(*parts)
    path = os.path.join(OUT, "undergrowth-v1.glb")
    bpy.ops.export_scene.gltf(
        filepath=path,
        use_selection=True,
        export_yup=True,
        export_animations=False,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=12,
        export_draco_normal_quantization=8,
        export_draco_texcoord_quantization=12,
    )
    print(f"undergrowth-v1.glb: {os.path.getsize(path) // 1024} KB")
    paint = np.concatenate([to_srgb(color[..., :3]), color[..., 3:4]], -1)
    save_avif(os.path.join(OUT, "undergrowth-v1-color.avif"), paint[::-1], 72)
    save_avif(os.path.join(OUT, "undergrowth-v1-detail.avif"), detail[::-1], 66)
    if args.preview:
        a = paint[..., 3:4]
        shown = np.concatenate([paint[..., :3] * a + 0.62 * (1 - a), np.ones_like(a)], -1)
        for name, img in (("undergrowth-atlas.png", shown), ("undergrowth-dane.png", np.concatenate([detail[..., 2:3], detail[..., 3:4], detail[..., :1], np.ones_like(a)], -1))):
            im = bpy.data.images.new("p", W, H)
            im.pixels.foreach_set(img.astype(np.float32).ravel())
            im.filepath_raw, im.file_format = os.path.join(args.preview, name), "PNG"
            im.save()


main()
