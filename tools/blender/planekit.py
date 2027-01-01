"""Wspólne narzędzia samolotów (docs/grafika-v2-blender.md, etapy G2a-c): wypiek map pomocniczych do
atlasu, linie blach i nity liczone we współrzędnych modelu, mapa normalnych z wysokości, LOD-y i eksport.

Układ gry: +X lewe skrzydło, +Y góra, +Z nos. W Blenderze to (x, -z, y); `game()` i `blend()` przeliczają.
"""

import os

import bmesh
import bpy
import numpy as np
from bpy_extras.mesh_utils import mesh_linked_uv_islands
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

# układ gry → układ Blendera
AXES = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))

# Ułożenie modeli źródłowych w grze, zmierzone przed grafiką v2 (macierze z plane-mesh.ts: skala do rozpiętości,
# wyśrodkowanie po bbox z podwoziem). Wypalone, więc strefy trafień i lufy z JSON zostają na swoich miejscach.
GAME_FROM_SOURCE = {
    # 11,23 m
    "spitfire": Matrix.Translation((0, 0.0983499447, 0.0341188788)) @ Matrix.Scale(1.1172780075794888, 4),
    # 9,93 m, pochylenie 13°
    "bf109": Matrix(
        (
            (1.1255772494, 0, 0, 0),
            (0, 1.0967287, -0.2532, -7.194459728),
            (0, 0.2532, 1.0967287, -10.065693297),
            (0, 0, 0, 1),
        )
    ),
    # 12 m, obrót −90°, pochylenie 12°; bbox także ze zbiornikiem
    "zero": Matrix(
        (
            (0, 0, -0.0189816151, -0.1163433194),
            (-0.0039464994, 0.0185668208, 0, -1.4822634459),
            (0.0185668208, 0.0039464994, 0, -1.0338457823),
            (0, 0, 0, 1),
        )
    ),
}


# Numery plików w grze. Nowy model to nowe UV, więc `damage.py` i `debris.py` trzeba wtedy puścić od nowa (nowy numer zestawu).
MODEL_FILE = {"spitfire": "spitfire-v3", "bf109": "bf109-v3", "zero": "zero-v3"}
KIT_VERSION = {"spitfire": "v2", "bf109": "v2", "zero": "v2"}

# Ruchome części (W14): numer w atrybucie ścian `move` i część samolotu, do której należą w spoczynku.
# Ster wysokości to jeden węzeł, bo obie połówki siedzą na wspólnym wale. `flap_*_outer` to kawałek klapy za podziałem skrzydła
# (odpada z końcówką), a `slat_*` to sloty Bf 109.
AILERON, ELEVATOR, RUDDER, FLAP, SLAT = 1, 2, 3, 4, 5
MOVABLE = {
    "aileron_L": (AILERON, 1, "wing_L_outer"),
    "aileron_R": (AILERON, -1, "wing_R_outer"),
    "elevator": (ELEVATOR, 0, "airframe"),
    "rudder": (RUDDER, 0, "airframe"),
    "flap_L_outer": (FLAP, 1, "wing_L_outer"),
    "flap_R_outer": (FLAP, -1, "wing_R_outer"),
    "flap_L": (FLAP, 1, "airframe"),
    "flap_R": (FLAP, -1, "airframe"),
    "slat_L": (SLAT, 1, "wing_L_outer"),
    "slat_R": (SLAT, -1, "wing_R_outer"),
}


def blend(p):
    """Punkt z układu gry w układzie Blendera."""
    return Vector((p[0], -p[2], p[1]))


def game(v):
    """Punkt z układu Blendera w układzie gry."""
    return Vector((v[0], v[2], -v[1]))


def srgb(r, g, b):
    """Barwa 0-255 sRGB → liniowa krotka float."""
    return tuple(float(c) for c in to_linear(np.array([r, g, b], np.float32) / 255))


def to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# --- geometria ---------------------------------------------------------------------------------------


def select_only(*objs):
    bpy.ops.object.select_all(action="DESELECT")  # importer zostawia wszystko zaznaczone
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def join(objs, name):
    select_only(*objs)
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    return o


def duplicate(o, name):
    d = o.copy()
    d.data = o.data.copy()
    d.name = d.data.name = name
    bpy.context.scene.collection.objects.link(d)
    return d


def tri_count(o):
    o.data.calc_loop_triangles()
    return len(o.data.loop_triangles)


def weld(o, dist=1e-4):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-5)
    bm.to_mesh(o.data)
    bm.free()


def drop_custom_normals(o):
    a = o.data.attributes.get("custom_normal")
    if a:
        o.data.attributes.remove(a)


def smooth(o, angle_deg=35):
    drop_custom_normals(o)
    select_only(o)
    bpy.ops.object.shade_smooth_by_angle(angle=np.radians(angle_deg))


def decimate(o, target_tris):
    n = tri_count(o)
    if n <= target_tris:
        return
    select_only(o)
    m = o.modifiers.new("d", "DECIMATE")
    m.ratio = target_tris / n
    bpy.ops.object.modifier_apply(modifier="d")


def set_face_attrs(o, part, tint, rough=0.6, metal=0.0):
    """Etykieta części i barwa zastępcza (używana tam, gdzie nie ma tekstury źródłowej)."""
    me = o.data
    n = len(me.polygons)
    for name, val in (("part", part), ("rough0", rough), ("metal0", metal)):
        a = me.attributes.get(name) or me.attributes.new(name, "FLOAT", "FACE")
        a.data.foreach_set("value", np.full(n, val, np.float32))
    a = me.attributes.get("tint") or me.attributes.new("tint", "FLOAT_VECTOR", "FACE")
    a.data.foreach_set("vector", np.tile(np.array(tint, np.float32), n))


def set_move(o, move, faces=None):
    """Ruchoma część, do której należą ściany (AILERON…); bez wywołania ściana jest nieruchoma."""
    a = o.data.attributes.get("move") or o.data.attributes.new("move", "FLOAT", "FACE")
    v = np.zeros(len(o.data.polygons), np.float32)
    a.data.foreach_get("value", v)
    v[slice(None) if faces is None else faces] = move
    a.data.foreach_set("value", v)


def sheet(name, grid, outward, material):
    """Płat z siatki punktów `grid[i][j]` (układ gry), zwrócony w stronę `outward`."""
    n = len(grid[0])
    verts = [tuple(p) for row in grid for p in row]
    faces = [(i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j) for i in range(len(grid) - 1) for j in range(n - 1)]
    o = mesh_from(name, verts, faces, material)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    for f in bm.faces:
        if f.normal.dot(blend(outward)) < 0:
            f.normal_flip()
    bm.to_mesh(o.data)
    bm.free()
    return o


def hinge_rings(name, o, a, b, up, n, k, fill, probe):
    """Półokręgi wzdłuż zawiasu a→b, po jednym na przekrój; `fill` = promień jako część grubości `o` mierzonej `probe` m przed zawiasem."""
    hit = surface(o)
    a, b, up = np.array(a, float), np.array(b, float), np.array(up, float)
    axis = (b - a) / np.linalg.norm(b - a)
    fwd = np.array((0, 0, 1.0)) - axis * axis[2]
    fwd /= np.linalg.norm(fwd)
    up = up - axis * (axis @ up)
    up /= np.linalg.norm(up)
    rings = []
    for t in np.linspace(0, 1, n):
        c = a + (b - a) * t
        q = c + fwd * probe
        far = [(np.array(h) - c) @ up if (h := hit(q + d * up * 0.3, -d * up)) else d * 0.004 for d in (1, -1)]
        c, r = c + up * sum(far) / 2, fill * (far[0] - far[1])  # środek grubości bywa o centymetr obok prostego zawiasu
        rings.append([c + r * (up * np.sin(w) + fwd * np.cos(w)) for w in np.linspace(-np.pi / 2, np.pi / 2, k + 1)])
    print("INFO nosek", name, "promień", [round(float(np.linalg.norm(r[0] - r[-1]) / 2), 3) for r in rings])
    return rings


