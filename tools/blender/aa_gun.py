"""Stanowisko przeciwlotnicze (docs/grafika-v2-blender.md, etap G6): krąg z kamieni i worków, podwójny karabin na
obrotowej podstawie, strzelec oraz wersja zniszczona.

    blender --background --python-exit-code 1 --python tools/blender/aa_gun.py [-- --preview <katalog>]

Wynik: `assets/models/ground/aa-gun-v1.glb`. Węzły `aa_base`, `aa_yaw` (obrót wokół pionu), `aa_guns` (początek na osi
podniesienia luf) i `aa_wreck`, każdy z sufiksem `_lod0/1`; w spoczynku lufy patrzą w +Z gry (−Y Blendera). Oś luf leży
na wysokości `EMPLACEMENT_MUZZLE_HEIGHT_M`, więc smugacze lecą dokładnie wzdłuż luf w każdym kierunku.
"""

import argparse
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import groundkit as gk  # noqa: E402
from groundkit import Shape, material  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
OUT = os.path.join(ROOT, "assets", "models", "ground", "aa-gun-v1.glb")
ap = argparse.ArgumentParser()
ap.add_argument("--preview")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
os.makedirs(os.path.dirname(OUT), exist_ok=True)

ATLAS_PX = 1024
AXIS_Z = 2.6  # EMPLACEMENT_MUZZLE_HEIGHT_M
FLOOR_Z = 1.2  # nad najwyższym punktem stoku wewnątrz kręgu
DEPTH = 3.2  # mur schodzi tak głęboko pod środek, żeby nie wisiał od strony doliny
ENTRY = (62, 118)  # przejście w kręgu [°]; +Y, czyli za plecami strzelca

bpy.ops.wm.read_homefile(use_empty=True)
rng = np.random.default_rng(7)

STONE = material("stone", (128, 121, 106), (88, 84, 74), scale=2, bump=0.05, pattern=("stone", None), pitch=0.42, gap=0.09, dirt=0.3)
BAG = material("bag", (168, 150, 112), (134, 118, 84), scale=5, bump=0.012, dirt=0.3)
PLANK = material("plank", (140, 116, 84), (98, 80, 58), scale=5, bump=0.015, pattern=("planks", "x"), pitch=0.22, gap=0.08)
EARTH = material("earth", (128, 106, 74), (96, 80, 56), scale=3, bump=0.03)
CRATE = material("crate", (104, 104, 66), (82, 84, 52), scale=6, bump=0.01, pattern=("planks", "z"), pitch=0.13, gap=0.07)
PAINT = material("paint", (102, 100, 72), (84, 83, 58), scale=6, dirt=0.3, streaks=0.2)
# ciemne barwy ciepłe z zapasem: światło nieba jest niebieskie, a tone mapping nasyca cienie
STEEL = material("steel", (88, 79, 67), (64, 57, 48), scale=12, bump=0.002, dirt=0.25)
BRASS = material("brass", (190, 150, 74), (150, 112, 52), scale=20)
CLOTH = material("cloth", (124, 112, 80), (102, 92, 64), scale=9, bump=0.008, dirt=0.2)
SKIN = material("skin", (196, 148, 118), (180, 130, 102), scale=9, dirt=0.1)
LEATHER = material("leather", (74, 54, 38), (54, 40, 30), scale=9)
HELMET = material("helmet", (96, 94, 66), (80, 80, 56), scale=9)


