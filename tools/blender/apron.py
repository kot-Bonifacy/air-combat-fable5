"""Stanowisko postojowe z menu (docs/menu-v2.md, etap M4) → assets/models/ground/apron-v1.glb i apron.json.

    blender --background --python-exit-code 1 --python tools/blender/apron.py [-- --out katalog]

Grunt leży na RYSOWANYCH trójkątach terenu, a nad nim jest wszystko, co widać z bliska. Węzły:
  apron             ubity piasek: drobna, powtarzalna tekstura, w wierzchołkach odcień i zanikający brzeg
  apron_marks       nakładka: cienie rekwizytów i hangarów, ślady opon i butów, plamy oleju
  props             rekwizyty; słońce i cień wypieczone w teksturze, więc nie potrzebują mapy cienia
  <samolot>_shadow  cień i zacienienie pod samolotem oraz ślady jego kół
  <samolot>_chocks  podstawki pod jego koła
  <samolot>_stand   pusty: miejsce na gruncie, do którego przykłada się `stance` z pliku podwozia i cały samolot
Naraz widać jeden samolot, czyli 5 draw calli. Po zmianie terenu, `ground.py`, modelu albo podwozia puścić skrypt od nowa.

Układ miejsca: początek pod samolotem, +X jak w grze, +Y ku morzu (−Z gry), +Z góra.
"""

import argparse
import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import groundkit as gk  # noqa: E402
import planekit as pk  # noqa: E402
from groundkit import Shape, material  # noqa: E402
from planekit import smoothstep, srgb  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
MODELS = os.path.join(ROOT, "assets", "models")
ap = argparse.ArgumentParser()
ap.add_argument("--out", default=os.path.join(MODELS, "ground"))
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
os.makedirs(args.out, exist_ok=True)

bpy.ops.wm.read_homefile(use_empty=True)
sc = bpy.context.scene
rng = np.random.default_rng(4)
terrain = gk.Terrain(ROOT)

PLANES = ("spitfire", "bf109", "zero")
SPOT = (25.0, -3412.0)  # x, z samolotu w grze (docs/menu-v2.md §3.2)
NOSE_DEG = 110  # od +Z gry w stronę +X
FRAME = Matrix.Translation((SPOT[0], -SPOT[1], 0))
RECT = (-22.0, -15.0, 21.0, 19.0)  # x0, y0, x1, y1
TILE_M, TILE_PX = 3.2, 1024
PROPS_PX = 1024
# światło gry (world.ts): barwa i jasność słońca oraz nieba na matowej powierzchni
SUN_LIGHT = np.array(srgb(255, 230, 196)) * 1.8
SKY_LIGHT = np.array(srgb(196, 210, 228)) * 0.7
SOIL, SOIL_DARK = np.array(srgb(178, 156, 118)), np.array(srgb(128, 108, 78))

nose = math.radians(NOSE_DEG)
AHEAD, RIGHT = Vector((math.sin(nose), -math.cos(nose))), Vector((-math.cos(nose), -math.sin(nose)))


def around(ahead, right):
    """Punkt względem samolotu: metry w przód i w stronę prawego skrzydła."""
    return tuple(AHEAD * ahead + RIGHT * right)


def height(x, y):
    return terrain.drawn(SPOT[0] + x, SPOT[1] - y)


# --- samoloty na swoich miejscach ----------------------------------------------------------------------


def stand_on(contacts):
    """Położenie samolotu na gruncie: trzy punkty styku (układ samolotu, z = 0) leżą na rysowanym terenie."""
    m = Matrix.Translation((0, 0, height(0, 0))) @ Matrix.Rotation(nose, 4, "Z")
    for _ in range(4):
        a, b, c = (Vector((q.x, q.y, height(q.x, q.y))) for q in (m @ p for p in contacts))
        up = (b - a).cross(c - a).normalized()
        up = up if up.z > 0 else -up
        ahead = Vector((AHEAD.x, AHEAD.y, 0))
        ahead = (ahead - up * ahead.dot(up)).normalized()
        turn = Matrix((up.cross(-ahead) * -1, -ahead, up)).transposed()
        turn.col[0] = turn.col[1].cross(turn.col[2])
        m = Matrix.Translation((0, 0, (a.dot(up)) / up.z)) @ turn.to_4x4()
    return m


def load_plane(name):
    known = set(bpy.data.objects)
    for file in (pk.MODEL_FILE[name], f"{name}-gear-v1"):
        bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS, name, f"{file}.glb"))
    new = [o for o in bpy.data.objects if o not in known]
    stance = next(o for o in new if o.name.startswith("stance")).matrix_world.copy()
    parts = {}
    for o in new:
        base = o.name.split(".")[0]
        if o.type == "MESH" and (base.endswith("_lod0") or base in ("gear", "wells")) and not base.startswith("prop_disc"):
            o.data.transform(stance @ o.matrix_world)
            parts[base] = o
    for o in parts.values():
        o.parent, o.matrix_world = None, Matrix()
    for o in new:
        if o not in parts.values():
            bpy.data.objects.remove(o)
    v = np.concatenate([gk.coords(parts[k]) for k in ("gear", "airframe_lod0")])
    wheels = [v[(v[:, 1] < 0) & (v[:, 0] * s > 0)] for s in (1, -1)]
    tail = v[v[:, 1] > 2.9]
    contacts = [Vector((*w[w[:, 2] < w[:, 2].min() + 0.004].mean(0)[:2], 0)) for w in (*wheels, tail)]
    stand = stand_on(contacts)
    for o in parts.values():
        o.data.transform(stand)
        o.name = f"{name}_{o.name}"
    print("INFO", name, "styk", [tuple(round(k, 3) for k in c[:2]) for c in contacts], "pochylenie gruntu %.2f°" % math.degrees(stand.col[2].to_3d().angle((0, 0, 1))))
    return dict(parts=list(parts.values()), stand=stand, contacts=contacts)


planes = {name: load_plane(name) for name in PLANES}
known = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS, "ground", "ground-v3.glb"))
field = bpy.data.objects["airfield"]  # hangary i ciężarówka rzucają cień na stanowisko
field.data.transform(FRAME.inverted() @ field.matrix_world)
field.parent, field.matrix_world = None, Matrix()
for o in [o for o in bpy.data.objects if o not in known and o is not field]:
    bpy.data.objects.remove(o)

# --- rekwizyty -------------------------------------------------------------------------------------------