def hinge_nose(name, control, a, b, up, material, n=8, k=6, fill=0.48):
    """Zaokrąglony nosek steru wokół zawiasu a→b: w spoczynku siedzi w skrzydle, po wychyleniu wypełnia szczelinę.

    `up` = kierunek w poprzek grubości steru. Promień to część `fill` grubości steru przy zawiasie (0,5 = równo z poszyciem).
    """
    return loft(name, hinge_rings(name, control, a, b, up, n, k, fill, -0.004), material)


def hinge_cove(name, fixed, a, b, up, material, n=8, k=6, probe=0.02, extend=0.0):
    """Nieruchoma wklęsła wnęka, w której obraca się nosek z `hinge_nose`: zamyka od tyłu otwarte skrzydło lub statecznik `fixed`.

    `extend` = o ile [m] wnęka sięga poza końce zawiasu; oba jej końce są zaślepione.
    """
    a, b = np.array(a, float), np.array(b, float)
    along = (b - a) / np.linalg.norm(b - a)
    a, b = a - along * extend, b + along * extend
    shift = np.array((0, 0, probe))  # brzeg wnęki leży na poszyciu tuż przed szczeliną
    rings = [np.array(r) + shift for r in hinge_rings(name, fixed, a, b, up, n, k, 0.499, probe)]
    ends = [sheet(name, [r, np.repeat((r[:1] + r[-1:]) / 2, len(r), 0)], d, material) for r, d in ((rings[0], along), (rings[-1], -along))]
    for o in ends:
        weld(o)  # wachlarz zbiega się w jednym punkcie
    return join([sheet(name, rings, (0, 0, -1), material), *ends], name)


def hinge_frame(a, b):
    """Węzeł steru w układzie Blendera: początek w połowie zawiasu, lokalna oś X = zawias a→b, Z do przodu.

    Dodatni obrót wokół X podnosi krawędź spływu (a przy zawiasie skierowanym w górę przesuwa ją w prawo).
    """
    a, b = Vector(a), Vector(b)
    x = (b - a).normalized()
    z = Vector((0, 0, 1))
    z = (z - x * z.dot(x)).normalized()
    m = Matrix((x, z.cross(x), z)).transposed().to_4x4()
    m.translation = (a + b) / 2
    return AXES @ m @ AXES.inverted()


def nudge(o, dz):
    """Odsuwa część wzdłuż kadłuba [m]."""
    o.data.transform(Matrix.Translation(blend((0, 0, dz))))


def bisect_box(o, lo, hi, co, no, facing=None):
    """Tnie płaszczyzną ściany, których pudełko zachodzi na `lo`…`hi` (układ gry): także długie trójkąty z daleka.

    `facing` = tylko ściany zwrócone w tę stronę.
    """
    bm = bmesh.new()
    bm.from_mesh(o.data)
    lo, hi = np.array(lo, float), np.array(hi, float)

    def near(f):
        p = np.array([game(v.co) for v in f.verts])
        return (p.max(0) > lo).all() and (p.min(0) < hi).all()

    faces = [f for f in bm.faces if near(f) and (facing is None or f.normal.dot(blend(facing)) > 0.2)]
    # słowniki zamiast zbiorów: ta sama kolejność przy każdym uruchomieniu
    geom = faces + list(dict.fromkeys(e for f in faces for e in f.edges)) + list(dict.fromkeys(v for f in faces for v in f.verts))
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=blend(co), plane_no=blend(no))
    bm.to_mesh(o.data)
    bm.free()


def rib(s, x, zs, hit, facing, plain):
    """Pionowa ścianka przekroju skrzydła w `x`, zwrócona w stronę `facing` (±1 = od kadłuba / do kadłuba)."""
    pairs = [(hit((s * x, 1, z), (0, -1, 0)), hit((s * x, -2, z), (0, 1, 0))) for z in zs]
    rows = [[(s * x, a[1] - 0.0008, z), (s * x, b[1] + 0.0008, z)] for z, (a, b) in zip(zs, pairs) if a and b]
    return sheet("rib", rows, (s * facing, 0, 0), plain)


def split_flap(wing, s, flap_x, flap_z, plain):
    """Klapa krokodylowa: płat spodu skrzydła na zawiasie, jego wewnętrzna strona i wnęka nad nim. Zwraca (klapa, części, zawias).

    `s` = strona (1 lewa), `flap_x` = zasięg |x|, `flap_z(|x|)` = przednia krawędź klapy.
    """
    x0, x1 = flap_x
    hinge_no = (-s * (flap_z(x1) - flap_z(x0)), 0, x1 - x0)
    bm = bmesh.new()
    bm.from_mesh(wing.data)
    low = lambda f: game(f.normal)[1] < -0.2 and 0.4 < s * game(f.calc_center_median())[0] < 3.2 and -1 < game(f.calc_center_median())[2] < 1.5
    for co, no in (((s * x0, 0, 0), (1, 0, 0)), ((s * x1, 0, 0), (1, 0, 0)), ((s * x0, 0, flap_z(x0)), hinge_no)):
        faces = [f for f in bm.faces if low(f)]
        geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=blend(co), plane_no=blend(no))
    bm.to_mesh(wing.data)
    bm.free()
    hit = surface(wing)
    c, n = face_centers(wing)
    ax = s * c[:, 0]
    inside = (n[:, 1] < 0) & (ax > x0) & (ax < x1) & (c[:, 2] < flap_z(ax)) & (c[:, 2] > -1)
    skin = separate(wing, np.flatnonzero(inside).tolist(), "flap")
    print("INFO klapa", s, "ścian", int(inside.sum()))

    def edge(x):
        """Krawędź spływu skrzydła."""
        z = np.arange(0.1, 0.6, 0.002)
        return next(q for q in z if hit((s * x, 1, q), (0, -1, 0))) + 0.001

    skin_hit = surface(skin)
    grid = lambda y, out: [[(s * x, y(s * x, z), z) for z in np.linspace(flap_z(x) - 0.002, edge(x), 6)] for x in np.linspace(x0 - out, x1 + out, 12)]

    def at(x, z, k):
        """Wysokość między spodem (k = 0) a wierzchem (k = 1), odsunięta od poszycia o najwyżej 8 mm."""
        x = s * min(max(s * x, x0 + 0.003), x1 - 0.003)
        top, low = hit((x, 1, z), (0, -1, 0)), skin_hit((x, -2, z), (0, 1, 0))
        if top is None or low is None:
            near = skin_hit((x, -2, z + 0.004), (0, 1, 0))
            return near[1] if near else None
        gap = min(0.008, 0.4 * (top[1] - low[1]))
        return low[1] + gap if k == 0 else top[1] - gap

    inner = sheet("inner", grid(lambda x, z: at(x, z, 0), -0.002), (0, 1, 0), plain)
    # wnęka zachodzi za brzeg otworu, żeby po otwarciu nie prześwitywało niebo
    roof_pts, floor = (grid(lambda x, z, k=k: at(x, z, k), 0.004) for k in (1, 0))
    roof = sheet("roof", roof_pts, (0, -1, 0), plain)
    front = sheet("front", [[(*r[0][:2], r[0][2]), (r[0][0], f[0][1] - 0.012, r[0][2])] for r, f in zip(roof_pts, floor)], (0, 0, -1), plain)
    sides = [sheet("side", [[a, b] for a, b in zip(roof_pts[i], floor[i])], (s * d, 0, 0), plain) for i, d in ((0, 1), (-1, -1))]
    set_move(inner, FLAP)
    set_move(skin, FLAP)
    hinge = [(s * x, skin_hit((s * x, -2, flap_z(x) - 0.004), (0, 1, 0))[1], flap_z(x)) for x in (x0 + 0.01, x1 - 0.01)]
    return skin, [inner, roof, front, *sides], hinge if s > 0 else hinge[::-1]


def merge_controls(objs, lod=0):
    """Dokleja stery wczytanego modelu do kadłuba i skrzydeł (siatki już w układzie samolotu); modele bez sterów bez zmian."""
    for name, (_, _, home) in MOVABLE.items():
        part = objs.pop(f"{name}_lod{lod}", None)
        if part:
            home = f"{home}_lod{lod}"
            objs[home] = join([objs[home], part], home)


