"""Obiekty na wyspie (docs/grafika-v2-blender.md, etap G6): lotnisko polowe na plaży, port w zatoce, latarnia na
zachodnim cyplu i skały przy brzegu.

    blender --background --python-exit-code 1 --python tools/blender/ground.py [-- --preview <katalog> [--views port,domy]]

Heightmapę bierze wprost z kodu gry (`tools/export-island.ts`) i stawia obiekty na RYSOWANYCH trójkątach terenu.
Wynik w `assets/models/ground/`: `ground-v1.glb` (jeden węzeł na miejsce, jeden materiał; węzły `*_decal` to nakładki
na grunt: pas startowy, ścieżki i cienie) oraz `ground.json` ze skrótem terenu i listą ustawionych obiektów, z których
`scripts/ground-models.test.ts` sprawdza, że nic nie wisi i nie tonie. Po zmianie terenu puścić skrypt od nowa.

Układ miejsca: początek w punkcie świata, lokalne +Y w kierunku `heading` (kąt w płaszczyźnie XZ gry), +Z góra.
"""

import argparse
import json
import math
import os
import subprocess
import sys
import tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import groundkit as gk  # noqa: E402
from groundkit import Shape, material  # noqa: E402
from planekit import decimate, smooth, smoothstep, srgb, to_srgb  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
OUT = os.path.join(ROOT, "assets", "models", "ground")
ap = argparse.ArgumentParser()
ap.add_argument("--preview", help="katalog na podglądy")
ap.add_argument("--views", default="", help="które podglądy, po przecinku; domyślnie wszystkie")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
os.makedirs(OUT, exist_ok=True)

ATLAS_PX = 2048
SKIRT = 6.5  # podmurówka domów na stoku schodzi tak głęboko
DUG_IN = 0.8  # a od strony stoku podłoga leży tyle poniżej gruntu

bpy.ops.wm.read_homefile(use_empty=True)
rng = np.random.default_rng(21)

# --- teren gry ---------------------------------------------------------------------------------------

work = tempfile.mkdtemp(prefix="ground-")
subprocess.run(["node", "--import", "tsx", os.path.join("tools", "export-island.ts"), work], cwd=ROOT, check=True)
with open(os.path.join(work, "island.json"), encoding="utf8") as f:
    meta = json.load(f)
N, STEP = meta["n"], meta["spacingM"]
HALF = (N - 1) * STEP / 2
nodes = np.fromfile(os.path.join(work, "heights.f32"), np.float32).reshape(N, N).astype(float)  # [z, x]
SUN = Vector((meta["sunDir"][0], -meta["sunDir"][2], meta["sunDir"][1]))


def drawn(x, z):
    """Wysokość rysowanych trójkątów (`drawnTerrainHeightM` w kliencie)."""
    gx, gz = (x + HALF) / STEP, (z + HALF) / STEP
    ix, iz = int(gx), int(gz)
    fx, fz = gx - ix, gz - iz
    a, b, c, d = nodes[iz, ix], nodes[iz, ix + 1], nodes[iz + 1, ix], nodes[iz + 1, ix + 1]
    return a + fx * (b - a) + fz * (c - a) if fx + fz <= 1 else d + (1 - fx) * (c - d) + (1 - fz) * (b - d)


# --- materiały ---------------------------------------------------------------------------------------

CANVAS = material("canvas", (118, 116, 82), (94, 94, 66), scale=1.5, bump=0.06, dirt=0.35, streaks=0.2)
TARP = material("tarp", (104, 108, 84), (84, 88, 66), scale=1.2, bump=0.1, dirt=0.4)
IRON = material("iron", (122, 128, 112), (98, 104, 90), scale=1.0, bump=0.05, pattern=("corrugated", "y"), pitch=0.35, dirt=0.4, streaks=0.35)
SHEET = material("sheet", (138, 92, 66), (112, 104, 94), scale=0.7, bump=0.05, pattern=("corrugated", "y"), pitch=0.32, dirt=0.4, streaks=0.3)
WALL = material("wall", (150, 128, 98), (112, 94, 70), scale=3, bump=0.02, pattern=("planks", "h"), pitch=0.24, streaks=0.3)
REDWOOD = material("redwood", (150, 66, 50), (116, 48, 38), scale=3, bump=0.02, pattern=("planks", "h"), pitch=0.24, streaks=0.3)
DECK = material("deck", (146, 130, 106), (104, 92, 74), scale=3, bump=0.03, pattern=("planks", "y"), pitch=0.3, gap=0.09)
TIMBER = material("timber", (106, 88, 66), (74, 62, 48), scale=4, bump=0.02, streaks=0.3)
PLASTER = material("plaster", (226, 218, 198), (204, 194, 172), scale=1.5, bump=0.01, dirt=0.2, streaks=0.3)
WHITE = material("white", (236, 233, 224), (218, 214, 202), scale=1.5, bump=0.01, dirt=0.14, streaks=0.25)
RED = material("red", (176, 48, 38), (148, 40, 32), scale=2, dirt=0.25, streaks=0.2)
TILES = material("tiles", (158, 88, 62), (120, 62, 45), scale=2, bump=0.05, pattern=("tiles", None), pitch=0.5, dirt=0.3)
STONE = material("stone", (158, 150, 134), (112, 106, 94), scale=1.5, bump=0.06, pattern=("stone", None), pitch=0.75, gap=0.08, dirt=0.3)
PAVING = material("paving", (150, 144, 130), (118, 112, 100), scale=1, bump=0.03, pattern=("stone", None), pitch=0.9, gap=0.05, dirt=0.35)
EARTH = material("earth", (146, 122, 86), (114, 94, 66), scale=1.5, bump=0.05)
BAGS = material("bags", (168, 150, 112), (128, 112, 82), scale=4, bump=0.05, pattern=("tiles", None), pitch=0.6, dirt=0.3)
OLIVE = material("olive", (96, 100, 70), (78, 82, 58), scale=2, dirt=0.35, streaks=0.2)
GREY = material("grey", (146, 144, 134), (124, 122, 114), scale=1.5, dirt=0.25, streaks=0.35)
HULL = material("hull", (62, 92, 110), (48, 74, 92), scale=2, dirt=0.3, streaks=0.35)
KEEL = material("keel", (112, 52, 42), (84, 42, 36), scale=2, dirt=0.35)
RUBBER = material("rubber", (58, 52, 44), (46, 41, 35), scale=4)
GLASS = material("glass", (60, 64, 62), (42, 46, 44), scale=1, dirt=0.1)
DARK = material("dark", (46, 42, 36), (34, 31, 27), scale=2)
ORANGE = material("orange", (214, 98, 44), (196, 84, 36), scale=2, dirt=0.15)
BOARD = material("board", (232, 228, 214), (216, 210, 194), scale=2, dirt=0.2)
ROCK = material("rock", (142, 134, 122), (96, 92, 86), scale=0.7, bump=0.25, dirt=0.45)

# --- rodzaje obiektów --------------------------------------------------------------------------------

shapes = {}


def shape(name, footprint, **kw):
    """Rejestruje bryłę; `footprint` = połowy boków prostokąta styku z gruntem [m]."""

    def wrap(build):
        s = Shape(name, **kw)
        build(s)
        s.footprint = footprint
        shapes[name] = s
        return build

    return wrap


def window(s, c, w, h, axis):
    """Okno na ścianie: ciemna szyba i jasna rama; `axis` = oś prostopadła do ściany."""
    t, k = (0.06, w, h), (0.1, w + 0.16, 0.08)
    turn = (lambda v: v) if axis == "x" else (lambda v: (v[1], v[0], v[2]))
    s.box(c, turn(t), GLASS)
    for dz in (-h / 2, h / 2):
        s.box((c[0], c[1], c[2] + dz), turn(k), BOARD)


@shape("hangar", (8, 7), angle=30)
def _(s):
    arch = [(math.cos(math.pi * i / 14) * 8, math.sin(math.pi * i / 14) * 5.6) for i in range(15)]
    outer, inner = [], []
    for y in (-7, -2.4, 2.4, 7):
        outer.append([(x, y, z) for x, z in arch])
        inner.append([(x * 0.985, y, z * 0.985) for x, z in arch])
    s.loft(outer[::-1], IRON, closed=False, caps=(False, False))
    s.loft(inner, DARK, closed=False, caps=(False, False))
    s.add([(x, 7, z) for x, z in arch], [tuple(range(14, -1, -1))], WALL)
    s.add([(x, 6.9, z) for x, z in arch], [tuple(range(15))], DARK)
    s.loft([[(x * k, y, z * k) for x, z in arch] for y, k in ((-7.05, 1.0), (-7.05, 0.93))], TIMBER, closed=False, caps=(False, False))
    s.box((-6.2, -7.1, 1.6), (3.0, 0.1, 3.2), WALL)  # odsunięte skrzydła wrót
    s.box((6.2, -7.1, 1.6), (3.0, 0.1, 3.2), WALL)


