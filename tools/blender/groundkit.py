"""Narzędzia obiektów naziemnych (docs/grafika-v2-blender.md, etap G6): bryły z materiałami proceduralnymi, wspólny
atlas (barwa z AO i normalne) oraz scalanie egzemplarzy w jedną siatkę na miejsce.

Bryły (`Shape`) buduje się w układzie Blendera: +Z góra, metry. „Przód” to −Y, czyli +Z gry.
"""

import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

from planekit import dilate, select_only, smooth, srgb, to_srgb

# --- materiały ---------------------------------------------------------------------------------------


def material(name, c1, c2, *, scale=3.0, bump=0.0, pattern=None, pitch=0.25, gap=0.06, dirt=0.35, streaks=0.0):
    """Barwa z szumu między `c1` a `c2` (sRGB 0–255) i wzór: deski, blacha falista, kamień, dachówka, płótno.

    `pattern` = (rodzaj, oś zmian); oś „h” to poziom wzdłuż ściany (x + y), dobry dla ścian równoległych do osi.
    """
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    N, L = nt.nodes.new, nt.links.new
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = 1
    local = N("ShaderNodeAttribute")  # współrzędne własne bryły; `bake` scala bryły, więc „Object” by nie wystarczyło
    local.attribute_name = "local"
    pos = local.outputs["Vector"]

    def math_node(op, a, b=0.0, c=0.0):
        n = N("ShaderNodeMath")
        n.operation = op
        for i, v in enumerate((a, b, c)):
            if hasattr(v, "links"):
                L(v, n.inputs[i])
            else:
                n.inputs[i].default_value = v
        return n.outputs[0]

    def noise(freq, detail=4, vector=pos):
        n = N("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = freq
        n.inputs["Detail"].default_value = detail
        L(vector, n.inputs["Vector"])
        return n.outputs[0]

    def spread(v, lo, hi):
        n = N("ShaderNodeMapRange")
        n.inputs["From Min"].default_value, n.inputs["From Max"].default_value = lo, hi
        L(v, n.inputs["Value"])
        return n.outputs[0]

    def stretched(sx, sy, sz):
        n = N("ShaderNodeMapping")
        n.inputs["Scale"].default_value = (sx, sy, sz)
        L(pos, n.inputs["Vector"])
        return n.outputs[0]

    sep = N("ShaderNodeSeparateXYZ")
    L(pos, sep.inputs[0])
    axes = {"x": sep.outputs[0], "y": sep.outputs[1], "z": sep.outputs[2]}
    axes["h"] = math_node("ADD", axes["x"], axes["y"])

    blend = spread(noise(scale), 0.3, 0.7)
    height = noise(scale * 4)
    shade = math_node("SUBTRACT", 1.0, math_node("MULTIPLY", spread(noise(scale * 0.35, 3), 0.45, 0.75), dirt))
    kind, axis = pattern or (None, None)
    if kind == "planks":
        t = math_node("DIVIDE", axes[axis], pitch)
        cell = N("ShaderNodeTexWhiteNoise")
        cell.noise_dimensions = "1D"
        L(math_node("FLOOR", t), cell.inputs["W"])
        blend = math_node("ADD", math_node("MULTIPLY", blend, 0.45), math_node("MULTIPLY", cell.outputs[0], 0.55))
        edge = math_node("PINGPONG", t, 0.5)  # 0 na styku desek, 0,5 w środku
        groove = spread(edge, 0.0, gap)
        height = math_node("ADD", math_node("MULTIPLY", height, 0.25), groove)
        shade = math_node("MULTIPLY", shade, math_node("ADD", math_node("MULTIPLY", groove, 0.6), 0.4))
    elif kind == "corrugated":
        wave = math_node("SINE", math_node("MULTIPLY", axes[axis], 2 * math.pi / pitch))
        height = math_node("MULTIPLY", wave, 0.5)
        shade = math_node("MULTIPLY", shade, math_node("ADD", math_node("MULTIPLY", wave, 0.16), 0.84))
    elif kind == "stone":
        v = N("ShaderNodeTexVoronoi")
        v.feature = "DISTANCE_TO_EDGE"
        v.inputs["Scale"].default_value = 1 / pitch
        L(stretched(1, 1, 1.7), v.inputs["Vector"])
        c = N("ShaderNodeTexVoronoi")
        c.inputs["Scale"].default_value = 1 / pitch
        L(stretched(1, 1, 1.7), c.inputs["Vector"])
        tone = N("ShaderNodeSeparateColor")
        L(c.outputs["Color"], tone.inputs[0])
        blend = math_node("ADD", math_node("MULTIPLY", blend, 0.4), math_node("MULTIPLY", tone.outputs[0], 0.6))
        joint = spread(v.outputs[0], 0.0, gap)
        height = math_node("ADD", math_node("MULTIPLY", height, 0.3), joint)
        shade = math_node("MULTIPLY", shade, math_node("ADD", math_node("MULTIPLY", joint, 0.55), 0.45))
    elif kind == "tiles":
        row = math_node("DIVIDE", axes["z"], pitch * 0.62)
        shift = math_node("MULTIPLY", math_node("FLOOR", row), 0.5)
        col = math_node("ADD", math_node("DIVIDE", axes["h"], pitch * 0.8), shift)
        cell = N("ShaderNodeTexWhiteNoise")
        cell.noise_dimensions = "2D"
        both = N("ShaderNodeCombineXYZ")
        L(math_node("FLOOR", col), both.inputs[0])
        L(math_node("FLOOR", row), both.inputs[1])
        L(both.outputs[0], cell.inputs["Vector"])
        blend = math_node("ADD", math_node("MULTIPLY", blend, 0.35), math_node("MULTIPLY", cell.outputs[0], 0.65))
        lip = spread(math_node("FRACT", row), 0.0, 0.25)
        height = math_node("ADD", lip, math_node("PINGPONG", col, 0.5))
        shade = math_node("MULTIPLY", shade, math_node("ADD", math_node("MULTIPLY", lip, 0.45), 0.55))
    if streaks:  # zacieki spływające po ścianach
        run = spread(noise(2.2, 3, stretched(1, 1, 0.08)), 0.5, 0.75)
        shade = math_node("MULTIPLY", shade, math_node("SUBTRACT", 1.0, math_node("MULTIPLY", run, streaks)))

    mix = N("ShaderNodeMix")
    mix.data_type = "RGBA"
    colors = [s for s in mix.inputs if s.type == "RGBA"]
    colors[0].default_value = (*srgb(*c1), 1)
    colors[1].default_value = (*srgb(*c2), 1)
    L(blend, mix.inputs[0])
    dark = N("ShaderNodeVectorMath")
    dark.operation = "SCALE"
    L(next(s for s in mix.outputs if s.type == "RGBA"), dark.inputs[0])
    L(shade, dark.inputs["Scale"])
    L(dark.outputs[0], bsdf.inputs["Base Color"])
    if bump:
        b = N("ShaderNodeBump")
        b.inputs["Distance"].default_value = bump
        L(height, b.inputs["Height"])
        L(b.outputs[0], bsdf.inputs["Normal"])
    target = N("ShaderNodeTexImage")  # tu trafia wypiek
    target.name = "bake"
    nt.nodes.active = target
    return m


# --- bryły -------------------------------------------------------------------------------------------


class Shape:
    """Siatka jednego rodzaju obiektu. `part` numeruje dodane kawałki, żeby wrak mógł je porozrzucać."""

    def __init__(self, name, grounded=True, density=1.0, angle=35):
        self.name, self.grounded, self.density, self.angle = name, grounded, density, angle
        self.verts, self.faces, self.slots, self.parts, self.materials = [], [], [], [], []
        self.part = -1
        self.frame = Matrix()

    def add(self, verts, faces, mat):
        self.part += 1
        base = len(self.verts)
        self.verts += [self.frame @ Vector(v) for v in verts]
        if mat not in self.materials:
            self.materials.append(mat)
        for f in faces:
            self.faces.append([base + i for i in f])
            self.slots.append(self.materials.index(mat))
            self.parts.append(self.part)

    def box(self, c, s, mat, rot=(0, 0, 0), top=(1, 1), bottom=True):
        """`c` = środek, `s` = wymiary, `top` = zwężenie górnej ściany, `bottom=False` pomija niewidoczny spód."""
        turn = Matrix.Translation(c) @ (
            Matrix.Rotation(math.radians(rot[2]), 4, "Z")
            @ Matrix.Rotation(math.radians(rot[1]), 4, "Y")
            @ Matrix.Rotation(math.radians(rot[0]), 4, "X")
        )
        v = []
        for z in (-0.5, 0.5):
            k = top if z > 0 else (1, 1)
            v += [turn @ Vector((x * s[0] * k[0], y * s[1] * k[1], z * s[2])) for x, y in ((-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5))]
        f = [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        self.add(v, f + [(3, 2, 1, 0)] if bottom else f, mat)

    def loft(self, rings, mat, closed=True, caps=(True, True)):
        n = len(rings[0])
        f = []
        for i in range(len(rings) - 1):
            for j in range(n if closed else n - 1):
                k = (j + 1) % n
                f.append((i * n + j, i * n + k, (i + 1) * n + k, (i + 1) * n + j))
        if caps[0]:
            f.append(tuple(reversed(range(n))))
        if caps[1]:
            f.append(tuple((len(rings) - 1) * n + j for j in range(n)))
        self.add([p for r in rings for p in r], f, mat)

    def tube(self, a, b, ra, rb, mat, n=8, caps=(True, True)):
        a, b = Vector(a), Vector(b)
        d = (b - a).normalized()
        u = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((0, 1, 0))
        u = (u - d * u.dot(d)).normalized()
        v = d.cross(u)
        ring = lambda c, r: [c + u * (r * math.cos(2 * math.pi * i / n)) + v * (r * math.sin(2 * math.pi * i / n)) for i in range(n)]
        self.loft([ring(a, ra), ring(b, rb)], mat, caps=caps)

    def lathe(self, profile, mat, n=16, center=(0, 0), caps=(False, False), arc=(0, 360)):
        """Bryła obrotowa z profilu [(promień, z)] od dołu do góry."""
        full = arc[1] - arc[0] >= 360
        steps = n if full else n + 1
        t = [math.radians(arc[0] + (arc[1] - arc[0]) * i / n) for i in range(steps)]
        rings = [[(center[0] + r * math.cos(a), center[1] + r * math.sin(a), z) for a in t] for r, z in profile]
        self.loft(rings, mat, closed=full, caps=caps)

    def ball(self, c, r, mat, nu=8, nv=5, half=False):
        """Elipsoida; `half` = sama górna połowa (hełm, plecak)."""
        lift = [math.pi / 2 * 0.85 * i / (nv - 2) for i in range(nv - 1)] if half else [math.pi * (i / nv - 0.5) for i in range(1, nv)]
        turn = [2 * math.pi * j / nu for j in range(nu)]
        self.loft([[(c[0] + r[0] * math.cos(e) * math.cos(q), c[1] + r[1] * math.cos(e) * math.sin(q), c[2] + r[2] * math.sin(e)) for q in turn] for e in lift], mat)

    def gable(self, c, size, rise, wall, roof, eave=0.3, thick=0.12, foot=0.0):
        """Budynek z dachem dwuspadowym, kalenica wzdłuż Y; `foot` = o ile ściany schodzą poniżej z = c.z."""
        (cx, cy, cz), (w, d, h) = c, size
        x, y = w / 2, d / 2
        v = []
        for yy in (-y, y):
            v += [(cx - x, cy + yy, cz - foot), (cx + x, cy + yy, cz - foot), (cx + x, cy + yy, cz + h), (cx, cy + yy, cz + h + rise), (cx - x, cy + yy, cz + h)]
        self.add(v, [(0, 1, 2, 3, 4), (9, 8, 7, 6, 5), (1, 6, 7, 2), (5, 0, 4, 9)], wall)
        k = rise / x
        for s in (1, -1):
            lo, hi = (cx + s * (x + eave), cz + h - eave * k), (cx, cz + h + rise)
            q = [(p[0], cy + yy, p[1] + dz) for dz in (0.02, thick) for yy in (-y - eave, y + eave) for p in (lo, hi)]
            f = [(4, 5, 7, 6), (0, 1, 5, 4), (2, 3, 7, 6), (0, 2, 6, 4), (0, 2, 3, 1)]
            self.add(q, f, roof)

    @staticmethod
    def openness(tree, faces):
        """Ile swobodnych promieni wychodzi z przodu ścian ponad to, ile z tyłu (bez patrzenia spod ziemi)."""
        rays = [Vector(d).normalized() for d in ((x, y, z) for x in (-1, 0, 1) for y in (-1, 0, 1) for z in (0, 0.6, 1.6)) if any(d)]
        total = 0.0
        for f in faces:
            c, area = f.calc_center_median(), f.calc_area()
            for d in rays:
                side = f.normal.dot(d)
                if abs(side) > 0.05 and tree.ray_cast(c + d * 0.004, d)[0] is None:
                    total += area * side
        return total

    def build(self):
        me = bpy.data.meshes.new(self.name)
        me.from_pydata(self.verts, [], self.faces)
        for m in self.materials:
            me.materials.append(m)
        me.polygons.foreach_set("material_index", self.slots)
        a = me.attributes.new("part", "INT", "FACE")
        a.data.foreach_set("value", self.parts)
        o = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(o)
        bm = bmesh.new()
        bm.from_mesh(me)
        layer = bm.faces.layers.int["part"]
        groups = {}
        for f in bm.faces:
            groups.setdefault(f[layer], []).append(f)
        for faces in groups.values():  # każdy kawałek osobno: normalne na zewnątrz
            closed = all(len(e.link_faces) == 2 for f in faces for e in f.edges)
            if closed:
                bmesh.ops.recalc_face_normals(bm, faces=faces)
        tree = BVHTree.FromBMesh(bm)
        for faces in groups.values():  # otwarte: przodem w tę stronę, z której więcej widać (karta nie rysuje tyłów)
            if any(len(e.link_faces) != 2 for f in faces for e in f.edges) and self.openness(tree, faces) < 0:
                bmesh.ops.reverse_faces(bm, faces=faces)
        bm.to_mesh(me)
        bm.free()
        smooth(o, self.angle)
        return o


def tri_count(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


# --- atlas -------------------------------------------------------------------------------------------


def pack(objs, densities, margin_px, px):
    """Wspólne UV: gęstość tekseli równa na wszystkich obiektach razy mnożnik obiektu."""
    for o in objs:
        for uv in list(o.data.uv_layers):
            o.data.uv_layers.remove(uv)
        o.data.uv_layers.new(name="atlas")
    select_only(*objs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(50), island_margin=0.0, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    for o, k in zip(objs, densities):
        d = o.data.uv_layers["atlas"].data
        uv = np.empty(len(d) * 2, np.float32)
        d.foreach_get("uv", uv)
        d.foreach_set("uv", uv * k)
    select_only(*objs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, margin_method="FRACTION", margin=margin_px / px, shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")
    area = 0.0
    for o in objs:
        uv = o.data.uv_layers["atlas"].data
        for p in o.data.polygons:
            q = np.array([uv[i].uv[:] for i in p.loop_indices])
            area += abs(np.sum(q[:, 0] * np.roll(q[:, 1], -1) - q[:, 1] * np.roll(q[:, 0], -1))) / 2
    print(f"INFO atlas wypełniony w {area:.0%}")


def bake(objs, px, ao_distance):
    """Wypiek do wspólnych obrazów: barwa, AO, normalne (styczne, z wypukłościami).

    Obiekty są na ten czas scalone w jeden: Blender wypieka po jednym obiekcie i 30 z nich trwało prawie minutę.
    """
    copies = []
    for o in objs:
        c = o.copy()
        c.data = o.data.copy()
        bpy.context.scene.collection.objects.link(c)
        c.data.attributes.new("local", "FLOAT_VECTOR", "POINT").data.foreach_set("vector", coords(o).ravel())
        o.hide_render = True
        copies.append(c)
    select_only(*copies)
    bpy.ops.object.join()
    whole = bpy.context.view_layer.objects.active
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "GPU"
    sc.render.bake.margin = 0
    world = bpy.data.worlds.new("bake")
    world.light_settings.distance = ao_distance
    sc.world = world
    mats = set(whole.data.materials)
    out = {}
    for kind, samples in (("color", 16), ("ao", 96), ("normal", 16)):
        img = bpy.data.images.new("bake_" + kind, px, px, alpha=True, float_buffer=True)
        img.colorspace_settings.name = "Non-Color"
        img.generated_color = (0, 0, 0, 0)
        for m in mats:
            m.node_tree.nodes["bake"].image = img
            m.node_tree.nodes.active = m.node_tree.nodes["bake"]
        sc.cycles.samples = samples
        select_only(whole)
        if kind == "color":
            bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"})
        else:
            bpy.ops.object.bake(type=kind.upper())
        a = np.empty(px * px * 4, np.float32)
        img.pixels.foreach_get(a)
        out[kind] = a.reshape(px, px, 4)
    bpy.data.objects.remove(whole)
    for o in objs:
        o.hide_render = False
    valid = out["color"][..., 3] > 0.5
    ao = np.where(valid, out["ao"][..., 0], 1)
    color = dilate(out["color"][..., :3] * (0.25 + 0.75 * ao[..., None]), valid, 10)
    normal = dilate(out["normal"][..., :3], valid, 10)
    normal[~(np.abs(normal).sum(-1) > 0)] = (0.5, 0.5, 1)
    return to_srgb(color), normal


def image(name, pixels, colorspace="sRGB"):
    h, w = pixels.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=pixels.shape[2] == 4)
    img.colorspace_settings.name = colorspace
    a = np.ones((h, w, 4), np.float32)
    a[..., : pixels.shape[2]] = pixels
    if pixels.shape[2] == 4:
        img.alpha_mode = "CHANNEL_PACKED"
    img.pixels.foreach_set(a.ravel())
    img.pack()
    return img


def final_material(name, color, normal=None, rough=0.9, alpha=False):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    N, L = nt.nodes.new, nt.links.new
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = 0
    t = N("ShaderNodeTexImage")
    t.image = color
    if alpha:
        L(t.outputs[0], bsdf.inputs["Base Color"])
        L(t.outputs[1], bsdf.inputs["Alpha"])
        m.surface_render_method = "BLENDED"
    else:  # tekstura razy barwa wierzchołka, jak robi to glTF
        tint, mix = N("ShaderNodeVertexColor"), N("ShaderNodeMix")
        tint.layer_name = "Color"
        mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
        mix.inputs[0].default_value = 1
        a, b = (i for i in mix.inputs if i.type == "RGBA")
        L(t.outputs[0], a)
        L(tint.outputs[0], b)
        L(next(o for o in mix.outputs if o.type == "RGBA"), bsdf.inputs["Base Color"])
    if normal:
        s = N("ShaderNodeTexImage")
        s.image = normal
        nm = N("ShaderNodeNormalMap")
        L(s.outputs[0], nm.inputs["Color"])
        L(nm.outputs[0], bsdf.inputs["Normal"])
    m.use_backface_culling = True
    return m


def paint_vertices(o, colors):
    """Mnożnik barwy w wierzchołkach (liniowy, 0–1)."""
    me = o.data
    a = me.color_attributes.get("Color") or me.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
    c = np.ones((len(me.vertices), 4), np.float32)
    c[:, :3] = np.clip(colors, 0, 1)
    a.data.foreach_set("color", c.ravel())
    me.color_attributes.active_color = a
    me.color_attributes.render_color_index = me.color_attributes.find("Color")


def coords(o):
    v = np.empty(len(o.data.vertices) * 3, np.float32)
    o.data.vertices.foreach_get("co", v)
    return v.reshape(-1, 3)


def clean(o, mat):
    me = o.data
    me.materials.clear()
    me.materials.append(mat)
    me.polygons.foreach_set("material_index", np.zeros(len(me.polygons), np.int32))
    a = me.attributes.get("part")
    if a:
        me.attributes.remove(a)


def export(objs, path, position_bits=16):
    select_only(*objs)
    bpy.ops.export_scene.gltf(
        filepath=path,
        use_selection=True,
        export_yup=True,
        export_animations=False,
        export_vertex_color="ACTIVE",
        export_image_format="WEBP",
        export_image_quality=86,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=position_bits,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=13,
        export_draco_color_quantization=8,
    )
    print(f"INFO {path}: {os.path.getsize(path) / 1e6:.2f} MB")


def value_noise(shape, cell, rng, octaves=4):
    """Szum 0–1 na siatce `shape`, `cell` = rozmiar plam w pikselach."""
    total, weight = np.zeros(shape, np.float32), 0.0
    for k in range(octaves):
        c = max(cell / 2**k, 1.0)
        g = rng.random((int(shape[0] / c) + 3, int(shape[1] / c) + 3)).astype(np.float32)
        y, x = np.arange(shape[0]) / c, np.arange(shape[1]) / c
        iy, ix = y.astype(int), x.astype(int)
        fy, fx = (y - iy)[:, None], (x - ix)[None, :]
        fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
        a = g[iy][:, ix] * (1 - fx) + g[iy][:, ix + 1] * fx
        b = g[iy + 1][:, ix] * (1 - fx) + g[iy + 1][:, ix + 1] * fx
        total += (a * (1 - fy) + b * fy) * 0.5**k
        weight += 0.5**k
    return total / weight




def preview(path, eye, target, fov_deg, size=(1280, 720)):
    """Podgląd w świetle zbliżonym do gry: niskie słońce i niebo."""
    sc = bpy.context.scene
    if "podglad" not in bpy.data.objects:
        cam = bpy.data.objects.new("podglad", bpy.data.cameras.new("podglad"))
        sun = bpy.data.objects.new("slonce", bpy.data.lights.new("slonce", "SUN"))
        sun.data.energy, sun.data.angle, sun.data.color = 5.5, 0.02, (1, 0.8, 0.58)
        sun.rotation_euler = Vector((0.45, -0.79, 0.42)).to_track_quat("Z", "Y").to_euler()
        for o in (cam, sun):
            sc.collection.objects.link(o)
        world = bpy.data.worlds.new("niebo")
        world.use_nodes = True
        world.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.65, 0.8, 1)
        sc.world, sc.camera = world, cam
    cam = bpy.data.objects["podglad"]
    cam.data.angle = math.radians(fov_deg)
    cam.data.clip_end = 5000
    cam.location = eye
    cam.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
    sc.render.engine = "CYCLES"
    sc.cycles.device = "GPU"
    sc.cycles.samples = 24
    sc.cycles.use_denoising = True
    sc.view_settings.view_transform = "Standard"
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.render.image_settings.file_format = "PNG"
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