def mesh_from(name, verts, faces, material):
    """Nowa siatka z punktów w układzie GRY."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([blend(v) for v in verts], [], faces)
    me.materials.append(material)
    me.uv_layers.new(name="src")
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    return o


def loft(name, rings, material, caps=(True, True)):
    """Rura z pierścieni punktów (układ gry), opcjonalnie zamknięta z obu stron."""
    n = len(rings[0])
    verts = [p for r in rings for p in r]
    faces = []
    for i in range(len(rings) - 1):
        for j in range(n):
            k = (j + 1) % n
            faces.append((i * n + j, i * n + k, (i + 1) * n + k, (i + 1) * n + j))
    if caps[0]:
        faces.append(tuple(range(n)))
    if caps[1]:
        faces.append(tuple((len(rings) - 1) * n + j for j in range(n)))
    return mesh_from(name, verts, faces, material)


def tube(name, a, b, ra, rb, material, n=8, squash=1.0, caps=(True, True)):
    """Walec/stożek między punktami gry; `squash` spłaszcza przekrój (profil opływowy wzdłuż Z)."""
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    u = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((0, 1, 0))
    u = (u - d * u.dot(d)).normalized()
    v = d.cross(u)
    rings = []
    for c, r in ((a, ra), (b, rb)):
        t = [2 * np.pi * i / n for i in range(n)]
        rings.append([c + u * (r * np.cos(q)) + v * (r * squash * np.sin(q)) for q in t])
    return loft(name, rings, material, caps)


def ellipsoid(name, c, r, material, nu=12, nv=8):
    rings = []
    for i in range(1, nv):
        t = np.pi * i / nv
        rings.append(
            [
                (
                    c[0] + r[0] * np.sin(t) * np.cos(q),
                    c[1] + r[1] * np.cos(t),
                    c[2] + r[2] * np.sin(t) * np.sin(q),
                )
                for q in (2 * np.pi * j / nu for j in range(nu))
            ]
        )
    return loft(name, rings, material)


def import_gltf(path, game_from_source):
    """Pusta scena z siatkami pliku glTF w układzie gry: {nazwa: obiekt}, transformacje wypalone, UV `src`."""
    bpy.ops.wm.read_homefile(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    bpy.context.view_layer.update()
    m = AXES @ game_from_source @ AXES.inverted()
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
    d = duplicate(o, name)
    keep = set(faces)
    delete_faces(d, [i for i in range(len(o.data.polygons)) if i not in keep])
    delete_faces(o, faces)
    return d


def surface(o):
    """Rzutowanie promieni na siatkę: hit(punkt, kierunek) w układzie gry."""
    dg = bpy.context.evaluated_depsgraph_get()
    tree = BVHTree.FromObject(o, dg)

    def hit(p, d):
        r = tree.ray_cast(blend(p), blend(d))
        return game(r[0]) if r[0] else None

    return hit


def surface_distance(o, points):
    """Odległość punktów (układ gry) od siatki."""
    tree = BVHTree.FromObject(o, bpy.context.evaluated_depsgraph_get())
    return np.array([tree.find_nearest(blend(p))[3] for p in points])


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


def box(name, c, s, material, tilt=0.0):
    """Prostopadłościan o środku `c` i bokach `s`, pochylony wokół osi X o `tilt` [rad]."""
    q = Quaternion((1, 0, 0), tilt)
    vs = [
        Vector(c) + q @ Vector((sx * s[0] / 2, sy * s[1] / 2, sz * s[2] / 2))
        for sx in (-1, 1)
        for sy in (-1, 1)
        for sz in (-1, 1)
    ]
    fs = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    return mesh_from(name, vs, fs, material)


def pilot(
    plain,
    part,
    vest=srgb(146, 124, 66),
    suit=srgb(64, 66, 62),
    skin_c=srgb(196, 146, 118),
    gloves=srgb(60, 44, 32),
    helmet=srgb(72, 50, 34),
):
    """Siedzący pilot (ok. 1 tys. trójkątów), oczy na (0; 0,73; 0,75) w układzie Bf 109; przesuwać `data.transform`."""
    parts = []

    def add(o, part, tint, rough):
        set_face_attrs(o, part, tint, rough)
        parts.append(o)

    ring = lambda c, rx, rz, n=10: [
        (c[0] + rx * np.cos(2 * np.pi * i / n), c[1], c[2] + rz * np.sin(2 * np.pi * i / n)) for i in range(n)
    ]
    body = [((0, 0.05, 0.68), 0.17, 0.13), ((0, 0.25, 0.65), 0.18, 0.13), ((0, 0.42, 0.63), 0.20, 0.13)]
    body += [((0, 0.52, 0.62), 0.17, 0.10), ((0, 0.585, 0.63), 0.075, 0.07)]
    add(loft("torso", [ring(*b) for b in body], plain), part, vest, 0.85)
    for s in (1, -1):
        sh, el, ha = (s * 0.19, 0.48, 0.63), (s * 0.245, 0.24, 0.76), (s * 0.05, 0.20, 1.02)
        add(tube("arm", sh, el, 0.066, 0.055, plain, 7), part, suit, 0.85)
        add(tube("arm", el, ha, 0.054, 0.04, plain, 7), part, suit, 0.85)
        add(ellipsoid("shoulder", sh, (0.075, 0.07, 0.075), plain, 8, 5), part, suit, 0.85)
        add(tube("leg", (s * 0.10, 0.10, 0.74), (s * 0.13, 0.12, 1.15), 0.085, 0.065, plain, 7), part, suit, 0.85)
    add(ellipsoid("hands", (0, 0.205, 1.04), (0.07, 0.05, 0.045), plain, 8, 5), part, gloves, 0.7)
    add(ellipsoid("face", (0, 0.695, 0.685), (0.075, 0.105, 0.085), plain, 10, 7), part, skin_c, 0.6)
    add(ellipsoid("helmet", (0, 0.725, 0.655), (0.098, 0.105, 0.105), plain, 12, 8), part, helmet, 0.6)
    add(ellipsoid("mask", (0, 0.65, 0.755), (0.045, 0.05, 0.04), plain, 8, 5), part, srgb(46, 48, 46), 0.6)
    for s in (1, -1):
        add(ellipsoid("goggle", (s * 0.036, 0.728, 0.752), (0.034, 0.027, 0.016), plain, 8, 4), part, srgb(20, 24, 26), 0.12)
    return parts


def face_centers(o):
    """Środki i normalne ścian w układzie gry."""
    me = o.data
    out = []
    for name in ("center", "normal"):
        a = np.empty(len(me.polygons) * 3, np.float32)
        me.polygons.foreach_get(name, a)
        a = a.reshape(-1, 3)
        out.append(np.stack([a[:, 0], a[:, 2], -a[:, 1]], -1))
    return out


def smooth_patches(o, angle_deg=32):
    """Numer gładkiego płatu każdej ściany (granice: ostre krawędzie) — tak rozdzielamy siatkę zlaną w całość."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.faces.ensure_lookup_table()
    lab = np.full(len(bm.faces), -1)
    limit, k = np.radians(angle_deg), 0
    for f in bm.faces:
        if lab[f.index] >= 0:
            continue
        lab[f.index] = k
        stack = [f]
        while stack:
            for e in stack.pop().edges:
                if not e.is_manifold or e.calc_face_angle(9) > limit:
                    continue
                for h in e.link_faces:
                    if lab[h.index] < 0:
                        lab[h.index] = k
                        stack.append(h)
        k += 1
    bm.free()
    return lab


def seen_from_outside(o, faces, rays=40, blocker=None):
    """Które ze ścian `faces` widać z zewnątrz: co najmniej dwa promienie z ich środka uciekają od samolotu.

    `blocker` = siatka, która zasłania, gdy `o` jest tylko kawałkiem samolotu.
    """
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.faces.ensure_lookup_table()
    tree = BVHTree.FromObject(blocker, bpy.context.evaluated_depsgraph_get()) if blocker else BVHTree.FromBMesh(bm)
    dirs = np.random.default_rng(0).normal(size=(rays, 3))
    dirs = [Vector(d).normalized() for d in dirs]
    out = np.zeros(len(faces), bool)
    for k, i in enumerate(faces):
        n = bm.faces[i].normal
        c = bm.faces[i].calc_center_median() + n * 2e-4
        free = 0
        for d in dirs:
            d = d if d.dot(n) > 0 else -d
            free += tree.ray_cast(c + d * 2e-4, d)[0] is None
            if free > 1:
                out[k] = True
                break
    bm.free()
    return out