def sandbag(s, angle, radius, z, turn=0.0, size=(0.6, 0.34, 0.17)):
    """Worek wzdłuż obwodu; bez spodu."""
    length, depth, height = (d * rng.uniform(0.93, 1.07) for d in size)
    a = math.radians(angle)
    m = Matrix.Translation((radius * math.cos(a), radius * math.sin(a), z)) @ Matrix.Rotation(a + math.pi / 2 + turn, 4, "Z")
    rings = []
    for x, k in ((-0.5, 0.45), (-0.34, 1), (0.34, 1), (0.5, 0.45)):
        rings.append([m @ Vector((x * length, y * depth * k, h * height * (0.35 + 0.65 * k))) for y, h in ((0.46, 0), (0.5, 0.45), (0.3, 1), (-0.3, 1), (-0.5, 0.45), (-0.46, 0))])
    faces = [(6 * i + j, 6 * i + j + 1, 6 * i + j + 7, 6 * i + j + 6) for i in range(3) for j in range(5)]
    s.add([p for ring in rings for p in ring], faces + [tuple(range(5, -1, -1)), tuple(range(18, 24))], BAG)


def base(lod):
    s = Shape(f"aa_base_lod{lod}", density=1.0 if lod == 0 else 0.45)
    n = 26 if lod == 0 else 12
    # mur oporowy: pochyły, z nierówną koroną
    s.lathe([(4.7, -DEPTH), (4.05, 0.0), (3.72, FLOOR_Z), (3.62, FLOOR_Z + 0.12)], STONE, n)
    s.lathe([(3.62, FLOOR_Z + 0.12), (2.75, FLOOR_Z + 0.1)], EARTH, n)
    s.lathe([(2.75, FLOOR_Z + 0.1), (2.75, FLOOR_Z)], PLANK, n)
    s.add([(2.75 * math.cos(2 * math.pi * i / n), 2.75 * math.sin(2 * math.pi * i / n), FLOOR_Z) for i in range(n)], [tuple(range(n))], PLANK)
    if lod:
        for r0, z0, z1 in ((3.42, 0.1, 0.62),):
            arc = (ENTRY[1], ENTRY[0] + 360)
            s.lathe([(r0, FLOOR_Z + z0), (r0 - 0.03, FLOOR_Z + z1), (r0 - 0.35, FLOOR_Z + z1), (r0 - 0.4, FLOOR_Z + z0)], BAG, 14, arc=arc)
        s.tube((0, 0, FLOOR_Z), (0, 0, FLOOR_Z + 0.95), 0.3, 0.12, PAINT, 5, caps=(False, False))
        s.box((-1.7, -0.9, FLOOR_Z + 0.2), (0.7, 0.9, 0.4), CRATE, (0, 0, 25), bottom=False)
        return s
    for layer, (radius, count) in enumerate(((3.32, 34), (3.29, 34), (3.26, 33))):
        for i in range(count):
            angle = (i + 0.5 * (layer % 2)) * 360 / count
            if ENTRY[0] - 3 * (2 - layer) < angle < ENTRY[1] + 3 * (2 - layer):
                continue
            sandbag(s, angle, radius + rng.uniform(-0.03, 0.03), FLOOR_Z + 0.11 + layer * 0.165, rng.uniform(-0.06, 0.06))
    # stojak: rozstawione nogi i słup
    s.tube((0, 0, FLOOR_Z), (0, 0, FLOOR_Z + 0.95), 0.15, 0.1, PAINT, 10, caps=(False, False))
    for k in range(3):
        a = math.radians(30 + 120 * k)
        s.tube((0.85 * math.cos(a), 0.85 * math.sin(a), FLOOR_Z + 0.05), (0, 0, FLOOR_Z + 0.55), 0.06, 0.05, PAINT, 6)
    for x, y, r, z in ((-1.75, -0.95, 25, 0), (-1.62, -1.3, 32, 0), (-1.72, -1.05, 12, 0.34), (1.9, -0.6, -60, 0), (1.5, 1.35, 20, 0)):
        s.box((x, y, FLOOR_Z + 0.17 + z), (0.72, 0.36, 0.33), CRATE, (0, 0, r), bottom=False)
    s.box((1.95, -1.05, FLOOR_Z + 0.03), (0.6, 0.35, 0.06), BRASS, (0, 0, -50), top=(0.5, 0.5), bottom=False)  # łuski
    for k in range(3):  # skrzynka z zapasowymi bębnami
        s.tube((-0.9 + 0.36 * k, -1.95, FLOOR_Z), (-0.9 + 0.36 * k, -1.95, FLOOR_Z + 0.12), 0.16, 0.16, STEEL, 9, caps=(False, True))
    # próg w przejściu, od strony stoku
    s.box((0, 3.2, FLOOR_Z + 0.06), (1.7, 1.0, 0.2), PLANK, bottom=False)
    return s