WOOD = material("wood", (164, 134, 92), (124, 96, 62), scale=9, bump=0.004, pattern=("planks", "z"), pitch=0.13, gap=0.05, dirt=0.4)
BATTEN = material("batten", (152, 130, 98), (116, 96, 70), scale=14, bump=0.003, dirt=0.35)
OLIVE = material("olive", (108, 106, 86), (88, 86, 70), scale=5, bump=0.002, dirt=0.45, streaks=0.2)
CRATE = material("crate", (118, 113, 90), (94, 90, 72), scale=8, bump=0.004, pattern=("planks", "z"), pitch=0.12, gap=0.05, dirt=0.4)
RED = material("red", (142, 66, 54), (110, 50, 42), scale=6, dirt=0.5, streaks=0.25)
YELLOW = material("yellow", (190, 158, 86), (158, 128, 68), scale=9, dirt=0.45)
STEEL = material("steel", (138, 136, 128), (104, 102, 96), scale=8, dirt=0.4)
BLACK = material("black", (54, 50, 45), (42, 39, 35), scale=8, dirt=0.3)
RUBBER = material("rubber", (62, 58, 52), (48, 45, 40), scale=12, dirt=0.4)
ROPE = material("rope", (176, 152, 108), (140, 116, 78), scale=40, dirt=0.3)
BRASS = material("brass", (196, 156, 78), (164, 124, 58), scale=20, dirt=0.25)
DARK = material("dark", (40, 36, 31), (30, 27, 24), scale=8)
DIAL = material("dial", (222, 218, 204), (206, 202, 188), scale=10, dirt=0.15)

shapes = {}


def shape(name, footprint, **kw):
    """`footprint` = połowy boków prostokąta styku z gruntem [m]."""

    def wrap(build):
        s = Shape(name, **kw)
        build(s)
        s.footprint = footprint
        shapes[name] = s.build()
        shapes[name].hide_render = True
        shapes[name]["footprint"] = footprint
        return build

    return wrap


def pipe(s, points, r, mat, n=5, closed=False):
    """Rura po łamanej: lina, kabel, gięty pręt."""
    p = [Vector(q) for q in points]
    rings = []
    for i, q in enumerate(p):
        before = p[i - 1] if i or closed else q
        after = p[(i + 1) % len(p)] if i + 1 < len(p) or closed else q
        d = (after - before).normalized()
        u = d.cross(Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))).normalized()
        w = d.cross(u)
        rings.append([q + u * (r * math.cos(2 * math.pi * k / n)) + w * (r * math.sin(2 * math.pi * k / n)) for k in range(n)])
    if closed:
        rings.append(rings[0])
    s.loft(rings, mat, caps=(not closed, not closed))


def wheel(s, c, r, width, n=20):
    """Koło na osi X: ogumienie o zaokrąglonym przekroju i tarcza."""
    ring = lambda x, q: [(c[0] + x, c[1] + q * math.cos(2 * math.pi * k / n), c[2] + q * math.sin(2 * math.pi * k / n)) for k in range(n)]
    h = width / 2
    s.loft([ring(x * h, q * r) for x, q in ((-0.7, 0.62), (-1, 0.74), (-0.9, 0.92), (-0.45, 1), (0.45, 1), (0.9, 0.92), (1, 0.74), (0.7, 0.62))], RUBBER, caps=(False, False))
    s.loft([ring(x * h, q * r) for x, q in ((-0.7, 0.63), (-0.35, 0.5), (-0.6, 0.18), (0.6, 0.18), (0.35, 0.5), (0.7, 0.63))], OLIVE)


@shape("chock", (0.2, 0.15))
def _(s):
    """Klin; pochyłość od strony koła (−Y), uchwyt z liny z tyłu."""
    w = 0.19
    side = [(-0.13, 0), (0.15, 0), (0.15, 0.13), (0.09, 0.165), (0.04, 0.15)]
    s.loft([[(x, y, z) for y, z in side] for x in (-w, w)], BATTEN)
    for x in (-w - 0.012, w + 0.012):
        s.box((x, 0.115, 0.075), (0.026, 0.07, 0.15), YELLOW)
    pipe(s, [(-0.1, 0.15, 0.1), (-0.07, 0.2, 0.05), (0, 0.23, 0.015), (0.07, 0.2, 0.05), (0.1, 0.15, 0.1)], 0.011, ROPE, 4)


@shape("ladder", (0.36, 0.75))
def _(s):
    """Drabinka obsługowa z podestem i stopniami od strony +Y."""
    top, w = 1.55, 0.28
    for x in (-1, 1):
        a, b = Vector((x * (w + 0.07), 0.72, 0.0)), Vector((x * w, 0.18, top))
        s.tube(a, b, 0.033, 0.033, YELLOW, 6)
        c = Vector((x * (w + 0.07), -0.62, 0.0))
        s.tube(c, (x * w, -0.2, top), 0.028, 0.028, YELLOW, 6)
        s.tube(a.lerp(b, 0.28), c.lerp(Vector((x * w, -0.2, top)), 0.28), 0.018, 0.018, STEEL, 5)
        s.tube(b, (x * w, 0.12, top + 0.75), 0.02, 0.02, STEEL, 6)
        s.tube((x * w, -0.2, top), (x * w, -0.2, top + 0.75), 0.02, 0.02, STEEL, 6)
        s.tube((x * w, 0.12, top + 0.75), (x * w, -0.22, top + 0.75), 0.02, 0.02, STEEL, 6)
    for k in range(5):
        t = (k + 0.7) / 5.4
        s.box((0, 0.72 - 0.54 * t, top * t), (2 * w + 0.12 - 0.1 * t, 0.15, 0.03), BATTEN)
    s.box((0, 0, top), (2 * w + 0.08, 0.5, 0.04), BATTEN)
    s.tube((-w - 0.05, -0.5, 0.42), (w + 0.05, -0.5, 0.42), 0.018, 0.018, STEEL, 5)
    s.tube((-w, -0.2, top + 0.75), (w, -0.2, top + 0.75), 0.02, 0.02, STEEL, 6)


def drum_profile(r=0.29, h=0.88):
    return [(r - 0.02, 0), (r, 0.01), (r, 0.28 * h), (r + 0.02, 0.31 * h), (r, 0.34 * h), (r, 0.66 * h), (r + 0.02, 0.69 * h), (r, 0.72 * h), (r, h - 0.01), (r - 0.015, h), (r - 0.025, h - 0.025)]


def drum(s, mat, c=(0, 0)):
    s.lathe(drum_profile(), mat, 22, center=c, caps=(False, True))
    s.tube((c[0] + 0.17, c[1], 0.85), (c[0] + 0.17, c[1], 0.878), 0.032, 0.032, STEEL, 8)
    s.tube((c[0] - 0.19, c[1] + 0.03, 0.85), (c[0] - 0.19, c[1] + 0.03, 0.87), 0.018, 0.018, STEEL, 6)