@shape("tent", (2.2, 2.8))
def _(s):
    y = 2.8
    ridge = [(x, z) for x, z in ((-2.2, 0), (-2.0, 0.9), (0, 2.6), (2.0, 0.9), (2.2, 0))]
    sag = lambda x, z, k: (x, z - k * (0.14 if abs(x) < 1 else 0.05 if z > 0 else 0))
    s.loft([[(sag(x, z, k)[0], yy, sag(x, z, k)[1]) for x, z in ridge] for yy, k in ((-y, 0), (0, 1), (y, 0))][::-1], CANVAS, closed=False, caps=(False, False))
    s.add([(x, y, z) for x, z in ridge], [(4, 3, 2, 1, 0)], CANVAS)
    s.add([(-2.2, -y, 0), (-2.0, -y, 0.9), (0, -y, 2.6), (-0.5, -y, 0), (0.5, -y, 0), (2.0, -y, 0.9), (2.2, -y, 0)], [(3, 2, 1, 0), (6, 5, 2, 4)], CANVAS)
    s.add([(-0.5, -y + 0.05, 0), (0.5, -y + 0.05, 0), (0, -y + 0.05, 2.5)], [(0, 1, 2)], DARK)
    for yy in (-y - 0.1, y + 0.1):
        s.tube((0, yy, 0), (0, yy, 2.75), 0.04, 0.04, TIMBER, 5)


@shape("hut", (2.6, 4.2), angle=30)
def _(s):
    arch = [(math.cos(math.pi * i / 10) * 2.6, math.sin(math.pi * i / 10) * 2.7) for i in range(11)]
    s.loft([[(x, y, z) for x, z in arch] for y in (4.2, -4.2)], IRON, closed=False, caps=(False, False))
    for y, order in ((-4.05, range(11)), (4.05, range(10, -1, -1))):
        s.add([(x, y, z) for x, z in arch], [tuple(order)], WALL)
    s.box((0, -4.08, 1.0), (0.9, 0.08, 2.0), OLIVE)
    for x in (-1.4, 1.4):
        window(s, (x, -4.08, 1.35), 0.7, 0.7, "y")
    s.tube((1.0, 2.4, 2.3), (1.0, 2.4, 3.5), 0.09, 0.09, RUBBER, 6)


@shape("drums", (1.1, 0.8))
def _(s):
    for i, (x, y) in enumerate(((-0.75, -0.35), (-0.1, -0.4), (0.55, -0.33), (-0.45, 0.25), (0.2, 0.22), (0.86, 0.28))):
        s.lathe([(0.29, 0), (0.29, 0.29), (0.31, 0.3), (0.29, 0.32), (0.29, 0.58), (0.31, 0.59), (0.29, 0.61), (0.29, 0.88)], (OLIVE, RED, OLIVE, GREY, OLIVE, OLIVE)[i], 10, center=(x, y), caps=(False, True))


@shape("crates", (1.0, 0.8))
def _(s):
    for c, z, r in (((-0.5, 0, 0.35), (0.9, 0.7, 0.7), 8), ((0.55, 0.1, 0.3), (0.8, 0.8, 0.6), -14), ((-0.35, 0.05, 0.98), (0.75, 0.6, 0.56), -20), ((0.35, -0.75, 0.22), (0.6, 0.5, 0.44), 32)):
        s.box(c, z, WALL, (0, 0, r), bottom=False)


@shape("truck", (1.15, 2.9))
def _(s):
    s.box((0, 0.1, 0.72), (0.9, 5.6, 0.22), RUBBER)
    s.box((0, -2.35, 1.12), (1.15, 1.2, 0.72), OLIVE, top=(0.86, 1))  # maska
    s.box((0, -2.97, 1.08), (0.85, 0.05, 0.6), DARK)
    s.box((0, -1.25, 1.42), (1.75, 1.15, 1.3), OLIVE, top=(0.92, 0.82))
    s.box((0, -1.8, 1.72), (1.45, 0.06, 0.5), GLASS, (12, 0, 0))
    for x in (-1, 1):
        s.box((0.85 * x, -1.25, 1.7), (0.06, 0.7, 0.45), GLASS)
        s.box((0.85 * x, -2.3, 0.98), (0.42, 1.2, 0.1), OLIVE)
        for y in (-2.25, 0.75, 1.85):
            s.tube((0.62 * x, y, 0.46), (0.98 * x, y, 0.46), 0.46, 0.46, RUBBER, 11)
            s.tube((0.98 * x, y, 0.46), (1.0 * x, y, 0.46), 0.2, 0.2, OLIVE, 7)
    s.box((0, 1.05, 1.15), (2.15, 3.6, 0.6), WALL)
    arch = [(-1.07, 1.45), (-1.05, 2.2), (-0.7, 2.62), (0, 2.75), (0.7, 2.62), (1.05, 2.2), (1.07, 1.45)]
    s.loft([[(x, y, z) for x, z in arch] for y in (2.84, -0.74)], CANVAS, closed=False)


@shape("tanker", (1.15, 2.9))
def _(s):
    s.box((0, 0.1, 0.72), (0.9, 5.6, 0.22), RUBBER)
    s.box((0, -2.35, 1.12), (1.15, 1.2, 0.72), GREY, top=(0.86, 1))
    s.box((0, -2.97, 1.08), (0.85, 0.05, 0.6), DARK)
    s.box((0, -1.25, 1.42), (1.75, 1.15, 1.3), GREY, top=(0.92, 0.82))
    s.box((0, -1.8, 1.72), (1.45, 0.06, 0.5), GLASS, (12, 0, 0))
    for x in (-1, 1):
        s.box((0.85 * x, -2.3, 0.98), (0.42, 1.2, 0.1), GREY)
        for y in (-2.25, 0.75, 1.85):
            s.tube((0.62 * x, y, 0.46), (0.98 * x, y, 0.46), 0.46, 0.46, RUBBER, 11)
    ring = [(1.02 * math.cos(2 * math.pi * i / 14), 1.62 + 0.72 * math.sin(2 * math.pi * i / 14)) for i in range(14)]
    s.loft([[(x, y, z) for x, z in ring] for y in (2.85, -0.6)], GREY)
    s.tube((0, 1.1, 2.3), (0, 1.1, 2.5), 0.28, 0.28, RED, 9)


@shape("tower", (1.7, 1.7))
def _(s):
    for x in (-1, 1):
        for y in (-1, 1):
            s.tube((1.6 * x, 1.6 * y, -0.3), (1.25 * x, 1.25 * y, 5.0), 0.11, 0.1, TIMBER, 5, caps=(False, False))
    for a, b in (((-1.55, -1.55, 0.6), (1.3, -1.3, 4.4)), ((1.55, -1.55, 0.6), (1.3, 1.3, 4.4)), ((1.55, 1.55, 0.6), (-1.3, 1.3, 4.4)), ((-1.55, 1.55, 0.6), (-1.3, -1.3, 4.4))):
        s.tube(a, b, 0.06, 0.06, TIMBER, 4)
        s.tube((b[0], b[1], a[2] + 0.1), (a[0], a[1], b[2] - 0.1), 0.06, 0.06, TIMBER, 4)
    s.box((0, 0, 5.05), (3.9, 3.9, 0.14), DECK)
    s.box((0, 0, 5.6), (2.7, 2.7, 1.0), WALL)
    s.box((0, 0, 6.5), (2.55, 2.55, 0.85), GLASS)
    for x in (-1, 1):
        for y in (-1, 1):
            s.box((1.28 * x, 1.28 * y, 6.5), (0.12, 0.12, 0.9), WALL)
            s.box((1.9 * x, 1.9 * y, 5.6), (0.08, 0.08, 1.0), TIMBER)
        s.box((1.9 * x, 0, 6.05), (0.07, 3.85, 0.07), TIMBER)
        s.box((0, 1.9 * x, 6.05), (3.85, 0.07, 0.07), TIMBER)
    s.box((0, 0, 7.15), (3.5, 3.5, 0.42), SHEET, top=(0.25, 0.25))
    s.tube((1.0, 1.0, 7.0), (1.0, 1.0, 10.5), 0.045, 0.025, TIMBER, 5)
    for k in range(9):  # drabina
        s.box((0, -1.85 + 0.03 * k, 0.4 + 0.52 * k), (0.5, 0.05, 0.05), TIMBER)
    for x in (-0.25, 0.25):
        s.tube((x, -1.95, -0.2), (x, -1.62, 5.0), 0.04, 0.04, TIMBER, 4)