def fill_loops(o, where, outward):
    """Zasklepia pętle brzegowe, których środek i rozmiar przejdą `where(min, max)`.

    `outward(środek)` podaje kierunek na zewnątrz: triangle_fill orientuje ściany dowolnie, a odwrócone znikają w grze.
    Zwraca numery nowych ścian i obrysy łat: tablice odcinków (n, 2, 3) w układzie gry.
    """
    bm = bmesh.new()
    bm.from_mesh(o.data)
    left = dict.fromkeys(e for e in bm.edges if e.is_boundary)  # słownik, nie zbiór: stała kolejność łat
    first, outlines = len(bm.faces), []
    while left:
        stack, loop = [left.popitem()[0]], []
        while stack:
            e = stack.pop()
            loop.append(e)
            for v in e.verts:
                for h in v.link_edges:
                    if h in left:
                        del left[h]
                        stack.append(h)
        pts = np.array([game(v.co) for e in loop for v in e.verts])
        lo, hi = pts.min(0), pts.max(0)
        if len(loop) < 3 or not where(lo, hi):
            continue
        ends = [v for v in {v for e in loop for v in e.verts} if sum(h in loop for h in v.link_edges) == 1]
        if len(ends) == 2:  # przerwa w obrysie — triangle_fill nie wypełniłby jej i nie zgłosił błędu
            loop.append(bm.edges.get(ends) or bm.edges.new(ends))
        outlines.append(np.array([[game(v.co) for v in e.verts] for e in loop], np.float32))
        n = len(bm.faces)
        bmesh.ops.triangle_fill(bm, edges=loop, use_beauty=True, use_dissolve=False)
        print("INFO łata", lo.round(2), hi.round(2), "krawędzie", len(loop), "ściany", len(bm.faces) - n)
        assert len(bm.faces) > n, "pusta łata"
    bm.faces.ensure_lookup_table()
    for f in bm.faces[first:]:
        f.normal_update()
        if f.normal.dot(blend(outward(game(f.calc_center_median())))) < 0:
            f.normal_flip()
    bm.to_mesh(o.data)
    count = len(bm.faces)
    bm.free()
    return list(range(first, count)), outlines


class NormalDonor:
    """Normalne oryginalnej siatki po położeniu: uproszczona i łatana powierzchnia cieniuje się jak źródło."""

    def __init__(self, o):
        me = o.data
        me.calc_loop_triangles()
        n = len(me.loop_triangles)
        vi, li = np.empty(n * 3, np.int32), np.empty(n * 3, np.int32)
        me.loop_triangles.foreach_get("vertices", vi)
        me.loop_triangles.foreach_get("loops", li)
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", co)
        nr = np.empty(len(me.loops) * 3, np.float32)
        me.corner_normals.foreach_get("vector", nr)
        self.tri = co.reshape(-1, 3)[vi].reshape(n, 3, 3).astype(np.float64)
        self.nrm = nr.reshape(-1, 3)[li].reshape(n, 3, 3)
        self._index()

    def restrict(self, o):
        """Zostawia tylko trójkąty leżące na siatce `o` — bez wnętrz wnęk i wyciętych części."""
        tree = BVHTree.FromObject(o, bpy.context.evaluated_depsgraph_get())
        ok = [tree.find_nearest(Vector(c), 1e-3)[0] is not None for c in self.tri.mean(1)]
        self.tri, self.nrm = self.tri[ok], self.nrm[ok]
        self._index()

    def _index(self):
        n = len(self.tri)
        self.tree = BVHTree.FromPolygons(self.tri.reshape(-1, 3).tolist(), np.arange(n * 3).reshape(n, 3).tolist())

    def apply(self, o, parts, max_dist=0.05, max_angle_deg=50):
        """Podmienia normalne ścian z `parts`; tam, gdzie źródło jest daleko lub patrzy gdzie indziej, zostają własne."""
        me = o.data
        keep = np.empty(len(me.loops) * 3, np.float32)
        me.corner_normals.foreach_get("vector", keep)
        keep = keep.reshape(-1, 3)
        part = np.empty(len(me.polygons), np.float32)
        me.attributes["part"].data.foreach_get("value", part)
        limit = np.cos(np.radians(max_angle_deg))
        for i in np.flatnonzero(np.isin(np.rint(part), parts)):
            f = me.polygons[i]
            fn = f.normal
            for l in f.loop_indices:
                v = me.vertices[me.loops[l].vertex_index].co
                # punkt cofnięty w głąb ściany: na ostrej krawędzi trafia we właściwą stronę
                hit, _, t, _ = self.tree.find_nearest(v.lerp(f.center, 0.04) + fn * 0.003, max_dist)
                if t is None:
                    continue
                a, b, c = self.tri[t]
                e1, e2, w = b - a, c - a, np.array(hit) - a
                d11, d12, d22, w1, w2 = e1 @ e1, e1 @ e2, e2 @ e2, w @ e1, w @ e2
                det = d11 * d22 - d12 * d12
                if det < 1e-16:
                    continue
                p, q = (d22 * w1 - d12 * w2) / det, (d11 * w2 - d12 * w1) / det
                n = self.nrm[t][0] * (1 - p - q) + self.nrm[t][1] * p + self.nrm[t][2] * q
                n = n / max(np.linalg.norm(n), 1e-9)
                if n @ np.array(fn) > limit:
                    keep[l] = n
        me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
        me.normals_split_custom_set(keep.tolist())


# --- atlas UV i wypiek map pomocniczych -------------------------------------------------------------


def pack_atlas(o, no_source_parts, weights, margin=0.002, hidden=None, shape="CONCAVE"):
    """Druga warstwa UV `atlas`: wyspy źródłowe w jednej gęstości, części bez źródła rozwinięte od nowa.

    `hidden` (maska ścian niewidocznych z zewnątrz) zmniejsza wyspy, których w ogóle nie widać.
    `shape`: "AABB" pakuje luźniej, ale w ułamku sekundy zamiast kilkunastu — do prób.
    """
    me = o.data
    uv = me.uv_layers.new(name="atlas")
    src = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers["src"].uv.foreach_get("vector", src)
    # wyspy źródłowe z różnych tekstur nachodzą na siebie — rozsuń je po materiale
    mat = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get("material_index", mat)
    loops = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get("loop_total", loops)
    src = src.reshape(-1, 2)
    src[:, 0] += 3 * np.repeat(mat, loops)
    uv.uv.foreach_set("vector", src.ravel())
    me.uv_layers.active = uv
    uv.active_render = True

    part = np.empty(len(me.polygons), np.float32)
    me.attributes["part"].data.foreach_get("value", part)
    select_only(o)
    bpy.context.scene.tool_settings.use_uv_select_sync = False
    # tryb ścian i czyste zaznaczenie wierzchołków, inaczej wejście w edycję zaznacza całą siatkę
    bpy.context.scene.tool_settings.mesh_select_mode = (False, False, True)
    fresh = np.isin(np.rint(part), list(no_source_parts))
    me.vertices.foreach_set("select", np.zeros(len(me.vertices), bool))
    me.edges.foreach_set("select", np.zeros(len(me.edges), bool))
    me.polygons.foreach_set("select", fresh)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=np.radians(72), island_margin=0.01)
    bpy.ops.object.mode_set(mode="OBJECT")
    # nowe wyspy odsuń od źródłowych
    uv = me.uv_layers["atlas"]
    uv.uv.foreach_get("vector", src := np.empty(len(me.loops) * 2, np.float32))
    src = src.reshape(-1, 2)
    src[np.repeat(fresh, loops), 1] -= 5
    uv.uv.foreach_set("vector", src.ravel())
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    # wagi gęstości: wnętrza i drobiazgi dostają mniej tekseli
    uv = me.uv_layers["atlas"]
    c = np.empty(len(me.loops) * 2, np.float32)
    uv.uv.foreach_get("vector", c)
    w = np.ones(len(me.polygons), np.float32)
    for p, k in weights.items():
        w[np.rint(part) == p] = k
    if hidden is not None:
        for island in mesh_linked_uv_islands(me):  # całymi wyspami: różna skala w jednej wyspie by ją rozerwała
            if hidden[island].all():
                w[island] = 0.15
    c = c.reshape(-1, 2) * np.repeat(w, loops)[:, None]
    uv.uv.foreach_set("vector", c.ravel())
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(
        rotate=True,
        scale=True,
        merge_overlap=False,  # wyrównanie skali nasuwa wyspy na siebie; scalone zostałyby nałożone
        margin_method="FRACTION",
        margin=margin,
        shape_method=shape,
    )
    bpy.ops.object.mode_set(mode="OBJECT")


