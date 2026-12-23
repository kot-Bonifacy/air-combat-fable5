"""Bf 109 E-3 (etap G2a): bryła Jankensteina + detal → assets/models/bf109/bf109-v2.glb.

    blender --background --python-exit-code 1 --python tools/blender/bf109.py -- [--draft] [--out plik.glb]
            [--blend plik.blend] [--maps katalog]

Wszystkie współrzędne w układzie gry (m): x lewe skrzydło, y góra, z nos; środek = środek samolotu w grze.
"""

import argparse
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import planekit as pk
from planekit import blend, game, smoothstep, srgb

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC = os.path.join(ROOT, "assets-src", "bf109")

ap = argparse.ArgumentParser()
ap.add_argument("--draft", action="store_true", help="bez nadpróbkowania, szybka próba malowania")
ap.add_argument("--out", default=os.path.join(ROOT, "assets", "models", "bf109", "bf109-v2.glb"))
ap.add_argument("--blend", default="")
ap.add_argument("--maps", default="")
ap.add_argument("--geometry-only", action="store_true")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
ATLAS = 2048
SS = 1 if args.draft else 2

# Ułożenie modelu źródłowego w grze zmierzone przed G2a (macierz z plane-mesh.ts: skala do rozpiętości
# 9,93 m, pochylenie 13°, wyśrodkowanie po bbox z podwoziem). Wypalone, więc strefy trafień i lufy z JSON
# zostają na swoich miejscach.
GAME_FROM_SOURCE = Matrix(
    (
        (1.1255772494, 0, 0, 0),
        (0, 1.0967287, -0.2532, -7.194459728),
        (0, 0.2532, 1.0967287, -10.065693297),
        (0, 0, 0, 1),
    )
)

# etykiety części (atrybut ścian `part`)
FUS, WING, STAB, AIL, RUD, ELEV, CANOPY, MAST, EXHAUST, SPINNER, BLADE, RAD, WELL, GUN, PIT, PILOT, SCOOP, CORE, STRUT, PANEL = range(20)
LUMA = np.array((0.2126, 0.7152, 0.0722), np.float32)
GREY = srgb(160, 173, 174)  # RLM 65 ze źródła
YELLOW = srgb(255, 200, 50)  # jak żółć źródła; przemalowanie robi `paint`
DARK_METAL = srgb(58, 56, 54)
RLM02 = srgb(104, 109, 92)
BLACK = srgb(16, 16, 17)
WING_CUT_X = 2.6  # podział na wing_L/R_outer (urywane w G5)
WHEEL = (1.526, 1.796)  # środek wnęki koła (x, z)


def import_source():
    bpy.ops.wm.read_homefile(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, "scene.gltf"))
    bpy.context.view_layer.update()
    m = pk.AXES @ GAME_FROM_SOURCE @ pk.AXES.inverted()
    objs = {}
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    world = {o: o.matrix_world.copy() for o in meshes}
    for o in meshes:
        o.parent = None
        o.data.transform(m @ world[o])
        o.matrix_world = Matrix()
        o.data.uv_layers[0].name = "src"
        for layer in list(o.data.uv_layers)[1:]:
            o.data.uv_layers.remove(layer)
        objs[o.name] = o
    for o in [o for o in bpy.data.objects if o.type != "MESH"]:
        bpy.data.objects.remove(o)
    return objs


