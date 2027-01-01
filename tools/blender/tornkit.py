"""Rozdarta blacha: poszarpane brzegi, wewnętrzna strona poszycia, przekroje i dźwigary (damage.py, debris.py).

Współrzędne w układzie gry (m): x lewe skrzydło, y góra, z nos.
"""

import bmesh
import numpy as np
import planekit as pk
from mathutils import Matrix, Vector
from planekit import blend, game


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