@shape("windsock", (0.3, 0.3))
def _(s):
    s.tube((0, 0, -0.3), (0, 0, 6.2), 0.07, 0.05, BOARD, 6)
    rings = []
    for i in range(6):
        t = i / 5
        r, c = 0.42 - 0.24 * t, (0.1 + 2.9 * t, 0, 6.0 - 0.75 * t * t)
        rings.append([(c[0], r * math.cos(q), c[2] + r * math.sin(q)) for q in (2 * math.pi * k / 9 for k in range(9))])
    for i in range(5):
        s.loft([rings[i], rings[i + 1]], ORANGE if i % 2 == 0 else BOARD, caps=(i == 0, i == 4))


@shape("pen", (9.5, 7.5), density=0.8)
def _(s):
    """Obwałowanie w kształcie U, otwarte w stronę pasa."""
    path = [(-8.5, -7), (-8.5, 3.5), (-5.5, 6.6), (5.5, 6.6), (8.5, 3.5), (8.5, -7)]
    rings = []
    for i, (x, y) in enumerate(path):
        a, b = path[max(i - 1, 0)], path[min(i + 1, len(path) - 1)]
        d = Vector((b[0] - a[0], b[1] - a[1])).normalized()
        out = Vector((-d.y, d.x))
        low = 0.55 if i in (0, len(path) - 1) else 1
        rings.append([(x + out.x * k, y + out.y * k, z * low if z > 0 else z) for k, z in ((1.9, -0.5), (0.65, 1.9), (0.45, 2.15), (-0.35, 2.15), (-0.45, 1.9), (-0.6, -0.5))])
    for lo, hi, mat in ((0, 1, EARTH), (1, 5, BAGS)):
        s.loft([r[lo : hi + 1] for r in rings][::-1], mat, closed=False, caps=(False, False))
    for r, order in ((rings[0], range(5, -1, -1)), (rings[-1], range(6))):
        s.add(r, [tuple(order)], BAGS)


@shape("covered", (4.9, 4.2), angle=50)
def _(s):
    """Myśliwiec pod plandeką, na kołach, z ogonem na ziemi."""
    ring = lambda y, z, rx, rz: [(rx * math.cos(2 * math.pi * i / 10), y, z + rz * math.sin(2 * math.pi * i / 10)) for i in range(10)]
    body = [(-3.9, 1.95, 0.25, 0.25), (-3.6, 1.95, 0.62, 0.66), (-2.2, 1.95, 0.72, 0.8), (-0.6, 2.05, 0.7, 1.0), (0.4, 1.95, 0.62, 0.95), (2.2, 1.35, 0.42, 0.62), (4.2, 0.92, 0.2, 0.36)]
    s.loft([ring(*b) for b in body][::-1], TARP)
    for x in (-1, 1):
        wing = []
        for k, (yy, half, z, t) in enumerate(((-1.2, 1.35, 1.5, 0.22), (-1.05, 1.2, 1.66, 0.17), (-0.85, 0.75, 1.86, 0.1))):
            xx = x * (0.4, 2.8, 4.9)[k]
            wing.append([(xx, yy - half, z - t * 0.4), (xx, yy - half * 0.4, z + t), (xx, yy + half, z), (xx, yy + half * 0.9, z - 0.35), (xx, yy - half * 0.8, z - 0.4)])
        s.loft(wing if x > 0 else wing[::-1], TARP)
        s.box((x * 0.85, 3.7, 1.0), (1.5, 0.8, 0.09), TARP)
        s.tube((x * 1.15, -1.9, 0.32), (x * 1.05, -1.8, 1.4), 0.06, 0.06, GREY, 5)
        s.tube((x * 1.07, -1.9, 0.32), (x * 1.23, -1.9, 0.32), 0.32, 0.32, RUBBER, 10)
    s.box((0, 3.85, 1.65), (0.1, 0.95, 1.2), TARP, top=(1, 0.6))
    s.tube((0, 4.1, 0.1), (0, 4.0, 0.7), 0.07, 0.05, RUBBER, 5)
    for a in (90, 210, 330):
        q = math.radians(a)
        s.box((0.8 * math.cos(q), -3.98, 1.95 + 0.8 * math.sin(q)), (1.3, 0.05, 0.18), DARK, (0, -a, 0))


@shape("marker", (0.5, 0.3))
def _(s):
    s.box((0, 0, 0.3), (1.0, 0.45, 0.6), BOARD, top=(1, 0.1), bottom=False)


# --- port ---


@shape("quay", None, density=0.8)
def _(s):
    """Odcinek nabrzeża 12 m: licowany kamieniem, z krawężnikiem, polerami i odbojnicami. Wierzch w z = 0."""
    y0, y1 = -9, 24
    s.add([(-6, y0, 0), (6, y0, 0), (6, y1, 0), (-6, y1, 0)], [(0, 1, 2, 3)], PAVING)
    s.add([(-6, y1, -4.5), (6, y1, -4.5), (6, y1, 0.0), (-6, y1, 0.0)], [(1, 0, 3, 2)], STONE)
    s.box((0, y1 - 0.25, 0.1), (12, 0.7, 0.26), STONE, bottom=False)
    for x in (-3.5, 3.5):
        s.tube((x, y1 - 1.0, 0), (x, y1 - 1.0, 0.5), 0.17, 0.2, DARK, 8)
        s.tube((x, y1 - 1.0, 0.5), (x, y1 - 1.0, 0.62), 0.28, 0.26, DARK, 8)
        s.box((x - 1.6, y1 + 0.12, -1.5), (0.3, 0.26, 2.9), TIMBER)


@shape("quay_end", None, density=0.8)
def _(s):
    s.add([(0, -9, -4.5), (0, 24, -4.5), (0, 24, 0), (0, -9, 0)], [(0, 1, 2, 3)], STONE)


@shape("pier", None, density=0.9)
def _(s):
    """Przęsło pomostu 9 m na palach; wierzch w z = 0."""
    s.box((0, 0, -0.08), (4.0, 9.0, 0.16), DECK)
    for x in (-1.5, 1.5):
        s.box((x, 0, -0.32), (0.22, 9.0, 0.3), TIMBER)
        s.box((1.95 * (1 if x > 0 else -1), 0, 0.08), (0.14, 9.0, 0.14), TIMBER)
    for y in (-2.25, 2.25):
        s.box((0, y, -0.55), (4.1, 0.26, 0.24), TIMBER)
        for x in (-1.75, 1.75):
            s.tube((x * 1.08, y, -4.5), (x, y, 0.75 if y > 0 else -0.1), 0.17, 0.15, TIMBER, 6)


@shape("warehouse", (5, 8))
def _(s):
    s.gable((0, 0, 0), (10, 16, 4.2), 2.3, REDWOOD, SHEET, foot=0.3)
    s.box((0, -8.06, 1.7), (3.2, 0.1, 3.4), WALL)
    s.box((5.06, 0, 1.6), (0.1, 3.0, 3.2), WALL)
    s.box((-5.06, 0, 1.6), (0.1, 3.0, 3.2), WALL)
    for y in (-5.2, 5.2):
        window(s, (5.03, y, 2.5), 1.2, 0.9, "x")
        window(s, (-5.03, y, 2.5), 1.2, 0.9, "x")
    s.box((0, -8.4, 5.7), (0.25, 1.2, 0.25), TIMBER)  # wysięgnik nad wrotami


def house(s, w, d, h, rise, wall, chimney):
    s.gable((0, 0, 0), (w, d, h), rise, wall, TILES)
    s.box((0, 0, -SKIRT / 2), (w + 0.3, d + 0.3, SKIRT), STONE, bottom=False)
    s.box((0.4, -d / 2 - 0.04, 1.05), (1.0, 0.1, 2.1), TIMBER)
    for x in (-w * 0.3, w * 0.32):
        window(s, (x, -d / 2 - 0.02, 1.6), 0.9, 1.1, "y")
        window(s, (x, d / 2 + 0.02, 1.6), 0.9, 1.1, "y")
    for x in (-1, 1):
        for y in (-d * 0.25, d * 0.25):
            window(s, (x * (w / 2 + 0.02), y, 1.6), 0.9, 1.1, "x")
    s.box((w * 0.22, chimney, h + rise * 0.9), (0.7, 0.7, 1.9), STONE, bottom=False)