def source_material(name, color_img=None, spec_img=None, normal_img=None):
    """Materiał roboczy: wypiek wybiera, który sygnał trafia do emisji."""
    m = bpy.data.materials.new(name)
    m["color"] = color_img or ""
    m["spec"] = spec_img or ""
    m["normal"] = normal_img or ""
    return m


NOISE = {
    # nazwa: (skala xyz [1/m], detal)
    "noise_a": ((60, 60, 60), (9, 9, 9), (1.6, 1.6, 1.6)),
    "noise_b": ((38, 38, 2.2), (22, 5, 2.0), (4, 4, 4)),
}


def _signal_nodes(m, signal):
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new
    out = N("ShaderNodeOutputMaterial")
    emit = N("ShaderNodeEmission")
    L(emit.outputs[0], out.inputs[0])

    def remap(sock, mul, add):
        a = N("ShaderNodeVectorMath")
        a.operation = "MULTIPLY_ADD"
        L(sock, a.inputs[0])
        a.inputs[1].default_value = (mul,) * 3
        a.inputs[2].default_value = (add,) * 3
        return a.outputs[0]

    if signal == "src_nrm":  # mapa normalnych źródła na cieniowaniu siatki, do wypieku w stycznej atlasu
        bsdf = N("ShaderNodeBsdfDiffuse")
        L(bsdf.outputs[0], out.inputs[0])
        if m.get("normal"):
            uv = N("ShaderNodeUVMap")
            uv.uv_map = "src"
            t = N("ShaderNodeTexImage")
            t.image = bpy.data.images[m["normal"]]
            nm = N("ShaderNodeNormalMap")
            nm.uv_map = "src"
            L(uv.outputs[0], t.inputs[0])
            L(t.outputs[0], nm.inputs["Color"])
            L(nm.outputs[0], bsdf.inputs["Normal"])
        return nt
    if signal == "pos":
        sock = remap(N("ShaderNodeNewGeometry").outputs["Position"], 0.05, 0.5)
    elif signal == "nrm":
        sock = remap(N("ShaderNodeNewGeometry").outputs["Normal"], 0.5, 0.5)
    elif signal in ("color", "spec"):
        if m[signal]:
            uv = N("ShaderNodeUVMap")
            uv.uv_map = "src"
            t = N("ShaderNodeTexImage")
            t.image = bpy.data.images[m[signal]]
            t.interpolation = "Cubic"
            L(uv.outputs[0], t.inputs[0])
            sock = t.outputs[0]
        else:
            a = N("ShaderNodeAttribute")
            a.attribute_name = "tint"
            sock = a.outputs["Vector"]
    elif signal == "props":  # część, szorstkość i metal zastępcze
        comb = N("ShaderNodeCombineXYZ")
        for i, (name, k) in enumerate((("part", 0.01), ("rough0", 1), ("metal0", 1))):
            a = N("ShaderNodeAttribute")
            a.attribute_name = name
            mul = N("ShaderNodeMath")
            mul.operation = "MULTIPLY"
            mul.inputs[1].default_value = k
            L(a.outputs["Fac"], mul.inputs[0])
            L(mul.outputs[0], comb.inputs[i])
        sock = comb.outputs[0]
    else:  # szum 3D w układzie gry
        geo = N("ShaderNodeNewGeometry")
        comb = N("ShaderNodeCombineColor")
        for i, (x, y, z) in enumerate(NOISE[signal]):
            v = N("ShaderNodeVectorMath")
            v.operation = "MULTIPLY"
            v.inputs[1].default_value = (x, z, y)
            L(geo.outputs["Position"], v.inputs[0])
            n = N("ShaderNodeTexNoise")
            n.inputs["Scale"].default_value = 1
            n.inputs["Detail"].default_value = 4
            L(v.outputs[0], n.inputs["Vector"])
            L(n.outputs[0], comb.inputs[i])
        sock = comb.outputs[0]
    L(sock, emit.inputs[0])
    return nt