@shape("drums", (0.62, 0.62))
def _(s):
    drum(s, OLIVE, (-0.33, 0.1))
    drum(s, RED, (0.31, 0.26))
    drum(s, OLIVE, (0.1, -0.36))


@shape("fuel", (0.5, 0.55))
def _(s):
    """Beczka na kozłach z kranem, pod nim kanka."""
    turn = Matrix.Translation((0, 0.47, 0.62)) @ Matrix.Rotation(math.radians(90), 4, "X")
    s.frame = turn
    drum(s, OLIVE)
    s.frame = Matrix()
    for y in (-0.25, 0.27):
        for x in (-1, 1):
            s.box((0.27 * x, y, 0.2), (0.09, 0.09, 0.44), BATTEN, (0, 18 * x, 0))
        s.box((0, y, 0.3), (0.74, 0.08, 0.09), BATTEN)
    s.tube((0, -0.41, 0.45), (0, -0.52, 0.45), 0.02, 0.02, BRASS, 6)
    s.tube((0, -0.51, 0.46), (0, -0.51, 0.38), 0.018, 0.018, BRASS, 6)
    s.box((0, -0.49, 0.49), (0.09, 0.016, 0.02), BRASS)
    s.lathe([(0.1, 0), (0.115, 0.02), (0.115, 0.17), (0.05, 0.23), (0.06, 0.27)], STEEL, 14, center=(0.0, -0.53))
    pipe(s, [(-0.1, -0.53, 0.18), (-0.13, -0.53, 0.3), (0, -0.53, 0.36), (0.13, -0.53, 0.3), (0.1, -0.53, 0.18)], 0.007, STEEL, 4)


def crate(s, size, lid=True):
    """Skrzynka amunicyjna: listwy na końcach, sznurowe uchwyty, okute narożniki."""
    w, d, h = size
    if lid:
        s.box((0, 0, h / 2), (w, d, h), CRATE)
        s.box((0, 0, h + 0.012), (w + 0.03, d + 0.03, 0.028), CRATE)
    else:
        t = 0.022
        for x in (-1, 1):
            s.box((x * (w - t) / 2, 0, h / 2), (t, d, h), CRATE)
            s.box((0, x * (d - t) / 2, h / 2), (w - 2 * t, t, h), CRATE)
        s.box((0, 0, h * 0.3), (w - 2 * t, d - 2 * t, 0.01), DARK)
    for x in (-1, 1):
        for z in (0.16, 0.8):
            s.box((x * (w / 2 + 0.011), 0, h * z), (0.022, d * 0.98, 0.05), BATTEN)
        pipe(s, [(x * (w / 2 + 0.02), -0.09, h * 0.66), (x * (w / 2 + 0.055), -0.05, h * 0.5), (x * (w / 2 + 0.055), 0.05, h * 0.5), (x * (w / 2 + 0.02), 0.09, h * 0.66)], 0.01, ROPE, 4)
        for y in (-1, 1):
            s.box((x * w * 0.3, y * (d / 2 + 0.006), h * 0.78), (0.05, 0.012, 0.07), STEEL)


@shape("ammo", (0.95, 0.5))
def _(s):
    """Dwie zamknięte skrzynki i otwarta z taśmą, której koniec wisi na zewnątrz."""
    at = lambda x, y, z, yaw: Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.radians(yaw), 4, "Z")
    s.frame = at(-0.45, 0.1, 0, 6)
    crate(s, (0.78, 0.4, 0.3))
    s.frame = at(-0.42, 0.08, 0.328, -9)
    crate(s, (0.78, 0.4, 0.3))
    s.frame = at(0.5, -0.02, 0, -16)
    crate(s, (0.78, 0.4, 0.3), lid=False)
    s.box((0.0, 0.31, 0.2), (0.8, 0.03, 0.43), CRATE, (-24, 0, 0))  # wieko oparte z tyłu
    for row in range(3):
        for k in range(17):  # naboje w taśmie: łuska i pocisk
            x, z = -0.33 + 0.041 * k, 0.17 + 0.024 * row + 0.006 * math.sin(k * 1.3 + row)
            if row == 2 or k in (0, 16):
                s.tube((x, 0.11, z), (x, -0.06, z), 0.014, 0.013, BRASS, 5)
                s.tube((x, -0.06, z), (x, -0.13, z), 0.011, 0.003, STEEL, 5)
    for k in range(13):  # koniec taśmy przewieszony przez brzeg na piasek
        t = k / 12
        y, z = (-0.17 - 0.5 * t * 0.32, 0.315 - 0.02 * t) if t < 0.25 else (-0.225 - 0.02 * math.sin(3 * t), 0.31 - 0.38 * (t - 0.25)) if t < 0.98 else (-0.25, 0.02)
        s.tube((0.12, y, z), (0.0, y, z), 0.014, 0.013, BRASS, 5)
        s.tube((0.0, y, z), (-0.06, y, z), 0.011, 0.003, STEEL, 5)
    s.frame = Matrix()


