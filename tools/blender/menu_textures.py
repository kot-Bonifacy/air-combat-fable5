"""Tekstury menu (docs/menu-v2.md, §7): malowana blacha, tabliczki, klawisze i pożółkły papier.

    blender --background --python-exit-code 1 --python tools/blender/menu_textures.py [-- --only frame,paper] [--preview katalog]

Źródła CC0 z ambientCG skrypt pobiera sam i trzyma poza repo: PaintedMetal004 (farba z odpryskami; metaliczność jest zarazem
maską odprysków, więc farbę można przemalować), Paper005 i Paper006. Wynik w `assets/menu/`, wymiary niżej w remach (`rem` = 1 % szerokości okna):
  metal   kafel tła tablicy, 32 × 32        frame   rama z nitami, 16 × 16, wycinek 3 (środek przezroczysty, boki powtarzalne)
  plate-* tabliczki 30 × 3,6, wycinek 1,9   slot    zagłębione okienko wartości, 12 × 3, wycinek 1
  key     klawisz maszyny do pisania        clamp   blaszany zacisk na papier, 9 × 3,5
  panel   czarna płyta przyrządu na czterech wkrętach (pasek strefy w locie), 16 × 8, wycinek 2
  paper   kartka 44 × 34, wycinek 3         crayon, worn   maski (sama alfa): kredka i przetarta farba liter
Światło pada z lewej z góry, tak samo we wszystkich plikach. Po zmianie obrazu podbić `VERSION` i adresy w menu.css.
"""

import argparse
import math
import os
import sys
import tempfile
import urllib.request
import zipfile

import bpy
import numpy as np
import OpenImageIO as oiio

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from planekit import smoothstep, srgb, to_linear, to_srgb  # noqa: E402
from scankit import AGENT  # noqa: E402

VERSION = "v1"
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
OUT = os.path.join(ROOT, "assets", "menu")
CACHE = os.path.join(tempfile.gettempdir(), "air-combat-menu")
ap = argparse.ArgumentParser()
ap.add_argument("--only", default="", help="które pliki, po przecinku; domyślnie wszystkie")
ap.add_argument("--preview", default="", help="katalog na kopie PNG")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])

OLIVE = srgb(66, 69, 50)
STRIP = srgb(84, 87, 64)
PLATES = {
    "dark": (srgb(33, 35, 30), 3.0),
    "yellow": (srgb(214, 164, 52), 11.0),
    "red": (srgb(170, 38, 27), 19.0),
    "grey": (srgb(92, 95, 86), 26.0),
}
BARE = srgb(138, 136, 126)
STEEL = srgb(150, 150, 146)


# --- źródła ---


def source(asset, name):
    """Ścieżka mapy 2K z paczki ambientCG."""
    path = os.path.join(CACHE, f"{asset}_{name}.jpg")
    if not os.path.exists(path):
        os.makedirs(CACHE, exist_ok=True)
        pack = os.path.join(CACHE, f"{asset}.zip")
        if not os.path.exists(pack):
            url = f"https://ambientcg.com/get?file={asset}_2K-JPG.zip"
            with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=600) as r, open(pack, "wb") as f:
                f.write(r.read())
        with zipfile.ZipFile(pack) as z, open(path, "wb") as f:
            f.write(z.read(f"{asset}_2K-JPG_{name}.jpg"))
    return path


def tiled_noise(n, cells_y, cells_x, seed, octaves=6):
    """Szum 0..1 na kwadracie n × n, który zawija się na brzegach."""
    rng = np.random.default_rng(seed)
    total, weight = np.zeros((n, n), np.float32), 0.0
    for o in range(octaves):
        cy, cx = cells_y * 2**o, cells_x * 2**o
        g = rng.random((cy, cx), np.float32)
        y, x = np.arange(n) * cy / n, np.arange(n) * cx / n
        iy, ix = y.astype(int), x.astype(int)
        fy, fx = smoothstep(0, 1, y - iy)[:, None], smoothstep(0, 1, x - ix)[None]
        up, down = g[iy], g[(iy + 1) % cy]
        right = (ix + 1) % cx
        total += ((up[:, ix] * (1 - fx) + up[:, right] * fx) * (1 - fy) + (down[:, ix] * (1 - fx) + down[:, right] * fx) * fy) * 0.55**o
        weight += 0.55**o
    return total / weight