def yaw(lod):
    s = Shape(f"aa_yaw_lod{lod}", grounded=False, density=1.0 if lod == 0 else 0.5)
    top = FLOOR_Z + 0.95
    if lod:
        s.box((0, 0, top + 0.2), (0.66, 0.3, 0.45), PAINT)
        s.box((0, 0.92, FLOOR_Z + 0.42), (0.34, 0.26, 0.84), CLOTH, bottom=False)
        s.box((0, 0.86, FLOOR_Z + 1.12), (0.46, 0.3, 0.58), CLOTH, bottom=False)
        s.box((0, 0.84, FLOOR_Z + 1.62), (0.28, 0.3, 0.3), HELMET, top=(0.6, 0.6))
        return s
    s.tube((0, 0, top - 0.04), (0, 0, top + 0.06), 0.17, 0.17, PAINT, 12)
    s.box((0, 0, top + 0.1), (0.62, 0.2, 0.08), PAINT)
    for x in (-1, 1):  # widły na czopach luf
        s.box((0.29 * x, 0, (top + 0.12 + AXIS_Z + 0.08) / 2), (0.05, 0.18, AXIS_Z - top - 0.04), PAINT, top=(1, 0.6))
        s.tube((0.25 * x, 0, AXIS_Z), (0.34 * x, 0, AXIS_Z), 0.05, 0.05, STEEL, 8)
    # strzelec: nogi, tułów, ramiona do chwytów, głowa w hełmie
    hip, neck = FLOOR_Z + 0.88, FLOOR_Z + 1.44
    for x in (-1, 1):
        s.tube((0.17 * x, 1.0 - 0.1 * x, FLOOR_Z + 0.1), (0.1 * x, 0.94, hip), 0.075, 0.1, CLOTH, 7, caps=(False, False))
        s.box((0.17 * x, 0.96 - 0.1 * x, FLOOR_Z + 0.06), (0.11, 0.29, 0.12), LEATHER, bottom=False)
        shoulder, elbow, hand = (0.21 * x, 0.84, neck - 0.07), (0.3 * x, 0.72, neck - 0.33), (0.12 * x, 0.5, AXIS_Z - 0.05)
        s.tube(shoulder, elbow, 0.068, 0.056, CLOTH, 7)
        s.tube(elbow, hand, 0.055, 0.042, CLOTH, 7)
        s.ball(hand, (0.05, 0.055, 0.05), SKIN, 6, 4)
    ring = lambda y, z, rx, ry: [(rx * math.cos(2 * math.pi * i / 10), y + ry * math.sin(2 * math.pi * i / 10), z) for i in range(10)]
    s.loft([ring(0.95, hip - 0.06, 0.16, 0.12), ring(0.93, hip + 0.12, 0.17, 0.125), ring(0.88, neck - 0.2, 0.21, 0.135), ring(0.85, neck - 0.03, 0.18, 0.1), ring(0.84, neck + 0.04, 0.07, 0.07)], CLOTH)
    s.box((0, 0.94, hip + 0.05), (0.38, 0.3, 0.07), LEATHER)
    s.ball((0, 0.8, neck + 0.16), (0.078, 0.095, 0.12), SKIN, 8, 6)
    s.ball((0, 0.81, neck + 0.2), (0.125, 0.145, 0.12), HELMET, 10, 5, half=True)
    s.lathe([(0.18, neck + 0.185), (0.12, neck + 0.225)], HELMET, 10, center=(0, 0.81), caps=(True, False))
    return s