@shape("starter", (0.55, 0.8))
def _(s):
    """Wózek rozruchowy: skrzynia z akumulatorami na dwóch kołach, dyszel w stronę −Y, z tyłu zwinięty kabel."""
    for x in (-1, 1):
        wheel(s, (0.5 * x, 0.12, 0.3), 0.3, 0.13)
    s.tube((-0.5, 0.12, 0.3), (0.5, 0.12, 0.3), 0.028, 0.028, STEEL, 8)
    s.box((0, 0.05, 0.38), (0.74, 1.25, 0.07), OLIVE)
    s.box((0, 0.05, 0.62), (0.72, 1.15, 0.42), OLIVE)
    s.box((0, 0.05, 0.85), (0.8, 1.23, 0.06), OLIVE, top=(0.94, 0.96))
    s.box((0, 0.05, 0.9), (0.62, 1.0, 0.05), OLIVE, top=(0.8, 0.9))
    for x in (-0.24, 0.24):
        s.box((x, 0.05, 0.62), (0.05, 1.17, 0.43), STEEL)
        s.box((x, -0.545, 0.8), (0.045, 0.03, 0.1), STEEL)
    for z in (0.52, 0.7):  # listwy wentylacyjne
        s.box((0.365, 0.05, z), (0.016, 0.8, 0.05), DARK)
        s.box((-0.365, 0.05, z), (0.016, 0.8, 0.05), DARK)
    s.box((0, 0.65, 0.66), (0.42, 0.06, 0.26), BLACK)  # tablica z miernikami
    for x, z, r in ((-0.1, 0.68, 0.075), (0.05, 0.73, 0.042)):
        s.tube((x, 0.67, z), (x, 0.69, z), r, r, STEEL, 14)
        s.tube((x, 0.685, z), (x, 0.694, z), r * 0.84, r * 0.84, DIAL, 14)
        s.box((x + 0.01, 0.696, z + 0.01), (0.006, 0.004, r * 0.8), DARK, (0, 35, 0))
    for x in (0.03, 0.09, 0.15):  # gniazda i wyłącznik
        s.tube((x, 0.67, 0.6), (x, 0.7, 0.6), 0.022, 0.022, STEEL, 8)
    s.box((0.16, 0.69, 0.72), (0.03, 0.03, 0.07), RED)
    for x in (-1, 1):  # dyszel
        s.tube((0.27 * x, -0.5, 0.37), (0.04 * x, -1.2, 0.33), 0.022, 0.022, STEEL, 7)
    s.tube((0, -1.17, 0.33), (0, -1.5, 0.42), 0.024, 0.024, STEEL, 7)
    s.tube((-0.2, -1.5, 0.42), (0.2, -1.5, 0.42), 0.02, 0.02, BLACK, 7)
    s.tube((0, -0.85, 0.35), (0, -0.85, 0.0), 0.022, 0.022, STEEL, 7)
    s.tube((0, -0.85, 0.0), (0, -0.85, 0.02), 0.07, 0.06, STEEL, 9)
    coil = [((0.24 + 0.02 * math.sin(a * 2.7)) * math.cos(a), 0.05 + (0.24 + 0.02 * math.sin(a * 2.7)) * math.sin(a), 0.945 + 0.011 * a / 2) for a in np.linspace(0, 6 * math.pi, 43)]
    pipe(s, coil, 0.02, RUBBER, 5)
    x0, y0, z0 = coil[-1]
    pipe(s, [(x0, y0, z0), (0.36, 0.1, 0.98), (0.44, 0.0, 0.86), (0.45, -0.12, 0.4), (0.5, -0.3, 0.06), (0.62, -0.5, 0.022), (0.82, -0.6, 0.02)], 0.02, RUBBER, 5)
    s.tube((0.82, -0.6, 0.025), (1.0, -0.62, 0.03), 0.035, 0.03, BLACK, 8)


@shape("toolbox", (0.32, 0.2))
def _(s):
    s.box((0, 0, 0.11), (0.56, 0.26, 0.2), RED, bottom=False)
    s.box((0, 0, 0.225), (0.58, 0.28, 0.03), RED, top=(0.96, 0.9))
    pipe(s, [(-0.14, 0, 0.23), (-0.12, 0, 0.3), (0.12, 0, 0.3), (0.14, 0, 0.23)], 0.011, STEEL, 5)
    for x in (-0.17, 0.17):
        s.box((x, 0.135, 0.19), (0.05, 0.014, 0.07), STEEL)


placed = []  # do testu: rodzaj, środek w grze, wysokość podstawy


def put(name, x, y, yaw=0.0, tint=1.0):
    """Stawia kopię na gruncie, obróconą o `yaw` stopni (0 = +Y w stronę morza)."""
    src = shapes[name]
    o = src.copy()
    o.data = src.data.copy()
    sc.collection.objects.link(o)
    o.hide_render = False
    w, d = src["footprint"]
    c, s = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
    z = [height(x + i * w * c - j * d * s, y + i * w * s + j * d * c) for i in (-1, 1) for j in (-1, 1)]
    o.data.transform(Matrix.Translation((x, y, sum(z) / 4 - 0.004)) @ Matrix.Rotation(math.radians(yaw), 4, "Z"))
    gk.paint_vertices(o, np.full((len(o.data.vertices), 3), tint))
    placed.append({"kind": name, "x": round(SPOT[0] + x, 3), "z": round(SPOT[1] - y, 3), "y": round(sum(z) / 4 - 0.004, 3), "half": [w, d]})
    return o


# rozmieszczenie: nic nie stoi w cieniu samolotu ani na drodze śmigła
static = [
    put("starter", *around(5.3, 2.7), 150),
    put("ladder", *around(4.3, 5.0), 205),
    put("drums", *around(-1.2, 8.6), 15),
    put("fuel", *around(0.9, 9.3), 200),
    put("ammo", *around(4.9, -3.6), 128),
    put("toolbox", *around(4.6, 4.1), 70),
]
chocks = {}
for name, plane in planes.items():
    chocks[name] = []
    for c in plane["contacts"][:2]:
        for s in (1, -1):  # przed kołem i za nim, pochyłością do opony
            p = plane["stand"] @ (c + Vector((0, -s * 0.325, 0)))
            o = put("chock", p.x, p.y, NOSE_DEG + (180 if s > 0 else 0) + rng.uniform(-5, 5))
            placed.pop()
            chocks[name].append(o)

# --- atlas rekwizytów: farba, a na niej słońce i cienie na stałe ------------------------------------------

ground = gk.patch(terrain, FRAME, "apron_marks", RECT, ((0, 0), (1, 1)))
every_plane = [o for p in planes.values() for o in p["parts"]]
paintable = [*static, *(o for c in chocks.values() for o in c)]
gk.pack(paintable, [1.0] * len(static) + [0.55] * (len(paintable) - len(static)), 3, PROPS_PX)
layers, filled = {}, np.zeros((PROPS_PX, PROPS_PX), bool)
for objs, casters in ((static, []), *((chocks[n], planes[n]["parts"]) for n in PLANES)):
    for o in every_plane + paintable:
        o.hide_render = o not in objs and o not in casters and o not in static
    part, valid = gk.bake_layers(objs, PROPS_PX, 0.7, terrain.sun)
    for k, a in part.items():
        layers.setdefault(k, np.zeros_like(a))[valid] = a[valid]
    filled |= valid
sun_flat, sun_cast = layers["sun"][..., :1], layers["shaded"][..., :1]
light = (SKY_LIGHT + SUN_LIGHT * np.minimum(sun_cast, sun_flat)) / (SKY_LIGHT + SUN_LIGHT * sun_flat)
color = layers["color"][..., :3] * (0.3 + 0.7 * layers["ao"][..., :1]) * light
props_color = pk.to_srgb(pk.dilate(color.astype(np.float32), filled, 10))
props_normal = pk.dilate(layers["normal"][..., :3], filled, 10)
props_normal[~(np.abs(props_normal).sum(-1) > 0)] = (0.5, 0.5, 1)

# --- cienie na gruncie ------------------------------------------------------------------------------------

DW, DH = 4096, 2048
MARKS_PX = (2048, round(2048 * (RECT[3] - RECT[1]) / (RECT[2] - RECT[0])))
CELL = (1024, 832)
SHADOW_AT = {"spitfire": (2048, 0), "bf109": (3072, 0), "zero": (2048, 844)}
STRIP_M, STRIP_PX = 8.0, 72  # pasek bieżnika: długość i wysokość w atlasie
STRIPS = {"truck": 1706, "plane": 1796}
BOOT_AT, BOOT_PX = (3200, 900), (128, 256)