@shape("house", (3.6, 4.6), grounded=False)
def _(s):
    house(s, 7, 9, 2.9, 2.4, PLASTER, 2)


@shape("cottage", (3.0, 3.6), grounded=False)
def _(s):
    house(s, 5.8, 7, 2.5, 2.2, WHITE, -1.5)


@shape("crane", (1.6, 1.6))
def _(s):
    s.box((0, 0, 0.5), (3.0, 3.0, 1.0), STONE, bottom=False)
    s.tube((0, 0, 1.0), (0, 0, 7.6), 0.22, 0.16, GREY, 8)
    top, tip = (0, 0, 7.4), (0, 9.2, 8.6)
    for x in (-0.35, 0.35):
        s.tube((x, 0.2, 1.7), (x * 0.3, 9.2, 8.5), 0.09, 0.07, GREY, 5)
    for k in range(1, 7):
        t = k / 7
        w = 0.35 * (1 - 0.7 * t)
        s.tube((-w, 0.2 + 9 * t, 1.7 + 6.8 * t), (w, 0.2 + 9 * t, 1.7 + 6.8 * t), 0.045, 0.045, GREY, 4)
    s.tube(top, tip, 0.03, 0.03, DARK, 4)
    s.tube(tip, (0, 9.2, 3.2), 0.025, 0.025, DARK, 4)
    s.box((0, 9.2, 3.0), (0.25, 0.25, 0.45), DARK)
    s.box((0, -1.0, 2.0), (1.5, 1.5, 1.7), GREY)
    s.box((0, -1.0, 2.95), (1.7, 1.7, 0.16), SHEET)
    window(s, (0.76, -1.0, 2.2), 0.8, 0.7, "x")
    window(s, (-0.76, -1.0, 2.2), 0.8, 0.7, "x")


def hull(s, length, beam, height, draft, side, deck, sheer=0.35, inside=0.35):
    """Kadłub łodzi: rufa w +Y, dziób w −Y, linia wody w z = 0; pokład leży `inside` poniżej burty."""
    stations = np.linspace(0, 1, 9)
    outer, low = [], []
    for t in stations:  # 0 = rufa
        b = beam / 2 * (0.72 + 0.28 * math.sin(min(t * 2.2, 1) * math.pi / 2)) * (1 - max(t - 0.45, 0) ** 2 * 3.25)
        b = max(b, 0.03)
        y = length * (0.5 - t) - (0.5 * height * max(t - 0.85, 0) * 4)
        z = height * (1 + sheer * (2 * t - 0.8) ** 2)
        outer.append([(b, y, z), (b * 0.97, y, 0.12), (b * 0.6, y * 0.985, -draft), (-b * 0.6, y * 0.985, -draft), (-b * 0.97, y, 0.12), (-b, y, z)])
        low.append([(b, y, z), (b * 0.86, y, z), (b * 0.84, y, z - inside), (-b * 0.84, y, z - inside), (-b * 0.86, y, z), (-b, y, z)])
    for lo, hi, mat in ((0, 1, side), (1, 4, KEEL), (4, 5, side)):
        s.loft([r[lo : hi + 1] for r in outer][::-1], mat, closed=False, caps=(False, False))
    s.add(outer[0], [(5, 4, 1, 0)], side)
    for lo, hi, mat in ((0, 2, BOARD), (2, 3, deck), (3, 5, BOARD)):
        s.loft([r[lo : hi + 1] for r in low], mat, closed=False, caps=(False, False))
    s.add([low[0][i] for i in (1, 2, 3, 4)], [(0, 1, 2, 3)], BOARD)


@shape("fishing", None, grounded=False)
def _(s):
    hull(s, 11, 3.6, 1.15, 0.5, HULL, DECK, inside=0.4)
    s.box((0, 2.0, 1.75), (1.9, 2.5, 2.0), WHITE, bottom=False)
    s.box((0, 2.0, 2.82), (2.2, 2.9, 0.14), HULL)
    s.box((0, 0.73, 2.25), (1.6, 0.06, 0.6), GLASS)
    for x in (-0.96, 0.96):
        window(s, (x, 1.8, 2.25), 1.3, 0.55, "x")
    s.tube((0, -0.8, 0.7), (0, -0.8, 7.2), 0.09, 0.05, TIMBER, 6)
    s.tube((0, -0.8, 1.9), (0, -4.0, 4.6), 0.06, 0.04, TIMBER, 5)
    s.tube((0, -0.8, 7.0), (0, -5.4, 1.75), 0.015, 0.015, DARK, 3)
    s.tube((0, -0.8, 7.0), (0, 5.0, 1.5), 0.015, 0.015, DARK, 3)
    s.box((0.3, -2.2, 0.95), (1.1, 0.8, 0.5), WALL, (0, 0, 12), bottom=False)


@shape("dinghy", None, grounded=False)
def _(s):
    hull(s, 4.4, 1.6, 0.55, 0.2, BOARD, DECK, sheer=0.25, inside=0.38)
    for y in (-0.6, 0.5, 1.5):
        s.box((0, y, 0.42), (1.35, 0.26, 0.05), TIMBER)


@shape("coaster", None, grounded=False, density=0.75)
def _(s):
    """Mały statek przybrzeżny, 34 m."""
    hull(s, 34, 7.2, 2.6, 0.6, GREY, DECK, sheer=0.3, inside=0.7)
    s.box((0, 10.2, 3.6), (5.0, 7.5, 3.4), WHITE, bottom=False)
    s.box((0, 9.0, 6.2), (4.4, 3.6, 2.2), WHITE, bottom=False)
    s.box((0, 9.0, 7.4), (5.0, 4.2, 0.16), GREY)
    s.box((0, 7.18, 6.5), (3.9, 0.06, 0.8), GLASS)
    for x in (-1, 1):
        window(s, (2.22 * x, 9.0, 6.5), 2.6, 0.7, "x")
        for y in (8.2, 10.2, 12.2):
            window(s, (2.52 * x, y, 3.9), 0.6, 0.6, "x")
    s.tube((0, 12.0, 5.2), (0, 12.5, 9.0), 0.75, 0.7, DARK, 10)
    s.tube((0, 12.33, 7.7), (0, 12.42, 8.4), 0.76, 0.75, RED, 10)
    for y in (1.8, -6.2):  # luki ładowni pod plandeką
        s.box((0, y, 2.45), (4.2, 5.6, 1.0), TARP, top=(0.94, 0.96), bottom=False)
    s.tube((0, -2.2, 1.8), (0, -2.2, 11.0), 0.2, 0.12, BOARD, 7)
    s.tube((0, -2.2, 3.2), (0.4, 3.4, 8.0), 0.09, 0.07, BOARD, 5)
    s.tube((0, -2.2, 3.2), (-0.4, -7.6, 8.2), 0.09, 0.07, BOARD, 5)
    s.tube((0, -2.2, 10.9), (0, -15.8, 4.6), 0.025, 0.025, DARK, 3)
    s.tube((0, -2.2, 10.9), (0, 9.0, 7.5), 0.025, 0.025, DARK, 3)


@shape("lamp", (0.2, 0.2))
def _(s):
    s.tube((0, 0, -0.2), (0, 0, 4.2), 0.07, 0.05, DARK, 5)
    s.tube((0, 0, 4.2), (0, 0.8, 4.5), 0.04, 0.04, DARK, 4)
    s.tube((0, 0.8, 4.2), (0, 0.8, 4.5), 0.24, 0.08, BOARD, 7)


# --- latarnia ---