def bake_maps(o, res, ao_distance=0.3, margin_px=12, source_normals=False):
    """Zwraca słownik tablic (res, res, 3) float32; `mask` = teksele pokryte siatką.

    `source_normals` dokłada `src_nrm`: mapy normalnych źródła przeliczone na styczną atlasu.
    """
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "GPU"
    sc.cycles.use_denoising = False
    sc.render.bake.use_clear = True
    if sc.world is None:
        sc.world = bpy.data.worlds.new("w")
    sc.world.light_settings.distance = ao_distance
    img = bpy.data.images.new("bake", res, res, alpha=True, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    maps = {}
    buf = np.empty(res * res * 4, np.float32)
    select_only(o)

    def run(name, kind, samples, margin):
        for m in o.data.materials:
            nt = _signal_nodes(m, "pos" if kind == "AO" else name)
            t = nt.nodes.new("ShaderNodeTexImage")
            t.image = img
            nt.nodes.active = t
        img.generated_color = (0, 0, 0, 0)
        sc.cycles.samples = samples
        sc.render.bake.margin = margin
        bpy.ops.object.bake(type=kind)
        img.pixels.foreach_get(buf)
        return buf.reshape(res, res, 4).copy()

    first = run("pos", "EMIT", 1, 0)
    maps["mask"] = first[..., 3] > 0.5
    for name in ("pos", "nrm", "props", "noise_a", "noise_b", "color", "spec"):
        maps[name] = run(name, "EMIT", 1 if name not in ("color", "spec") else 4, margin_px)[..., :3]
    maps["ao"] = run("ao", "AO", 48, margin_px)[..., 0]
    if source_normals:
        maps["src_nrm"] = run("src_nrm", "NORMAL", 4, margin_px)[..., :3] * 2 - 1
    bpy.data.images.remove(img)
    p = (maps["pos"] - 0.5) * 20
    n = maps["nrm"] * 2 - 1
    maps["pos"] = np.stack([p[..., 0], p[..., 2], -p[..., 1]], -1)
    maps["nrm"] = np.stack([n[..., 0], n[..., 2], -n[..., 1]], -1)
    maps["part"] = np.rint(maps["props"][..., 0] * 100).astype(np.int32)
    return maps


# --- malowanie blach i nitów ------------------------------------------------------------------------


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


def span_line(le, te, c, s):
    """Płaszczyzna pionowa przez stałą część cięciwy `c`; `s` = strona skrzydła."""
    a, b = 0.6, 4.7
    za, zb = (le(x) - c * (le(x) - te(x)) for x in (a, b))
    return (s * a, 0, za), (-s * (zb - za), 0, b - a)


class Skin:
    """Teksele atlasu ze współrzędnymi modelu. Linie i nity zapisuje w metrach, więc nie zależą od UV."""

    def __init__(self, o, maps):
        self.maps = maps
        self.res = maps["mask"].shape[0]
        self.valid = np.abs(maps["pos"]).max(-1) < 9.9  # pokryte + margines
        self.idx = np.flatnonzero(self.valid)
        take = lambda a: a.reshape(self.res * self.res, -1)[self.idx]
        self.p = take(maps["pos"])
        self.n = take(maps["nrm"])
        self.part = take(maps["part"])[:, 0]
        z = lambda: np.zeros(len(self.idx), np.float32)
        self.height = z()  # [m]
        self.groove = z()  # 0..1 rdzeń linii
        self.dirt = z()  # 0..1 brud przy liniach
        self.streak = z()  # 0..1 zacieki za liniami (z prądem powietrza)
        self.rivets = z()
        self._tris(o)

    def get(self, name):
        return self.maps[name].reshape(self.res * self.res, -1)[self.idx]

    def _tris(self, o):
        me = o.data
        me.calc_loop_triangles()
        n = len(me.loop_triangles)
        vi = np.empty(n * 3, np.int32)
        me.loop_triangles.foreach_get("vertices", vi)
        li = np.empty(n * 3, np.int32)
        me.loop_triangles.foreach_get("loops", li)
        pi = np.empty(n, np.int32)
        me.loop_triangles.foreach_get("polygon_index", pi)
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3)
        uv = np.empty(len(me.loops) * 2, np.float32)
        me.uv_layers["atlas"].uv.foreach_get("vector", uv)
        part = np.empty(len(me.polygons), np.float32)
        me.attributes["part"].data.foreach_get("value", part)
        self.tri_p = np.stack([co[:, 0], co[:, 2], -co[:, 1]], -1)[vi].reshape(n, 3, 3)
        self.tri_uv = uv.reshape(-1, 2)[li].reshape(n, 3, 2)
        self.tri_part = np.rint(part)[pi].astype(np.int32)
        e1, e2 = self.tri_p[:, 1] - self.tri_p[:, 0], self.tri_p[:, 2] - self.tri_p[:, 0]
        nn = np.cross(e1, e2)
        area = np.linalg.norm(nn, axis=1)
        self.tri_n = nn / np.maximum(area, 1e-12)[:, None]
        d1, d2 = self.tri_uv[:, 1] - self.tri_uv[:, 0], self.tri_uv[:, 2] - self.tri_uv[:, 0]
        uv_area = np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0])
        self.tri_density = np.sqrt(uv_area / np.maximum(area, 1e-12)) * self.res  # px/m

    def overlap(self, tol=0.03):
        """Udział pola trójkątów, których teksele zajęła inna ściana (nałożone wyspy UV)."""
        uv = (self.tri_uv.mean(1) * self.res).astype(int).clip(0, self.res - 1)
        got = self.maps["pos"][uv[:, 1], uv[:, 0]]
        area = np.linalg.norm(np.cross(self.tri_p[:, 1] - self.tri_p[:, 0], self.tri_p[:, 2] - self.tri_p[:, 0]), axis=1)
        return area[np.linalg.norm(got - self.tri_p.mean(1), axis=1) > tol].sum() / area.sum()

    def select(self, parts, where=None):
        m = np.isin(self.part, parts)
        i = np.flatnonzero(m)
        if where is not None:
            i = i[where(self.p[i], self.n[i])]
        return i

    def _plane_dist(self, i, p0, nrm):
        """Odległość od przecięcia płaszczyzny z powierzchnią, mierzona PO powierzchni (stała szerokość)."""
        nrm = np.asarray(nrm, np.float32) / np.linalg.norm(nrm)
        s = (self.p[i] - np.asarray(p0, np.float32)) @ nrm
        g = np.sqrt(np.maximum(1 - (self.n[i] @ nrm) ** 2, 0.02))
        return s / g

    def line(self, parts, p0, nrm, where=None, width=0.006, depth=0.0012, dirt=1.0, dark=1.0):
        """Rowek podziału blach wzdłuż płaszczyzny (p0, nrm); `where(p, n)` ogranicza zasięg."""
        i = self.select(parts, where)
        s = self._plane_dist(i, p0, nrm)
        near = np.abs(s) < 0.35
        i, s = i[near], s[near]
        self._groove(i, s, width, depth, dirt, dark)

    def _groove(self, i, s, width, depth, dirt, dark=1.0):
        core = 1 - smoothstep(width * 0.35, width * 0.75, np.abs(s))
        self.groove[i] = np.maximum(self.groove[i], dark * core)
        self.height[i] = np.minimum(self.height[i], -depth * core)
        self.dirt[i] = np.maximum(self.dirt[i], dirt * np.exp(-((np.abs(s) / 0.022) ** 1.2)))

    def contour(self, parts, segments, width=0.009, depth=0.002, dirt=1.0, dark=1.0):
        """Rowek wzdłuż łamanej z odcinków (n, 2, 3): obrys klapy, wnęki, luku."""
        lo, hi = segments.min((0, 1)) - 0.12, segments.max((0, 1)) + 0.12
        i = self.select(parts, lambda p, n: ((p > lo) & (p < hi)).all(1))
        a, d = segments[:, 0], segments[:, 1] - segments[:, 0]
        best = np.full(len(i), 9.0, np.float32)
        for q, e in zip(a, d):
            w = self.p[i] - q
            t = np.clip(w @ e / max(e @ e, 1e-12), 0, 1)[:, None]
            best = np.minimum(best, np.linalg.norm(w - t * e, axis=1))
        self._groove(i, best, width, depth, dirt, dark)

    def wake(self, parts, p0, nrm, where=None, length=0.22, amount=1.0):
        """Zaciek za linią, w stronę ogona (−Z)."""
        i = self.select(parts, where)
        s = -self._plane_dist(i, p0, nrm) * np.sign(nrm[2])
        k = np.where(s > 0, np.exp(-s / length), 0)
        self.streak[i] = np.maximum(self.streak[i], amount * k)

    def ridge(self, parts, p0, nrm, where=None, width=0.03, height=0.0015):
        """Łagodne wybrzuszenie lub wklęśnięcie (żebro pod płótnem, rząd nitów ściągający blachę)."""
        i = self.select(parts, where)
        s = self._plane_dist(i, p0, nrm)
        self.height[i] += height * np.exp(-((s / width) ** 2))

    def rows(self, parts, p0, nrm, along, where=None, spacing=0.055, offsets=(0.0,), r=0.0065, h=0.0007):
        """Rzędy nitów wzdłuż przecięcia płaszczyzny z siatką; `along(p)` = współrzędna wzdłuż rzędu [m]."""
        nrm = np.asarray(nrm, np.float32) / np.linalg.norm(nrm)
        sel = np.flatnonzero(np.isin(self.tri_part, parts))
        for off in offsets:
            d = (self.tri_p[sel] - (np.asarray(p0, np.float32) + nrm * off)) @ nrm
            hit = (d.min(1) < 0) & (d.max(1) >= 0)
            t, d = sel[hit], d[hit]
            if not len(t):
                continue
            P, U = [], []
            count = np.zeros(len(t), int)
            ends = np.zeros((len(t), 2, 5), np.float32)
            for a, b in ((0, 1), (1, 2), (2, 0)):
                x = (d[:, a] < 0) != (d[:, b] < 0)
                f = np.where(x, d[:, a] / np.where(x, d[:, a] - d[:, b], 1), 0)[:, None]
                q = np.concatenate(
                    [
                        self.tri_p[t, a] * (1 - f) + self.tri_p[t, b] * f,
                        self.tri_uv[t, a] * (1 - f) + self.tri_uv[t, b] * f,
                    ],
                    1,
                )
                k = np.flatnonzero(x & (count < 2))
                ends[k, count[k]] = q[k]
                count[k] += 1
            s = np.stack([along(ends[:, 0, :3]), along(ends[:, 1, :3])], 1) / spacing
            lo, hi = np.minimum(s[:, 0], s[:, 1]), np.maximum(s[:, 0], s[:, 1])
            first = np.ceil(lo)
            for k in range(12):
                g = first + k
                ok = (g <= hi) & (hi > lo) & (hi - lo < 40)
                if not ok.any():
                    break
                f = ((g - s[:, 0]) / np.where(ok, s[:, 1] - s[:, 0], 1))[ok, None]
                e = ends[ok, 0] * (1 - f) + ends[ok, 1] * f
                keep = np.ones(len(e), bool) if where is None else where(e[:, :3], self.tri_n[t[ok]])
                self.stamp(e[keep, 3:], self.tri_density[t[ok]][keep], r, h)

    def hatch(self, part, z, y, side):
        """Prostokątna klapka: rowek po obwodzie i śruby w narożach."""
        w = lambda p, n: (p[:, 2] > z[0] - 0.004) & (p[:, 2] < z[1] + 0.004) & (p[:, 1] > y[0] - 0.004) & (p[:, 1] < y[1] + 0.004) & (p[:, 0] * side >= 0)
        for zz in z:
            self.line([part], (0, 0, zz), (0, 0, 1), w, 0.007, 0.0012)
            self.rows([part], (0, 0, zz), (0, 0, 1), lambda p: p[:, 1], w, 0.07, (0.016 if zz == z[0] else -0.016,), 0.008, 0.0007)
        for yy in y:
            self.line([part], (0, yy, 0), (0, 1, 0), w, 0.007, 0.0012)

    def stamp(self, uv, density, r, h):
        """Łebki nitów w punktach UV: kopułka z ciemną obwódką."""
        c = uv * self.res - 0.5
        base = np.rint(c).astype(np.int64)
        k = int(np.ceil(1.7 * r * density.max())) + 1 if len(uv) else 0
        lut = self._lut()
        for dy in range(-k, k + 1):
            for dx in range(-k, k + 1):
                x, y = base[:, 0] + dx, base[:, 1] + dy
                ok = (x >= 0) & (y >= 0) & (x < self.res) & (y < self.res)
                j = lut[y[ok] * self.res + x[ok]]
                d = np.hypot(x[ok] - c[ok, 0], y[ok] - c[ok, 1]) / density[ok] / r
                g = j >= 0
                j, d = j[g], d[g]
                dome = np.clip(1 - d * d, 0, 1)
                np.maximum.at(self.rivets, j, np.clip(1.45 - d, 0, 1).astype(np.float32))
                np.add.at(self.height, j, (h * dome).astype(np.float32))

    def _lut(self):
        if not hasattr(self, "_l"):
            self._l = np.full(self.res * self.res, -1, np.int32)
            self._l[self.idx] = np.arange(len(self.idx), dtype=np.int32)
        return self._l

    def image(self, values, fill=0.0):
        """Wartości tekseli z powrotem do obrazu (res, res[, k])."""
        v = np.asarray(values, np.float32)
        out = np.full((self.res * self.res,) + v.shape[1:], fill, np.float32)
        out[self.idx] = v
        return out.reshape((self.res, self.res) + v.shape[1:])

    def source_slopes(self, limit=0.6):
        """Nachylenia (x, y) mapy normalnych źródła w stycznej atlasu; poza siatką zero."""
        n = self.maps["src_nrm"]
        return [np.where(self.valid, np.clip(n[..., k] / np.maximum(n[..., 2], 0.2), -limit, limit), 0) for k in (0, 1)]

    def normal_map(self, strength=2.0):
        """Normalne w przestrzeni stycznej z wysokości [m] i skali UV liczonej z mapy pozycji."""
        h = self.image(self.height)
        pos = self.maps["pos"]
        part = self.maps["part"]
        out = []
        for axis in (1, 0):
            fwd = lambda a: np.roll(a, -1, axis)
            back = lambda a: np.roll(a, 1, axis)
            step = np.linalg.norm(fwd(pos) - back(pos), axis=-1)
            same = (fwd(part) == part) & (back(part) == part)
            ok = self.valid & fwd(self.valid) & back(self.valid) & same & (step > 1e-5) & (step < 0.05)
            out.append(np.where(ok, (fwd(h) - back(h)) / np.where(ok, step, 1), 0) * strength)
        if "src_nrm" in self.maps:  # nachylenia ze źródła dodają się do rowków i nierówności z wysokości
            for k, a in enumerate(self.source_slopes()):
                out[k] = out[k] - a
        n = np.stack([-out[0], -out[1], np.ones_like(h)], -1)
        return n / np.linalg.norm(n, axis=-1, keepdims=True)