def worn_paint(chips):
    """Mapa zużycia farby: R = jasność (połowa = bez zmian), G = odpryski, zostawione tylko na części `chips` powierzchni."""
    path = os.path.join(CACHE, f"worn-{round(chips * 100)}-{os.getpid()}.png")
    if os.path.exists(path):
        return path
    color, bare = (pixels(source("PaintedMetal004", n))[..., 0] for n in ("Color", "Metalness"))
    n = color.shape[0]
    dirt = color / np.median(color)
    stains = tiled_noise(n, 2, 5, 31) - 0.5  # wydłużone w dół: zacieki
    clouds = tiled_noise(n, 3, 3, 32) - 0.5
    fine = tiled_noise(n, 40, 40, 33, 5) - 0.5
    tone = np.clip(dirt, 0.4, 1.3) ** 0.8 * (1 + 1.1 * stains + 0.9 * clouds + 0.35 * fine)
    where = tiled_noise(n, 6, 6, 34, 4)
    limit = np.quantile(where, 1 - chips)
    keep = smoothstep(limit - 0.02, limit + 0.06, where) if chips else 0
    bare = bare * keep
    px = np.dstack([np.clip(tone / 2, 0, 1), bare, np.zeros_like(bare)])
    buf = oiio.ImageBuf(np.ascontiguousarray(px.astype(np.float32)))
    buf.set_write_format("uint16")
    if not buf.write(path):
        raise SystemExit(buf.geterror())
    return path


def pixels(path):
    hint = oiio.ImageSpec()
    hint.attribute("oiio:UnassociatedAlpha", 1)  # alfa prosta: bez mnożenia barw przy wczytywaniu
    buf = oiio.ImageBuf(path, 0, 0, hint)
    return np.asarray(buf.get_pixels(oiio.FLOAT), np.float32)


def write(name, px, quality=70):
    """Zapis AVIF; `px` = sRGB z alfą prostą, 0..1, od góry."""
    path = os.path.join(OUT, f"{name}-{VERSION}.avif")
    os.makedirs(OUT, exist_ok=True)
    buf = oiio.ImageBuf(np.ascontiguousarray(np.clip(px, 0, 1).astype(np.float32)))
    buf.set_write_format("uint8")
    buf.specmod().attribute("compression", f"avif:{quality}")
    buf.specmod().attribute("oiio:UnassociatedAlpha", 1)
    if not buf.write(path):
        raise SystemExit(buf.geterror())
    print(f"{os.path.basename(path)}: {px.shape[1]}×{px.shape[0]}, {os.path.getsize(path) / 1024:.0f} KB")
    if args.preview:
        os.makedirs(args.preview, exist_ok=True)
        spec = oiio.ImageSpec(px.shape[1], px.shape[0], px.shape[2], oiio.UINT8)
        spec.attribute("oiio:UnassociatedAlpha", 1)
        out = oiio.ImageOutput.create("x.png")
        out.open(os.path.join(args.preview, f"{name}.png"), spec)
        out.write_image(np.ascontiguousarray(px))
        out.close()


# --- scena ---


