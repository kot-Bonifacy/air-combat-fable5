"""Odłamki samolotu (docs/grafika-v3-rtx.md, etap W12) wycięte z gotowego modelu gry (`planekit.MODEL_FILE`):

    blender --background --python-exit-code 1 --python tools/blender/debris.py -- bf109|spitfire|zero [--preview katalog]

Wynik: `<samolot>-debris-<numer>.glb`, dziesięć kawałków w prawdziwej wielkości, każdy z początkiem układu w swoim środku:
`wing_a`, `wing_b`, `side`, `spine`, `cowl` (rozdarte poszycie z żebrami), `tip`, `tail`, `fin` (urwane końcówki), `blade`, `ribs`.
UV jak w modelu samolotu, więc barwa i oznaczenia są prawdziwe. Blacha ma jedną warstwę: przód to farba, tył to wnętrze, więc
gra rysuje ją z obu stron i rozróżnia je po `gl_FrontFacing`. Barwa wierzchołka to dane: R = 1 farba, 0 goły metal, G = okopcenie.

Współrzędne w układzie gry (m): x lewe skrzydło, y góra, z nos.
"""

import argparse
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import planekit as pk
from planekit import blend, game, smoothstep
from tornkit import deform, noise, section

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
ap = argparse.ArgumentParser()
ap.add_argument("plane", choices=["bf109", "spitfire", "zero"])
ap.add_argument("--preview", default="")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :])
MODEL = os.path.join(ROOT, "assets", "models", args.plane, pk.MODEL_FILE[args.plane] + ".glb")

X, Y, Z = np.eye(3)
# panel: część modelu, skąd i dokąd patrzymy na poszycie, oś `u`, połowa długości i szerokości [m]
# end: część, oś i współrzędna urwania, zakres z (statecznik i skrzydło są w tej samej części)
SPEC = {
    "bf109": dict(
        wing_a=("wing_L_outer", (3.65, 2, 1.45), -Y, X, 0.80, 0.52), wing_b=("wing_R_outer", (-3.5, -2, 1.5), Y, X, 0.52, 0.42),
        side=("airframe", (3, 0.15, -1.45), -X, Z, 0.72, 0.36), spine=("airframe", (0.1, 3, -1.0), -Y, Z, 0.55, 0.42),
        cowl=("airframe", (1.5, 1.9, 3.0), (-0.62, -0.78, 0), Z, 0.62, 0.42),
        tip=("wing_R_outer", 0, -4.25), tail=("airframe", 0, 0.82), fin=("airframe", 1, 0.78), rib=2.9,
    ),
    "spitfire": dict(
        wing_a=("wing_L_outer", (4.05, 2, 1.5), -Y, X, 0.80, 0.55), wing_b=("wing_R_outer", (-3.8, -2, 1.5), Y, X, 0.52, 0.42),
        side=("airframe", (3, 0.12, -1.45), -X, Z, 0.72, 0.36), spine=("airframe", (0.1, 3, -1.5), -Y, Z, 0.55, 0.42),
        cowl=("airframe", (1.5, 1.7, 2.7), (-0.62, -0.78, 0), Z, 0.62, 0.42),
        tip=("wing_R_outer", 0, -4.85), tail=("airframe", 0, 0.92), fin=("airframe", 1, 0.86), rib=3.2,
    ),
    "zero": dict(
        wing_a=("wing_L_outer", (4.3, 2, 1.5), -Y, X, 0.80, 0.55), wing_b=("wing_R_outer", (-4.0, -2, 1.5), Y, X, 0.52, 0.42),
        side=("airframe", (3, -0.25, -1.6), -X, Z, 0.72, 0.36), spine=("airframe", (0.1, 3, -1.6), -Y, Z, 0.55, 0.42),
        cowl=("airframe", (1.5, 1.6, 3.75), (-0.62, -0.78, 0), Z, 0.50, 0.46),
        tip=("wing_R_outer", 0, -5.25), tail=("airframe", 0, 1.55), fin=("airframe", 1, 0.90), rib=3.5,
    ),
}[args.plane]
PIECES = ("wing_a", "wing_b", "side", "spine", "cowl", "tip", "tail", "fin", "blade", "ribs")
rng = np.random.default_rng(13)

