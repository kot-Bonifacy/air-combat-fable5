"""Skany Poly Haven (CC0) jako źródło modeli: pobieranie poza repo, odczyt siatek i gałązek, zapis AVIF.

Korzystają z tego `flora.py`, `boulders.py` (docs/grafika-v3-rtx.md, etap W9) i `undergrowth.py` (W11).
"""

import hashlib
import json
import os
import tempfile
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import bpy
import numpy as np
import OpenImageIO as oiio

AGENT = {"User-Agent": "texture-fetch/1.0"}
CACHE = os.path.join(tempfile.gettempdir(), "air-combat-scans")


def _download(entry, path):
    for _ in range(3):
        if os.path.exists(path):
            with open(path, "rb") as f:
                if hashlib.file_digest(f, "md5").hexdigest() == entry["md5"]:
                    return
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with urllib.request.urlopen(urllib.request.Request(entry["url"], headers=AGENT), timeout=900) as r, open(path, "wb") as f:
            while chunk := r.read(1 << 20):
                f.write(chunk)
    raise SystemExit(f"{path}: suma kontrolna się nie zgadza")


def fetch(asset, res, cache, maps=("_diff", "_alpha", "_nor_gl", "_rough")):
    """Ścieżka pliku .blend skanu; pobiera go razem z potrzebnymi teksturami (`maps`)."""
    folder = os.path.join(cache, asset)
    blend = os.path.join(folder, asset + ".blend")
    with urllib.request.urlopen(urllib.request.Request(f"https://api.polyhaven.com/files/{asset}", headers=AGENT), timeout=60) as r:
        entry = json.load(r)["blend"][res]["blend"]
    jobs = [(entry, blend)]
    jobs += [(e, os.path.join(folder, p)) for p, e in entry["include"].items() if any(m in p for m in maps) and "_trunk_" not in p]
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(lambda j: _download(*j), jobs))
    return blend


def load_objects(blend, names):
    """Dołącza obiekty o podanych nazwach do sceny; słownik nazwa → obiekt."""
    with bpy.data.libraries.load(blend) as (src, dst):
        missing = set(names) - set(src.objects)
        if missing:
            raise SystemExit(f"{blend}: brak {sorted(missing)}")
        dst.objects = list(names)
    for o in dst.objects:
        bpy.context.scene.collection.objects.link(o)
        o.matrix_world.identity()
    bpy.context.view_layer.update()
    return dict(zip(names, dst.objects))


def read(coll, attr, n, kind=np.float32):
    a = np.empty(len(coll) * n, kind)
    coll.foreach_get(attr, a)
    return a.reshape(-1, n) if n > 1 else a


class Geo:
    """Siatka w tablicach: wierzchołki, ściany (indeksy w rogach i długości), UV rogów i materiał ścian."""

    def __init__(self, me, matrix=None):
        self.v = read(me.vertices, "co", 3)
        if matrix is not None:
            m = np.array(matrix, np.float32)
            self.v = self.v @ m[:3, :3].T + m[:3, 3]
        self.corner = read(me.loops, "vertex_index", 1, np.int32)
        self.size = read(me.polygons, "loop_total", 1, np.int32)
        self.start = np.concatenate([[0], np.cumsum(self.size)[:-1]]).astype(np.int32)
        self.mat = read(me.polygons, "material_index", 1, np.int32)
        self.mats = list(me.materials)
        uv = me.attributes.get("UVMap") or (me.uv_layers.active and me.attributes.get(me.uv_layers.active.name))
        # część skanów trzyma UV jako zwykły wektor zamiast warstwy UV
        self.uv = read(uv.data, "vector", 2 if uv.data_type == "FLOAT2" else 3)[:, :2] if uv else np.zeros((len(self.corner), 2), np.float32)

    def faces(self, keep):
        """Ta sama siatka tylko ze ścianami `keep` (maska) i bez zbędnych wierzchołków."""
        g = object.__new__(Geo)
        corners = np.repeat(keep, self.size)
        used, g.corner = np.unique(self.corner[corners], return_inverse=True)
        g.v, g.uv = self.v[used], self.uv[corners]
        g.size, g.mat, g.mats = self.size[keep], self.mat[keep], self.mats
        g.start = np.concatenate([[0], np.cumsum(g.size)[:-1]]).astype(np.int32)
        return g

    def of(self, *names):
        """Ściany z materiałów, których nazwa zawiera któryś z napisów."""
        slots = [i for i, m in enumerate(self.mats) if m and any(n in m.name for n in names)]
        return self.faces(np.isin(self.mat, slots))

    def centers(self):
        return np.add.reduceat(self.v[self.corner], self.start) / self.size[:, None]

    def moved(self, matrix):
        m = np.asarray(matrix, np.float32)
        self.v = self.v @ m[:3, :3].T + m[:3, 3]
        return self

    def parts(self):
        """Numer spójnego kawałka każdego wierzchołka."""
        a, b = self.corner, self.corner[np.roll(np.arange(len(self.corner)), -1)]
        last = self.start + self.size - 1
        b = b.copy()
        b[last] = self.corner[self.start]
        label = np.arange(len(self.v))
        while True:
            low = np.minimum(label[a], label[b])
            new = label.copy()
            np.minimum.at(new, a, low)
            np.minimum.at(new, b, low)
            new = new[new]
            if (new == label).all():
                return np.unique(label, return_inverse=True)[1]
            label = new