def guns(lod):
    s = Shape(f"aa_guns_lod{lod}", grounded=False, density=1.4 if lod == 0 else 0.6)
    for x in (-0.13, 0.13):
        if lod:
            s.box((x, 0.1, 0), (0.1, 0.8, 0.15), STEEL)
            s.tube((x, -0.3, 0.02), (x, -1.3, 0.02), 0.05, 0.035, STEEL, 4)
            continue
        s.box((x, 0.12, 0), (0.09, 0.72, 0.15), STEEL)
        s.tube((x, -0.24, 0.02), (x, -0.98, 0.02), 0.047, 0.047, STEEL, 10)  # płaszcz chłodzący
        s.tube((x, -0.98, 0.02), (x, -1.2, 0.02), 0.022, 0.022, STEEL, 7, caps=(False, False))
        s.tube((x, -1.18, 0.02), (x, -1.32, 0.02), 0.026, 0.044, STEEL, 9)  # tłumik płomieni
        s.tube((x, 0.0, 0.08), (x, 0.0, 0.17), 0.15, 0.15, STEEL, 14)  # bęben z nabojami
        s.tube((x, 0.0, 0.17), (x, 0.0, 0.19), 0.05, 0.04, BRASS, 7)
        s.box((x, 0.49, -0.03), (0.035, 0.05, 0.2), LEATHER)
    s.box((0, 0.02, -0.1), (0.5, 0.26, 0.05), PAINT)
    s.box((0, 0.44, 0.0), (0.3, 0.04, 0.05), PAINT)
    # celownik pierścieniowy
    s.box((0, -0.32, 0.17), (0.02, 0.02, 0.3), STEEL)
    if lod == 0:
        for r in (0.14, 0.07):
            ring = [(math.cos(2 * math.pi * i / 14), math.sin(2 * math.pi * i / 14)) for i in range(14)]
            s.loft([[(k * c, -0.32, 0.42 + k * q) for c, q in ring] for k in (r, r - 0.012)], STEEL, caps=(False, False))
            s.loft([[(k * c, -0.315, 0.42 + k * q) for c, q in ring] for k in (r - 0.012, r)], STEEL, caps=(False, False))
        s.box((0, -0.32, 0.42), (0.27, 0.008, 0.008), STEEL)
        s.box((0, -0.32, 0.42), (0.008, 0.008, 0.27), STEEL)
        s.box((0, 0.36, 0.14), (0.012, 0.012, 0.2), STEEL)
    return s


shapes = [f(lod) for lod in (0, 1) for f in (base, yaw, guns)]
objs = [s.build() for s in shapes]
for o in objs:
    print("INFO", o.name, gk.tri_count(o), "trójkątów")
for i, o in enumerate(objs):  # rozstawione, żeby się nawzajem nie zacieniały
    o.location.x = 20 * i
gk.pack(objs, [s.density for s in shapes], 3, ATLAS_PX)
color, normal = gk.bake(objs, ATLAS_PX, 1.2)
for o in objs:
    o.location.x = 0


