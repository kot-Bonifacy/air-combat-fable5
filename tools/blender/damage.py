"""Uszkodzenia i wrak samolotu (etap G5) z gotowego modelu gry `<samolot>-v2.glb`:

    blender --background --python-exit-code 1 --python tools/blender/damage.py -- bf109|spitfire|zero
            [--only mask|mesh] [--preview katalog] [--out katalog]

Maska i siatki nie zależą od siebie: dwa procesy z `--only` robią to samo dwa razy szybciej.

- `<samolot>-damage-v1.webp`: maska w atlasie modelu. R = przestrzeliny z karabinów, G = wyrwy po działku,
  B = sadza. R i G: 0 poszycie, ok. 0,5 goła blacha na brzegu, 1 dziura; dzięki temu brzeg wychodzi sam z filtrowania.
- `<samolot>-damage-v1.glb`: kikuty i urwane końcówki skrzydeł oraz wrak. UV jak w modelu, materiały
  `paint` (poszycie) i `inner` (wnętrze) podstawia gra.

Współrzędne w układzie gry (m): x lewe skrzydło, y góra, z nos.
"""

import argparse
import json
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import planekit as pk
from planekit import blend, game, smoothstep

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
ap = argparse.ArgumentParser()
ap.add_argument("plane", choices=["bf109", "spitfire", "zero"])
ap.add_argument("--only", choices=["mask", "mesh"])
ap.add_argument("--preview", default="")
ap.add_argument("--out", default="")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :])

# cut = podział skrzydła w modelu (WING_CUT_X), brk = złamanie kadłuba za kabiną, belly = poziom ziemi pod wrakiem
SPEC = {
    "bf109": dict(json="bf109-e", cut=2.6, brk=-1.75, belly=-0.62),
    "spitfire": dict(json="spitfire-mk2", cut=2.9, brk=-1.8, belly=-0.62),
    "zero": dict(json="a6m2-zero", cut=3.2, brk=-1.9, belly=-0.72),
}[args.plane]
MODEL = os.path.join(ROOT, "assets", "models", args.plane, f"{args.plane}-v2.glb")
OUT = args.out or os.path.dirname(MODEL)
CUT, BRK = SPEC["cut"], SPEC["brk"]
BAND = 0.75  # szerokość strefy rozdarcia skrzydła [m]
RES = 2048
rng = np.random.default_rng(7)


def noise(p, scale, seed=0, octaves=3):
    """Szum wartości 3D 0..1 w punktach `p` (n, 3); `scale` = rozmiar plamy [m]."""
    out, amp, total = 0.0, 1.0, 0.0
    for o in range(octaves):
        q = np.asarray(p, np.float64) * (2**o / scale) + 17.3 * (seed + o)
        i = np.floor(q).astype(np.int64)
        f = q - i
        f = f * f * (3 - 2 * f)
        acc = 0
        for c in range(8):
            d = np.array([c & 1, c >> 1 & 1, c >> 2 & 1])
            h = (i + d) @ np.array([73856093, 19349663, 83492791])
            h = (h ^ (h >> 13)) * 1274126177 & 0x7FFFFFFF
            acc = acc + (h % 65536) / 65535 * np.prod(np.where(d, f, 1 - f), axis=1)
        out, total, amp = out + amp * acc, total + amp, amp * 0.5
    return out / total


# --- wczytanie modelu ---------------------------------------------------------------------------------

bpy.ops.wm.read_homefile(use_empty=True)
bpy.ops.import_scene.gltf(filepath=MODEL)
bpy.context.view_layer.update()
src = {o.name: o for o in bpy.data.objects if o.type == "MESH"}
for o in src.values():
    o.data.transform(o.matrix_world)
    o.matrix_world = Matrix()
    if o.data.uv_layers:
        o.data.uv_layers[0].name = "atlas"
    pk.freeze_normals(o)
hub_node = game(bpy.data.objects["prop_blades_lod0"].matrix_world.translation)
PAINT_SRC = src["airframe_lod0"].data.materials[0]


def lod0(*parts):
    return pk.join([pk.duplicate(src[f"{p}_lod0"], "t") for p in parts], "t")