def downsample(a, k):
    if k == 1:
        return a
    r = a.shape[0] // k
    return a.reshape((r, k, r, k) + a.shape[2:]).mean((1, 3))


def dilate(a, valid, steps=8):
    """Rozlewa kolory poza wyspy UV, żeby mipmapy nie wciągały tła."""
    a, valid = a.copy(), valid.copy()
    for _ in range(steps):
        acc = np.zeros_like(a)
        cnt = np.zeros(valid.shape, np.float32)
        for ax, sh in ((0, 1), (0, -1), (1, 1), (1, -1)):
            v = np.roll(valid, sh, ax)
            acc += np.roll(a, sh, ax) * v[..., None]
            cnt += v
        new = ~valid & (cnt > 0)
        a[new] = acc[new] / cnt[new][:, None]
        valid |= new
    a[~valid] = a[valid].mean(0)
    return a


def dials(col, p, face, cell=0.08, origin=(-0.2, 0.02)):
    """Zegary na tablicy przyrządów (`face` = maska tekseli zwróconych do pilota)."""
    x, y = p[:, 0], p[:, 1]
    h = cell / 2
    gx, gy = np.mod(x - origin[0], cell) - h, np.mod(y - origin[1], cell) - h
    d = np.hypot(gx, gy) * 0.04 / h
    col[face & (d < 0.031)] = srgb(12, 12, 13)
    col[face & (np.abs(d - 0.032) < 0.003)] = srgb(120, 122, 118)
    turn = np.floor(x / cell) * 2.1
    needle = face & (d < 0.026) & (np.abs(gx * np.cos(turn) + gy * np.sin(turn)) < 0.0022)
    col[needle] = srgb(210, 208, 190)


def compose(sk, col, rough, metal, ao, ss):
    """Teksele → obrazy (barwa sRGB, AO/szorstkość/metal, normalne) po zmniejszeniu `ss` razy."""
    valid = downsample(sk.valid.astype(np.float32), ss) > 0.5
    c = dilate(downsample(sk.image(col), ss), valid)
    orm = dilate(downsample(sk.image(np.stack([ao, rough, metal], -1)), ss), valid)
    nm = downsample(sk.normal_map(), ss)
    nm /= np.linalg.norm(nm, axis=-1, keepdims=True)
    return to_srgb(c), orm, nm * 0.5 + 0.5


def save_image(name, rgb, path, colorspace):
    h, w = rgb.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=False)
    img.colorspace_settings.name = colorspace
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = rgb
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    img.pack()
    return img


# --- materiały wynikowe, LOD-y, eksport --------------------------------------------------------------


def paint_material(name, color, orm, normal):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    N, L = nt.nodes.new, nt.links.new
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")

    def tex(img):
        t = N("ShaderNodeTexImage")
        t.image = img
        return t.outputs[0]

    L(tex(color), bsdf.inputs["Base Color"])
    sep = N("ShaderNodeSeparateColor")
    L(tex(orm), sep.inputs[0])
    L(sep.outputs[1], bsdf.inputs["Roughness"])
    L(sep.outputs[2], bsdf.inputs["Metallic"])
    nm = N("ShaderNodeNormalMap")
    nm.uv_map = "atlas"
    L(tex(normal), nm.inputs["Color"])
    L(nm.outputs[0], bsdf.inputs["Normal"])
    # wyjście AO rozpoznawane przez eksporter glTF po nazwie grupy
    g = bpy.data.node_groups.get("glTF Material Output")
    if not g:
        g = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        g.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    gn = N("ShaderNodeGroup")
    gn.node_tree = g
    L(sep.outputs[0], gn.inputs["Occlusion"])
    m.use_backface_culling = True
    return m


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


def disc_image(bands, base=(46, 48, 44), n=512):
    """Rozmyte łopaty: przezroczysta tarcza z lekkimi smugami; `bands` = [(promień 0-1, barwa sRGB od niego)]."""
    g = (np.arange(n) + 0.5) / n * 2 - 1
    gx, gy = np.meshgrid(g, g)
    r, a = np.hypot(gx, gy), np.arctan2(gy, gx)
    chord = np.interp(r, [0.0, 0.17, 0.30, 0.55, 0.85, 0.97, 1.0], [0, 0.2, 0.8, 1.0, 0.75, 0.35, 0])
    streaks = 0.70 + 0.30 * np.cos(3 * a) + 0.10 * np.cos(6 * a + 9 * r)
    alpha = np.clip(0.24 * chord * streaks * (r < 1), 0, 1)
    rgb = np.tile(np.array(base) / 255, (n, n, 1))
    for r0, tint in bands:
        k = smoothstep(r0, r0 + 0.04, r)[..., None]
        rgb = rgb * (1 - k) + np.array(tint) / 255 * k
    img = bpy.data.images.new("prop_disc", n, n, alpha=True)
    img.pixels.foreach_set(np.concatenate([rgb, alpha[..., None]], -1).astype(np.float32).ravel())
    img.pack()
    return img