for o in every_plane + paintable:
    o.hide_render = True
still = gk.light_map(terrain, FRAME, [*static, field], ground, RECT, MARKS_PX)
BARE = dict(sun=terrain.sun.z, sky=1.0)  # pusty grunt: tu jest płaski z dokładnością do 0,3°, więc bez renderu
sun, sky = (np.clip(still[k] / BARE[k], 0, 1) for k in ("sun", "sky"))


def still_at(rect, px):
    """Wycinek `still` w innej siatce (dwuliniowo)."""
    x, y = gk.grid(rect, px)
    gx = np.clip((x - RECT[0]) / (RECT[2] - RECT[0]) * MARKS_PX[0] - 0.5, 0, MARKS_PX[0] - 1.001)
    gy = np.clip((y - RECT[1]) / (RECT[3] - RECT[1]) * MARKS_PX[1] - 0.5, 0, MARKS_PX[1] - 1.001)
    ix, iy = gx.astype(int), gy.astype(int)
    fx, fy = gx - ix, gy - iy
    return {k: (a[iy, ix] * (1 - fx) + a[iy, ix + 1] * fx) * (1 - fy) + (a[iy + 1, ix] * (1 - fx) + a[iy + 1, ix + 1] * fx) * fy for k, a in still.items()}


shadow = {}
for name, plane in planes.items():
    v = np.concatenate([gk.coords(o) for o in plane["parts"]])
    down = v[:, :2] - terrain.sun.to_2d()[:] / np.float32(terrain.sun.z) * (v[:, 2:3] - height(0, 0))
    lo, hi = np.minimum(v[:, :2].min(0), down.min(0)) - 0.5, np.maximum(v[:, :2].max(0), down.max(0)) + 0.5
    k = max((hi[0] - lo[0]) / CELL[0], (hi[1] - lo[1]) / CELL[1])  # [m/px]
    c = (lo + hi) / 2
    rect = tuple(float(q) for q in (c[0] - k * CELL[0] / 2, c[1] - k * CELL[1] / 2, c[0] + k * CELL[0] / 2, c[1] + k * CELL[1] / 2))
    x, y = SHADOW_AT[name]
    o = gk.patch(terrain, FRAME, f"{name}_shadow", rect, ((x / DW, y / DH), ((x + CELL[0]) / DW, (y + CELL[1]) / DH)))
    for q in every_plane + paintable:
        q.hide_render = True
    # względem gruntu, na którym rekwizyty już stoją: cienie się nie zsumują
    after = gk.light_map(terrain, FRAME, [*static, field, *plane["parts"], *chocks[name]], o, rect, CELL)
    shadow[name] = dict(obj=o, light=gk.light_ratio(after, still_at(rect, CELL)))
    print("INFO cień", name, [round(q, 1) for q in rect], "%.1f cm/px" % (100 * k))

# --- ubity piasek ------------------------------------------------------------------------------------------


def tiling_noise(n, slope, lo, hi, seed):
    """Szum bez szwu, o średniej 0 i odchyleniu 1: widmo opadające jak f^−slope między `lo` a `hi` okresami na kafel."""
    f = np.hypot(np.fft.fftfreq(n)[:, None], np.fft.rfftfreq(n)[None, :]) * n
    amp = np.where((f >= lo) & (f <= hi), np.maximum(f, 1) ** -slope, 0)
    r = np.random.default_rng(seed)
    a = np.fft.irfft2(amp * np.exp(2j * np.pi * r.random(amp.shape)), (n, n))
    return (a - a.mean()) / a.std()