def components(o):
    """Spójne kawałki siatki: lista (indeksy ścian, min, max) w układzie gry."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.faces.ensure_lookup_table()
    seen, out = set(), []
    for f in bm.faces:
        if f.index in seen:
            continue
        stack, comp = [f], []
        seen.add(f.index)
        while stack:
            g = stack.pop()
            comp.append(g.index)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen:
                        seen.add(h.index)
                        stack.append(h)
        pts = np.array([game(v.co) for i in comp for v in bm.faces[i].verts])
        out.append((comp, pts.min(0), pts.max(0)))
    bm.free()
    return out


def delete_faces(o, faces):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in faces], context="FACES")
    bm.to_mesh(o.data)
    bm.free()


def separate(o, faces, name):
    d = pk.duplicate(o, name)
    keep = set(faces)
    delete_faces(d, [i for i in range(len(o.data.polygons)) if i not in keep])
    delete_faces(o, faces)
    return d


def close_wheel_wells(skin, wells):
    """Wnęki kół zamknięte płaską klapą na wysokości poszycia; koło i osłonę goleni dorysowuje tekstura."""
    rim = {tuple(round(c, 3) for c in v.co) for w in wells for v in w.data.vertices}
    bm = bmesh.new()
    bm.from_mesh(skin.data)
    near = lambda v: tuple(round(c, 3) for c in v.co) in rim
    edges = [e for e in bm.edges if e.is_boundary and near(e.verts[0]) and near(e.verts[1])]
    verts = list({v for e in edges for v in e.verts})
    cap = bmesh.new()
    new = {v: cap.verts.new(v.co) for v in verts}
    ce = [(e.verts[0].co.x, cap.edges.new((new[e.verts[0]], new[e.verts[1]]))) for e in edges]
    for side in (1, -1):
        loop = [e for x, e in ce if x * side > 0]
        ends = [v for v in {v for e in loop for v in e.verts} if len(v.link_edges) == 1]
        if ends:  # źródło ma przerwę w obrysie prawej wnęki
            loop.append(cap.edges.new(ends))
        bmesh.ops.triangle_fill(cap, edges=loop, use_beauty=True, normal=(0, 0, -1))
    for f in cap.faces:
        f.normal_update()
        if f.normal.z > 0:
            f.normal_flip()
    me = bpy.data.meshes.new("wells")
    cap.to_mesh(me)
    bm.free()
    cap.free()
    o = bpy.data.objects.new("wells", me)
    bpy.context.scene.collection.objects.link(o)
    uv = me.uv_layers.new(name="src")
    for l in me.loops:
        p = game(me.vertices[l.vertex_index].co)
        uv.data[l.index].uv = (p.x * 0.1, p.z * 0.1)
    print("INFO klapy wnęk: krawędzie", len(edges), "ściany", len(me.polygons))
    return o


def surface(o):
    """Rzutowanie promieni na siatkę: hit(punkt, kierunek) w układzie gry."""
    dg = bpy.context.evaluated_depsgraph_get()
    tree = BVHTree.FromObject(o, dg)

    def hit(p, d):
        r = tree.ray_cast(blend(p), blend(d))
        return game(r[0]) if r[0] else None

    return hit


def cockpit(plain):
    """Wanna, tablica, fotel, celownik Revi i pilot; widoczne tylko z góry i boków przez oszklenie."""
    parts = []

    def add(o, part, tint, rough=0.75, metal=0.0):
        pk.set_face_attrs(o, part, tint, rough, metal)
        parts.append(o)
        return o

    # wanna: podłoga i boki, otwarta od góry
    z0, z1, fl = 0.12, 1.50, -0.12
    prof = [(-0.30, 0.455), (-0.31, 0.2), (-0.24, fl), (0.24, fl), (0.31, 0.2), (0.30, 0.455)]
    v = [(x * k, y, z) for z, k in ((z0, 0.86), (z1, 1.0)) for x, y in prof]
    f = [(i, i + 1, i + 7, i + 6) for i in range(5)] + [tuple(range(6)), tuple(range(6, 12))]
    tub = pk.mesh_from("tub", v, f, plain)
    bm = bmesh.new()
    bm.from_mesh(tub.data)  # normalne do środka
    c = blend((0, 0.25, 0.8))
    for fa in bm.faces:
        if fa.normal.dot(c - fa.calc_center_median()) < 0:
            fa.normal_flip()
    bm.to_mesh(tub.data)
    bm.free()
    add(tub, PIT, RLM02)

    def box(c, s, part, tint, tilt=0.0, rough=0.75):
        q = Quaternion((1, 0, 0), tilt)
        vs = [
            Vector(c) + q @ Vector((sx * s[0] / 2, sy * s[1] / 2, sz * s[2] / 2))
            for sx in (-1, 1)
            for sy in (-1, 1)
            for sz in (-1, 1)
        ]
        fs = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
        return add(pk.mesh_from("box", vs, fs, plain), part, tint, rough)

    box((0, 0.36, 1.30), (0.50, 0.30, 0.03), PANEL, srgb(44, 46, 46), 0.12)
    box((0, 0.52, 1.36), (0.40, 0.035, 0.16), PIT, srgb(30, 31, 31))  # daszek tablicy
    box((0, 0.03, 0.72), (0.38, 0.06, 0.40), PIT, srgb(84, 88, 76))  # siedzisko
    box((0, 0.30, 0.47), (0.38, 0.56, 0.04), PIT, srgb(84, 88, 76), -0.14)  # oparcie
    box((0, 0.69, 0.42), (0.18, 0.17, 0.035), PIT, srgb(70, 58, 44), -0.14)  # zagłówek
    box((0.10, 0.575, 1.27), (0.07, 0.09, 0.10), PIT, srgb(24, 24, 25), 0.0, 0.5)  # Revi C/12
    box((0.10, 0.645, 1.27), (0.055, 0.06, 0.006), PIT, srgb(70, 84, 88), -0.7, 0.15)

    vest, suit, skin_c = srgb(146, 124, 66), srgb(64, 66, 62), srgb(196, 146, 118)
    ring = lambda c, rx, rz, n=10: [
        (c[0] + rx * np.cos(2 * np.pi * i / n), c[1], c[2] + rz * np.sin(2 * np.pi * i / n)) for i in range(n)
    ]
    body = [((0, 0.05, 0.68), 0.17, 0.13), ((0, 0.25, 0.65), 0.18, 0.13), ((0, 0.42, 0.63), 0.20, 0.13)]
    body += [((0, 0.52, 0.62), 0.17, 0.10), ((0, 0.585, 0.63), 0.075, 0.07)]
    add(pk.loft("torso", [ring(*b) for b in body], plain), PILOT, vest, 0.85)
    for s in (1, -1):
        sh, el, ha = (s * 0.19, 0.48, 0.63), (s * 0.245, 0.24, 0.76), (s * 0.05, 0.20, 1.02)
        add(pk.tube("arm", sh, el, 0.066, 0.055, plain, 7), PILOT, suit, 0.85)
        add(pk.tube("arm", el, ha, 0.054, 0.04, plain, 7), PILOT, suit, 0.85)
        add(pk.ellipsoid("shoulder", sh, (0.075, 0.07, 0.075), plain, 8, 5), PILOT, suit, 0.85)
        add(pk.tube("leg", (s * 0.10, 0.10, 0.74), (s * 0.13, 0.12, 1.15), 0.085, 0.065, plain, 7), PILOT, suit, 0.85)
    add(pk.ellipsoid("hands", (0, 0.205, 1.04), (0.07, 0.05, 0.045), plain, 8, 5), PILOT, srgb(60, 44, 32), 0.7)
    add(pk.ellipsoid("face", (0, 0.695, 0.685), (0.075, 0.105, 0.085), plain, 10, 7), PILOT, skin_c, 0.6)
    add(pk.ellipsoid("helmet", (0, 0.725, 0.655), (0.098, 0.105, 0.105), plain, 12, 8), PILOT, srgb(72, 50, 34), 0.6)
    add(pk.ellipsoid("mask", (0, 0.65, 0.755), (0.045, 0.05, 0.04), plain, 8, 5), PILOT, srgb(46, 48, 46), 0.6)
    for s in (1, -1):
        add(pk.ellipsoid("goggle", (s * 0.036, 0.728, 0.752), (0.034, 0.027, 0.016), plain, 8, 4), PILOT, srgb(20, 24, 26), 0.12)
    return parts


def air_scoop(hit, plain):
    """Prostokątny chwyt powietrza sprężarki na lewej burcie, tuż przed skrzydłem."""
    yc, h, zf, zb = 0.28, 0.165, 2.80, 2.30

    def side(y, z):
        p = hit((3, y, z), (-1, 0, 0))
        return p.x

    rings = []
    n = 9
    for z, out in ((zf, 0.115), (2.66, 0.125), (2.48, 0.10), (zb, 0.012)):
        r = []
        for i in range(n):  # od dołu przez zewnątrz do góry
            t = np.pi * i / (n - 1)
            y = yc - np.cos(t) * h / 2 * (1 if out > 0.05 else 0.8)
            e = min(1.0, np.sin(t) ** 0.18) if 0 < i < n - 1 else 0.0
            r.append((side(y, z) - 0.02 + (out + 0.02) * e, y, z))
        rings.append(r)
    v = [p for r in rings for p in r]
    f = [(i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j) for i in range(3) for j in range(n - 1)]
    o = pk.mesh_from("scoop", v, f, plain)
    pk.set_face_attrs(o, SCOOP, YELLOW)
    # ścianka krawędzi i ciemne wnętrze
    c = np.mean(rings[0], 0)
    inner = [tuple(c + (np.array(p) - c) * 0.82) for p in rings[0]]
    deep = [(p[0] - 0.02, p[1], p[2] - 0.12) for p in inner]
    m = len(inner)
    lip = pk.mesh_from("lip", rings[0] + inner, [(j, (j + 1) % m, m + (j + 1) % m, m + j) for j in range(m)], plain)
    pk.set_face_attrs(lip, SCOOP, YELLOW)
    hole = pk.mesh_from("hole", inner + deep, [(j, (j + 1) % m, m + (j + 1) % m, m + j) for j in range(m)] + [tuple(range(m, 2 * m))], plain)
    bm = bmesh.new()
    bm.from_mesh(hole.data)
    bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(hole.data)
    bm.free()
    pk.set_face_attrs(hole, CORE, BLACK, 0.9)
    return [o, lip, hole]


def build_airframe(src):
    plain = pk.source_material("plain")
    img = lambda stem, kind: next(
        i.name for i in bpy.data.images if i.name.startswith(stem) and kind in i.name
    )
    textured = {
        s: pk.source_material("src_" + s, img(s, "diffuse"), img(s, "specular"))
        for s in ("109_Body", "109_Wings", "Flaps", "109_Props")
    }
    for i in bpy.data.images:
        if "specular" in i.name:
            i.colorspace_settings.name = "Non-Color"

    def use(name, part, material=plain, tint=GREY, rough=0.55, metal=0.0):
        o = src[name]
        o.data.materials.clear()
        o.data.materials.append(material)
        pk.drop_custom_normals(o)
        pk.weld(o)
        pk.set_face_attrs(o, part, tint, rough, metal)
        return o

    out = []
    body = use("Gen_1.036_109_Body_0", FUS, textured["109_Body"])
    wing = use("Gen_1.036_109_Wings_0", WING, textured["109_Wings"])
    metal = use("Gen_1.036_109_General_Metal_0", MAST)

    comps = components(metal)
    wells = [c for c in comps if c[2][2] < 2.4 and c[1][2] > 1.3]
    intake = [c for c in comps if c[1][2] > 2.9]
    well_faces = [i for c in wells for i in c[0]]
    intake_faces = [i for c in intake for i in c[0]]
    keep = [i for i in range(len(metal.data.polygons)) if i not in set(well_faces)]
    wells_o = pk.duplicate(metal, "wells_src")
    delete_faces(wells_o, keep)
    chin = pk.duplicate(metal, "chin")
    delete_faces(chin, [i for i in range(len(metal.data.polygons)) if i not in set(intake_faces)])
    delete_faces(metal, well_faces + intake_faces)
    pk.set_face_attrs(chin, CORE, BLACK, 0.85)
    out += [metal, chin]

    comps = components(body)
    rads = [c for c in comps if c[2][1] < -0.2 and len(c[0]) > 1000]
    scraps = [i for c in comps if len(c[0]) < 10 for i in c[0]]
    rad = separate(body, [i for c in rads for i in c[0]] + scraps, "radiators")
    comps = components(rad)
    delete_faces(rad, [i for c in comps if len(c[0]) < 10 for i in c[0]])
    pk.decimate(rad, 420)
    pk.set_face_attrs(rad, RAD, GREY)
    # wnętrze chłodnic: ściany cofnięte względem krawędzi wlotu
    me = rad.data
    front = max(game(v.co).z for v in me.vertices)
    for p in me.polygons:
        c, n = game(p.center), game(p.normal)
        if n.z > 0.7 and c.z < front - 0.03 and c.y < -0.3:
            me.attributes["part"].data[p.index].value = CORE
            me.attributes["tint"].data[p.index].vector = BLACK
    out.append(rad)

    skin = pk.duplicate(wing, "probe")
    cap = close_wheel_wells(wing, [wells_o])
    cap.data.materials.append(plain)
    pk.set_face_attrs(cap, WELL, GREY)
    bpy.data.objects.remove(wells_o)
    out += [cap]

    # stateczniki poziome siedzą w siatce skrzydeł
    me = wing.data
    for p in me.polygons:
        if game(p.center).z < -2.5:
            me.attributes["part"].data[p.index].value = STAB

    for name, part, mat in (
        ("flaps.001_Flaps_0", AIL, "Flaps"),
        ("flaps.002_Flaps_0", AIL, "Flaps"),
        ("Gen_1.027_Flaps_0", RUD, "Flaps"),
        ("Gen_1.033_Flaps_0", ELEV, "Flaps"),
    ):
        out.append(use(name, part, textured[mat]))
    out += [use(n, CANOPY) for n in ("Gen_1.034_109_Body_0", "Gen_1.035_109_Body_0")]
    out += [use(n, MAST) for n in ("flaps.001_109_General_Metal_0", "flaps.002_109_General_Metal_0")]
    out.append(use("Cube.035_109_General_Metal_0", MAST, tint=srgb(104, 110, 104)))
    out.append(use("Cylinder.021_109_General_Metal_0", GUN, tint=DARK_METAL, rough=0.4, metal=0.8))

    ex = pk.join([o for n, o in src.items() if n.startswith("Cube.032")], "exhaust")
    ex.data.materials.clear()
    ex.data.materials.append(plain)
    pk.drop_custom_normals(ex)
    pk.weld(ex)
    pk.decimate(ex, 2400)
    pk.set_face_attrs(ex, EXHAUST, srgb(96, 82, 72), 0.5, 0.75)
    for p in ex.data.polygons:  # wyloty rur: ściany zwrócone do tyłu
        if game(p.normal).z < -0.75:
            ex.data.attributes["tint"].data[p.index].vector = srgb(10, 9, 9)
    out.append(ex)

    # --- nowe części ---
    hit_wing, hit_body = surface(wing), surface(body)
    out += air_scoop(hit_body, plain)
    muzzles = {}
    for s, side in ((1, "L"), (-1, "R")):
        # MG FF: na rozstawie luf z bf109-e.json (x = ±2,0), wylot przed krawędzią natarcia
        x = 2.0 * s
        le = max((hit_wing((x, y, 4), (0, 0, -1)) for y in np.linspace(-0.45, 0.1, 40)), key=lambda p: p.z if p else -9)
        y, z = le.y, le.z
        tip = z + 0.24
        for a, b, ra, rb, c in (
            (z - 0.05, z + 0.03, 0.052, 0.040, GREY),
            (z + 0.02, tip - 0.05, 0.026, 0.023, DARK_METAL),
            (tip - 0.055, tip, 0.031, 0.031, DARK_METAL),
        ):
            t = pk.tube("mgff", (x, y, a), (x, y, b), ra, rb, plain, 10)
            pk.set_face_attrs(t, GUN, c, 0.4 if c is DARK_METAL else 0.6, 0.8 if c is DARK_METAL else 0)
            out.append(t)
        bore = pk.tube("bore", (x, y, tip + 0.0005), (x, y, tip + 0.001), 0.019, 0.019, plain, 8)
        pk.set_face_attrs(bore, GUN, srgb(6, 6, 6), 0.9)
        out.append(bore)
        muzzles["mgff_" + side] = (x, y, tip)
        muzzles["mg17_" + side] = (0.205 * s, 0.638, 2.85)
        # zastrzał usterzenia — znak rozpoznawczy wersji E
        top = hit_wing((0.74 * s, 0.0, -3.30), (0, 1, 0))
        low = hit_body((1.0 * s, 0.10, -3.42), (-s, 0, 0))
        st = pk.tube("strut", (low.x - 0.03 * s, low.y, low.z), (top.x, top.y + 0.01, top.z), 0.034, 0.030, plain, 8, 0.38)
        pk.set_face_attrs(st, STRUT, GREY)
        out.append(st)
        print("INFO lufa MG FF", side, [round(v, 3) for v in (x, y, tip)], "zastrzał", low, top)
    # rurka Pitota pod lewym skrzydłem
    p = hit_wing((4.35, -2, 1.95), (0, 1, 0))
    for a, b, r in (((4.35, p.y + 0.02, 1.95), (4.35, p.y - 0.05, 1.98), 0.008), ((4.35, p.y - 0.05, 1.95), (4.35, p.y - 0.05, 2.27), 0.007)):
        t = pk.tube("pitot", a, b, r, r * 0.8, plain, 6)
        pk.set_face_attrs(t, GUN, srgb(120, 118, 112), 0.4, 0.8)
        out.append(t)
    wire = pk.tube("wire", (0, 1.35, 0.10), (0, 1.235, -3.36), 0.004, 0.004, plain, 3)
    pk.set_face_attrs(wire, MAST, srgb(38, 38, 38), 0.7)
    wire["lod0"] = True
    out.append(wire)
    out += cockpit(plain)
    bpy.data.objects.remove(skin)

    prop = [use("Cube.030_109_Props_0", SPINNER, textured["109_Props"])]
    pk.decimate(prop[0], 2200)
    prop += [use(f"Cube.{n}_109_Props_0", BLADE, textured["109_Props"]) for n in ("036", "037", "038")]
    hub, axis, radius = prop_axis(prop[1:], prop[0])

    glass = [src["Gen_1.034_109_Glass_0"], src["Gen_1.035_109_Glass_0"]]
    g = pk.join(glass, "glass")
    pk.drop_custom_normals(g)
    pk.weld(g)

    full = pk.join(out + [body, wing] + prop, "full")
    used = {full, g}
    for o in [o for o in bpy.data.objects if o not in used]:
        bpy.data.objects.remove(o)
    return full, g, (hub, axis, radius), muzzles


def prop_axis(blades, spinner):
    """Środek i oś wału: normalna tarczy przez łopaty, środek na osi kołpaka."""
    pts = np.array([game(v.co) for b in blades for v in b.data.vertices])
    tips = []
    for b in blades:
        q = np.array([game(v.co) for v in b.data.vertices])
        s = np.array([game(v.co) for v in spinner.data.vertices]).mean(0)
        tips.append(q[np.argmax(np.linalg.norm(q - s, axis=1))])
    c = np.mean([np.array([game(v.co) for v in b.data.vertices]).mean(0) for b in blades], 0)
    n = np.cross(tips[1] - tips[0], tips[2] - tips[0])
    n /= np.linalg.norm(n)
    n = n if n[2] > 0 else -n
    r = max(np.linalg.norm((p - c) - n * np.dot(p - c, n)) for p in pts)
    print("INFO śmigło: środek", c.round(3), "oś", n.round(4), "promień", round(float(r), 3))
    return c, n, r


# =====================================================================================================
full, glass, prop, muzzles = build_airframe(import_source())
pk.weld(full, 2e-4)
pk.smooth(full, 38)
print("INFO LOD0 bez szyb:", pk.tri_count(full))
if args.geometry_only:
    bpy.ops.wm.save_as_mainfile(filepath=args.blend)
    sys.exit(0)

# --- atlas i wypiek map pomocniczych ------------------------------------------------------------------
NO_SOURCE = (MAST, EXHAUST, GUN, PIT, PILOT, SCOOP, CORE, STRUT, PANEL, CANOPY)
pk.pack_atlas(
    full,
    NO_SOURCE,
    {MAST: 0.4, PIT: 0.5, PILOT: 0.8, CORE: 0.35, EXHAUST: 0.6, CANOPY: 0.7, STRUT: 0.7, SPINNER: 0.9, BLADE: 0.7, WELL: 0.8},
)
maps = pk.bake_maps(full, ATLAS * SS)
sk = pk.Skin(full, maps)
print("INFO pokrycie atlasu %.0f %%" % (100 * maps["mask"].mean()), "gęstość px/m w 2K: %.0f" % (np.median(sk.tri_density) / SS))

X, Y, Z = (lambda p: p[:, 0]), (lambda p: p[:, 1]), (lambda p: p[:, 2])


# =====================================================================================================
# Podział blach E-3. Kadłub: pokrywy silnika, wręgi co ok. 0,5 m, podłużnice. Skrzydło: dźwigar, żebra,
# sloty, klapy, lotki. Rozmieszczenie wg rysunków E-3, granice żółtych pokryw wg malowania źródłowego.
# =====================================================================================================
def zone(x=None, y=None, z=None, up=None, side=None):
    """Zasięg linii: przedziały współrzędnych (x po module), `up` = strona skrzydła, `side` = burta."""

    def f(p, n):
        ok = np.ones(len(p), bool)
        if x:
            ok &= (np.abs(p[:, 0]) >= x[0]) & (np.abs(p[:, 0]) <= x[1])
        if y:
            ok &= (p[:, 1] >= y[0]) & (p[:, 1] <= y[1])
        if z:
            ok &= (p[:, 2] >= z[0]) & (p[:, 2] <= z[1])
        if up is not None:
            ok &= (n[:, 1] > 0) if up else (n[:, 1] <= 0)
        if side:
            ok &= p[:, 0] * side > 0
        return ok

    return f


def around(p):
    """Współrzędna po obwodzie kadłuba [m]."""
    yc = np.interp(p[:, 2], [-3.6, 0, 3.8], [0.28, 0.15, 0.22])
    r = np.interp(p[:, 2], [-3.6, -3, 0, 3, 3.9], [0.13, 0.2, 0.52, 0.45, 0.33])
    return np.arctan2(p[:, 1] - yc, p[:, 0]) * r


BOT = lambda z: np.interp(z, [-3.6, -3.0, 0.3], [0.02, -0.08, -0.50])
TOP = lambda z: np.interp(z, [-2.7, 0.0], [0.50, 0.80])
SHEET = dict(width=0.0065, depth=0.0010, dirt=0.75, dark=0.8)
GAP = dict(width=0.011, depth=0.0025, dirt=1.0)  # klapy, stery, zdejmowane pokrywy


def fuselage():
    # pierścień za kołpakiem i pokrywy silnika
    sk.line([FUS], (0, 0, 3.80), (0, 0, 1), **GAP)
    sk.rows([FUS], (0, 0, 3.80), (0, 0, 1), around, None, 0.075, (-0.022, 0.022))
    slope = (0, 1, -0.02)
    sk.line([FUS, SCOOP], (0, 0.185, 3.0), slope, zone(z=(2.257, 3.80)), **GAP)  # zawias górnej pokrywy
    sk.line([FUS], (0, -0.13, 3.0), slope, zone(z=(2.53, 3.80)), **GAP)
    for y0, z0 in ((0.185, 2.257), (-0.13, 2.53)):
        sk.rows([FUS], (0, y0, 3.0), slope, Z, zone(z=(z0, 3.78)), 0.17, (-0.028, 0.028), 0.0115, 0.0010)
    sk.line([FUS], (0, 0, 2.257), (0, 0, 1), zone(y=(-0.02, 0.478)), **GAP)
    sk.rows([FUS], (0, 0, 2.257), (0, 0, 1), Y, zone(y=(0.0, 0.47)), 0.05, (-0.02, 0.02))
    sk.line([FUS], (0, 0, 2.53), (0, 0, 1), zone(y=(-1, 0.0)), **GAP)
    sk.rows([FUS], (0, 0, 2.53), (0, 0, 1), around, zone(y=(-1, 0.0)), 0.055, (-0.02, 0.02))
    sk.line([FUS], (0, 0.478, 0), (0, 1, 0), zone(z=(1.56, 2.72)), **GAP)
    sk.rows([FUS], (0, 0.478, 0), (0, 1, 0), Z, zone(z=(1.58, 2.70)), 0.13, (0.026,), 0.0115, 0.0010)
    sk.line([FUS], (0, 0, 2.72), (0, 0, 1), zone(y=(0.19, 2)), **GAP)
    sk.rows([FUS], (0, 0, 2.72), (0, 0, 1), around, zone(y=(0.19, 2)), 0.06, (-0.02, 0.02))
    sk.line([FUS], (0, 0, 2.99), (0, 0, 1), zone(y=(-1, -0.13)), **SHEET)
    sk.line([FUS], (0, 0, 0), (1, 0, 0), zone(y=(0.3, 2), z=(2.72, 3.80)), **SHEET)  # łączenie osłon na grzbiecie
    sk.line([FUS], (0, 0, 0), (1, 0, 0), zone(y=(-1, 0), z=(3.45, 3.80)), **SHEET)
    # klapki serwisowe na nosie: ramka czterech linii
    for z0, z1, y0, y1, side in ((3.52, 3.36, 0.30, 0.42, 1), (3.40, 3.18, 0.26, 0.40, -1), (3.30, 3.05, -0.10, 0.02, 0), (2.92, 2.72, -0.36, -0.24, 0)):
        hatch(FUS, (z1, z0), (y0, y1), side)
    # kabina
    for z in (1.56, 0.88, 0.09):
        sk.line([FUS], (0, 0, z), (0, 0, 1), zone(y=(-1, 0.445)), **SHEET)
        sk.rows([FUS], (0, 0, z), (0, 0, 1), around, zone(y=(-1, 0.44)), 0.055, (-0.018, 0.018))
    sk.line([FUS], (0, 0.435, 0), (0, 1, 0), zone(z=(0.09, 1.56)), **SHEET)
    sk.rows([FUS], (0, 0.435, 0), (0, 1, 0), Z, zone(z=(0.09, 1.56)), 0.05, (-0.02,))
    sk.line([FUS], (0, 0.12, 0), (0, 1, 0), zone(z=(0.09, 2.257)), **SHEET)
    sk.rows([FUS], (0, 0.12, 0), (0, 1, 0), Z, zone(z=(0.09, 2.257)), 0.055, (-0.018, 0.018))
    # tył: wręgi i podłużnice
    frames = (-0.40, -0.88, -1.34, -1.78, -2.20, -2.60)
    for z in frames:
        sk.line([FUS], (0, 0, z), (0, 0, 1), **SHEET)
        sk.rows([FUS], (0, 0, z), (0, 0, 1), around, None, 0.055, (-0.018, 0.018))
        sk.ridge([FUS], (0, 0, z), (0, 0, 1), None, 0.045, -0.0006)
    for z in np.add(frames[:-1], np.diff(frames) / 2):
        sk.rows([FUS], (0, 0, z), (0, 0, 1), around, None, 0.06)
        sk.ridge([FUS], (0, 0, z), (0, 0, 1), None, 0.04, -0.0006)
    sk.line([FUS], (0, 0, -3.02), (0, 0, 1), zone(y=(-1, 0.50)), **GAP)
    sk.rows([FUS], (0, 0, -3.02), (0, 0, 1), around, zone(y=(-1, 0.50)), 0.05, (-0.02, 0.02))
    for k in (0.2, 0.4, 0.6, 0.8):
        ya, yb = (float(BOT(z) * (1 - k) + TOP(z) * k) for z in (0.0, -2.6))
        n = (0, 1, -(ya - yb) / 2.6)
        sk.rows([FUS], (0, ya, 0), n, Z, zone(z=(-3.0, 0.07)), 0.06)
        sk.ridge([FUS], (0, ya, 0), n, zone(z=(-3.0, 0.07)), 0.04, -0.0006)
    for s in (0.055, -0.055):  # listwa grzbietowa i brzuszna — styk półskorup
        for y in ((0.3, 2), (-2, -0.02)):
            w = zone(y=y, z=(-2.95, 0.02 if y[0] > 0 else 2.5))
            sk.line([FUS], (s, 0, 0), (1, 0, 0), w, **SHEET)
            sk.rows([FUS], (s, 0, 0), (1, 0, 0), Z, w, 0.055, (0.018 * np.sign(s),))
    hatch(FUS, (-0.36, 0.02), (-0.30, -0.02), 1)  # luk radiostacji
    hatch(FUS, (0.16, 0.36), (0.24, 0.41), 1)  # wlew paliwa
    hatch(FUS, (-2.52, -2.28), (0.02, 0.18), 1)
    hatch(FUS, (-0.78, -0.50), (0.05, 0.27), -1)  # apteczka i tlen
    ring((-2.84, 0.13), 0.035)
    # statecznik pionowy
    fin = lambda p, n: (p[:, 1] > 0.575) & (p[:, 2] < -2.45)
    sk.line([FUS], (0, 0.575, 0), (0, 1, 0), zone(z=(-3.7, -2.55)), **SHEET)
    sk.rows([FUS], (0, 0.575, 0), (0, 1, 0), Z, zone(z=(-3.7, -2.55)), 0.05, (-0.018, 0.018))
    spar = (0, 0.10, 1.0)
    sk.line([FUS], (0, 0.7, -3.30), spar, fin, **SHEET)
    sk.rows([FUS], (0, 0.7, -3.30), spar, Y, fin, 0.05, (-0.018, 0.018))
    for y in (0.76, 0.93, 1.09):
        sk.rows([FUS], (0, y, 0), (0, 1, 0), Z, fin, 0.05)


def hatch(part, z, y, side):
    """Prostokątna klapka: rowek po obwodzie i śruby w narożach."""
    w = lambda p, n: (p[:, 2] > z[0] - 0.004) & (p[:, 2] < z[1] + 0.004) & (p[:, 1] > y[0] - 0.004) & (p[:, 1] < y[1] + 0.004) & (p[:, 0] * side >= 0)
    for zz in z:
        sk.line([part], (0, 0, zz), (0, 0, 1), w, 0.007, 0.0012)
        sk.rows([part], (0, 0, zz), (0, 0, 1), Y, w, 0.07, (0.016 if zz == z[0] else -0.016,), 0.008, 0.0007)
    for yy in y:
        sk.line([part], (0, yy, 0), (0, 1, 0), w, 0.007, 0.0012)


def ring(center, r, side=0):
    i = sk.select([FUS], lambda p, n: (np.abs(p[:, 2] - center[0]) < r * 2) & (np.abs(p[:, 1] - center[1]) < r * 2))
    d = np.hypot(sk.p[i, 2] - center[0], sk.p[i, 1] - center[1]) - r
    sk._groove(i, d, 0.008, 0.0015, 1.0)


# obrys skrzydła w rzucie: krawędź natarcia i spływu (x, z) — proste
LE = lambda x: 2.465 - 0.0658 * (x - 0.536)
TE = lambda x: 0.405 + 0.1741 * (x - 0.76)


def span_line(c, s):
    """Płaszczyzna pionowa przez stałą część cięciwy `c`; `s` = strona skrzydła."""
    a, b = 0.6, 4.7
    za, zb = (LE(x) - c * (LE(x) - TE(x)) for x in (a, b))
    return (s * a, 0, za), (-s * (zb - za), 0, b - a)


def wings():
    w = [WING]
    for s in (1, -1):
        on = lambda x, up=None, z=None: zone(x=x, up=up, side=s, z=z)
        # dźwigar i podział wzdłuż rozpiętości
        for c, x, gap in ((0.43, (0.62, 4.66), SHEET), (0.70, (0.62, 4.66), SHEET), (0.15, (2.70, 4.66), GAP)):
            p0, n = span_line(c, s)
            sk.line(w, p0, n, on(x, True if c == 0.15 else None), **gap)
            sk.rows(w, p0, n, X, on(x), 0.055, (-0.018, 0.018))
        for c in (0.24, 0.335, 0.52, 0.61):
            p0, n = span_line(c, s)
            sk.rows(w, p0, n, X, on((0.62, 4.66)), 0.06)
            sk.ridge(w, p0, n, on((0.62, 4.66)), 0.04, -0.0006)
        p0, n = span_line(0.045, s)
        sk.line(w, p0, n, on((2.70, 4.66), False), **GAP)  # dolna krawędź slotu
        p0, n = span_line(0.785, s)
        sk.line(w, p0, n, on((0.62, 3.07)), **GAP)  # klapy
        sk.rows(w, p0, n, X, on((0.62, 3.07)), 0.055, (0.022,))
        for x in (1.72, 3.07):
            sk.line(w, (s * x, 0, 0), (1, 0, 0), on((0, 9), None, (0.0, LE(x) - 0.785 * (LE(x) - TE(x)))), **GAP)
        for x in (2.70, 4.66):
            sk.line(w, (s * x, 0, 0), (1, 0, 0), on((0, 9), True, (LE(x) - 0.15 * (LE(x) - TE(x)), 9)), **GAP)
        # żebra: rowek co drugi, między nimi same nity
        for k, x in enumerate((0.95, 1.28, 1.62, 1.98, 2.35, 2.70, 3.07, 3.46, 3.85, 4.20, 4.55)):
            zmin = LE(x) - 0.78 * (LE(x) - TE(x))
            zmax = LE(x) - (0.155 if x > 2.6 else 0.02) * (LE(x) - TE(x))
            r = on((0, 9), None, (zmin, zmax))
            if k % 2 == 0:
                sk.line(w, (s * x, 0, 0), (1, 0, 0), r, **SHEET)
                sk.rows(w, (s * x, 0, 0), (1, 0, 0), Z, r, 0.055, (-0.018, 0.018))
            else:
                sk.rows(w, (s * x, 0, 0), (1, 0, 0), Z, r, 0.06)
            sk.ridge(w, (s * x, 0, 0), (1, 0, 0), r, 0.045, -0.0006)
        # końcówka wzdłuż granicy żółtej farby, owiewka przy kadłubie
        a, b = np.array((4.67, 2.15)), np.array((4.826, 1.126))
        d = b - a
        sk.line(w, (s * a[0], 0, a[1]), (s * -d[1], 0, d[0]), None, **SHEET)
        sk.rows(w, (s * a[0], 0, a[1]), (s * -d[1], 0, d[0]), Z, None, 0.05, (0.018,))
        sk.line(w, (s * 0.60, 0, 0), (1, 0, 0), on((0.5, 0.7)), **SHEET)
        sk.rows(w, (s * 0.60, 0, 0), (1, 0, 0), Z, on((0.5, 0.7)), 0.06, (0.02, -0.02))
        # luki uzbrojenia: magazynek MG FF od góry i od spodu
        for up, (x0, x1), (z0, z1) in ((True, (1.80, 2.22), (1.42, 1.80)), (False, (1.98, 2.34), (1.10, 1.44)), (False, (3.20, 3.42), (1.45, 1.62))):
            r = zone(x=(x0 - 0.004, x1 + 0.004), z=(z0 - 0.004, z1 + 0.004), up=up, side=s)
            for x in (x0, x1):
                sk.line(w, (s * x, 0, 0), (1, 0, 0), r, 0.008, 0.0014)
            for z in (z0, z1):
                sk.line(w, (0, 0, z), (0, 0, 1), r, 0.008, 0.0014)
                sk.rows(w, (0, 0, z), (0, 0, 1), X, r, 0.075, (0.018 if z == z0 else -0.018,), 0.009, 0.0009)
        # lotka kryta płótnem: żebra jako łagodne grzbiety
        for x in np.arange(3.22, 4.8, 0.19):
            sk.ridge([AIL], (s * x, 0, 0), (1, 0, 0), zone(side=s), 0.022, 0.0022)
            sk.line([AIL], (s * x, 0, 0), (1, 0, 0), zone(side=s), 0.004, 0.0, 0.35, 0.4)
        # usterzenie
        for x in (0.42, 0.74, 1.06):
            sk.line([STAB], (s * x, 0, 0), (1, 0, 0), zone(side=s), **SHEET)
            sk.rows([STAB], (s * x, 0, 0), (1, 0, 0), Z, zone(side=s), 0.05, (-0.016, 0.016))
        for x in np.arange(0.22, 1.45, 0.17):
            sk.ridge([ELEV], (s * x, 0, 0), (1, 0, 0), zone(side=s), 0.02, 0.0020)
            sk.line([ELEV], (s * x, 0, 0), (1, 0, 0), zone(side=s), 0.004, 0.0, 0.35, 0.4)
        sk.line([ELEV], (s * 0.62, 0, 0), (1, 0, 0), zone(side=s, z=(-9, -3.86)), 0.007, 0.0012)
    sk.line([STAB], (0, 0, -3.34), (0, 0, 1), None, **SHEET)
    sk.rows([STAB], (0, 0, -3.34), (0, 0, 1), X, None, 0.05, (-0.016, 0.016))
    for y in np.arange(0.12, 1.2, 0.17):
        sk.ridge([RUD], (0, y, 0), (0, 1, 0), None, 0.02, 0.0020)
        sk.line([RUD], (0, y, 0), (0, 1, 0), None, 0.004, 0.0, 0.35, 0.4)
    # szczeliny na granicach części: poszycie ↔ stery
    for s in (1, -1):
        z = lambda x: 1.16 + 0.02 * (x - 3.07)
        sk.line([SPINNER], (0, 0, 4.05), prop[1], None, 0.007, 0.0014)


def wheels():
    """Schowane koło i osłona goleni na klapie wnęki."""
    i = sk.select([WELL])
    x, z = np.abs(sk.p[i, 0]), sk.p[i, 2]
    d = np.hypot(x - WHEEL[0], z - WHEEL[1])
    rubber = (d > 0.205) & (d < 0.312)
    hub = d <= 0.205
    gap = (d >= 0.312) & (d < 0.40)
    leg = ~(rubber | hub | gap)
    col = np.tile(np.array(GREY, np.float32), (len(i), 1))
    col[rubber] = srgb(30, 29, 28)
    col[hub] = srgb(92, 96, 96)
    col[gap] = srgb(14, 14, 14)
    ring_d = np.minimum(np.abs(d - 0.205), np.minimum(np.abs(d - 0.312), np.abs(d - 0.12)))
    sk._groove(i, ring_d, 0.010, 0.004, 0.8)
    sk.height[i] += np.where(rubber, 0.012 * np.sqrt(np.clip(1 - ((d - 0.258) / 0.054) ** 2, 0, 1)), 0)
    a = np.arctan2(z - WHEEL[1], x - WHEEL[0])
    bolt = np.hypot(d - 0.16, (np.mod(a, np.pi / 4) - np.pi / 8) * 0.16)
    col[hub & (bolt < 0.022)] = srgb(20, 20, 20)
    # osłona goleni: obrys wzdłuż krawędzi wnęki
    return i, col, np.where(rubber, 0.85, np.where(gap, 0.95, 0.5)), leg


print("INFO linie i nity…")
fuselage()
wings()
wheel_i, wheel_col, wheel_rough, _ = wheels()


# =====================================================================================================
def paint():
    p, n, part = sk.p, sk.n, sk.part
    x, y, z = p.T
    na, nb = sk.get("noise_a"), sk.get("noise_b")
    fine, mid, coarse = na.T
    st_fus, st_wing, blotch = nb.T
    col = sk.get("color").copy()
    spec = sk.get("spec")[:, 0]
    props = sk.get("props")
    ao = sk.get("ao")[:, 0]
    source = np.isin(part, (FUS, WING, STAB, AIL, RUD, ELEV, RAD, SPINNER, BLADE)) & ~np.isin(part, NO_SOURCE)
    skin = np.isin(part, (FUS, WING, STAB, AIL, RUD, ELEV, RAD, SCOOP, STRUT, WELL, CANOPY))

    # --- żółć: ciemniejsza, nierówna ---
    yellow = smoothstep(0.35, 0.6, (col[:, 0] - col[:, 2]) / np.maximum(col[:, 0], 1e-3)) * (col[:, 0] > 0.25) * np.isin(part, (FUS, WING, AIL, RUD, SCOOP))
    lum = np.clip(col[:, 1] / srgb(255, 200, 50)[1], 0.6, 1.1)
    new = np.array(srgb(212, 166, 44), np.float32) * (lum * (0.80 + 0.40 * coarse))[:, None]
    new = new * (1 - 0.35 * smoothstep(0.52, 0.75, mid)[:, None] * np.array((0.3, 0.5, 0.6), np.float32))
    col = col * (1 - yellow[:, None]) + new * yellow[:, None]

    # --- blachy różnią się odcieniem: numer pola z wręg i żeber ---
    ax = np.abs(x)
    stations = np.array((-3.02, -2.60, -2.20, -1.78, -1.34, -0.88, -0.40, 0.09, 0.88, 1.56, 2.257, 2.72, 3.80))
    ribs = np.array((0.60, 0.95, 1.62, 2.35, 3.07, 3.85, 4.55))
    chord = np.clip((LE(ax) - z) / (LE(ax) - TE(ax)), 0, 1)
    cell_f = np.searchsorted(stations, z) * 7 + (y > 0.185) * 3 + (x > 0) * 101
    cell_w = np.searchsorted(ribs, ax) * 5 + np.searchsorted((0.15, 0.43, 0.70), chord) * 2 + (x > 0) * 57 + (n[:, 1] > 0) * 211
    cell = np.where(np.isin(part, (WING, STAB)), cell_w + 1000, cell_f)
    tone = np.random.default_rng(109).uniform(-1, 1, 2000)[np.mod(cell, 2000)]
    tone = np.where(np.isin(part, (FUS, WING, STAB)), tone, 0)

    metal = np.where(source, smoothstep(0.30, 0.60, spec) * np.isin(part, (FUS, WING, STAB, AIL, RUD, ELEV)), props[:, 2])
    metal *= np.where(source, smoothstep(0.30, 0.50, mid + 0.35 * fine), 1)  # odpryski drobniejsze niż w źródle
    chips = source & (metal > 0.02)
    base_paint = np.where(yellow[:, None] > 0.5, new, np.array(GREY, np.float32))
    light = source & (spec > 0.2)  # jasne plamy źródła pod odpryskami wracają do koloru farby
    k = (smoothstep(0.2, 0.4, spec) * light)[:, None]
    col = col * (1 - k) + base_paint * k
    bare = np.array(srgb(170, 172, 168), np.float32) * (0.75 + 0.5 * fine)[:, None]
    m = np.where(chips, metal, 0)[:, None]
    col = col * (1 - m) + bare * m

    v = 1 + 0.055 * tone + 0.16 * (coarse - 0.5) + 0.10 * (mid - 0.5) + 0.10 * (blotch - 0.5)
    # smugi z prądem powietrza: na skrzydłach zmienne w poprzek x, na kadłubie w poprzek y
    v -= 0.22 * smoothstep(0.50, 0.72, st_fus) * (0.4 + 0.6 * smoothstep(0.35, 0.65, coarse))
    col *= np.where(skin, v, 1 + 0.10 * (mid - 0.5))[:, None]

    # --- brud przy liniach i zacieki ---
    grime = np.array(srgb(58, 52, 44), np.float32)

    def cover(amount, tint):
        nonlocal col
        a = np.clip(amount, 0, 1)[:, None]
        col = col * (1 - a) + np.asarray(tint, np.float32) * a

    cover(0.34 * sk.dirt * (0.55 + 0.9 * mid) * skin, grime)
    cover(0.45 * sk.streak * smoothstep(0.40, 0.62, st_fus) * skin, grime)
    cover(0.50 * np.clip(1 - ao, 0, 1) * skin, grime)

    # --- okopcenie ---
    soot = srgb(26, 24, 22)
    plume = np.exp(-(((y - (0.035 + 0.02 * (2.5 - z))) / np.interp(z, [-1.5, 2.6], [0.26, 0.075])) ** 2))
    plume *= np.interp(z, [-1.3, 1.2, 2.55, 3.45, 3.52], [0, 0.55, 1, 0.55, 0]) * (np.abs(n[:, 0]) > 0.25)
    cover(0.95 * plume * (0.55 + 0.95 * st_fus) * np.isin(part, (FUS, SCOOP)), soot)
    root = np.exp(-((ax - 0.50) / 0.22) ** 2) * (n[:, 1] > 0) * np.interp(z, [0.2, 2.2, 2.55], [0.1, 0.7, 0.3])
    cover(0.55 * root * (0.3 + st_fus) * (part == WING), soot)
    gun = np.exp(-((ax - 2.0) / 0.055) ** 2) * np.interp(z, [1.55, 2.2, 2.5], [0, 0.55, 0.9])
    cover(0.75 * gun * (0.45 + st_fus) * (part == WING), soot)
    trough = np.exp(-((ax - 0.205) / 0.05) ** 2) * np.interp(z, [1.7, 2.70, 2.80, 3.3, 3.75], [0, 0.30, 0.95, 0.55, 0]) * (y > 0.5)
    cover(0.85 * trough * (0.5 + 0.8 * mid) * (part == FUS), soot)
    oil = np.exp(-((x + 0.03) / 0.16) ** 2) * (n[:, 1] < -0.3) * np.interp(z, [-1.6, 1.8, 3.0], [0, 0.8, 0.2])
    cover(0.60 * oil * smoothstep(0.45, 0.66, st_fus) * (part == FUS), srgb(38, 30, 22))
    spill = np.exp(-((ax - 0.98) / 0.30) ** 2) * (n[:, 1] < 0) * np.interp(z, [0.3, 1.0, 1.1], [0.2, 0.7, 0])
    cover(0.45 * spill * smoothstep(0.42, 0.62, st_fus) * (part == WING), srgb(46, 38, 30))
    walk = smoothstep(0.52, 0.62, coarse) * smoothstep(0.45, 0.6, mid) * (n[:, 1] > 0.3) * np.interp(ax, [0.5, 0.7, 1.1, 1.4], [0, 1, 0.8, 0]) * (z > 0.6) * (z < 2.1)
    cover(0.30 * walk * (part == WING), grime)

    # --- rowki, nity ---
    line_dark = np.where(yellow > 0.5, 0.62, 0.70)
    col *= (1 - line_dark * sk.groove * skin)[:, None]
    worn = sk.rivets * skin
    col *= (1 - 0.30 * worn)[:, None]
    shiny = worn * smoothstep(0.58, 0.72, fine) * 0.8

    # --- koło, tablica przyrządów, wnętrza ---
    col[wheel_i] = np.where((wheel_col == np.array(GREY, np.float32)).all(1)[:, None], col[wheel_i], wheel_col * (0.8 + 0.4 * mid[wheel_i])[:, None])
    dial = part == PANEL
    gx, gy = np.mod(x + 0.2, 0.08) - 0.04, np.mod(y - 0.02, 0.08) - 0.04
    d = np.hypot(gx, gy)
    face = dial & (n[:, 2] < -0.5)
    col[face & (d < 0.031)] = srgb(12, 12, 13)
    col[face & (np.abs(d - 0.032) < 0.003)] = srgb(120, 122, 118)
    needle = face & (d < 0.026) & (np.abs(gx * np.cos(np.floor(x / 0.08) * 2.1) + gy * np.sin(np.floor(x / 0.08) * 2.1)) < 0.0022)
    col[needle] = srgb(210, 208, 190)
    col *= np.where(np.isin(part, (PIT, PILOT, PANEL)), 0.35 + 0.65 * ao, 1)[:, None]
    # wydechy: przepalona stal, rdza plamami, sadza w szczelinach między rurami
    ex = part == EXHAUST
    rust = np.array(srgb(120, 72, 46), np.float32)
    k = (0.55 * smoothstep(0.42, 0.62, mid))[ex, None]
    col[ex] = (col[ex] * (1 - k) + rust * k * (col[ex].max(1) > 0.02)[:, None]) * (0.15 + 0.85 * ao[ex] ** 2)[:, None]

    rough = np.where(source, 0.50 + 0.05 * tone + 0.20 * (mid - 0.5) + 0.12 * (coarse - 0.5), props[:, 1])
    rough = np.where(np.isin(part, (SCOOP, STRUT, CANOPY, WELL)), 0.50 + 0.2 * (mid - 0.5), rough)
    rough += 0.25 * np.clip(sk.dirt * 0.5 + plume * (part == FUS) + gun * (part == WING), 0, 1) * skin
    rough = np.where(np.isin(part, (AIL, RUD, ELEV)), rough + 0.12, rough)  # płótno matowe
    rough = np.where(part == SPINNER, 0.42 + 0.2 * (mid - 0.5), np.where(part == BLADE, 0.45 + 0.2 * (mid - 0.5), rough))
    rough = np.where(chips, rough * (1 - metal) + (0.46 + 0.15 * mid) * metal, rough)
    rough[wheel_i] = np.where(wheel_rough == 0.5, rough[wheel_i], wheel_rough)
    metal = np.where(chips, 0.7 * metal, metal)  # czysty metal odbijałby samo ciemne morze
    metal = np.maximum(metal, shiny)
    metal = metal * (1 - 0.7 * sk.groove)

    # D3: oznaczenia (krzyże, numer, swastyka) mają zostać jak w źródle
    src_l, new_l = sk.get("color") @ LUMA, col @ LUMA
    flat = source & (sk.groove < 0.05) & (sk.rivets < 0.05) & (yellow < 0.1)
    for name, zone_ in (("swastyka", (part == FUS) & (z < -2.9) & (y > 0.6)), ("krzyże i numer", (part == WING) | ((part == FUS) & (z < 0)))):
        dark, white = flat & zone_ & (src_l < 0.05), flat & zone_ & (src_l > 0.75) & (spec < 0.2)
        share = lambda ok, m: "%.1f %% z %d" % (100 * ok[m].mean(), m.sum()) if m.any() else "brak"
        print("INFO oznaczenia,", name, "— zachowane teksele ciemne:", share(new_l < 0.10, dark), "białe:", share(new_l > 0.45, white))

    # nierówność blach między żebrami — widać ją w odbiciach
    sk.height += np.where(np.isin(part, (FUS, WING, STAB)), 0.0020 * (blotch - 0.5) + 0.0016 * (coarse - 0.5), 0)
    return np.clip(col, 0, 1), np.clip(rough, 0.05, 1), np.clip(metal, 0, 1), ao


def compose():
    col, rough, metal, ao = paint()
    k = SS
    valid = pk.downsample(sk.valid.astype(np.float32), k) > 0.5
    c = pk.dilate(pk.downsample(sk.image(col), k), valid)
    orm = pk.dilate(pk.downsample(sk.image(np.stack([ao, rough, metal], -1)), k), valid)
    nm = pk.downsample(sk.normal_map(), k)
    nm /= np.linalg.norm(nm, axis=-1, keepdims=True)
    return pk.to_srgb(c), orm, nm * 0.5 + 0.5


print("INFO malowanie…")
maps_dir = args.maps or bpy.app.tempdir
os.makedirs(maps_dir, exist_ok=True)
color, orm, normal = compose()
imgs = [
    pk.save_image("bf109_color", color, os.path.join(maps_dir, "bf109_color.png"), "sRGB"),
    pk.save_image("bf109_orm", orm, os.path.join(maps_dir, "bf109_orm.png"), "Non-Color"),
    pk.save_image("bf109_normal", normal, os.path.join(maps_dir, "bf109_normal.png"), "Non-Color"),
]
del maps, sk
paint_mat = pk.paint_material("bf109_paint", *imgs)


# --- szyby i tarcza śmigła ----------------------------------------------------------------------------
def simple_material(name, rgb, alpha, rough, image=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Alpha"].default_value = alpha
    if image:
        t = m.node_tree.nodes.new("ShaderNodeTexImage")
        t.image = image
        m.node_tree.links.new(t.outputs[0], b.inputs["Base Color"])
        m.node_tree.links.new(t.outputs[1], b.inputs["Alpha"])
    m.surface_render_method = "BLENDED"
    return m


glass_mat = simple_material("glass", srgb(60, 74, 78), 0.22, 0.06)


def disc_image(n=512):
    """Rozmyte łopaty: ciemna, przezroczysta tarcza z żółtym pierścieniem końcówek i lekkimi smugami."""
    g = (np.arange(n) + 0.5) / n * 2 - 1
    gx, gy = np.meshgrid(g, g)
    r, a = np.hypot(gx, gy), np.arctan2(gy, gx)
    chord = np.interp(r, [0.0, 0.17, 0.30, 0.55, 0.85, 0.97, 1.0], [0, 0.2, 0.8, 1.0, 0.75, 0.35, 0])
    streaks = 0.70 + 0.30 * np.cos(3 * a) + 0.10 * np.cos(6 * a + 9 * r)
    alpha = np.clip(0.24 * chord * streaks * (r < 1), 0, 1)
    tip = smoothstep(0.84, 0.88, r)[..., None]
    rgb = np.array([46, 48, 44]) / 255 * (1 - tip) + np.array([190, 150, 60]) / 255 * tip
    img = bpy.data.images.new("prop_disc", n, n, alpha=True)
    img.pixels.foreach_set(np.concatenate([rgb, alpha[..., None]], -1).astype(np.float32).ravel())
    img.pack()
    return img


disc_mat = simple_material("prop_disc", (1, 1, 1), 1, 0.9, disc_image())

# --- LOD-y ---------------------------------------------------------------------------------------------
hub, axis, radius = prop
# węzeł śmigła: początek w piaście, lokalne +Z gry = oś wału
prop_frame = Matrix.Translation(blend(hub)) @ Vector((0, -1, 0)).rotation_difference(blend(axis)).to_matrix().to_4x4()
LODS = ((0, None, None), (1, 6400, 240), (2, 1180, 60))
exported, report = [], {}


def drop_parts(o, parts):
    me = o.data
    part = np.empty(len(me.polygons), np.float32)
    me.attributes["part"].data.foreach_get("value", part)
    delete_faces(o, np.flatnonzero(np.isin(np.rint(part), parts)).tolist())


def to_prop_frame(o):
    o.data.transform(prop_frame.inverted())
    o.matrix_world = prop_frame


for lod, budget, blade_budget in LODS:
    groups = {
        f"prop_blades_lod{lod}": lambda part, c: part == BLADE,
        f"prop_spinner_lod{lod}": lambda part, c: part == SPINNER,
        f"wing_L_outer_lod{lod}": lambda part, c: np.isin(part, (WING, AIL, GUN, MAST)) & (c[:, 0] > WING_CUT_X),
        f"wing_R_outer_lod{lod}": lambda part, c: np.isin(part, (WING, AIL, GUN, MAST)) & (c[:, 0] < -WING_CUT_X),
        f"airframe_lod{lod}": lambda part, c: np.ones(len(part), bool),
    }
    m = pk.duplicate(full, "lod")
    if budget:
        blades = pk.split_by_part(m, {"b": groups[f"prop_blades_lod{lod}"], "rest": groups[f"airframe_lod{lod}"]})
        bpy.data.objects.remove(m)
        rest = blades["rest"]
        # drobiazgi niewidoczne z tej odległości
        drop_parts(rest, [PANEL, CORE] if lod == 1 else [PANEL, CORE, PIT, GUN, STRUT, CANOPY, PILOT, MAST])
        if lod == 1:
            comps = [i for f, lo, hi in components(rest) if hi[2] - lo[2] > 3 and hi[0] - lo[0] < 0.02 for i in f]
            delete_faces(rest, comps)  # drut anteny
        pk.decimate(blades["b"], blade_budget)
        pk.decimate(rest, budget)
        m = pk.join([rest, blades["b"]], "lod")
        pk.smooth(m, 50 if lod == 1 else 65)
    bm = bmesh.new()
    bm.from_mesh(m.data)
    layer = bm.faces.layers.float["part"]
    for s in (1, -1):
        faces = [f for f in bm.faces if round(f[layer]) in (WING, AIL)]
        geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(s * WING_CUT_X, 0, 0), plane_no=(1, 0, 0))
    bm.to_mesh(m.data)
    bm.free()
    pk.freeze_normals(m)
    for name, o in pk.split_by_part(m, groups).items():
        pk.thaw_normals(o)
        pk.finish_mesh(o, paint_mat)
        if name.startswith("prop"):
            to_prop_frame(o)
        exported.append(o)
        report[name] = pk.tri_count(o)
    bpy.data.objects.remove(m)
    g = pk.duplicate(glass, f"glass_lod{lod}")
    pk.smooth(g, 20)
    pk.finish_mesh(g, glass_mat)
    exported.append(g)
    report[g.name] = pk.tri_count(g)

n = 40
ring_pts = [(1.0 * np.cos(2 * np.pi * i / n), 1.0 * np.sin(2 * np.pi * i / n)) for i in range(n)]
me = bpy.data.meshes.new("prop_disc")
me.from_pydata([(px * radius, 0, py * radius) for px, py in ring_pts], [], [tuple(range(n))])
uv = me.uv_layers.new(name="atlas")
for l in me.loops:
    px, py = ring_pts[l.vertex_index]
    uv.data[l.index].uv = (px / 2 + 0.5, py / 2 + 0.5)
disc = bpy.data.objects.new("prop_disc", me)
bpy.context.scene.collection.objects.link(disc)
disc.matrix_world = prop_frame
pk.finish_mesh(disc, disc_mat)
exported.append(disc)

for name, pos in muzzles.items():
    e = bpy.data.objects.new("muzzle_" + name, None)
    e.location = blend(pos)
    bpy.context.scene.collection.objects.link(e)
    exported.append(e)

size = pk.export_glb(exported, args.out)
for lod in range(3):
    t = {k: v for k, v in report.items() if k.endswith(f"lod{lod}")}
    print(f"INFO LOD{lod}: {sum(t.values())} trójkątów", t)
print("INFO", args.out, round(size / 1e6, 2), "MB")
if args.blend:
    bpy.ops.wm.save_as_mainfile(filepath=args.blend, compress=True)