bpy.ops.wm.read_homefile(use_empty=True)
bpy.ops.import_scene.gltf(filepath=MODEL)
bpy.context.view_layer.update()
src = {o.name: o for o in bpy.data.objects if o.type == "MESH"}
for o in src.values():
    o.data.transform(o.matrix_world)
    o.matrix_world = Matrix()
    if o.data.uv_layers:
        o.data.uv_layers[0].name = "atlas"
pk.merge_controls(src)
hub = np.array(game(next(o for o in bpy.data.objects if o.name == "prop_blades_lod0").matrix_world.translation))
SKIN = src["airframe_lod0"].data.materials[0]
PLAIN = bpy.data.materials.new("debris")


def verts(o):
    co = np.empty(len(o.data.vertices) * 3, np.float32)
    o.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    return np.stack([co[:, 0], co[:, 2], -co[:, 1]], -1).astype(np.float64)


def keep(o, wanted):
    pk.delete_faces(o, np.flatnonzero(~wanted).tolist())
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(o.data)
    bm.free()


def slice_grid(o, origin, axes, step, reach):
    """Dzieli siatkę płaszczyznami prostopadłymi do `axes`, żeby dało się ją poszarpać i pogiąć."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    for ax, r in zip(axes, reach):
        for c in np.arange(-r, r + 1e-6, step):
            geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=blend(origin + ax * c), plane_no=blend(ax))
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.to_mesh(o.data)
    bm.free()


def biggest(o):
    """Zostawia największy spójny kawałek (po zszyciu szwów)."""
    pk.weld(o, 2e-3)
    parts = sorted(pk.components(o), key=lambda c: -len(c[0]))
    pk.delete_faces(o, [i for c in parts[1:] for i in c[0]])


def paint_data(o, painted, soot):
    """Barwa wierzchołka jako dane: R farba, G okopcenie."""
    a = o.data.color_attributes.get("COLOR_0") or o.data.color_attributes.new("COLOR_0", "BYTE_COLOR", "POINT")
    n = len(o.data.vertices)
    a.data.foreach_set("color", np.stack([np.full(n, painted), np.broadcast_to(soot, n), np.zeros(n), np.ones(n)], -1).astype(np.float32).ravel())


def strip(points, down, name):
    """Pasek blachy pod poszyciem: kątownik podłużnicy albo pas żebra."""
    rows = [(p, q) for p, q in zip(points, down)]
    v = [tuple(c) for r in rows for c in r]
    f = [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(rows) - 1)]
    o = pk.mesh_from(name, v, f, PLAIN)
    o.data.uv_layers[0].name = "atlas"
    return o


def finish(name, sheet, metal, shape, soot, painted=1.0):
    """Łączy blachę z żebrami, gnie całość funkcją `shape` i przenosi środek do zera."""
    paint_data(sheet, painted, soot(verts(sheet)))
    for m in metal:
        paint_data(m, 0.0, soot(verts(m)) * 0.7)
    o = pk.join([sheet, *metal], name)
    deform(o, shape)
    g = verts(o)
    mid = (g.min(0) + g.max(0)) / 2
    deform(o, lambda p: p - mid)
    pk.smooth(o, 42)
    pk.finish_mesh(o, PLAIN)
    return o


def panel(name, seed):
    part, eye, toward, u, a, b = SPEC[name]
    toward = np.asarray(toward, float) / np.linalg.norm(toward)
    o = pk.duplicate(src[f"{part}_lod0"], name)
    pk.drop_custom_normals(o)
    tree = BVHTree.FromObject(o, bpy.context.evaluated_depsgraph_get())
    at, normal, *_ = tree.ray_cast(blend(eye), blend(toward))
    at = np.array(game(at))
    out = -toward  # na zewnątrz
    v = np.cross(out, u)
    c, n = pk.face_centers(o)
    d = c - at
    near = (np.abs(d @ u) < a * 1.7) & (np.abs(d @ v) < b * 1.7) & (np.abs(d @ out) < 0.45) & (n @ out > 0.15)
    keep(o, near)
    slice_grid(o, at, (u, v), 0.13, (a * 1.45, b * 1.45))

    def edge(p):
        """1 = brzeg kawałka; poszarpany, z długimi językami wzdłuż nitów."""
        d = p - at
        s, t = d @ u, d @ v
        base = (np.abs(s / a) ** 3 + np.abs(t / b) ** 3) ** (1 / 3)
        jag = noise(np.stack([s * 1.3, t * 1.3, s * 0], -1), 0.34, seed, 2) - 0.5
        return base + 0.95 * jag

    c, _ = pk.face_centers(o)
    keep(o, edge(c.astype(float)) < 1)
    biggest(o)
    pk.decimate(o, 150)
    sheet = BVHTree.FromObject(o, bpy.context.evaluated_depsgraph_get())
    metal = []

    def under(s, t, depth):
        hit = tree.ray_cast(blend(at + u * s + v * t + out * 0.6), blend(-out))[0]
        if hit is None or edge(np.array([game(hit)]))[0] > 1.15:
            return None
        p = np.array(game(hit))
        return p - out * 0.006, p - out * depth

    def frame(points, depth, name):
        """Najdłuższy ciągły pasek pod poszyciem wzdłuż punktów (s, t)."""
        runs = [[]]
        for q in (under(s, t, depth) for s, t in points):
            if q is None or (runs[-1] and np.linalg.norm(q[0] - runs[-1][-1][0]) > 0.45):
                runs.append([])
            if q is not None:
                runs[-1].append(q)
        best = max(runs, key=len)
        held = sum(sheet.find_nearest(blend(q[0]))[3] < 0.06 for q in best)  # pasek, którego nic nie trzyma, wisiałby w powietrzu
        if len(best) > 2 and held > len(best) / 2:
            metal.append(strip(*zip(*best), name))

    for k, t in enumerate(np.linspace(-0.55, 0.55, 3) * b):  # podłużnice
        s = np.linspace(-1, 1, 8) * a * rng.uniform(0.75, 1.12) + rng.uniform(-0.1, 0.1) * a
        frame([(q, t) for q in s], 0.035, "p")
    for s in np.linspace(-0.5, 0.5, 2) * a:  # żebra albo wręgi
        t = np.linspace(-1, 1, 7) * b * rng.uniform(0.85, 1.15)
        frame([(s, q) for q in t], 0.085, "z")
    k = rng.uniform(-1, 1, 4)

    def shape(p):
        d = p - at
        s, t, e = d @ u, d @ v, np.clip(edge(p), 0, 1.2)
        lift = 0.26 * k[0] * s * s / a + 0.2 * k[1] * t * t / b + 0.28 * k[2] * s * t / a
        curl = 0.16 * (noise(p, 0.3, seed + 3, 2) - 0.42) * np.clip((e - 0.5) / 0.5, 0, 1) ** 1.5
        crumple = np.stack([noise(p, 0.4, seed + 7 + i, 2) - 0.5 for i in range(3)], -1) * 0.13
        return p + out * (lift + curl * 1.6)[:, None] + crumple

    return finish(name, o, metal, shape, lambda p: np.clip(smoothstep(0.45, 1.0, edge(p)) * (0.35 + 0.9 * noise(p, 0.25, seed + 11)), 0, 1))


def end(name, seed):
    """Urwana końcówka skrzydła, statecznika albo steru: bryła z poszarpanym otworem i żebrem w środku."""
    part, axis, cut = SPEC[name]
    side = 1 if cut > 0 else -1
    o = pk.duplicate(src[f"{part}_lod0"], name)
    pk.drop_custom_normals(o)
    c, _ = pk.face_centers(o)
    near = side * c[:, axis] > side * cut - 0.35
    if part == "airframe":
        near &= c[:, 2] < -2.9
        if axis == 1:
            near &= np.abs(c[:, 0]) < 0.3
    keep(o, near)
    whole = pk.duplicate(o, "whole")
    mid = np.zeros(3)
    mid[axis] = cut
    slice_grid(o, mid, (np.eye(3)[axis],), 0.11, (0.36,))
    along = Z
    beyond = lambda p: side * (p[:, axis] - cut) - 0.34 * (noise(np.stack([p @ along, p[:, 0] * 0.4, p[:, 1] * 0.4], -1), 0.24, seed, 2) - 0.5)
    c, _ = pk.face_centers(o)
    keep(o, beyond(c.astype(float)) > 0)
    biggest(o)
    pk.decimate(o, 210)
    cap, hull = section(whole, axis, cut + side * 0.16, -side, PLAIN, "cap")
    g = verts(o)
    g = g[np.abs(g[:, axis] - cut) < 0.35]
    deform(cap, lambda p: np.clip(p, g.min(0), g.max(0)))  # przekrój obejmuje też to, co odpadło
    bpy.data.objects.remove(whole)
    k = rng.uniform(-1, 1, 3)
    thin = int(np.argmin(np.where(np.arange(3) == axis, 9, np.ptp(hull, 0))))

    def shape(p):
        e = np.clip(1 - np.abs(p[:, axis] - cut) / 0.3, 0, 1)
        q = p + np.stack([noise(p, 0.35, seed + 5 + i, 2) - 0.5 for i in range(3)], -1) * (0.05 + 0.07 * e)[:, None]
        q[:, thin] += 0.12 * e * (noise(p * [1, 0.3, 1], 0.2, seed + 9, 2) - 0.45) + 0.18 * k[0] * (p[:, axis] - cut) ** 2
        return q

    return finish(name, o, [cap], shape, lambda p: np.clip(smoothstep(0.4, 0.0, side * (p[:, axis] - cut)) * (0.4 + 0.8 * noise(p, 0.2, seed + 1)), 0, 1))


def blade(seed):
    o = pk.duplicate(src["prop_blades_lod0"], "blade")
    pk.drop_custom_normals(o)
    c, _ = pk.face_centers(o)
    d = c[:, :2] - hub[:2]
    r = np.hypot(d[:, 0], d[:, 1])
    top = d[np.argmax(r)] / r.max()
    keep(o, (d @ top > 0.16) & (np.abs(d @ [-top[1], top[0]]) < 0.32))
    biggest(o)
    pk.decimate(o, 170)
    axis = np.array([*top, 0])

    def shape(p):
        t = np.clip((p - hub) @ axis - 0.7, 0, None)  # końcówka odgięta od uderzenia
        return p + np.array([0, 0, -1]) * (0.55 * t**2)[:, None] - axis * (0.2 * t**2)[:, None]

    return finish("blade", o, [], shape, lambda p: 0.6 * noise(p, 0.3, seed) * smoothstep(0.7, 0.1, (p - hub) @ axis))


def ribs(seed):
    """Dwa żebra skrzydła z otworami ulżeniowymi na kawałku dźwigara."""
    whole = pk.duplicate(src["wing_L_outer_lod0"], "w")
    out = []
    for j, x in enumerate((SPEC["rib"], SPEC["rib"] + 0.46)):
        cap, hull = section(whole, 0, x, 1, PLAIN, "cap")
        bpy.data.objects.remove(cap)
        lo, hi = hull[:, 2].min(), hull[:, 2].max()
        z = np.linspace(lo + 0.12, hi - 0.06, 7 if j == 0 else 5) if j == 0 else np.linspace(lo + 0.45, hi - 0.06, 5)

        def height(zz):
            h = hull[np.argsort(hull[:, 2])]
            chord = np.interp(h[:, 2], [h[0, 2], h[-1, 2]], [h[0, 1], h[-1, 1]])
            low, high = (np.interp(zz, h[m, 2], h[m, 1]) for m in (h[:, 1] <= chord + 1e-6, h[:, 1] >= chord - 1e-6))
            return low + 0.008, high - 0.008

        v, f = [], []
        for z0, z1 in zip(z[:-1], z[1:]):
            (a0, b0), (a1, b1) = height(z0), height(z1)
            box = [(z0, a0), ((z0 + z1) / 2, (a0 + a1) / 2), (z1, a1), (z1, (a1 + b1) / 2), (z1, b1), ((z0 + z1) / 2, (b0 + b1) / 2), (z0, b0), (z0, (a0 + b0) / 2)]
            cz, cy = (z0 + z1) / 2, (a0 + b0 + a1 + b1) / 4
            rad = 0.33 * min(z1 - z0, (b0 - a0 + b1 - a1) / 2)
            base = len(v)
            for zz, yy in box:
                ang = np.arctan2(yy - cy, zz - cz)
                v += [(x, yy, zz), (x, cy + rad * np.sin(ang), cz + rad * np.cos(ang))]
            f += [(base + 2 * i, base + 2 * ((i + 1) % 8), base + 2 * ((i + 1) % 8) + 1, base + 2 * i + 1) for i in range(8)]
            v_top = len(v)  # półka żebra
            v += [(x - 0.03, a0, z0), (x + 0.03, a0, z0), (x + 0.03, a1, z1), (x - 0.03, a1, z1), (x - 0.03, b0, z0), (x + 0.03, b0, z0), (x + 0.03, b1, z1), (x - 0.03, b1, z1)]
            f += [tuple(range(v_top, v_top + 4)), tuple(range(v_top + 4, v_top + 8))]
        o = pk.mesh_from("r", v, f, PLAIN)
        o.data.uv_layers[0].name = "atlas"
        out.append(o)
        if j == 0:
            zs = lo + 0.62 * (hi - lo)
            a0, b0 = height(zs)
            xs = np.linspace(x - 0.35, x + 0.95, 9)
            top = [(q, b0 - 0.01, zs) for q in xs]
            out.append(strip(top, [(q, a0 + 0.01, zs) for q in xs], "s"))
            for y in (a0 + 0.012, b0 - 0.012):
                out.append(strip([(q, y, zs - 0.035) for q in xs], [(q, y, zs + 0.035) for q in xs], "k"))
    bpy.data.objects.remove(whole)
    mid = np.array([SPEC["rib"] + 0.25, 0, 0])

    def shape(p):
        d = p - mid
        q = p + np.stack([noise(p, 0.5, seed + i, 2) - 0.5 for i in range(3)], -1) * 0.14
        q[:, 2] += 0.35 * np.clip(d[:, 0] - 0.35, 0, None) ** 1.5
        q[:, 1] += 0.25 * d[:, 0] ** 2 * np.sign(d[:, 0])
        return q

    return finish("ribs", out[0], out[1:], shape, lambda p: 0.75 * noise(p, 0.3, seed + 4), painted=0.0)


out = [panel(n, 40 + 17 * i) for i, n in enumerate(PIECES[:5])]
out += [end(n, 140 + 13 * i) for i, n in enumerate(PIECES[5:8])] + [blade(5), ribs(9)]
for o in out:
    size = np.ptp(verts(o), 0)
    print("INFO", o.name, pk.tri_count(o), "trójkątów,", " × ".join(f"{s:.2f}" for s in size), "m")
path = os.path.join(os.path.dirname(MODEL), f"{args.plane}-debris-{pk.KIT_VERSION[args.plane]}.glb")
pk.select_only(*out)
bpy.ops.export_scene.gltf(
    filepath=path, use_selection=True, export_yup=True, export_animations=False, export_materials="NONE",
    export_vertex_color="ACTIVE", export_all_vertex_colors=True, export_active_vertex_color_when_no_material=True,
    export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
    export_draco_position_quantization=12, export_draco_normal_quantization=9, export_draco_texcoord_quantization=13,
)
print("INFO", os.path.basename(path), sum(pk.tri_count(o) for o in out), "trójkątów,", os.path.getsize(path) // 1024, "KB")

if args.preview:
    os.makedirs(args.preview, exist_ok=True)
    m = bpy.data.materials.new("podglad")
    m.use_nodes = True
    nt = m.node_tree
    N, L = nt.nodes.new, nt.links.new
    bsdf = nt.nodes["Principled BSDF"]
    tex, geo, col, sep, mix, mix2, dark = (N(f"ShaderNode{k}") for k in ("TexImage", "NewGeometry", "Attribute", "SeparateColor", "Mix", "Mix", "Mix"))
    tex.image = next(n for n in SKIN.node_tree.nodes if n.type == "TEX_IMAGE" and n.image.colorspace_settings.name == "sRGB").image
    col.attribute_name = "COLOR_0"
    for q in (mix, mix2, dark):
        q.data_type = "RGBA"
    L(col.outputs["Color"], sep.inputs[0])
    mix.inputs[6].default_value = mix2.inputs[7].default_value = (0.30, 0.31, 0.29, 1)
    L(sep.outputs[0], mix.inputs[0])
    L(tex.outputs[0], mix.inputs[7])
    L(geo.outputs["Backfacing"], mix2.inputs[0])
    L(mix.outputs[2], mix2.inputs[6])
    L(sep.outputs[1], dark.inputs[0])
    L(mix2.outputs[2], dark.inputs[6])
    dark.inputs[7].default_value = (0.015, 0.014, 0.013, 1)
    L(dark.outputs[2], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.6
    for o in bpy.data.objects:
        o.hide_render = True
    # rząd 1 i 3 od strony farby, 2 i 4 od wewnątrz
    face = {"wing_a": -Y, "wing_b": Y, "side": -X, "spine": -Y, "cowl": (-0.62, -0.78, 0), "tip": -Y, "tail": -Y, "fin": -X, "blade": -Z, "ribs": -X}
    for i, o in enumerate(out):
        o.data.materials.clear()
        o.data.materials.append(m)
        look = blend(-np.asarray(face[o.name], float)).to_track_quat("Z", "Y")  # farba do osi Z, a ta do kamery
        for back in (0, 1):
            q = o if not back else pk.duplicate(o, o.name + "_tyl")
            q.hide_render = False
            q.rotation_mode = "QUATERNION"
            tilt = Matrix.Rotation(np.radians(-90 + 22), 4, "X").inverted() @ Matrix.Rotation(np.radians(25 + 180 * back), 4, "Y")
            q.rotation_quaternion = (tilt @ look.inverted().to_matrix().to_4x4()).to_quaternion()
            q.location = blend(((i % 5) * 2.1, -(i // 5) * 3.3 - back * 1.6, 0))
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x, sc.render.resolution_y = 1500, 960
    sc.view_settings.view_transform = "Standard"
    sc.world = bpy.data.worlds.new("w")
    sc.world.use_nodes = True
    sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.6, 0.65, 1)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.rotation_euler = 3, (0.7, 0.3, 0)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type, cam.data.ortho_scale = "ORTHO", 10.6
    cam.location, cam.rotation_euler = blend((4.2, -2.4, 12)), (np.pi / 2, 0, 0)
    sc.collection.objects.link(sun)
    sc.collection.objects.link(cam)
    sc.camera = cam
    sc.render.filepath = os.path.join(args.preview, f"odlamki-{args.plane}.png")
    bpy.ops.render.render(write_still=True)