def sand_tile():
    """Kafel piasku policzony na prawdziwej bryle: nierówności i kamyki w słońcu z gry, podzielone przez światło na płaskim."""
    n, m = TILE_PX, 64  # margines z drugiego brzegu, żeby cienie przechodziły przez szew
    coarse, mid, grain = tiling_noise(n, 1.0, 7, 30, 1), tiling_noise(n, 1.2, 14, 120, 2), tiling_noise(n, 0.3, 120, n / 2, 3)
    loose = smoothstep(0.2, 1.4, mid + 0.6 * coarse)  # placki luźnego piasku na ubitym
    h = 0.0012 * coarse + 0.0011 * mid + (0.0004 + 0.0006 * loose) * grain
    tone = np.clip(0.42 + 0.05 * coarse + 0.08 * mid + 0.13 * grain - 0.08 * loose, 0, 1)[..., None]
    albedo = SOIL * (1 - tone) + SOIL_DARK * tone
    wrap = lambda a: np.pad(a, ((m, m), (m, m)) + ((0, 0),) * (a.ndim - 2), mode="wrap")
    h, albedo = wrap(h), wrap(albedo)
    s, step = n + 2 * m, TILE_M / n
    ax = (np.arange(s) - m + 0.5) * step
    xy = np.stack(np.meshgrid(ax, ax), -1)
    verts = [np.concatenate([xy, h[..., None]], -1).reshape(-1, 3)]
    i = np.arange(s * s).reshape(s, s)
    faces = [np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)]
    colors = [albedo.reshape(-1, 3)]

    r = np.random.default_rng(5)
    ball = bmesh.new()
    bmesh.ops.create_icosphere(ball, subdivisions=2, radius=1)
    unit = np.array([v.co[:] for v in ball.verts])
    tris = np.array([[v.index for v in f.verts] for f in ball.faces])
    ball.free()
    tones = np.array([srgb(168, 150, 122), srgb(140, 128, 110), srgb(112, 102, 90), srgb(188, 174, 146)])
    base = s * s
    for _ in range(2600):
        size = 0.0022 * (1 - r.random()) ** -0.62  # dużo drobnych, mało większych
        size = min(size, 0.017)
        c = r.random(2) * TILE_M
        turn = np.linalg.qr(r.normal(size=(3, 3)))[0]
        body = unit * (1 + 0.16 * np.sin(unit @ r.normal(size=(3, 3)) * 2.2).mean(1))[:, None] * (1, r.uniform(0.6, 0.95), r.uniform(0.4, 0.7))
        body = body @ turn * (1, 1, 0.7) * size
        ground_h = h[m + int(c[1] / step) % n, m + int(c[0] / step) % n]
        for dx in (-TILE_M, 0, TILE_M):
            for dy in (-TILE_M, 0, TILE_M):
                p = c + (dx, dy)
                if (p < -m * step).any() or (p > TILE_M + m * step).any():
                    continue
                verts.append(body + (*p, ground_h + 0.25 * size))
                faces.append(np.concatenate([tris, tris[:, 2:]], 1) + base)
                colors.append(np.tile(tones[r.choice(4, p=(0.45, 0.3, 0.17, 0.08))] * r.uniform(0.8, 1.1), (len(unit), 1)))
                base += len(unit)
    verts, faces, colors = (np.concatenate(a) for a in (verts, faces, colors))
    me = bpy.data.meshes.new("piasek")
    me.vertices.add(len(verts))
    me.vertices.foreach_set("co", verts.ravel().astype(np.float32))
    quads = np.where(faces[:, 2] == faces[:, 3], 3, 4)
    loops = faces.ravel()[np.stack([np.ones(len(faces), bool)] * 3 + [quads == 4], -1).ravel()]
    me.loops.add(len(loops))
    me.loops.foreach_set("vertex_index", loops.astype(np.int32))
    me.polygons.add(len(faces))
    me.polygons.foreach_set("loop_start", np.append(0, np.cumsum(quads)[:-1]).astype(np.int32))
    me.update(calc_edges=True)
    a = me.color_attributes.new("albedo", "FLOAT_COLOR", "POINT")
    a.data.foreach_set("color", np.concatenate([colors, np.ones((len(colors), 1))], 1).ravel().astype(np.float32))
    me.shade_smooth()
    o = bpy.data.objects.new("piasek", me)
    sc.collection.objects.link(o)
    mat = bpy.data.materials.new("piasek")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    attr, dif, out = nt.nodes.new("ShaderNodeVertexColor"), nt.nodes.new("ShaderNodeBsdfDiffuse"), nt.nodes.new("ShaderNodeOutputMaterial")
    attr.layer_name = "albedo"
    nt.links.new(attr.outputs[0], dif.inputs[0])
    nt.links.new(dif.outputs[0], out.inputs[0])
    me.materials.append(mat)

    cam = bpy.data.objects.new("kafel", bpy.data.cameras.new("kafel"))
    cam.data.type, cam.data.ortho_scale, cam.location = "ORTHO", TILE_M, (TILE_M / 2, TILE_M / 2, 5)
    lamp = bpy.data.objects.new("kafel_slonce", bpy.data.lights.new("kafel_slonce", "SUN"))
    lamp.data.energy, lamp.data.color, lamp.data.angle = math.pi * SUN_LIGHT[0], SUN_LIGHT / SUN_LIGHT[0], 0.02
    lamp.rotation_euler = terrain.sun.to_track_quat("Z", "Y").to_euler()
    world = bpy.data.worlds.new("kafel")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (*SKY_LIGHT, 1)
    for q in (cam, lamp):
        sc.collection.objects.link(q)
    sc.world, sc.camera = world, cam
    others = {q: q.hide_render for q in sc.objects if q.type == "MESH" and q is not o}
    for q in others:
        q.hide_render = True
    sc.cycles.samples, sc.cycles.use_denoising = 48, False
    sc.render.resolution_x = sc.render.resolution_y = n
    sc.render.filepath = os.path.join(terrain.work, "kafel.exr")
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(sc.render.filepath)
    px = np.empty(n * n * 4, np.float32)
    img.pixels.foreach_get(px)
    for q in (o, cam, lamp):
        bpy.data.objects.remove(q)
    for q, hide in others.items():
        q.hide_render = hide
    return px.reshape(n, n, 4)[..., :3] / (SKY_LIGHT + SUN_LIGHT * terrain.sun.z)


def inset(x, y, corner):
    """Odległość w głąb prostokąta stanowiska o zaokrąglonych rogach [m]; poza nim ujemna."""
    dx = np.abs(x - (RECT[0] + RECT[2]) / 2) - (RECT[2] - RECT[0]) / 2 + corner
    dy = np.abs(y - (RECT[1] + RECT[3]) / 2) - (RECT[3] - RECT[1]) / 2 + corner
    return corner - np.hypot(np.maximum(dx, 0), np.maximum(dy, 0)) - np.minimum(np.maximum(dx, dy), 0)


sand = sand_tile()
print("INFO piasek: średnia sRGB", np.rint(255 * pk.to_srgb(sand.mean((0, 1)))))

apron = gk.patch(terrain, FRAME, "apron", RECT, ((0, 0), ((RECT[2] - RECT[0]) / TILE_M, (RECT[3] - RECT[1]) / TILE_M)), cell=2.0)
v = gk.coords(apron)
cover = smoothstep(0.0, 5.0, inset(v[:, 0], v[:, 1], 7.0) + rng.uniform(-1.6, 0.4, len(v)))
gk.paint_vertices(apron, rng.uniform(0.90, 1.0, len(v))[:, None] * np.ones(3), cover)

# --- nakładki: plamy, ślady i cienie w jednym atlasie --------------------------------------------------------

decal = np.zeros((DH, DW, 4), np.float32)
X, Y = gk.grid(RECT, MARKS_PX)
rough, broad = gk.value_noise(X.shape, 40, rng), gk.value_noise(X.shape, 260, rng)
drip = gk.value_noise(X.shape, 14, rng, 3)
spot = lambda p, r: np.exp(-(((X - p[0]) ** 2 + (Y - p[1]) ** 2) / r**2)) * (0.1 + 1.9 * drip)
oil = np.zeros(X.shape)
for p, r, k in ((around(2.6, 0.1), 0.75, 0.75), (around(3.3, -0.25), 0.4, 0.7), (around(2.0, 0.35), 0.3, 0.6), (around(-0.6, 8.6), 0.8, 0.55), (around(1.0, 8.6), 0.5, 0.8), (around(5.0, 3.2), 0.35, 0.4)):
    oil = np.maximum(oil, k * smoothstep(0.40, 0.80, spot(p, r)))
trodden = smoothstep(0.35, 0.75, 0.75 * np.exp(-((np.hypot(X, Y) / 8.5) ** 2)) + 0.55 * rough * broad * 2 - 0.12)
damp = smoothstep(0.50, 0.72, broad)
paint_layers = ((damp, 0.20, SOIL_DARK * 0.8), (trodden, 0.24, SOIL_DARK * 0.72), (smoothstep(0.55, 0.75, rough) * (1 - damp), 0.12, SOIL * 1.12), (oil, 1.0, np.array(srgb(46, 38, 28))))
paint, cover = np.zeros((*X.shape, 3)), np.zeros(X.shape)
for mask, k, tint in paint_layers:  # kolejne warstwy jedna na drugiej
    a = np.clip(mask * k, 0, 0.85)
    total = 1 - (1 - cover) * (1 - a)
    paint = (paint * (cover * (1 - a))[..., None] + np.asarray(tint) * a[..., None]) / np.maximum(total, 1e-4)[..., None]
    cover = total