@shape("lighthouse", (3.2, 3.2), grounded=False, density=0.8)
def _(s):
    s.lathe([(3.6, -SKIRT), (3.5, 0.6), (3.2, 0.7)], STONE, 20)
    s.lathe([(3.2, 0.7), (2.4, 0.71)], PAVING, 20)
    r = lambda z: 2.35 - 0.85 * z / 13.5
    for i in range(5):
        z0, z1 = 0.7 + 2.56 * i, 0.7 + 2.56 * (i + 1)
        s.lathe([(r(z0), z0), (r(z1), z1)], RED if i in (1, 3) else WHITE, 20)
    s.lathe([(1.5, 13.5), (2.15, 14.0), (2.2, 14.15)], STONE, 20)
    s.lathe([(2.2, 14.15), (0.9, 14.16)], PAVING, 20)
    for k in range(12):
        a = 2 * math.pi * k / 12
        s.box((2.08 * math.cos(a), 2.08 * math.sin(a), 14.65), (0.05, 0.05, 1.0), DARK)
    s.lathe([(2.05, 15.1), (2.11, 15.1), (2.11, 15.16), (2.05, 15.16)], DARK, 20)
    s.lathe([(1.12, 14.15), (1.12, 14.8)], WHITE, 12)
    s.lathe([(1.08, 14.8), (1.08, 16.4)], GLASS, 12)
    for k in range(6):
        a = 2 * math.pi * (k + 0.5) / 6
        s.box((1.1 * math.cos(a), 1.1 * math.sin(a), 15.6), (0.09, 0.09, 1.6), RED)
    s.lathe([(1.4, 16.35), (1.32, 16.5), (0.75, 17.2), (0.18, 17.5)], RED, 14, caps=(True, True))
    s.ball((0, 0, 17.65), (0.2, 0.2, 0.2), RED, 7, 5)
    s.box((0, -2.3, 1.75), (1.0, 0.35, 2.1), TIMBER)
    for z in (5.0, 9.5):
        s.box((0, -r(z) - 0.02, z), (0.55, 0.16, 0.95), GLASS)


@shape("wall", (0.4, 3.0))
def _(s):
    s.box((0, 0, 0.0), (0.55, 6.1, 2.4), STONE, bottom=False, top=(0.8, 1))


# --- skały ---


def rock(variant):
    r = np.random.default_rng(100 + variant)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1)
    shift = Vector(r.uniform(-50, 50, 3))
    stretch = Vector((r.uniform(0.9, 1.35), r.uniform(0.75, 1.0), r.uniform(0.7, 1.05)))
    cuts = [(Vector(r.normal(size=3)).normalized(), r.uniform(0.62, 0.85)) for _ in range(11)]
    for v in bm.verts:
        p = v.co.copy()
        for normal, limit in cuts:  # odłupane płaszczyzny
            over = p.dot(normal) - limit
            if over > 0:
                p -= normal * over
        p *= 1 + 0.16 * noise.noise(p * 1.7 + shift) + 0.07 * noise.noise(p * 4 + shift)
        v.co = Vector((p.x * stretch.x, p.y * stretch.y, p.z * stretch.z))
    s = Shape(f"rock{variant}", grounded=False, density=0.45, angle=38)
    bm.verts.index_update()
    s.add([v.co * 3 for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces], ROCK)  # 3 m promienia: skala wzoru
    s.footprint = None
    bm.free()
    shapes[s.name] = s


ROCKS = 5
for i in range(ROCKS):
    rock(i)