def fresh():
    bpy.ops.wm.read_homefile(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "GPU"
    scene.cycles.samples = 256
    scene.cycles.use_denoising = False  # odszumianie zjada rysy
    scene.view_settings.view_transform = "Standard"
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "16"
    world = bpy.data.worlds.new("w")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.86, 0.93, 1.0, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.42
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 2.3
    sun.data.angle = math.radians(6)
    sun.data.color = (1, 0.93, 0.82)
    sun.rotation_euler = (math.radians(-38), math.radians(-34), 0)  # od lewej i od góry obrazu
    scene.collection.objects.link(sun)
    return scene


def shoot(scene, w, h, density):
    """Rzut z góry na prostokąt [0, w] × [0, h] remów; zwraca sRGB z prostą alfą."""
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = max(w, h)
    cam.location = (w / 2, h / 2, 50)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.resolution_x = round(w * density)
    scene.render.resolution_y = round(h * density)
    path = os.path.join(tempfile.gettempdir(), f"menu-{os.getpid()}.png")
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    px = pixels(path)
    os.remove(path)
    return px


def add(obj, mat=None):
    bpy.context.scene.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    return obj


def material(color, tile=32.0, shift=0.0, wear=0.5, metal=False, rough=0.55, chips=0.35):
    """Farba z PaintedMetal004 przemalowana na `color`, na krawędziach starta do blachy; `metal` = goła blacha.

    `chips` = jaka część powierzchni ma odpryski (0..1); reszta jest tylko brudna i wypłowiała."""
    mat = bpy.data.materials.new("m")
    mat.use_nodes = True
    nt = mat.node_tree
    n, link = nt.nodes, nt.links.new
    bsdf = n["Principled BSDF"]

    def node(kind, **values):
        x = n.new(kind)
        for key, value in values.items():
            setattr(x, key, value)
        return x

    def math_node(op, a, b, clamp=True):
        x = node("ShaderNodeMath", operation=op, use_clamp=clamp)
        for i, value in enumerate((a, b)):
            if isinstance(value, (int, float)):
                x.inputs[i].default_value = value
            else:
                link(value, x.inputs[i])
        return x.outputs[0]

    def mix(fac, a, b, blend="MIX"):
        x = node("ShaderNodeMix", data_type="RGBA", blend_type=blend)
        for i, value in ((0, fac), (6, a), (7, b)):
            if isinstance(value, (int, float)):
                x.inputs[i].default_value = value
            elif isinstance(value, tuple):
                x.inputs[i].default_value = (*value, 1)
            else:
                link(value, x.inputs[i])
        return x.outputs[2]

    where = node("ShaderNodeNewGeometry")
    mapping = node("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1 / tile, 1 / tile, 1 / tile)
    mapping.inputs["Location"].default_value = (shift * 0.137, shift * 0.071, 0)
    link(where.outputs["Position"], mapping.inputs[0])

    def image(path):
        x = node("ShaderNodeTexImage")
        x.image = bpy.data.images.load(path, check_existing=True)
        x.image.colorspace_settings.name = "Non-Color"
        link(mapping.outputs[0], x.inputs[0])
        return x.outputs[0]

    split = node("ShaderNodeSeparateColor")
    link(image(worn_paint(chips)), split.inputs[0])
    tone = math_node("MULTIPLY", split.outputs[0], 2.0, clamp=False)
    noise = node("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 2.6
    noise.inputs["Detail"].default_value = 9
    noise.inputs["Roughness"].default_value = 0.7
    link(where.outputs["Position"], noise.inputs["Vector"])
    # krawędź: tam, gdzie zaokrąglona normalna odbiega od prawdziwej
    bevel = node("ShaderNodeBevel", samples=8)
    bevel.inputs["Radius"].default_value = 0.09
    dot = node("ShaderNodeVectorMath", operation="DOT_PRODUCT")
    link(bevel.outputs[0], dot.inputs[0])
    link(where.outputs["True Normal"], dot.inputs[1])
    edge = math_node("SUBTRACT", 1.0, dot.outputs["Value"])
    edge = math_node("MULTIPLY", edge, 9.0)
    edge = math_node("MULTIPLY", edge, math_node("GREATER_THAN", noise.outputs[0], 1.02 - wear))
    bare = math_node("MAXIMUM", split.outputs[1], edge)
    if metal:
        bare = 1.0
    gray = node("ShaderNodeCombineColor")
    for i in range(3):
        link(tone, gray.inputs[i])
    painted = mix(1.0, color, gray.outputs[0], "MULTIPLY")
    base = mix(bare, painted, BARE if not metal else mix(1.0, color, gray.outputs[0], "MULTIPLY"))
    # brud w zakamarkach
    ao = node("ShaderNodeAmbientOcclusion", samples=16)
    ao.inputs["Distance"].default_value = 0.5
    grime = math_node("POWER", ao.outputs["AO"], 1.6)
    base = mix(math_node("SUBTRACT", 1.0, grime), base, srgb(20, 17, 12))
    link(base, bsdf.inputs["Base Color"])
    if isinstance(bare, float):
        bsdf.inputs["Metallic"].default_value = 0.8
    else:
        link(math_node("MULTIPLY", bare, 0.75), bsdf.inputs["Metallic"])
    bsdf.inputs["Roughness"].default_value = rough
    normal = node("ShaderNodeNormalMap")
    normal.inputs["Strength"].default_value = 0.7
    link(image(source("PaintedMetal004", "NormalGL")), normal.inputs["Color"])
    # bez UV styczna nie istnieje, a wszystko leży płasko: normalna mapy w układzie świata, dodana do normalnej siatki
    normal.space = "WORLD"
    lean = node("ShaderNodeVectorMath", operation="SUBTRACT")
    link(normal.outputs[0], lean.inputs[0])
    lean.inputs[1].default_value = (0, 0, 1)
    total = node("ShaderNodeVectorMath", operation="ADD")
    link(lean.outputs[0], total.inputs[0])
    link(where.outputs["Normal"], total.inputs[1])
    unit = node("ShaderNodeVectorMath", operation="NORMALIZE")
    link(total.outputs[0], unit.inputs[0])
    link(unit.outputs[0], bsdf.inputs["Normal"])
    return mat


def flat(color, rough=0.5, metallic=0.0):
    mat = bpy.data.materials.new("flat")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metallic
    return mat


def rounded(x0, y0, x1, y1, r, steps=10):
    pts = []
    for cx, cy, start in ((x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90), (x0 + r, y0 + r, 180), (x1 - r, y0 + r, 270)):
        for i in range(steps + 1):
            a = math.radians(start + 90 * i / steps)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def sheet(outlines, z, thick, bevel, mat):
    """Blacha o podanych obrysach (drugi i dalsze to otwory), z zaokrągloną krawędzią."""
    curve = bpy.data.curves.new("sheet", "CURVE")
    curve.dimensions = "2D"
    curve.fill_mode = "BOTH"
    curve.extrude = max(thick / 2 - bevel, 0)
    curve.bevel_depth = bevel
    curve.bevel_resolution = 5
    curve.offset = -bevel
    for pts in outlines:
        s = curve.splines.new("POLY")
        s.points.add(len(pts) - 1)
        for p, (x, y) in zip(s.points, pts):
            p.co = (x, y, 0, 1)
        s.use_cyclic_u = True
    obj = add(bpy.data.objects.new("sheet", curve), mat)
    obj.location.z = z + thick / 2
    return obj


def ring(pts, z, radius, mat):
    curve = bpy.data.curves.new("ring", "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = radius
    curve.bevel_resolution = 6
    s = curve.splines.new("POLY")
    s.points.add(len(pts) - 1)
    for p, (x, y) in zip(s.points, pts):
        p.co = (x, y, z, 1)
    s.use_cyclic_u = True
    return add(bpy.data.objects.new("ring", curve), mat)


def dome(x, y, z, r, height, mat):
    """Łeb nitu."""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=20, radius=1, location=(x, y, z))
    o = bpy.context.object
    o.scale = (r, r, height)
    bpy.ops.object.shade_smooth()
    o.data.materials.append(mat)
    return o


def screw(x, y, z, r, angle, mat):
    """Wkręt z rowkiem, w podkładce."""
    circle = [(x + r * math.cos(t), y + r * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 48, endpoint=False)]
    wide = [(x + (px - x) * 1.35, y + (py - y) * 1.35) for px, py in circle]
    sheet([wide], z, 0.05, 0.02, mat)
    c, s = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    half = r * 0.15
    # dwie połówki łba z przerwą na śrubokręt
    for side in (1, -1):
        a = math.asin(half / r)
        arc = np.linspace(a, math.pi - a, 24)
        pts = [(r * math.cos(t), side * r * math.sin(t)) for t in arc]
        if side < 0:
            pts.reverse()
        sheet([[(x + c * u - s * v, y + s * u + c * v) for u, v in pts]], z + 0.05, 0.13, 0.035, mat)
    sheet([circle], z + 0.05, 0.04, 0.01, flat(srgb(24, 22, 18), 0.8))


def ground(w, h, mat=None, z=0.0):
    bpy.ops.mesh.primitive_plane_add(size=1, location=(w / 2, h / 2, z))
    o = bpy.context.object
    o.scale = (w * 3, h * 3, 1)
    if mat:
        o.data.materials.append(mat)
    else:
        o.is_shadow_catcher = True
    return o


# --- pliki ---


def metal():
    scene = fresh()
    ground(32, 32, material(OLIVE, tile=32, rough=0.62, wear=0, chips=0.12))
    write("metal", shoot(scene, 32, 32, 32)[..., :3], 84)


def frame():
    scene = fresh()
    ground(16, 16)
    # kafel farby = powtarzany odcinek boku (10 remów), więc na złączach nie widać szwu
    mat = material(STRIP, tile=10, wear=0.62)
    sheet([rounded(0.12, 0.12, 15.88, 15.88, 0.5), rounded(1.95, 1.95, 14.05, 14.05, 0.25)], 0, 0.22, 0.06, mat)
    steel = material(STEEL, tile=10, metal=True, rough=0.42)
    for i in range(4):
        at = 3 + 1.25 + 2.5 * i
        for x, y in ((at, 1.03), (at, 14.97), (1.03, at), (14.97, at)):
            dome(x, y, 0.2, 0.3, 0.17, mat)
    for i, (x, y) in enumerate(((1.05, 1.05), (14.95, 1.05), (1.05, 14.95), (14.95, 14.95))):
        screw(x, y, 0.22, 0.42, 25 + 67 * i, steel)
    write("frame", shoot(scene, 16, 16, 32), 82)


def plates():
    for name, (color, shift) in PLATES.items():
        # ciemnych tabliczek stoi kilka pod sobą, więc odprysk powtarzałby się na każdej w tym samym miejscu
        chips = 0 if name == "dark" else 0.07
        scene = fresh()
        ground(30, 3.6)
        sheet([rounded(0.1, 0.12, 29.88, 3.5, 0.28)], 0, 0.2, 0.07, material(color, tile=17, shift=shift, wear=0.6, rough=0.45, chips=chips))
        # wytłoczona ramka
        ring(rounded(0.42, 0.42, 29.56, 3.2, 0.16), 0.17, 0.055, material(color, tile=17, shift=shift, wear=0.66, rough=0.45, chips=chips))
        steel = material(STEEL, tile=6, metal=True, rough=0.4)
        for i, x in enumerate((1.12, 28.86)):
            screw(x, 1.81, 0.2, 0.27, 20 + shift * 31 + 75 * i, steel)
        write(f"plate-{name}", shoot(scene, 30, 3.6, 40), 82)


def slot():
    scene = fresh()
    ground(12, 3, flat(srgb(17, 18, 15), 0.7), z=-0.32)
    outer, inner = rounded(0.08, 0.08, 11.92, 2.92, 0.35), rounded(0.42, 0.42, 11.58, 2.58, 0.2)
    sheet([outer, inner], -0.3, 0.46, 0.09, material(srgb(52, 54, 47), tile=9, shift=5, wear=0.68, rough=0.4))
    px = shoot(scene, 12, 3, 40)
    # podłoga wystaje poza ramkę: alfa z jej obrysu
    h, w = px.shape[:2]
    y, x = np.mgrid[0:h, 0:w] / 40.0 + 0.0125
    dx, dy = np.maximum(np.abs(x - 6) - 5.57, 0), np.maximum(np.abs(y - 1.5) - 1.07, 0)
    px[..., 3] = 1 - smoothstep(0.33, 0.36, np.hypot(dx, dy))
    write("slot", px, 82)


def panel():
    scene = fresh()
    ground(16, 8)
    paint = {"tile": 17, "shift": 41, "rough": 0.5, "chips": 0}
    sheet([rounded(0.12, 0.12, 15.88, 7.88, 0.75)], 0, 0.24, 0.08, material(PLATES["dark"][0], wear=0.6, **paint))
    steel = material(STEEL, tile=6, metal=True, rough=0.4)
    for i, (x, y) in enumerate(((1, 1), (15, 1), (1, 7), (15, 7))):
        screw(x, y, 0.24, 0.36, 15 + 52 * i, steel)
    write("panel", shoot(scene, 16, 8, 40), 82)


def key():
    scene = fresh()
    ground(3.2, 3)
    outer = rounded(0.3, 0.3, 2.9, 2.7, 1.199, 24)
    sheet([outer], 0.0, 0.3, 0.12, flat(srgb(24, 24, 22), 0.28))
    ring(rounded(0.33, 0.33, 2.87, 2.67, 1.169, 24), 0.27, 0.12, material(srgb(196, 190, 176), tile=5, metal=True, rough=0.3))
    write("key", shoot(scene, 3.2, 3, 64), 82)


def clamp():
    scene = fresh()
    ground(9, 3.5)
    steel = material(srgb(166, 164, 156), tile=8, metal=True, rough=0.36)
    sheet([rounded(0.5, 0.45, 8.5, 2.35, 0.3)], 0.12, 0.16, 0.06, steel)
    # wałek zawiasu i zagięta dolna krawędź
    for y, z, r, x0, x1 in ((2.45, 0.3, 0.3, 0.7, 8.3), (0.52, 0.22, 0.13, 0.62, 8.38)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=r, depth=x1 - x0, location=((x0 + x1) / 2, y, z), rotation=(0, math.pi / 2, 0))
        bpy.ops.object.shade_smooth()
        bpy.context.object.data.materials.append(steel)
    sheet([rounded(3.1, 1.9, 5.9, 3.3, 0.45), rounded(3.75, 2.75, 5.25, 3.02, 0.13)], 0.45, 0.12, 0.05, steel)
    for x in (1.4, 7.6):
        dome(x, 1.4, 0.26, 0.26, 0.15, steel)
    write("clamp", shoot(scene, 9, 3.5, 44), 74)


# --- papier i maski ---


def fbm(h, w, cell, seed, octaves=5):
    """Szum 0..1 o największym oczku `cell` pikseli."""
    rng = np.random.default_rng(seed)
    total, weight = np.zeros((h, w), np.float32), 0.0
    for o in range(octaves):
        c = max(cell / 2**o, 1.0)
        gh, gw = int(h / c) + 3, int(w / c) + 3
        g = rng.random((gh, gw), np.float32)
        y, x = np.arange(h) / c, np.arange(w) / c
        iy, ix = y.astype(int), x.astype(int)
        fy, fx = smoothstep(0, 1, y - iy)[:, None], smoothstep(0, 1, x - ix)[None]
        top = g[iy][:, ix] * (1 - fx) + g[iy][:, ix + 1] * fx
        low = g[iy + 1][:, ix] * (1 - fx) + g[iy + 1][:, ix + 1] * fx
        total += (top * (1 - fy) + low * fy) * 0.5**o
        weight += 0.5**o
    return total / weight


def cut(px, h, w, shrink):
    """Wycinek mapy 2K zmniejszony całkowitą liczbę razy."""
    px = np.tile(px, (2, 2, 1))[: h * shrink, : w * shrink]
    return px.reshape(h, shrink, w, shrink, -1).mean((1, 3))


def paper():
    density = 28
    w, h = 44 * density, 34 * density
    fiber = cut(to_linear(pixels(source("Paper006", "Color"))[..., :3]), h, w, 1)
    fiber = fiber @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    crease = cut(pixels(source("Paper005", "NormalGL"))[..., :3], h, w, 1) * 2 - 1
    light = np.array([-0.5, 0.55, 0.67])
    shade = 1 + 0.55 * ((crease @ light) - (crease @ light).mean())
    y, x = np.mgrid[0:h, 0:w].astype(np.float32) / density
    # zagięcia po złożeniu na trzy i na pół
    for line, along, seed in ((h / density * 0.335, y, 1), (h / density * 0.67, y, 2), (w / density * 0.5, x, 3)):
        d = along - line - 0.12 * (fbm(h, w, 160, seed) - 0.5)
        rub = 0.4 + 0.9 * fbm(h, w, 30, seed + 20)
        shade += 0.10 * rub * np.exp(-((d - 0.05) ** 2) / 0.004) - 0.13 * rub * np.exp(-((d + 0.07) ** 2) / 0.008)
        shade += 0.03 * np.tanh(d * 1.2) * np.exp(-(d**2) / 9)
    edge = np.minimum(np.minimum(x, w / density - x), np.minimum(y, h / density - y))
    rough_edge = edge - 0.16 - 0.30 * (fbm(h, w, 60, 7, 6) - 0.4)
    nick = fbm(h, w, 14, 8, 4)
    alpha = smoothstep(0.0, 0.05, rough_edge - 0.12 * (nick - 0.5))
    tone = np.array(srgb(219, 199, 156), np.float32)
    old = np.array(srgb(168, 126, 72), np.float32)
    aged = 0.55 * np.exp(-np.maximum(rough_edge, 0) / 1.1) + 0.55 * smoothstep(0.52, 0.8, fbm(h, w, 420, 11)) + 0.12 * fbm(h, w, 90, 12)
    rgb = tone * (1 - aged[..., None]) + old * aged[..., None]
    # rdzawe kropki starego papieru i ślad po kubku
    spots = smoothstep(0.74, 0.8, fbm(h, w, 16, 13, 2)) * smoothstep(0.5, 0.7, fbm(h, w, 300, 14))
    r = np.hypot(x - w / density * 0.82, y - h / density * 0.8)
    cup = np.exp(-((r - 3.1 - 0.12 * fbm(h, w, 50, 15)) ** 2) / 0.012) * smoothstep(0.35, 0.65, fbm(h, w, 120, 16))
    for mask, amount in ((spots, 0.4), (cup, 0.4)):
        rgb = rgb * (1 - amount * mask[..., None] * np.array([0.35, 0.6, 0.85]))
    rgb = rgb * (fiber / fiber.mean())[..., None] ** 1.2 * shade[..., None]
    # jasna krawędź kartki od strony światła, ciemna z drugiej
    gy, gx = np.gradient(np.minimum(rough_edge, 0.25))
    rgb = rgb * (1 + 1.6 * np.clip(gx + gy, -0.12, 0.12))[..., None]
    write("paper", np.dstack([to_srgb(rgb), alpha]).astype(np.float32), 60)


def masks():
    # kredka: ukośne pociągnięcia, poziomo powtarzalne dzięki zawijaniu szumu z falą o pełnych okresach
    h, w = 96, 1024
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    base = fbm(h, w, 5, 21, 3)
    blend = smoothstep(0, 128, x)
    grain = base * blend + np.roll(base, 128, 1) * (1 - blend)
    wave = lambda k, p: np.sin(x * 2 * np.pi * k / w + p)  # noqa: E731
    strokes = 0.5 + 0.5 * np.sin((x * 90 / w + y / h * 2.3 + 0.2 * wave(5, 0)) * 2 * np.pi)
    top = 0.09 + 0.018 * wave(3, 1) + 0.012 * wave(11, 2)
    low = 0.09 + 0.02 * wave(2, 4) + 0.012 * wave(13, 5)
    edge = np.minimum(y / h - top, 1 - y / h - low)
    alpha = smoothstep(0.18, 0.46, grain + 0.16 * strokes) * smoothstep(-0.02, 0.03, edge + 0.12 * (grain - 0.5))
    write("crayon", np.dstack([np.ones((h, w, 3)), 0.02 + 0.98 * alpha]).astype(np.float32), 60)
    # farba liter: przetarcia i odpryski, powtarzalne jak źródło
    chips = cut(pixels(source("PaintedMetal004", "Metalness"))[..., :1], 1024, 1024, 2)[..., 0]
    color = cut(pixels(source("PaintedMetal004", "Color"))[..., :1], 1024, 1024, 2)[..., 0]
    rubbed = smoothstep(0.0, 0.16, (color.mean() - 0.05) - color)
    alpha = (1 - 0.62 * smoothstep(0.2, 0.6, chips)) * (1 - 0.35 * rubbed)
    write("worn", np.dstack([np.ones((1024, 1024, 3)), alpha]).astype(np.float32), 55)


BUILD = {"metal": metal, "frame": frame, "plate": plates, "slot": slot, "panel": panel, "key": key, "clamp": clamp, "paper": paper, "mask": masks}
only = [s for s in args.only.split(",") if s] or list(BUILD)
for one in only:
    BUILD[one]()