marks = gk.compose(paint, cover, sun, sky, screen=True)
marks[..., 3] *= smoothstep(0.3, 4.5, inset(X, Y, 7.0))
decal[: MARKS_PX[1], : MARKS_PX[0]] = marks
for name, q in shadow.items():
    x, y = SHADOW_AT[name]
    black = np.zeros((*CELL[::-1], 3))
    decal[y : y + CELL[1], x : x + CELL[0]] = gk.fade_edges(gk.compose(black, np.zeros(CELL[::-1]), *q["light"]), 8)


def tread(kind):
    """Odcisk opony na 8 m długości: wygnieciony, ciemniejszy środek z bieżnikiem i jaśniejsze, wypchnięte brzegi."""
    u = (np.arange(DW) + 0.5) / DW * STRIP_M
    t = ((np.arange(STRIP_PX) + 0.5) / STRIP_PX * 2 - 1)[:, None]
    n = np.fft.irfft2(np.fft.rfft2(rng.normal(size=(STRIP_PX, DW))) * np.exp(-((np.fft.fftfreq(STRIP_PX)[:, None] * 9) ** 2) - (np.fft.rfftfreq(DW)[None, :] * 14) ** 2), (STRIP_PX, DW))
    n /= n.std()
    inside = smoothstep(0.80, 0.70, np.abs(t) + 0.03 * n)
    ridge = np.exp(-(((np.abs(t) - 0.84 - 0.03 * n) / 0.07) ** 2))
    if kind == "truck":  # jodełka co 8 cm
        lug = smoothstep(-0.1, 0.35, np.sin(2 * np.pi * (u[None, :] / 0.08 + 0.9 * np.abs(t))))
        lug = np.where(np.abs(t) < 0.06, 0.2, lug)
    else:  # gładka opona z rowkami wzdłuż
        lug = 0.55 + 0.45 * smoothstep(0.02, 0.09, np.abs(np.abs(t) - 0.28))
    dark = inside * np.clip(0.18 + 0.34 * lug + 0.08 * n, 0, 0.75)
    light = np.clip(0.5 * ridge * (1 + 0.35 * n), 0, 0.6) * (1 - inside)
    alpha = np.maximum(dark, light)
    rgb = np.where((dark >= light)[..., None], SOIL_DARK * 0.42, SOIL * 1.25)
    return np.concatenate([pk.to_srgb(rgb), alpha[..., None]], -1)


for kind, y in STRIPS.items():
    decal[y : y + STRIP_PX] = tread(kind)

# odcisk buta: podeszwa i obcas z poprzecznymi żłobieniami, palce w stronę +v
bx, by = np.meshgrid((np.arange(BOOT_PX[0]) + 0.5) / BOOT_PX[0] * 2 - 1, (np.arange(BOOT_PX[1]) + 0.5) / BOOT_PX[1])
sole = smoothstep(1.08, 0.92, np.hypot(bx / 0.72, (by - 0.66) / 0.29)) + smoothstep(1.08, 0.92, np.hypot(bx / 0.56, (by - 0.19) / 0.15))
print_a = np.clip(sole, 0, 1) * (0.30 + 0.16 * (np.sin(by * 2 * np.pi * 13) > 0))
x, y = BOOT_AT
decal[y : y + BOOT_PX[1], x : x + BOOT_PX[0]] = np.concatenate([np.broadcast_to(pk.to_srgb(SOIL_DARK * 0.42), (*bx.shape, 3)), print_a[..., None]], -1)


class Marks:
    """Taśmy i odciski na gruncie: wierzchołki z krycim w alfie."""

    def __init__(self):
        self.verts, self.faces, self.uvs, self.alpha = [], [], [], []

    def quad(self, corners, uvs, alpha):
        base = len(self.verts)
        self.verts += [(x, y, height(x, y)) for x, y in corners]
        self.faces.append(tuple(range(base, base + 4)))
        self.uvs += uvs
        self.alpha += alpha

    def ribbon(self, points, width, strip, strength=1.0, fade=(3.0, 3.0), offset=0.0, step=0.8):
        """Ślad koła `offset` metrów w bok od krzywej przez `points`; na końcach zanika na długości `fade`."""
        p = np.array(points, float)
        t = np.arange(len(p))
        at = np.linspace(0, len(p) - 1, 60 * len(p))
        ends = np.concatenate([[2 * p[0] - p[1]], p, [2 * p[-1] - p[-2]]])  # krzywa Catmulla-Roma
        i = np.minimum(at.astype(int), len(p) - 2)
        f = (at - t[i])[:, None]
        a, b, c, d = ends[i], ends[i + 1], ends[i + 2], ends[i + 3]
        curve = 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f**2 + (3 * b - a - 3 * c + d) * f**3)
        s = np.append(0, np.cumsum(np.hypot(*np.diff(curve, axis=0).T)))
        n = max(2, int(s[-1] / step) + 1)
        q = np.linspace(0, s[-1], n)
        c = np.stack([np.interp(q, s, curve[:, k]) for k in (0, 1)], -1)
        d = np.gradient(c, axis=0)
        d /= np.linalg.norm(d, axis=1)[:, None]
        side = np.stack([d[:, 1], -d[:, 0]], -1)
        c = c + side * offset
        a = strength * np.clip(np.minimum(q / max(fade[0], 1e-3), (s[-1] - q) / max(fade[1], 1e-3)), 0, 1)
        start = rng.uniform(0, 1)
        v0, v1 = (strip + 1) / DH, (strip + STRIP_PX - 1) / DH
        for k in range(n - 1):
            left, right = c - side * width / 2, c + side * width / 2
            u0, u1 = start + q[k] / STRIP_M, start + q[k + 1] / STRIP_M
            self.quad([left[k], right[k], right[k + 1], left[k + 1]], [(u0, v0), (u0, v1), (u1, v1), (u1, v0)], [a[k], a[k], a[k + 1], a[k + 1]])

    def steps(self, points, strength=0.8):
        """Ślady butów wzdłuż łamanej, krok ok. 70 cm."""
        p = np.array(points, float)
        s = np.append(0, np.cumsum(np.hypot(*np.diff(p, axis=0).T)))
        (x, y), (w, h) = BOOT_AT, BOOT_PX
        uv = [(x / DW, y / DH), ((x + w) / DW, y / DH), ((x + w) / DW, (y + h) / DH), (x / DW, (y + h) / DH)]
        for k, q in enumerate(np.arange(0.2, s[-1], 0.7)):
            q += rng.uniform(-0.07, 0.07)
            c = np.array([np.interp(q, s, p[:, i]) for i in (0, 1)])
            i = min(np.searchsorted(s, q), len(p) - 1)
            d = (p[i] - p[i - 1]) / np.linalg.norm(p[i] - p[i - 1])
            turn = rng.normal(0, 0.12)
            d = np.array([d[0] * math.cos(turn) - d[1] * math.sin(turn), d[0] * math.sin(turn) + d[1] * math.cos(turn)])
            r = np.array([d[1], -d[0]])
            c = c + r * (0.11 if k % 2 else -0.11)
            a = strength * rng.uniform(0.5, 1.0)
            mirror = uv if k % 2 else [uv[1], uv[0], uv[3], uv[2]]
            self.quad([c - r * 0.065 - d * 0.15, c + r * 0.065 - d * 0.15, c + r * 0.065 + d * 0.15, c - r * 0.065 + d * 0.15], mirror, [a] * 4)

    def join(self, base):
        """Dokłada ślady do nakładki `base`; barwa wierzchołków biała, krycie w alfie."""
        me = bpy.data.meshes.new("slady")
        me.from_pydata(self.verts, [], self.faces)
        uv = me.uv_layers.new(name="atlas")
        uv.data.foreach_set("uv", np.array(self.uvs, np.float32).ravel())
        o = bpy.data.objects.new("slady", me)
        sc.collection.objects.link(o)
        gk.paint_vertices(o, np.ones((len(me.vertices), 3)), np.array(self.alpha))
        gk.paint_vertices(base, np.ones((len(base.data.vertices), 3)), np.ones(len(base.data.vertices)))
        bm = bmesh.new()
        bm.from_mesh(me)
        for f in bm.faces:
            f.normal_update()
            if f.normal.z < 0:
                f.normal_flip()
        bm.to_mesh(me)
        bm.free()
        name = base.name
        gk.select_only(base, o)
        bpy.ops.object.join()
        o = bpy.context.view_layer.objects.active
        o.name = o.data.name = name
        pk.smooth(o, 180)
        return o