def tri_arrays(o):
    me = o.data
    me.calc_loop_triangles()
    n = len(me.loop_triangles)
    vi, li = np.empty(n * 3, np.int32), np.empty(n * 3, np.int32)
    me.loop_triangles.foreach_get("vertices", vi)
    me.loop_triangles.foreach_get("loops", li)
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    p = np.stack([co[:, 0], co[:, 2], -co[:, 1]], -1)[vi].reshape(n, 3, 3)
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers["atlas"].uv.foreach_get("vector", uv)
    return p, uv.reshape(-1, 2)[li].reshape(n, 3, 2)


# --- maska --------------------------------------------------------------------------------------------


def rasterize(tri_p, tri_uv, res):
    """Położenie i normalna powierzchni w każdym tekselu atlasu (z marginesem ok. pół teksela)."""
    pos = np.full((res, res, 3), np.nan, np.float32)
    nrm = np.zeros((res, res, 3), np.float32)
    n = np.cross(tri_p[:, 1] - tri_p[:, 0], tri_p[:, 2] - tri_p[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    for t in range(len(tri_p)):
        a, b, c = tri_uv[t] * res - 0.5
        det = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(det) < 1e-9:
            continue
        lo = np.maximum(np.floor(np.minimum(np.minimum(a, b), c)).astype(int), 0)
        hi = np.minimum(np.ceil(np.maximum(np.maximum(a, b), c)).astype(int), res - 1)
        x, y = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
        u = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / det
        v = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / det
        e = 0.8 / max(np.sqrt(abs(det)), 1)
        ok = (u > -e) & (v > -e) & (u + v < 1 + e)
        pos[y[ok], x[ok]] = tri_p[t, 0] + u[ok, None] * (tri_p[t, 1] - tri_p[t, 0]) + v[ok, None] * (tri_p[t, 2] - tri_p[t, 0])
        nrm[y[ok], x[ok]] = n[t]
    return pos, nrm


def zone_distance(p, z):
    s = z["shape"]
    if s["kind"] == "sphere":
        return np.linalg.norm(p - np.array(s["center"]), axis=-1) - s["radius"]
    a, b = np.array(s["a"]), np.array(s["b"])
    t = np.clip((p - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
    return np.linalg.norm(p - a - t[..., None] * (b - a), axis=-1) - s["radius"]


def paint_mask():
    skin = lod0("airframe", "wing_L_outer", "wing_R_outer", "prop_spinner")
    tri_p, tri_uv = tri_arrays(skin)
    pos, nrm = rasterize(tri_p, tri_uv, RES)
    valid = ~np.isnan(pos[..., 0])
    p, n = pos[valid].astype(np.float64), nrm[valid]
    grid = np.floor(p / 0.5).astype(int)  # kubełki 0,5 m: dziura dotyka najwyżej kilku
    key = lambda g: (g[..., 0] + 64) * 16384 + (g[..., 1] + 64) * 128 + g[..., 2] + 64
    order = np.argsort(key(grid))
    keys = key(grid)[order]

    def near(c, r):
        lo, hi = np.floor((c - r) / 0.5).astype(int), np.floor((c + r) / 0.5).astype(int)
        out = []
        for i in range(lo[0], hi[0] + 1):
            for j in range(lo[1], hi[1] + 1):
                for k in range(lo[2], hi[2] + 1):
                    q = key(np.array([i, j, k]))
                    out.append(order[np.searchsorted(keys, q) : np.searchsorted(keys, q, "right")])
        return np.concatenate(out)

    small, big, soot = (np.zeros(len(p)) for _ in range(3))

    def hole(c, nc, r, target, ragged, ribs=False):
        i = near(c, r * 2.6)
        i = i[n[i] @ nc > 0.35]
        d = p[i] - c
        u = np.cross(nc, [0.3, 0.9, 0.2])
        u /= np.linalg.norm(u)
        v = np.cross(nc, u)
        x, y = d @ u, d @ v
        a, dist = np.arctan2(y, x), np.linalg.norm(d, axis=1)
        k = rng.uniform(0, 6.28, 4)
        edge = r * (1 + ragged * (0.45 * np.sin(2 * a + k[0]) + 0.3 * np.sin(5 * a + k[1]) + 1.5 * (noise(p[i], r * 0.45, int(k[2] * 50), 2) - 0.5)))
        rim = max(0.014, r * 0.34)  # goła blacha wokół dziury
        val = np.clip(1 - (dist - edge) / rim, 0, 1)
        if ribs:  # w wyrwie widać żebra i podłużnice
            w = np.minimum(np.abs(np.mod(x + k[3], 0.17) - 0.085), np.abs(np.mod(y + k[0], 0.23) - 0.115))
            val = np.where((dist < edge) & (w < 0.011), 0.62, val)
        target[i] = np.maximum(target[i], val)

    def smudge(c, nc, length, width, amount):
        """Sadza ciągnąca się za dziurą z prądem powietrza."""
        i = near(c - np.array([0, 0, length * 0.5]), length * 0.5 + width * 2)
        d = p[i] - c
        side = np.hypot(d[:, 0], d[:, 1])
        back = -d[:, 2]
        w = width * (0.6 + 0.9 * np.clip(back / length, 0, 1))
        k = np.exp(-((side / w) ** 2)) * np.where(back > 0, np.exp(-back / (0.55 * length)), np.exp(-((back / (0.6 * width)) ** 2)))
        soot[i] = np.maximum(soot[i], amount * k * (n[i] @ nc > -0.1))

    zones = json.load(open(os.path.join(ROOT, "packages", "shared", "src", "planes", SPEC["json"] + ".json"), encoding="utf8"))["zones"]
    cen = tri_p.mean(1).astype(np.float64)
    cr = np.cross(tri_p[:, 1] - tri_p[:, 0], tri_p[:, 2] - tri_p[:, 0]).astype(np.float64)
    area = np.linalg.norm(cr, axis=1)
    fn = cr / np.maximum(area, 1e-12)[:, None]
    owner = np.argmin(np.stack([zone_distance(cen, z) for z in zones]), 0)
    body = pk.join([pk.duplicate(src[f"{q}_lod0"], "b") for q in ("airframe", "wing_L_outer", "wing_R_outer", "glass")], "b")
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    for zi, z in enumerate(zones):
        wing = z["role"].startswith("wing")
        pool = np.flatnonzero((owner == zi) & (area > 1e-7))
        spots = []

        def pick(min_gap):
            for _ in range(400):
                t = rng.choice(pool, p=area[pool] / area[pool].sum())
                w = rng.dirichlet((1, 1, 1))
                c = w @ tri_p[t].astype(np.float64)
                # tylko poszycie widoczne z zewnątrz (szyba zasłania pilota i wnętrze kabiny)
                if tree.ray_cast(blend(c + fn[t] * 0.004), blend(fn[t]))[0] is not None:
                    continue
                if all(np.linalg.norm(c - s) > min_gap for s in spots):
                    spots.append(c)
                    return c, fn[t]
            return None

        for _ in range(7 if wing else 4):
            if (h := pick(0.55)) is None:
                break
            r = rng.uniform(0.09, 0.17)
            hole(*h, r, big, 0.45, ribs=True)
            smudge(*h, rng.uniform(1.3, 2.2), r * 3.4, 1.0)
        for _ in range(26 if wing else 14):
            if (h := pick(0.12)) is None:
                break
            hole(*h, rng.uniform(0.013, 0.022), small, 0.25)
            smudge(*h, rng.uniform(0.25, 0.5), 0.05, 0.4)
        print("INFO strefa", z["role"], "trafień", len(spots))
    # sadza: smugi za dziurami i plamy, które wychodzą dopiero przy ciężkich uszkodzeniach i na wraku
    blot = noise(p, 0.9, 3, 4)
    soot = np.clip(np.maximum(soot * (0.65 + 0.7 * noise(p, 0.12, 9)), 0.8 * smoothstep(0.34, 0.68, blot)), 0, 1)
    img = np.zeros((RES, RES, 3), np.float32)
    img[valid] = np.stack([small, big, soot], -1)
    return pk.dilate(img, valid, 10)


# --- rozdarcia ----------------------------------------------------------------------------------------


def grid_cut(o, axis, lo, hi, step=0.075):
    """Dzieli ściany z pasa lo..hi (współrzędna gry `axis`) siatką płaszczyzn, żeby dało się je poszarpać."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    inside = lambda f: lo - 1e-4 <= game(f.calc_center_median())[axis] <= hi + 1e-4
    for ax in range(3):
        pts = [game(v.co)[ax] for f in bm.faces for v in f.verts if inside(f) or ax == axis]
        a, b = (lo, hi) if ax == axis else (min(pts), max(pts))
        for c in np.arange(a, b + 1e-6, step if ax == axis else step * 1.15):
            no, co = Vector((0, 0, 0)), Vector((0, 0, 0))
            no[ax], co[ax] = 1, c
            faces = [f for f in bm.faces if ax == axis or inside(f)]
            geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=blend(co), plane_no=blend(no))
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.to_mesh(o.data)
    bm.free()


def halves(o, beyond):
    """Rozcina siatkę wzdłuż poszarpanej linii: (reszta, urwane)."""
    c, _ = pk.face_centers(o)
    far = np.flatnonzero(beyond(c)).tolist()
    d = pk.separate(o, far, "far")
    return o, d


def curl(o, axis, edge, reach, amount, seed, bend_axis=1):
    """Odgina poszarpany brzeg: im bliżej linii rozdarcia, tym mocniej."""
    co = np.empty(len(o.data.vertices) * 3, np.float32)
    o.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    g = np.stack([co[:, 0], co[:, 2], -co[:, 1]], -1)
    k = np.clip(1 - np.abs(g[:, axis] - edge) / reach, 0, 1) ** 1.5
    w = noise(g * [1, 0.2, 1], 0.22, seed, 2) - 0.45
    g[:, bend_axis] += amount * k * w * 2
    g[:, axis] += 0.3 * amount * k * (noise(g, 0.13, seed + 5, 1) - 0.5)
    o.data.vertices.foreach_set("co", np.stack([g[:, 0], -g[:, 2], g[:, 1]], -1).ravel())


def inner_skin(o, mat, depth=0.006, where=None):
    """Wewnętrzna strona blachy: kopia odwrócona i cofnięta w głąb."""
    d = pk.duplicate(o, "inner")
    bm = bmesh.new()
    bm.from_mesh(d.data)
    if where:
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if not where(game(f.calc_center_median()))], context="FACES")
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-3)
    bm.normal_update()
    for v in bm.verts:
        v.co -= v.normal * depth
    bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(d.data)
    bm.free()
    plain(d, mat)
    return d


def plain(o, mat):
    """Sam kształt z materiałem wnętrza (UV zostaje, żeby dało się łączyć siatki)."""
    pk.drop_custom_normals(o)
    a = o.data.attributes.get("keep_n")
    if a:
        o.data.attributes.remove(a)
    for f in o.data.polygons:
        f.use_smooth = False
    o.data.materials.clear()
    o.data.materials.append(mat)


def section(o, axis, at, facing, mat, name):
    """Ścianka w przekroju siatki płaszczyzną `axis = at`, zwrócona w stronę `facing` (±1); także obrys (n, 3)."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-3)
    no, co = Vector((0, 0, 0)), Vector((0, 0, 0))
    no[axis], co[axis] = 1, at
    r = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=blend(co), plane_no=blend(no))
    pts = np.array([game(v.co) for v in r["geom_cut"] if isinstance(v, bmesh.types.BMVert)])
    bm.free()
    # obrys = otoczka wypukła przekroju (profil skrzydła i kadłub są prawie wypukłe)
    ij = [i for i in range(3) if i != axis]
    q = pts[np.lexsort((pts[:, ij[1]], pts[:, ij[0]]))]

    def chain(seq):
        h = []
        for s in seq:
            while len(h) > 1 and np.cross(h[-1][ij] - h[-2][ij], s[ij] - h[-1][ij]) <= 0:
                h.pop()
            h.append(s)
        return h[:-1]

    hull = np.array(chain(q) + chain(q[::-1]))
    ring = hull.mean(0) + (hull - hull.mean(0)) * 0.985
    d = pk.mesh_from(name, ring.tolist(), [tuple(range(len(ring)))], mat)
    if game(d.data.polygons[0].normal)[axis] * facing < 0:
        d.data.flip_normals()
    d.data.uv_layers[0].name = "atlas"
    return d, hull


def spar(hull, frac, x0, x1, s, mat):
    """Dźwigar wystający z kikuta: na `frac` cięciwy, wysoki na 70 % profilu, lekko zgięty na końcu."""
    z = hull[:, 2].max() - frac * np.ptp(hull[:, 2])
    near = hull[np.abs(hull[:, 2] - z) < 0.35]
    up, lo = near[:, 1].max(), near[:, 1].min()
    mid, h = (up + lo) / 2, (up - lo) * 0.35
    rings = []
    for t in np.linspace(0, 1, 5):
        x, dy, dz = s * (x0 + (x1 - x0) * t), -0.09 * t**3, -0.05 * t**2
        k = h * (1 - 0.45 * t**4)
        rings.append([(x, mid + dy - k, z + dz - 0.02), (x, mid + dy - k, z + dz + 0.02), (x, mid + dy + k, z + dz + 0.02), (x, mid + dy + k, z + dz - 0.02)])
    o = pk.loft("spar", rings, mat)
    o.data.uv_layers[0].name = "atlas"
    return o


MAT_PAINT, MAT_INNER = (bpy.data.materials.new(n) for n in ("paint", "inner"))
MAT_INNER.use_nodes = True
MAT_INNER.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.03, 0.03, 0.028, 1)


def dress(o):
    """Poszycie wyniku: normalne sprzed cięcia i materiał `paint`."""
    if "keep_n" in o.data.attributes:
        pk.thaw_normals(o)
    pk.finish_mesh(o, MAT_PAINT)


def torn_wing(side):
    s = 1 if side == "L" else -1
    wing = pk.duplicate(src[f"wing_{side}_outer_lod0"], "w")
    whole = pk.duplicate(wing, "whole")
    grid_cut(wing, 0, *sorted((s * CUT, s * (CUT + BAND))))
    far = lambda c: s * c[:, 0] > CUT + 0.1 + 0.55 * noise(np.stack([c[:, 2], np.sign(c[:, 1]) * 0.05, c[:, 2] * 0], -1), 0.33, 11 + s, 3)
    stub, tip = halves(wing, far)
    line = s * (CUT + 0.38)
    curl(stub, 0, line, 0.3, 0.09, 3)
    curl(tip, 0, line, 0.3, 0.08, 8)
    stub_in = [inner_skin(stub, MAT_INNER)]
    cap, hull = section(whole, 0, s * (CUT + 0.02), s, MAT_INNER, "cap")
    stub_in += [cap, spar(hull, 0.3, CUT - 0.05, CUT + 0.62, s, MAT_INNER), spar(hull, 0.66, CUT - 0.05, CUT + 0.4, s, MAT_INNER)]
    tip_in = [inner_skin(tip, MAT_INNER, where=lambda c: s * c[0] < CUT + BAND + 0.1)]
    tip_in.append(section(whole, 0, s * (CUT + BAND), -s, MAT_INNER, "cap")[0])
    out = []
    for name, o, extra in ((f"stub_{side}", stub, stub_in), (f"tip_{side}", tip, tip_in)):
        dress(o)
        o.name = o.data.name = name
        out += [o, pk.join(extra, name + "_inner")]
    return out


# --- wrak ---------------------------------------------------------------------------------------------


def deform(o, f):
    co = np.empty(len(o.data.vertices) * 3, np.float32)
    o.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    g = f(np.stack([co[:, 0], co[:, 2], -co[:, 1]], -1).astype(np.float64))
    o.data.vertices.foreach_set("co", np.stack([g[:, 0], -g[:, 2], g[:, 1]], -1).astype(np.float32).ravel())
    o.data.update()


def turn(g, pivot, axis, deg):
    m = np.array(Matrix.Rotation(np.radians(deg), 3, axis))
    return (g - pivot) @ m.T + pivot


def wreck():
    belly = SPEC["belly"]
    body = pk.join([pk.duplicate(src[f"{p}_lod0"], "b") for p in ("airframe", "prop_spinner")], "b")
    # wnętrze kabiny z pilotem i wszystko, czego nie widać przez zaczernioną szybę, znika
    n_body = len(body.data.polygons)
    glass = pk.duplicate(src["glass_lod0"], "g")
    if not glass.data.uv_layers:
        glass.data.uv_layers.new(name="atlas")
    test = pk.join([pk.duplicate(body, "t"), pk.duplicate(glass, "tg")], "t")
    seen = pk.seen_from_outside(test, range(n_body), 24)
    bpy.data.objects.remove(test)
    c, _ = pk.face_centers(body)
    g, _ = pk.face_centers(glass)
    cabin = ((c > g.min(0) - [0.05, 0.9, 0.3]) & (c < g.max(0) + 0.05)).all(1)
    pk.delete_faces(body, np.flatnonzero(cabin & ~seen).tolist())
    pk.weld(body)
    thin = [i for comp, lo, hi in pk.components(body) if np.sort(hi - lo)[1] < 0.35 and np.ptp((lo[2], hi[2])) > 1.5 for i in comp]
    pk.delete_faces(body, thin)  # drut anteny wisiałby w powietrzu
    pk.decimate(body, 8500)
    pk.decimate(glass, 200)
    grid_cut(body, 2, BRK - 0.4, BRK + 0.4, 0.11)
    back = lambda c: c[:, 2] < BRK + 0.7 * (noise(c * [1, 1, 0], 0.3, 21, 3) - 0.5)
    front, tail = halves(body, back)
    for o, seed in ((front, 31), (tail, 37)):
        curl(o, 2, BRK, 0.35, 0.1, seed)
        pk.smooth(o, 40)
        pk.freeze_normals(o)
    tube = lambda c: abs(c[2] - BRK) < 1.0 and abs(c[0]) < 0.7
    front_in = [inner_skin(front, MAT_INNER, 0.01, tube), section(front, 2, BRK + 0.7, -1, MAT_INNER, "cap")[0]]
    tail_in = [inner_skin(tail, MAT_INNER, 0.01, tube), section(tail, 2, BRK - 0.75, 1, MAT_INNER, "cap")[0]]
    plain(glass, MAT_INNER)
    front_in.append(glass)

    def crush(g):
        """Zgnieciony nos i brzuch, skrzydła opadłe do ziemi; ziemia na y = 0."""
        nose = np.clip((g[:, 2] - 1.2) / 3, 0, 1)
        w = np.stack([noise(g, 0.45, 40 + i, 2) - 0.5 for i in range(3)], -1)
        g = g + w * (0.05 + 0.30 * nose)[:, None]
        g[:, 2] -= 0.45 * nose**1.5
        g[:, 1] += 0.16 * nose - 0.055 * np.clip(np.abs(g[:, 0]) - 0.8, 0, None) ** 1.35
        g[:, 1] -= belly
        low = g[:, 1] < 0.05
        g[low, 1] = 0.05 + 0.15 * (g[low, 1] - 0.05)
        return g

    # obroty w układzie gry: Y = góra
    yaw = lambda g, pivot, deg: turn(g, pivot, "Y", deg)
    pitch = lambda g, pivot, deg: turn(g, pivot, "X", deg)
    roll = lambda g, pivot, deg: turn(g, pivot, "Z", deg)
    pv = np.array([0, belly + 0.35, BRK])

    def lay_tail(g):
        g = roll(pitch(yaw(g, pv, 26), pv, -5), pv, 14) + np.array([-0.28, -0.05, -0.4])
        g[:, 1] -= belly
        low = g[:, 1] < 0.03
        g[low, 1] = 0.03 + 0.1 * (g[low, 1] - 0.03)
        return g

    for o in (front, *front_in):
        deform(o, crush)
    for o in (tail, *tail_in):
        deform(o, lay_tail)

    # śmigło: łopaty zawinięte do tyłu, dolne pod silnik
    blades = pk.duplicate(src["prop_blades_lod0"], "blades")
    pk.weld(blades)
    pk.decimate(blades, 900)
    hub = np.array(HUB)

    def bend(g):
        d = g - hub
        r = np.hypot(d[:, 0], d[:, 1])
        u = d[:, :2] / np.maximum(r, 1e-6)[:, None]
        radius = np.where(u[:, 1] < 0.2, 0.75, 2.3)
        t = np.clip(r - 0.35, 0, None) / radius
        rr = np.minimum(r, 0.35) + radius * np.sin(np.minimum(t, 2.2))
        return np.stack([hub[0] + u[:, 0] * rr, hub[1] + u[:, 1] * rr, g[:, 2] - radius * (1 - np.cos(np.minimum(t, 2.2)))], -1)

    deform(blades, bend)
    deform(blades, crush)
    pk.smooth(blades, 40)

    # lewe skrzydło urwane jak w locie i odsunięte, prawe trzyma się kadłuba
    pivot = np.array([CUT, 0.0, 0.0])

    def fallen(g):
        g = yaw(crush(g), pivot, -13) + np.array([0.42, 0, 0.12])
        g[:, 1] = np.maximum(g[:, 1] * 0.8, 0.02)
        return g

    stub, stub_in, tip, tip_in = (pk.duplicate(o, "w") for o in torn["L"])
    right = pk.duplicate(src["wing_R_outer_lod0"], "w")
    cap = section(right, 0, -CUT - 0.02, -1, MAT_INNER, "cap")[0]  # widać go, gdy skrzydło urwało się w powietrzu
    grid_cut(right, 0, -CUT - 0.8, -CUT, 0.2)
    for o in (stub, stub_in, right, cap):
        deform(o, crush)
    for o in (tip, tip_in):
        deform(o, fallen)
    paint = pk.join([front, tail, blades, stub], "wreck_body")
    tip.name, tip_in.name, right.name = "wreck_wing_L", "wreck_wing_L_inner", "wreck_wing_R"
    for o in (paint, tip, right):
        pk.smooth(o, 40)
        pk.finish_mesh(o, MAT_PAINT)
    out = [paint, tip, tip_in, right, pk.join([*front_in, *tail_in, stub_in, cap], "wreck_inner")]
    for o in out:
        o.data.name = o.name
    return out


# środek piasty: węzeł śmigła pliku ma początek w piaście
with open(MODEL, "rb") as f:
    head = f.read(20)
    glb = json.loads(f.read(int.from_bytes(head[12:16], "little")))
HUB = next(n for n in glb["nodes"] if n["name"] == "prop_blades_lod0")["translation"]

name = f"{args.plane}-damage-v1"
os.makedirs(OUT, exist_ok=True)
if args.only != "mesh":
    mask = pk.downsample(paint_mask(), 2)
    img = bpy.data.images.new("mask", RES // 2, RES // 2, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    px = np.ones((RES // 2, RES // 2, 4), np.float32)
    px[..., :3] = mask
    img.pixels.foreach_set(px.ravel())
    img.file_format = "WEBP"
    img.save(filepath=os.path.join(OUT, name + ".webp"), quality=88)
    print("INFO maska", os.path.getsize(os.path.join(OUT, name + ".webp")) // 1024, "KB")
if args.only == "mask":
    sys.exit()

torn = {side: torn_wing(side) for side in "LR"}
out = [*torn["L"], *torn["R"], *wreck()]
for o in out:
    o.data.validate()
    print("INFO", o.name, pk.tri_count(o), "trójkątów")
print("INFO glb", pk.export_glb(out, os.path.join(OUT, name + ".glb")) // 1024, "KB")

if args.preview:
    os.makedirs(args.preview, exist_ok=True)
    for o in bpy.data.objects:
        o.hide_render = o not in out
    MAT_PAINT.use_nodes = True
    nt = MAT_PAINT.node_tree
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = next(n for n in PAINT_SRC.node_tree.nodes if n.type == "TEX_IMAGE" and n.image.colorspace_settings.name == "sRGB").image
    nt.links.new(t.outputs[0], nt.nodes["Principled BSDF"].inputs["Base Color"])
    for m in (MAT_PAINT, MAT_INNER):
        m.use_backface_culling = True
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x, sc.render.resolution_y = 1100, 650
    sc.world = bpy.data.worlds.new("w")
    sc.world.use_nodes = True
    sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.6, 0.65, 1)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3
    sun.rotation_euler = (0.7, 0.3, 0)
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    views = {
        "wrak1": ("wreck", (8, 5, 9), (0, 0.4, 0)),
        "wrak2": ("wreck", (-6, 4, -8), (0, 0.3, -1)),
    }
    for view, (prefix, eye, at) in views.items():
        for o in out:
            o.hide_render = not o.name.startswith(prefix)
        cam.location = blend(eye)
        cam.rotation_euler = (blend(at) - blend(eye)).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = os.path.join(args.preview, f"{args.plane}-{view}.png")
        bpy.ops.render.render(write_still=True)