print("INFO rodzaje:", len(shapes))
models = {}
for i, (name, s) in enumerate(shapes.items()):
    o = s.build()
    o.name = o.data.name = f"wzor_{name}"  # nazwy miejsc należą do węzłów w pliku
    if name.startswith("rock"):
        decimate(o, 108)
        smooth(o, 42)
    o.location = (45 * (i % 8), 45 * (i // 8), 0)
    models[name] = o
gk.pack(list(models.values()), [shapes[n].density for n in models], 4, ATLAS_PX)

floors = []
for name, o in models.items():
    if shapes[name].grounded and name not in ("quay", "quay_end", "pier"):
        me = bpy.data.meshes.new("floor")
        me.from_pydata([(x, y, -0.01) for x, y in ((-20, -20), (20, -20), (20, 20), (-20, 20))], [], [(0, 1, 2, 3)])
        f = bpy.data.objects.new("floor", me)
        f.location = o.location
        bpy.context.scene.collection.objects.link(f)
        floors.append(f)
color, normal = gk.bake(list(models.values()), ATLAS_PX, 3.0)
for f in floors:
    bpy.data.objects.remove(f)
for o in models.values():
    o.location = (0, 0, 0)

# --- ustawianie --------------------------------------------------------------------------------------

placed = []  # do testu: rodzaj, środek, obrót, połowy boków, wysokość podstawy i rodzaj oparcia


class Site:
    def __init__(self, name, x, z, heading_deg):
        self.name = name
        a = math.radians(heading_deg)
        self.turn = math.atan2(-math.cos(a), -math.sin(a))
        self.origin = Vector((x, -z, 0))
        self.frame = Matrix.Translation(self.origin) @ Matrix.Rotation(self.turn, 4, "Z")
        self.objs = []

    def world(self, x, y):
        p = self.frame @ Vector((x, y, 0))
        return p.x, -p.y

    def ground(self, x, y):
        return drawn(*self.world(x, y))

    def corners(self, name, x, y, yaw, scale=1.0):
        w, d = shapes[name].footprint
        c, s = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
        return [self.ground(x + scale * (i * w * c - j * d * s), y + scale * (i * w * s + j * d * c)) for i in (-1, 0, 1) for j in (-1, 0, 1)]

    def put(self, name, x, y, yaw=0.0, z=None, scale=1.0, tint=None, on="ground"):
        """`z=None`: na gruncie (najniższy róg; na podmurówce najwyższy). `on` trafia do listy dla testu."""
        if z is None:
            h = self.corners(name, x, y, yaw, scale)
            z = max(max(h) - DUG_IN, sum(h) / len(h) + 0.15) if on == "skirt" else min(h)
        o = models[name].copy()
        o.data = o.data.copy()
        o.name = f"{self.name}_{name}"
        bpy.context.scene.collection.objects.link(o)
        o.matrix_world = Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.radians(yaw), 4, "Z") @ Matrix.Scale(scale, 4)
        k = rng.uniform(0.86, 1.0) if tint is None else tint
        gk.paint_vertices(o, np.full((len(o.data.vertices), 3), k))
        o.data.transform(o.matrix_world)
        o.matrix_world = Matrix()
        self.objs.append(o)
        if on in ("ground", "skirt"):
            gx, gz = self.world(x, y)
            corner = self.frame.to_3x3() @ (Matrix.Rotation(math.radians(yaw), 3, "Z") @ Vector((1, 0, 0)))
            w, d = shapes[name].footprint
            placed.append({"kind": name, "on": on, "x": round(gx, 2), "z": round(gz, 2), "y": round(z, 3), "axis": [round(corner.x, 4), round(-corner.y, 4)], "half": [round(w * scale, 2), round(d * scale, 2)]})
        return o


field = Site("airfield", 60, -3470, -86)  # +Y ku morzu, pas wzdłuż X
RUNWAY = (600, 21)  # połowy długości i szerokości
for x, yaw in ((-58, 3), (-34, -2)):
    field.put("hangar", x, -82, yaw + 180)
field.put("tower", 6, -58, 180)
field.put("windsock", 24, -52, 20)
for x, y, yaw in ((22, -78, 12), (32, -79, 6), (42, -78, -3), (27, -90, 9), (37, -91, 2), (47, -90, -6), (57, -86, 5), (62, -75, 40)):
    field.put("tent", x, y, yaw + 180)
for x, y, yaw in ((-2, -86, 4), (8, -88, -3)):
    field.put("hut", x, y, yaw + 180)
for x, yaw in ((-190, 6), (-150, -4), (128, 5), (172, -7)):
    field.put("pen", x, -58, yaw + 180)
for x, yaw in ((-190, 2), (-150, -9), (172, -3)):
    field.put("covered", x, -58.5, yaw + 180)
field.put("covered", -57, -80, 186)
for x, y, yaw in ((-18, -66, 65), (52, -62, 100), (-132, -47, 160)):
    field.put("truck", x, y, yaw)
field.put("tanker", -100, -62, 85)
field.put("tanker", 148, -44, 200)
for x, y, yaw in ((-96, -72, 0), (-93, -70, 40), (-99, -70, 75), (-90, -73, 10), (-176, -50, 20), (140, -52, 60), (-46, -71, 30)):
    field.put("drums", x, y, yaw)
for x, y, yaw in ((-24, -74, 10), (-21, -76, 50), (14, -70, 0), (50, -72, 25), (-162, -50, 70), (184, -48, 15), (-104, -76, 30)):
    field.put("crates", x, y, yaw)
for i in range(17):
    for side in (-1, 1):
        field.put("marker", (i / 8 - 1) * (RUNWAY[0] - 20), side * (RUNWAY[1] + 3), 0, tint=1)

QUAY_Z = 2.2
QUAY_Y1 = 24
port = Site("harbor", 644, 2269, 76)  # +Y w morze; stok rośnie ku −Y
for i in range(8):
    port.put("quay", -36 + 12 * i, 0, z=QUAY_Z, on="quay", tint=rng.uniform(0.92, 1))
port.put("quay_end", 54, 0, z=QUAY_Z, on="quay")
port.put("quay_end", -42, 15, 180, z=QUAY_Z, on="quay")
PIER_X, PIER_Z = -24, 1.75
for i in range(8):
    port.put("pier", PIER_X, QUAY_Y1 + 4.5 + 9 * i, z=PIER_Z, on="sea", tint=rng.uniform(0.9, 1))
for x in (-6.5, 6.5):
    port.put("pier", PIER_X + x, QUAY_Y1 + 70, 90, z=PIER_Z + 0.01, on="sea")
port.put("warehouse", 6, 8.6, 90, z=QUAY_Z, on="quay")
port.put("warehouse", 25, 8.2, 90, z=QUAY_Z, on="quay", tint=0.8)
port.put("crane", -8, 19.5, 0, z=QUAY_Z, on="quay")
port.put("house", 43, 6.5, 180, z=QUAY_Z, on="quay")
port.put("cottage", -34, 5.5, 180, z=QUAY_Z, on="quay", tint=0.9)
port.put("truck", -20, 12, 200, z=QUAY_Z, on="quay", tint=0.85)
for x, y, yaw in ((-27, 9.5, 20), (-24.5, 8.5, 14)):  # łodzie wyciągnięte na brzeg
    port.put("dinghy", x, y, yaw, z=QUAY_Z + 0.2, on="quay", tint=1)
# kalenice wzdłuż poziomic, żeby podmurówka nie rosła
for x, y, yaw, kind in ((-22, -20, 94, "house"), (-3, -30, 86, "cottage"), (14, -21, 90, "house"), (31, -32, 96, "cottage"), (49, -22, 82, "cottage"), (-38, -38, 100, "cottage"), (22, -46, 88, "house")):
    port.put(kind, x, y, yaw, on="skirt")
for x, y, yaw, kind in ((-14, 14, 20, "crates"), (-3, 17, 60, "crates"), (16, 17.5, 0, "crates"), (18.5, 18.5, 40, "drums"), (34, 18, 15, "drums"), (-30, 16, 70, "crates"), (36.5, 17, 50, "crates")):
    port.put(kind, x, y, yaw, z=QUAY_Z, on="quay")
port.put("truck", 1, 20, 95, z=QUAY_Z, on="quay")
port.put("crates", PIER_X + 0.8, 62, 15, z=PIER_Z, on="sea")
port.put("drums", PIER_X - 0.6, 90, 80, z=PIER_Z, on="sea")
for x in (-36, -12, 12, 38):
    port.put("lamp", x, 21.8, 0, z=QUAY_Z, on="quay", tint=1)
port.put("coaster", 17, 28.6, 90, z=0, on="sea", tint=1)
for x, y, yaw, k in ((PIER_X - 4.6, 47, 3, 1.0), (PIER_X + 4.8, 60, 181, 0.9), (PIER_X - 4.7, 76, -4, 0.82), (62, 88, 130, 0.95)):
    port.put("fishing", x, y, yaw, z=0, on="sea", tint=k)
for x, y, yaw in ((-37, 27, 80), (PIER_X + 3.6, 40, 5), (PIER_X + 3.5, 72, 170), (46, 26.5, 95), (PIER_X - 12, 95, 60)):
    port.put("dinghy", x, y, yaw, z=0, on="sea", tint=1)

cape = Site("lighthouse", -2470, 1885, 131)  # +Y w morze
cape.put("lighthouse", 4, 12, 180, on="skirt", tint=1)
cape.put("cottage", -11, 2, 160, on="skirt", tint=1)
for x, y, yaw in ((-4, 26, 90), (2, 26, 90), (8, 26, 90), (12.6, 23.6, 66), (-8.7, 24.4, -68)):
    cape.put("wall", x, y, yaw)
cape.put("crates", -5, 5, 20)
cape.put("drums", -16.5, 5, 70)


def boulder(site, x, y, size, z=None):
    """Skała zagłębiona w grunt albo w wodę; dół ciemny od wody."""
    ground = site.ground(x, y)
    variant = f"rock{rng.integers(ROCKS)}"
    o = models[variant].copy()
    o.data = o.data.copy()
    bpy.context.scene.collection.objects.link(o)
    turn = Matrix.Rotation(rng.uniform(0, 6.28), 4, "Z") @ Matrix.Rotation(rng.uniform(-0.35, 0.35), 4, "X")
    o.data.transform(turn @ Matrix.Diagonal((size / 3, size / 3, size / 3 * rng.uniform(0.75, 1.1), 1)))
    v = gk.coords(o)
    height = v[:, 2].max()
    base = z if z is not None else max(ground, -0.25 * size)
    v += (x, y, base + height * rng.uniform(-0.25, 0.05))
    o.data.vertices.foreach_set("co", v.ravel())
    wet = smoothstep(1.3, 0.5, v[:, 2])
    k = rng.uniform(0.78, 1.0) * (1 - 0.55 * wet)
    gk.paint_vertices(o, np.stack([k, k, k * (1 - 0.06 * wet)], 1))
    site.objs.append(o)
    low = float(v[:, 2].min())
    gx, gz = site.world(x, y)
    placed.append({"kind": "rock", "on": "rock", "x": round(gx, 2), "z": round(gz, 2), "y": round(low, 3), "top": round(float(v[:, 2].max()), 3)})


# falochron osłaniający port
for i in range(26):
    t = i / 25
    boulder(port, 58 + 9 * math.sin(t * 2.2) + rng.uniform(-1.8, 1.8), 12 + 62 * t + rng.uniform(-1.5, 1.5), rng.uniform(3.2, 4.8), z=0.3)
for _ in range(9):
    boulder(cape, rng.uniform(-48, 48), rng.uniform(30, 52), rng.uniform(1.8, 4.4))

rocks = []
for name, x, z, heading, spread, count in (
    ("rocks_west", -2800, -240, 180, 130, 15),
    ("rocks_east", 3040, -120, 0, 150, 15),
    ("rocks_bay", -1000, 2160, 90, 110, 13),
    ("rocks_south", -2060, -2100, 200, 110, 12),
):
    site = Site(name, x, z, heading)
    made = 0
    for _ in range(4000):
        if made == count:
            break
        px, py = rng.normal(0, spread * 0.5), rng.uniform(-260, 260)
        if -7 < site.ground(px, py) < 3.5:
            boulder(site, px, py, min(2.2 + rng.exponential(2.2), 9))
            made += 1
    if made < count:
        raise SystemExit(f"{name}: brzeg poza zasięgiem")
    rocks.append(site)

# --- nakładki na grunt: pas startowy, ścieżki, cienie --------------------------------------------------


def patch(site, name, rect, uv_rect, steps=(), deck=None):
    """Kawałek rysowanego terenu przycięty do prostokąta w układzie miejsca; `deck` = (prostokąt, wysokość) nabrzeża."""
    x0, y0, x1, y1 = rect
    inv = site.frame.inverted()
    bm = bmesh.new()
    pts = [site.world(x, y) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
    lo = [int((min(p[i] for p in pts) + HALF) / STEP) for i in (0, 1)]
    hi = [int((max(p[i] for p in pts) + HALF) / STEP) + 1 for i in (0, 1)]
    vert = {}
    for iz in range(lo[1], hi[1] + 1):
        for ix in range(lo[0], hi[0] + 1):
            vert[ix, iz] = bm.verts.new(inv @ Vector((ix * STEP - HALF, -(iz * STEP - HALF), nodes[iz, ix])))
    for iz in range(lo[1], hi[1]):
        for ix in range(lo[0], hi[0]):
            a, b, c, d = vert[ix, iz], vert[ix + 1, iz], vert[ix, iz + 1], vert[ix + 1, iz + 1]
            bm.faces.new((a, c, b))
            bm.faces.new((b, c, d))

    def clip(co, no):
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no, clear_outer=True)

    for co, no in (((x0, 0, 0), (-1, 0, 0)), ((x1, 0, 0), (1, 0, 0)), ((0, y0, 0), (0, -1, 0)), ((0, y1, 0), (0, 1, 0))):
        clip(co, no)
    if deck:  # grunt widać tylko ponad nabrzeżem i wodą
        clip((0, 0, deck[1]), (0, 0, -1))
        bx0, by0, bx1, by1 = deck[0]
        bm.faces.new([bm.verts.new((x, y, deck[1] + 0.01)) for x, y in ((bx0, by0), (bx1, by0), (bx1, by1), (bx0, by1))])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    uv = me.uv_layers.new(name="atlas")
    (u0, v0), (u1, v1) = uv_rect
    for l in me.loops:
        p = me.vertices[l.vertex_index].co
        uv.data[l.index].uv = (u0 + (p.x - x0) / (x1 - x0) * (u1 - u0), v0 + (p.y - y0) / (y1 - y0) * (v1 - v0))
    smooth(o, 180)
    return o


def shadows(site, receiver, rect, px):
    """Ile słońca i nieba dociera do gruntu przy obiektach (1 = tyle, ile bez nich); rzut z góry."""
    sc = bpy.context.scene
    cam = bpy.data.objects.new("rzut", bpy.data.cameras.new("rzut"))
    sun = bpy.data.objects.new("rzut_slonce", bpy.data.lights.new("rzut_slonce", "SUN"))
    white = bpy.data.materials.new("rzut")
    white.use_nodes = True
    white.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (1, 1, 1, 1)
    receiver.data.materials.append(white)
    x0, y0, x1, y1 = rect
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = max(x1 - x0, y1 - y0)
    cam.data.clip_end = 500
    cam.location = ((x0 + x1) / 2, (y0 + y1) / 2, 200)
    local = site.frame.to_3x3().inverted() @ SUN
    sun.rotation_euler = local.to_track_quat("Z", "Y").to_euler()
    sun.data.angle = 0.02
    for o in (cam, sun):
        sc.collection.objects.link(o)
    sky = bpy.data.worlds.new("rzut")
    sky.use_nodes = True
    sc.world, sc.camera = sky, cam
    sc.cycles.max_bounces = 0
    sc.cycles.use_denoising = True
    sc.view_settings.view_transform = "Raw"
    sc.render.resolution_x, sc.render.resolution_y = px
    sc.render.image_settings.file_format = "OPEN_EXR"
    hidden = [o for o in sc.objects if o.type == "MESH" and o not in site.objs and o is not receiver]
    for o in hidden:
        o.hide_render = True
    layers = {}
    for kind, sun_w, sky_w, samples in (("sun", math.pi, 0, 64), ("sky", 0, 1, 64)):
        for with_objs in (True, False):
            for o in site.objs:
                o.visible_camera = False
                o.hide_render = not with_objs
            sun.data.energy = sun_w
            sky.node_tree.nodes["Background"].inputs[1].default_value = sky_w
            sky.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1)
            sc.cycles.samples = samples
            sc.render.filepath = os.path.join(work, "rzut.exr")
            bpy.ops.render.render(write_still=True)
            img = bpy.data.images.load(sc.render.filepath)
            a = np.empty(px[0] * px[1] * 4, np.float32)
            img.pixels.foreach_get(a)
            bpy.data.images.remove(img)
            layers[kind, with_objs] = a.reshape(px[1], px[0], 4)[..., 0]
    for o in site.objs:
        o.visible_camera = True
        o.hide_render = False
    for o in hidden:
        o.hide_render = False
    for o in (cam, sun):
        bpy.data.objects.remove(o)
    ratio = lambda k: np.clip(layers[k, True] / np.maximum(layers[k, False], 0.02), 0, 1)
    return np.where(layers["sun", False] > 0.02, ratio("sun"), 1), np.where(layers["sky", False] > 0.02, ratio("sky"), 1)