for l in ground.data.loops:  # nakładka była na cały kafel UV, teraz ma swój kawałek atlasu
    uv = ground.data.uv_layers["atlas"].data[l.index]
    uv.uv = (uv.uv[0] * MARKS_PX[0] / DW, uv.uv[1] * MARKS_PX[1] / DH)
common = Marks()
for path, strength in (
    ([(-20, 12.5), (-8, 14.5), (5, 13), (12.5, 7), (15.5, -2), (15.5, -7)], 0.9),  # ciężarówka na swoje miejsce
    ([(19, 1), (11, 3.5), (7.5, -3), (9, -10), (13, -14)], 0.6),  # do beczek i z powrotem
    ([(-20, -10), (-9, -7.5), (3, -9.5), (18, -8)], 0.5),  # przed hangarami
):
    for side in (-0.8, 0.8):
        common.ribbon(path, 0.26, STRIPS["truck"], strength, offset=side)
for side in (-0.95, 0.95):  # samolot, który stał tu wcześniej
    common.ribbon([(-17, -13), (-9, -4), (-5.5, 6), (-9, 16)], 0.24, STRIPS["plane"], 0.6, offset=side)
common.steps([around(5.6, 3.6), around(6.4, 0.2), around(4.6, -2.7)])
common.steps([around(3.6, 5.6), around(1.4, 7.9), around(0.2, 8.4)])
common.steps([around(6.2, 2.4), around(8.0, 5.0), around(9.0, 9.0), around(10.5, 12.0)], 0.6)
common.steps([around(5.3, -4.4), around(7.0, -6.5), around(7.6, -10)], 0.6)
ground = common.join(ground)
for name, plane in planes.items():
    own = Marks()
    left, right, tail = (plane["stand"] @ c for c in plane["contacts"])
    back = np.array(-AHEAD)
    for c, width in ((left, 0.24), (right, 0.24), (tail, 0.12)):  # przyjechał prosto, z łagodnym skrętem na początku
        c = np.array(c[:2])
        far = 9.5 if c @ back < 2 else 5.0
        bend = np.array(RIGHT) * -0.012  # łagodny łuk: wszystkie koła skręcają razem
        own.ribbon([c + back * far * k + bend * (far * k) ** 2 for k in (1, 0.75, 0.5, 0.25, 0)], width, STRIPS["plane"], 0.95, (4.0, 0.0))
    shadow[name]["obj"] = own.join(shadow[name]["obj"])

# --- scalenie i eksport --------------------------------------------------------------------------------------

rgb, alpha = decal[..., :3], decal[..., 3]
alpha[:] = np.rint(alpha * 64) / 64  # WebP trzyma krycie bezstratnie: drobny szum wypieku potroiłby plik
decal[..., :3] = pk.dilate(rgb.copy(), alpha > 0.004, 6)
props_mat = gk.final_material("props", gk.image("props_color", props_color), gk.image("props_normal", props_normal, "Non-Color"), 0.8)
sand_mat = gk.final_material("apron", gk.image("apron_sand", pk.to_srgb(sand)), rough=0.95, vertex_alpha=True)
decal_mat = gk.final_material("apron_decal", gk.image("apron_marks", decal), rough=0.95, alpha=True, vertex_alpha=True)


def merged(objs, name):
    gk.select_only(*objs)
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    gk.clean(o, props_mat)
    return o


for o in list(shapes.values()) + every_plane + [field]:
    bpy.data.objects.remove(o)
gk.clean(apron, sand_mat)
gk.clean(ground, decal_mat)
exported = [apron, ground, merged(static, "props")]
for name in PLANES:
    gk.clean(shadow[name]["obj"], decal_mat)
    exported += [shadow[name]["obj"], merged(chocks[name], f"{name}_chocks")]
# warstwy o milimetr nad sobą: po kwantyzacji siatek niższa nakładka odsłaniałaby jasną kreskę przy podstawkach
for level, objs in ((0.001, [ground]), (0.002, [q["obj"] for q in shadow.values()])):
    for o in objs:
        o.data.transform(Matrix.Translation((0, 0, level)))
for o in exported:
    o.matrix_world = FRAME
    print("INFO", o.name, gk.tri_count(o), "trójkątów")
print("INFO razem", sum(gk.tri_count(o) for o in exported), "trójkątów")
for name, plane in planes.items():
    o = bpy.data.objects.new(f"{name}_stand", None)
    sc.collection.objects.link(o)
    o.matrix_world = FRAME @ plane["stand"]
    exported.append(o)
bpy.context.view_layer.update()
path = os.path.join(args.out, "apron-v1.glb")
gk.export(exported, path, uv_bits=16)
with open(os.path.join(args.out, "apron.json"), "w", encoding="utf8", newline="\n") as f:
    rows = ",\n".join("    " + json.dumps(p) for p in placed)
    f.write('{\n  "key": "%s",\n  "placed": [\n%s\n  ]\n}\n' % (terrain.key, rows))