def freeze_normals(o):
    """Zapisuje normalne narożników, żeby cięcie na osobne meshe nie zrobiło widocznego szwu."""
    me = o.data
    n = np.empty(len(me.loops) * 3, np.float32)
    me.corner_normals.foreach_get("vector", n)
    a = me.attributes.get("keep_n") or me.attributes.new("keep_n", "FLOAT_VECTOR", "CORNER")
    a.data.foreach_set("vector", n)


def thaw_normals(o):
    me = o.data
    n = np.empty(len(me.loops) * 3, np.float32)
    me.attributes["keep_n"].data.foreach_get("vector", n)
    n = n.reshape(-1, 3)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    drop_custom_normals(o)
    me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
    me.normals_split_custom_set(n.tolist())


def split_by_part(o, groups):
    """Dzieli mesh na obiekty wg funkcji `groups: {nazwa: f(part, centroid_gry, move) -> bool}` (pierwsza trafiona)."""
    out = {}
    me = o.data
    n = len(me.polygons)
    part = np.empty(n, np.float32)
    me.attributes["part"].data.foreach_get("value", part)
    part = np.rint(part).astype(int)
    move = np.zeros(n, np.float32)
    if "move" in me.attributes:
        me.attributes["move"].data.foreach_get("value", move)
    move = np.rint(move).astype(int)
    c = np.empty(n * 3, np.float32)
    me.polygons.foreach_get("center", c)
    c = c.reshape(-1, 3)
    c = np.stack([c[:, 0], c[:, 2], -c[:, 1]], -1)
    owner = np.full(n, -1)
    for gi, f in enumerate(groups.values()):
        owner[(owner < 0) & f(part, c, move)] = gi
    for gi, name in enumerate(groups):
        d = duplicate(o, name)
        bm = bmesh.new()
        bm.from_mesh(d.data)
        bm.faces.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.flatnonzero(owner != gi)], context="FACES")
        bm.to_mesh(d.data)
        bm.free()
        out[name] = d
    return out


def finish_mesh(o, material):
    """Zostawia tylko UV atlasu i jeden materiał."""
    me = o.data
    me.materials.clear()
    if material:
        me.materials.append(material)
        me.polygons.foreach_set("material_index", np.zeros(len(me.polygons), np.int32))
    for name in ("part", "move", "rough0", "metal0", "tint", "keep_n"):
        a = me.attributes.get(name)
        if a:
            me.attributes.remove(a)
    if "src" in me.uv_layers:
        me.uv_layers.remove(me.uv_layers["src"])


def export_glb(objs, path):
    select_only(*objs)
    bpy.ops.export_scene.gltf(
        filepath=path,
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_animations=False,
        export_image_format="WEBP",
        export_image_quality=88,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=16,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=13,
    )
    return os.path.getsize(path)


def drop_parts(o, parts):
    me = o.data
    part = np.empty(len(me.polygons), np.float32)
    me.attributes["part"].data.foreach_get("value", part)
    delete_faces(o, np.flatnonzero(np.isin(np.rint(part), parts)).tolist())


def export_plane(
    path,
    full,
    glass,
    prop,
    muzzles,
    paint_mat,
    glass_mat,
    disc_mat,
    *,
    blade,
    spinner,
    wing_parts,
    outer_parts,
    cut_x,
    lods,
    prepare=None,
    normals=None,
    hinges=None,
):
    """Trzy LOD-y pocięte na węzły z §5, tarcza śmigła, znaczniki luf i zapis GLB.

    `lods` opisuje LOD1 i LOD2: budżet trójkątów (`tris`, `blades`, opcjonalnie `glass`), części do usunięcia (`drop`) i kąt
    wygładzania. `prepare(rest, lod)` działa przed uproszczeniem, `normals(o)` po wygładzeniu.
    `hinges` = {nazwa z MOVABLE: (początek, koniec zawiasu)}: te części dostają na LOD0 i LOD1 własne węzły na zawiasach.
    """
    hub, axis, radius = prop
    # węzeł śmigła: początek w piaście, lokalne +Z gry = oś wału
    turn = Vector((0, -1, 0)).rotation_difference(blend(axis)).to_matrix().to_4x4()
    prop_frame = Matrix.Translation(blend(hub)) @ turn
    exported, report = [], {}

    for lod, spec in enumerate((None, *lods)):
        frames = {f"{name}_lod{lod}": hinge_frame(*ab) for name, ab in (hinges or {}).items() if lod < 2}
        frames |= {f"prop_{name}_lod{lod}": prop_frame for name in ("blades", "spinner")}
        groups = {
            f"{name}_lod{lod}": lambda part, c, move, k=MOVABLE[name][0], s=MOVABLE[name][1], beyond=cut_x if name.endswith("_outer") else 0: (move == k)
            & (c[:, 0] * s >= beyond)
            for name in MOVABLE  # kolejność z MOVABLE: `flap_*_outer` przed resztą klapy
            if lod < 2 and name in (hinges or {})
        } | {
            f"prop_blades_lod{lod}": lambda part, c, move: part == blade,
            f"prop_spinner_lod{lod}": lambda part, c, move: part == spinner,
            f"wing_L_outer_lod{lod}": lambda part, c, move: np.isin(part, outer_parts) & (c[:, 0] > cut_x),
            f"wing_R_outer_lod{lod}": lambda part, c, move: np.isin(part, outer_parts) & (c[:, 0] < -cut_x),
            f"airframe_lod{lod}": lambda part, c, move: np.ones(len(part), bool),
        }
        m = duplicate(full, "lod")
        if spec:
            halves = split_by_part(m, {"b": groups[f"prop_blades_lod{lod}"], "rest": groups[f"airframe_lod{lod}"]})
            bpy.data.objects.remove(m)
            rest = halves["rest"]
            drop_parts(rest, spec["drop"])  # drobiazgi niewidoczne z tej odległości
            if prepare:
                prepare(rest, lod)
            decimate(halves["b"], spec["blades"])
            decimate(rest, spec["tris"])
            rest.data.validate()  # silne uproszczenie zostawia zdublowane ściany
            m = join([rest, halves["b"]], "lod")
            smooth(m, spec["angle"])
            if normals:
                normals(m)
        bm = bmesh.new()
        bm.from_mesh(m.data)
        layer = bm.faces.layers.float["part"]
        for s in (1, -1):
            faces = [f for f in bm.faces if round(f[layer]) in wing_parts]
            geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(s * cut_x, 0, 0), plane_no=(1, 0, 0))
        bm.to_mesh(m.data)
        bm.free()
        freeze_normals(m)
        for name, o in split_by_part(m, groups).items():
            thaw_normals(o)
            finish_mesh(o, paint_mat)
            if name in frames:
                o.data.transform(frames[name].inverted())
                o.matrix_world = frames[name]
            exported.append(o)
            report[name] = tri_count(o)
        bpy.data.objects.remove(m)
        g = duplicate(glass, f"glass_lod{lod}")
        if spec and "glass" in spec:
            decimate(g, spec["glass"])
        smooth(g, 20)
        finish_mesh(g, glass_mat)
        exported.append(g)
        report[g.name] = tri_count(g)

    n = 40
    ring_pts = [(np.cos(2 * np.pi * i / n), np.sin(2 * np.pi * i / n)) for i in range(n)]
    me = bpy.data.meshes.new("prop_disc")
    me.from_pydata([(px * radius, 0, py * radius) for px, py in ring_pts], [], [tuple(range(n))])
    uv = me.uv_layers.new(name="atlas")
    for l in me.loops:
        px, py = ring_pts[l.vertex_index]
        uv.data[l.index].uv = (px / 2 + 0.5, py / 2 + 0.5)
    disc = bpy.data.objects.new("prop_disc", me)
    bpy.context.scene.collection.objects.link(disc)
    disc.matrix_world = prop_frame
    finish_mesh(disc, disc_mat)
    exported.append(disc)

    for name, pos in muzzles.items():
        e = bpy.data.objects.new("muzzle_" + name, None)
        e.location = blend(pos)
        bpy.context.scene.collection.objects.link(e)
        exported.append(e)

    size = export_glb(exported, path)
    for lod in range(3):
        t = {k: v for k, v in report.items() if k.endswith(f"lod{lod}")}
        print(f"INFO LOD{lod}: {sum(t.values())} trójkątów", t)
    print("INFO", path, round(size / 1e6, 2), "MB")