def compose(paint, cover, sun, sky):
    """Warstwa farby o kryciu `cover`, a na niej cień jako czerń: tyle, ile światła zabierają obiekty."""
    light = (0.7 * sky + 1.8 * 0.42 * sun) / (0.7 + 1.8 * 0.42)  # udział nieba i słońca na płaskim gruncie
    dark = np.clip(1 - light ** 0.75, 0, 0.8)
    alpha = 1 - (1 - cover) * (1 - dark)
    rgb = paint * (cover * (1 - dark) / np.maximum(alpha, 1e-3))[..., None]
    return np.concatenate([to_srgb(rgb), alpha[..., None]], -1).astype(np.float32)


def fade_edges(a, m):
    """Krycie do zera przy brzegu nakładki, żeby filtrowanie nie pokazało prostej krawędzi."""
    h, w = a.shape[:2]
    y, x = np.minimum(np.arange(h), np.arange(h)[::-1]), np.minimum(np.arange(w), np.arange(w)[::-1])
    a[..., 3] *= np.clip((y - 1) / m, 0, 1)[:, None] * np.clip((x - 1) / m, 0, 1)[None, :]
    return a


# atlas nakładek 4096 × 1024: u góry lotnisko, na dole port i latarnia
DW, DH = 4096, 1024
decal = np.zeros((DH, DW, 4), np.float32)
FIELD_RECT, FIELD_PX = (-625.0, -112.0, 625.0, 44.0), (4096, 500)
PORT_RECT, PORT_PX = (-60.0, -70.0, 70.0, 24.0), (720, 520)
CAPE_RECT, CAPE_PX = (-40.0, -20.0, 40.0, 40.0), (680, 510)
uv = lambda x, y, size: ((x / DW, y / DH), ((x + size[0]) / DW, (y + size[1]) / DH))
sc = bpy.context.scene

field_decal = patch(field, "airfield_decal", FIELD_RECT, uv(0, DH - FIELD_PX[1], FIELD_PX))
port_decal = patch(port, "harbor_decal", PORT_RECT, uv(0, 0, PORT_PX), deck=((-42, -9, 54, 23.4), QUAY_Z))
cape_decal = patch(cape, "lighthouse_decal", CAPE_RECT, uv(760, 0, CAPE_PX))


def grid(rect, px):
    x = np.linspace(rect[0], rect[2], px[0], endpoint=False) + (rect[2] - rect[0]) / px[0] / 2
    y = np.linspace(rect[1], rect[3], px[1], endpoint=False) + (rect[3] - rect[1]) / px[1] / 2
    return np.meshgrid(x, y)


def road(X, Y, points, width, rough, soft=1.2):
    """Krycie ścieżki wzdłuż łamanej, z postrzępionym brzegiem."""
    best = np.full(X.shape, 1e9)
    for (ax, ay), (bx, by) in zip(points, points[1:]):
        dx, dy = bx - ax, by - ay
        t = np.clip(((X - ax) * dx + (Y - ay) * dy) / (dx * dx + dy * dy), 0, 1)
        best = np.minimum(best, np.hypot(X - ax - t * dx, Y - ay - t * dy))
    return 1 - smoothstep(width - soft, width + soft, best + (rough - 0.5) * 3)


def ruts(X, Y, points, spacing):
    """Dwie koleiny wzdłuż łamanej."""
    best = np.full(X.shape, 1e9)
    for (ax, ay), (bx, by) in zip(points, points[1:]):
        dx, dy = bx - ax, by - ay
        t = np.clip(((X - ax) * dx + (Y - ay) * dy) / (dx * dx + dy * dy), 0, 1)
        best = np.minimum(best, np.hypot(X - ax - t * dx, Y - ay - t * dy))
    return np.exp(-(((best - spacing) / 0.45) ** 2))


# lotnisko: ubity pas z koleinami, drogi kołowania i plac przed hangarami
X, Y = grid(FIELD_RECT, FIELD_PX)
rough, fine = gk.value_noise(X.shape, 26, rng), gk.value_noise(X.shape, 5, rng, 3)
wide = gk.value_noise(X.shape, 170, rng)
edge = lambda d, soft: smoothstep(-soft, soft, d + (rough - 0.5) * 6)
strip = np.minimum(edge(RUNWAY[1] - np.abs(Y), 1.4), edge(RUNWAY[0] - np.abs(X), 4))
TAXI = [
    [(-530, 0), (-505, -30), (-460, -38), (-190, -38), (-150, -38), (-100, -44), (-46, -52), (6, -44), (60, -44), (128, -38), (172, -38), (460, -38), (505, -30), (530, 0)],
    [(-190, -38), (-190, -60)], [(-150, -38), (-150, -60)], [(128, -38), (128, -60)], [(172, -38), (172, -60)], [(-46, -52), (-46, -4)],
]
taxi = np.maximum.reduce([road(X, Y, t, 5.5, rough) for t in TAXI])
apron = np.minimum(edge(15 - np.abs(Y + 64), 2), edge(34 - np.abs(X + 46), 3))
trail = np.maximum.reduce([road(X, Y, t, 1.9, rough, 0.8) for t in ([(-100, -46), (-98, -68)], [(20, -46), (26, -68), (60, -68), (64, -82)], [(4, -50), (4, -80)], [(26, -68), (26, -100), (60, -98)])])
worn = np.maximum.reduce([strip * 0.92, taxi * 0.85, apron * 0.8, trail * 0.62])
cover = worn * (0.74 + 0.3 * rough)
light_soil, dark_soil = np.array(srgb(178, 156, 118)), np.array(srgb(124, 104, 74))
mix = np.clip(0.3 + 0.75 * (wide - 0.5) + 0.7 * (fine - 0.5), 0, 1)
tracks = np.zeros(X.shape)
for _ in range(44):  # ślady startów i lądowań: długie, prawie równoległe do osi
    y, slope, a, b = rng.normal(0, 6), rng.normal(0, 0.012), rng.uniform(-580, 250), rng.uniform(150, 600)
    line = y + slope * (X - a)
    on = smoothstep(a, a + 40, X) * (1 - smoothstep(a + b - 60, a + b, X))
    for w in (-0.95, 0.95):
        tracks = np.maximum(tracks, 0.65 * on * np.exp(-(((Y - line - w) / 0.32) ** 2)))