def wreck(lod):
    """Zniszczone: z tych samych części i tekstur. Worki wyrwane od strony wybuchu, lufy obwisłe, wszystko okopcone."""
    parts = {k: next(o for o in objs if o.name == f"aa_{k}_lod{lod}") for k in ("base", "yaw", "guns")}
    out = []
    for kind, src in parts.items():
        o = src.copy()
        o.data = src.data.copy()
        bpy.context.scene.collection.objects.link(o)
        me = o.data
        part = np.empty(len(me.polygons), np.int32)
        me.attributes["part"].data.foreach_get("value", part)
        v = gk.coords(o)
        owner = np.zeros(len(v), np.int32)
        for p in me.polygons:
            owner[list(p.vertices)] = part[p.index]
        drop = set()
        for q in np.unique(part):
            i = owner == q
            c = v[i].mean(0)
            if kind == "yaw" and c[1] > 0.4:
                drop.add(q)  # obsługa uciekła
            elif kind == "yaw":
                v[i] = v[i] @ np.array(Matrix.Rotation(0.5, 3, "X")) + (0.2, -0.7, 0.45)
            elif kind == "base" and lod == 0 and i.sum() < 40 and 2.9 < math.hypot(c[0], c[1]) < 3.6 and c[2] > FLOOR_Z:
                hit = math.degrees(math.atan2(c[1], c[0])) % 360
                if 200 < hit < 300:  # wyrwa
                    if rng.random() < 0.45:
                        drop.add(q)
                        continue
                    away = rng.uniform(0.75, 1.02)
                    turn = np.array(Matrix.Rotation(rng.uniform(-1, 1), 3, "Z") @ Matrix.Rotation(rng.uniform(-0.6, 0.6), 3, "X"))
                    v[i] = (v[i] - c) @ turn + (c[0] * away, c[1] * away, min(c[2], FLOOR_Z + rng.uniform(0.1, 0.22)))
                elif rng.random() < 0.3:
                    v[i] += (0, 0, -0.03)
        if kind == "guns":
            tilt = np.array((Matrix.Rotation(-0.5, 3, "Z") @ Matrix.Rotation(-0.35, 3, "X") @ Matrix.Rotation(0.3, 3, "Y")).transposed())
            v = v @ tilt + (0.35, -0.75, FLOOR_Z + 0.55)
        me.vertices.foreach_set("co", v.ravel())
        # sadza: najmocniej w środku i u góry, na zewnątrz muru zostaje kamień
        r = np.hypot(v[:, 0], v[:, 1])
        soot = np.clip(1.15 - 0.2 * np.maximum(r - 2.6, 0) - 0.3 * np.maximum(FLOOR_Z - v[:, 2], 0), 0.35, 1)
        gk.paint_vertices(o, np.repeat((1 - 0.9 * soot * rng.uniform(0.9, 1, len(v)))[:, None], 3, 1))
        if drop:
            bm = bmesh.new()
            bm.from_mesh(me)
            layer = bm.faces.layers.int["part"]
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[layer] in drop], context="FACES")
            bm.to_mesh(me)
            bm.free()
        out.append(o)
    gk.select_only(*out)
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = f"aa_wreck_lod{lod}"
    return o


wrecks = [wreck(lod) for lod in (0, 1)]
for o in objs:
    gk.paint_vertices(o, np.ones((len(o.data.vertices), 3)))
final = gk.final_material("aa_gun", gk.image("aa_color", color), gk.image("aa_normal", normal, "Non-Color"), 0.85)
for o in objs + wrecks:
    gk.clean(o, final)
    if o.name.startswith("aa_guns"):
        o.location = (0, 0, AXIS_Z)
gk.export(objs + wrecks, OUT, 14)
for lod in (0, 1):
    print(f"INFO LOD{lod}: całe {sum(gk.tri_count(o) for o in objs if o.name.endswith(str(lod)))}, zniszczone {gk.tri_count(wrecks[lod])}")

if args.preview:
    os.makedirs(args.preview, exist_ok=True)
    gk.image("p", color).save_render(os.path.join(args.preview, "aa-atlas.png"))
    for o in objs + wrecks:
        lod, x = int(o.name[-1]), 11 if "wreck" in o.name else 0
        o.location.x = x
        o.location.y = 12 * lod
    gk.preview(os.path.join(args.preview, "aa.png"), (3, -9.5, 9.5), (5.5, 2.5, 0.5), 60)
    gk.preview(os.path.join(args.preview, "aa-bliska.png"), (3.4, 4.6, 5.0), (0, 0, 2.0), 50)