def merged(geos):
    g = object.__new__(Geo)
    g.mats = []
    for x in geos:
        g.mats += [m for m in x.mats if m not in g.mats]
    shift = np.cumsum([0] + [len(x.v) for x in geos])
    g.v = np.concatenate([x.v for x in geos])
    g.uv = np.concatenate([x.uv for x in geos])
    g.corner = np.concatenate([x.corner + s for x, s in zip(geos, shift)]).astype(np.int32)
    g.size = np.concatenate([x.size for x in geos])
    g.mat = np.concatenate([np.array([g.mats.index(m) for m in x.mats] or [0], np.int32)[x.mat] for x in geos])
    g.start = np.concatenate([[0], np.cumsum(g.size)[:-1]]).astype(np.int32)
    return g


def realize(o):
    """Obiekt po modyfikatorach razem ze wszystkim, co rozstawiły jego węzły geometrii."""
    found = []
    for inst in bpy.context.evaluated_depsgraph_get().object_instances:
        owner = inst.parent if inst.is_instance else inst.object
        if owner is None or owner.original != o:
            continue
        try:
            me = inst.object.to_mesh()
        except RuntimeError:
            continue
        if me and len(me.polygons):
            found.append(Geo(me, inst.matrix_world))
        inst.object.to_mesh_clear()
    return merged(found)


def build(name, geo, materials=None):
    """Obiekt Blendera z tablic."""
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(geo.v))
    me.vertices.foreach_set("co", np.asarray(geo.v, np.float32).ravel())
    me.loops.add(len(geo.corner))
    me.loops.foreach_set("vertex_index", geo.corner)
    me.polygons.add(len(geo.size))
    me.polygons.foreach_set("loop_start", geo.start)
    me.uv_layers.new(name="UVMap").data.foreach_set("uv", geo.uv.astype(np.float32).ravel())
    for m in materials or geo.mats:
        me.materials.append(m)
    me.polygons.foreach_set("material_index", geo.mat)
    me.update(calc_edges=True)
    me.validate()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def find_copies(whole, parts):
    """
    Gdzie w siatce drzewa stoją kopie gałązek: lista (numer gałązki, macierz 3×4). Kopie leżą w siatce jedna za drugą
    i mają nietknięte UV, więc każdą rozpoznajemy po UV, a położenie wychodzi z dopasowania wierzchołków.
    """
    out, at = [], 0
    while at < len(whole.uv):
        for k, p in enumerate(parts):
            n = len(p.uv)
            if at + n <= len(whole.uv) and np.abs(whole.uv[at : at + 8] - p.uv[:8]).max() < 2e-4 and np.abs(whole.uv[at : at + n] - p.uv).max() < 2e-3:
                a = np.c_[p.v[p.corner], np.ones(n)]
                b = whole.v[whole.corner[at : at + n]]
                fit = np.linalg.lstsq(a, b, rcond=None)[0]
                if np.abs(a @ fit - b).max() > 1e-3:
                    raise SystemExit("gałązka nie pasuje do swojej kopii w drzewie")
                out.append((k, fit.T))
                at += n
                break
        else:
            raise SystemExit(f"nierozpoznana gałązka przy rogu {at} z {len(whole.uv)}")
    return out


def shaders(mode, geo_mats, shadow_reach, through, dry=False):
    """Materiały atlasu: świecą tym, co ma trafić do obrazu (`color`, `normal`, `shadow`, `light`).
    `dry`: barwa z obrazu wyschniętej rośliny, jeśli skan go ma."""
    out = []
    for source in geo_mats:
        images = {}
        for n in source.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image:
                for kind in ("_diff", "_alpha", "_nor_gl"):
                    if kind in n.image.name and ("_dry_" in n.image.name) == (dry and kind == "_diff"):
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


def halve(px):
    return (px[::2, ::2] + px[1::2, ::2] + px[::2, 1::2] + px[1::2, 1::2]) / 4


def halve_covered(px):
    """Pomniejszenie, w którym barwa pikseli liczy się tyle, ile jest ich krycie (alfa)."""
    a = np.maximum(px[..., 3:4], 1e-3)
    s = halve(np.concatenate([px[..., :3] * a, a], -1))
    return np.concatenate([s[..., :3] / s[..., 3:4], halve(px[..., 3:4])], -1)


# Krycie efektów zaczyna się tyle nad zerem, bo WebP gubi barwę pod zerową alfą. AVIF jej nie gubi (sprawdzone w Chrome), ale zasada jest wspólna.
SPARE = 2 / 255


def save_avif(path, px, quality):
    """`px`: wiersz 0 = GÓRA obrazu, wartości 0..1 gotowe do zapisu (barwa już w sRGB)."""
    buf = oiio.ImageBuf(np.ascontiguousarray(np.clip(px, 0, 1).astype(np.float32)))
    buf.set_write_format("uint8")
    buf.specmod().attribute("compression", f"avif:{quality}")
    buf.specmod().attribute("oiio:UnassociatedAlpha", 1)
    if not buf.write(path):
        raise SystemExit(buf.geterror())
    saved = oiio.ImageBuf(path).get_pixels(oiio.FLOAT)
    h, w = px.shape[0] // 64, px.shape[1] // 64
    blotch = np.abs((saved - px).reshape(h, 64, w, 64, -1).mean((1, 3))).max() * 255
    if saved.shape != px.shape or blotch > 8:
        raise SystemExit(f"{path}: zapis odbiega od danych o {blotch:.1f}/255")
    print(f"{os.path.basename(path)}: {os.path.getsize(path) // 1024} KB")
