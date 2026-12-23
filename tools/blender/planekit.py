"""Wspólne narzędzia samolotów (docs/grafika-v2-blender.md, etapy G2a-c): wypiek map pomocniczych do
atlasu, linie blach i nity liczone we współrzędnych modelu, mapa normalnych z wysokości, LOD-y i eksport.

Układ gry: +X lewe skrzydło, +Y góra, +Z nos. W Blenderze to (x, -z, y); `game()` i `blend()` przeliczają.
"""

import os

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

# układ gry → układ Blendera
AXES = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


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


# --- atlas UV i wypiek map pomocniczych -------------------------------------------------------------


def pack_atlas(o, no_source_parts, weights, margin=0.002):
    """Druga warstwa UV `atlas`: wyspy źródłowe w jednej gęstości, części bez źródła rozwinięte od nowa."""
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
        shape_method="CONCAVE",
    )
    bpy.ops.object.mode_set(mode="OBJECT")


def source_material(name, color_img=None, spec_img=None):
    """Materiał roboczy: wypiek wybiera, który sygnał trafia do emisji."""
    m = bpy.data.materials.new(name)
    m["color"] = color_img or ""
    m["spec"] = spec_img or ""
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


def bake_maps(o, res, ao_distance=0.3, margin_px=12):
    """Zwraca słownik tablic (res, res, 3) float32; `mask` = teksele pokryte siatką."""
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
            nt = _signal_nodes(m, name if kind == "EMIT" else "pos")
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
    bpy.data.images.remove(img)
    p = (maps["pos"] - 0.5) * 20
    n = maps["nrm"] * 2 - 1
    maps["pos"] = np.stack([p[..., 0], p[..., 2], -p[..., 1]], -1)
    maps["nrm"] = np.stack([n[..., 0], n[..., 2], -n[..., 1]], -1)
    maps["part"] = np.rint(maps["props"][..., 0] * 100).astype(np.int32)
    return maps


# --- malowanie blach i nitów ------------------------------------------------------------------------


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
    """Dzieli mesh na obiekty wg funkcji `groups: {nazwa: f(part, centroid_gry) -> bool}` (pierwsza trafiona)."""
    out = {}
    me = o.data
    n = len(me.polygons)
    part = np.empty(n, np.float32)
    me.attributes["part"].data.foreach_get("value", part)
    part = np.rint(part).astype(int)
    c = np.empty(n * 3, np.float32)
    me.polygons.foreach_get("center", c)
    c = c.reshape(-1, 3)
    c = np.stack([c[:, 0], c[:, 2], -c[:, 1]], -1)
    owner = np.full(n, -1)
    for gi, f in enumerate(groups.values()):
        owner[(owner < 0) & f(part, c)] = gi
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
    for name in ("part", "rough0", "metal0", "tint", "keep_n"):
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
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=13,
    )
    return os.path.getsize(path)