for t in TAXI:
    tracks = np.maximum(tracks, 0.55 * ruts(X, Y, t, 1.1) * (0.5 + rough))
oil = np.zeros(X.shape)
for x, y in ((-58, -70), (-34, -70), (-190, -52), (-150, -52), (172, -52), (-100, -58), (-40, -60), (-20, -62)):
    oil = np.maximum(oil, 0.6 * np.exp(-(((X - x) / 2.6) ** 2 + ((Y - y) / 2.0) ** 2)) * (0.6 + rough))
paint = light_soil * (1 - mix[..., None]) + dark_soil * mix[..., None]
paint = paint * (1 - 0.42 * tracks - 0.6 * oil)[..., None]
cross = np.zeros(X.shape)  # białe znaki progów pasa
for x in (-RUNWAY[0] + 20, RUNWAY[0] - 20):
    for y in (-10, 0, 10):
        cross = np.maximum(cross, (np.abs(X - x) < 6) * (np.abs(Y - y) < 1.1) * (0.6 + 0.4 * fine))
paint = paint * (1 - cross[..., None]) + np.array(srgb(222, 216, 198)) * cross[..., None]
sun, sky = shadows(field, field_decal, FIELD_RECT, FIELD_PX)
decal[DH - FIELD_PX[1] :, :] = fade_edges(compose(paint, np.clip(cover, 0, 1), sun, sky), 6)

# port: ścieżka między domami na stoku, cienie na nabrzeżu i zboczu
X, Y = grid(PORT_RECT, PORT_PX)
rough = gk.value_noise(X.shape, 30, rng)
PATHS = [[(-34, -8), (-29, -14), (-8, -15), (4, -14), (22, -15), (40, -15), (56, -16)], [(4, -14), (5, -24), (2, -38), (12, -39), (30, -40)], [(-29, -14), (-33, -26), (-34, -32)], [(40, -15), (40, -26), (36, -38), (30, -40)]]
path = np.maximum.reduce([road(X, Y, t, 1.5, rough, 0.7) for t in PATHS]) * (Y < -4)
yards = np.zeros(X.shape)
for o in placed:
    if o["on"] == "skirt" and o["z"] > 2000:
        p = port.frame.inverted() @ Vector((o["x"], -o["z"], 0))
        yards = np.maximum(yards, 1 - smoothstep(5.0, 8.0, np.hypot(X - p.x, (Y - p.y) * 0.9) + (rough - 0.5) * 4))
cover = np.maximum(path * 0.85, yards * 0.6)
paint = np.array(srgb(158, 138, 104)) * (0.75 + 0.4 * rough)[..., None]
sun, sky = shadows(port, port_decal, PORT_RECT, PORT_PX)
decal[: PORT_PX[1], : PORT_PX[0]] = fade_edges(compose(paint, cover, sun, sky), 4)

X, Y = grid(CAPE_RECT, CAPE_PX)
rough = gk.value_noise(X.shape, 40, rng)
cover = np.maximum(road(X, Y, [(4, 9), (-3, 4), (-9, -4), (-12, -20)], 1.1, rough, 0.7), 0.7 * (1 - smoothstep(5.5, 8.5, np.hypot(X - 4, Y - 12) + 3 * (rough - 0.5)))) * 0.8
paint = np.array(srgb(168, 150, 116)) * (0.75 + 0.4 * rough)[..., None]
sun, sky = shadows(cape, cape_decal, CAPE_RECT, CAPE_PX)
decal[: CAPE_PX[1], 760 : 760 + CAPE_PX[0]] = fade_edges(compose(paint, cover, sun, sky), 4)

# --- scalenie i eksport ------------------------------------------------------------------------------

final = gk.final_material("ground", gk.image("ground_color", color), gk.image("ground_normal", normal, "Non-Color"))
overlay = gk.final_material("decal", gk.image("ground_decal", decal), alpha=True)
exported = []
for site in (field, port, cape, *rocks):
    gk.select_only(*site.objs)
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = site.name
    gk.clean(o, final)
    o.matrix_world = site.frame
    exported.append(o)
    print("INFO", site.name, gk.tri_count(o), "trójkątów")
for site, o in ((field, field_decal), (port, port_decal), (cape, cape_decal)):
    gk.clean(o, overlay)
    o.matrix_world = site.frame
    exported.append(o)
print("INFO razem", sum(gk.tri_count(o) for o in exported), "trójkątów,", len(exported), "draw calli")
for o in models.values():
    o.hide_render = True
gk.export(exported, os.path.join(OUT, "ground-v1.glb"))
with open(os.path.join(OUT, "ground.json"), "w", encoding="utf8", newline="\n") as f:
    rows = ",\n".join("    " + json.dumps(p) for p in placed)
    f.write('{\n  "key": "%s",\n  "skirtM": %s,\n  "placed": [\n%s\n  ]\n}\n' % (meta["key"], SKIRT, rows))

if args.preview:
    os.makedirs(args.preview, exist_ok=True)
    sc.render.image_settings.file_format = "PNG"
    gk.image("p", color).save_render(os.path.join(args.preview, "ground-atlas.png"))
    back = np.concatenate([decal[..., :3] * decal[..., 3:] + np.array([0.62, 0.52, 0.38]) * (1 - decal[..., 3:]), np.ones((DH, DW, 1), np.float32)], -1)
    gk.image("d", back).save_render(os.path.join(args.preview, "ground-decal.png"))
    me = bpy.data.meshes.new("wyspa")
    ax = np.arange(N) * STEP - HALF
    me.from_pydata([(ax[i], -ax[j], nodes[j, i]) for j in range(N) for i in range(N)], [], [t for j in range(N - 1) for i in range(N - 1) for a in (j * N + i,) for t in ((a, a + N, a + 1), (a + 1, a + N, a + N + 1))])
    land = bpy.data.objects.new("wyspa", me)
    land.location.z = -0.03
    sand = bpy.data.materials.new("piasek")
    sand.use_nodes = True
    sand.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.32, 0.25, 0.15, 1)
    me.materials.append(sand)
    wm = bpy.data.meshes.new("morze")
    wm.from_pydata([(-6000, -6000, 0), (6000, -6000, 0), (6000, 6000, 0), (-6000, 6000, 0)], [], [(0, 1, 2, 3)])
    sea = bpy.data.objects.new("morze", wm)
    blue = bpy.data.materials.new("morze")
    blue.use_nodes = True
    blue.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.02, 0.07, 0.11, 1)
    wm.materials.append(blue)
    for o in (land, sea):
        bpy.context.scene.collection.objects.link(o)
    sc.cycles.max_bounces = 3
    for name, site, eye, target, fov in (
        ("lotnisko", field, (60, 60, 60), (-30, -70, 9), 55),
        ("hangary", field, (0, -30, 22), (-40, -80, 10), 55),
        ("stojanki", field, (-120, -20, 22), (-175, -60, 10), 50),
        ("port", port, (-70, 120, 50), (5, 5, 5), 50),
        ("nabrzeze", port, (-30, 60, 16), (10, 10, 4), 60),
        ("domy", port, (70, 40, 40), (10, -20, 12), 50),
        ("latarnia", cape, (-30, 60, 22), (0, 8, 12), 50),
        ("skaly", rocks[0], (60, 160, 30), (0, 0, 0), 50),
    ):
        if args.views and name not in args.views.split(","):
            continue
        gk.preview(os.path.join(args.preview, f"g-{name}.png"), site.frame @ Vector(eye), site.frame @ Vector(target), fov)
