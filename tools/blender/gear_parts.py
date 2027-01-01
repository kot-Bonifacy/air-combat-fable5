"""Ruchome podwozie do lotu (docs/lotnisko.md, N3) z gotowego `<samolot>-gear-v1.glb`:

    blender --background --python-exit-code 1 --python tools/blender/gear_parts.py -- spitfire|bf109|zero
            [--out plik.glb] [--preview katalog]

→ assets/models/<samolot>/<samolot>-gear-parts-v1.glb. Pliku źródłowego (używa go menu i `apron.py`) nie zmienia; UV są te
same, więc materiał gra bierze z niego. Po zmianie `*-gear-v1.glb` albo modelu samolotu puścić skrypt jeszcze raz.

Węzły każdej części `<c>`: `<c>_lod0` i `<c>_lod1` z początkiem w zawiasie, w położeniu wysuniętym, oraz pusty `<c>_up`, czyli
to samo miejsce po schowaniu. Gra przechodzi między nimi najkrótszym obrotem. Części: `gear_L`, `gear_R` (goleń z osłoną
i kołem), `gear_tail`, `gear_flap_L`, `gear_flap_R` (klapy kół w Zero). `wells_lod1` to uproszczone wnęki, a `wheel_L`
i `wheel_R` punkty styku kół z ziemią. Współrzędne w układzie gry (m): x lewe skrzydło, y góra, z nos.
"""

import argparse
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import planekit as pk
from planekit import blend, game

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))

# well = środek wnęki koła (|x|, z); out = na którą stronę golenie się chowają (1 = na zewnątrz, -1 = ku kadłubowi)
# slide = o ile zawias idzie przy chowaniu w górę [m]: gruba osłona goleni Bf 109 wystawałaby spod cienkiego skrzydła, a goleń Zero nad nie
# sink = o ile niżej [m] leży schowane koło: krawędź opony Zero wychodziła górą skrzydła, które ku przodowi jest cieńsze
# tail = (zawias kółka ogonowego (y, z), obrót przy chowaniu [°], uniesienie [m]); lod1 = trójkąty na (oponę, piastę, goleń)
PLANES = {
    "spitfire": dict(well=(1.62, 1.66), out=1, lod1=(150, 60, 150)),
    "bf109": dict(well=(1.526, 1.796), out=1, slide=0.12, tail=((-0.06, -3.07), 72, 0.15), lod1=(130, 50, 110)),
    "zero": dict(well=(0.60, 2.43), out=-1, slide=-0.02, sink=0.015, tail=((-0.56, -3.90), 38, 0.06), lod1=(120, 40, 120)),
}

ap = argparse.ArgumentParser()
ap.add_argument("plane", choices=PLANES)
ap.add_argument("--out", default="")
ap.add_argument("--preview", default="", help="katalog na podglądy")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :])
SPEC = PLANES[args.plane]
MODELS = os.path.join(ROOT, "assets", "models", args.plane)
OUT = args.out or os.path.join(MODELS, f"{args.plane}-gear-parts-v1.glb")
unit = lambda v: np.asarray(v, float) / np.linalg.norm(v)


def points(o):
    return np.array([game(v.co) for v in o.data.vertices])


# --- wczytanie: podwozie z menu i kadłub, w którym ma się schować --------------------------------------
bpy.ops.wm.read_homefile(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS, f"{args.plane}-gear-v1.glb"))
stance = bpy.data.objects["stance"].matrix_world.copy()
known = set(bpy.data.objects)
gear, wells = bpy.data.objects["gear"], next(o for o in known if o.name.startswith("wells"))
bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS, pk.MODEL_FILE[args.plane] + ".glb"))
body = bpy.data.objects["airframe_lod0"]
plain = bpy.data.materials.new("gear")
for o in (gear, wells):
    pk.freeze_normals(o)  # po sklejeniu szwów UV normalne wracają co do jednej
    pk.weld(o, 1e-4)
wing = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())


def skin(x, z, up):
    """Wysokość spodu (`up` = 1, patrząc z dołu) albo wierzchu skrzydła (-1) i normalna na zewnątrz."""
    hit, n, _, _ = wing.ray_cast(blend((x, -3 * up, z)), blend((0, up, 0)))
    n = np.array(game(n))
    return game(hit)[1], n if n[1] * up < 0 else -n


# --- przydział kawałków siatki -------------------------------------------------------------------------
owner, kind = {}, {}
for faces, lo, hi in pk.components(gear):
    c, size = (lo + hi) / 2, hi - lo
    side = "L" if c[0] > 0 else "R"
    if c[2] < 0:
        part = "gear_tail"
    elif args.plane == "zero" and max(abs(lo[0]), abs(hi[0])) < 0.5:
        part = f"gear_flap_{side}"
    else:
        part = f"gear_{side}"
    round_ = size[2] > 0.45 and size[1] > 0.45 and size[0] < 0.3 or part == "gear_tail" and len(faces) > 500
    if round_ and len(faces) > 500 and not (args.plane == "zero" and size[1] > 1):
        k = "tyre"
    elif part.startswith("gear_flap") or len(faces) < 145 and max(size) > 0.2:
        k = "sheet"  # płaskie blachy: zwykłe upraszczanie zwija je w drzazgi
    elif part != "gear_tail" and size[1] < 0.45:
        k = "hub"
    else:
        k = "leg"
    owner.setdefault(part, []).extend(faces)
    kind.setdefault(part, {}).setdefault(k, []).extend(faces)


# --- zawiasy -------------------------------------------------------------------------------------------
def leg_hinge(side):
    """Zawias goleni i obrót chowania: koło trafia w środek wnęki, a jego oś staje prostopadle do skrzydła."""
    s = 1 if side == "L" else -1
    tyre = points(pk.separate(pk.duplicate(gear, "t"), kind[f"gear_{side}"]["tyre"], "tyre"))
    wheel = (tyre.min(0) + tyre.max(0)) / 2
    axle = np.linalg.eigh(np.cov((tyre - tyre.mean(0)).T))[1][:, 0]
    axle *= s * np.sign(axle[0])  # na zewnątrz
    half = np.abs((tyre - wheel) @ axle).max()
    whole = points(pk.separate(pk.duplicate(gear, "w"), owner[f"gear_{side}"], "whole"))
    strut = whole[whole[:, 1] > whole[:, 1].max() - 0.06].mean(0)
    x, z = SPEC["well"]
    low, n = skin(s * x, z, 1)
    high, _ = skin(s * x, z, -1)
    # osłona równo z poszyciem, ale koło nie może wyjść górą skrzydła
    cover = -((whole - wheel) @ axle).min() if SPEC["out"] > 0 else ((whole - wheel) @ axle).max()
    lift = min(cover, high - low - half - 0.02) - SPEC.get("sink", 0.0)
    target = np.array((s * x, low + max(lift, half * 0.5), z))
    down = unit(wheel - strut)
    slide = np.array((0, SPEC.get("slide", 0.0), 0))
    t = 0.0
    for _ in range(60):  # długość od zawiasu do koła ma być taka sama przed i po
        hinge = strut + down * t
        t += 0.5 * (np.linalg.norm(wheel - hinge) - np.linalg.norm(target - hinge - slide))
    a, b = unit(wheel - hinge), unit(target - hinge - slide)
    p, q = axle, -n * SPEC["out"]
    frame = lambda u, v: np.stack([u, w := unit(v - u * (v @ u)), np.cross(u, w)], 1)
    turn = frame(b, q) @ frame(a, p).T
    print(f"INFO goleń {side}: zawias {hinge.round(3)}, {t:.3f} m pod wierzchem, koło {wheel.round(3)} → {target.round(3)},",
          f"skrzydło {low:.3f}…{high:.3f}, osłona {cover:.3f}, koło ±{half:.3f}")
    return hinge, turn, slide


def rot(axis, deg):
    return np.array(Matrix.Rotation(np.radians(deg), 3, axis))


def flap_hinge(side):
    """Klapa koła w Zero: zawias przy kadłubie, zamknięta leży na spodzie skrzydła."""
    s = 1 if side == "L" else -1
    p = points(pk.separate(pk.duplicate(gear, "f"), owner[f"gear_flap_{side}"], "flap"))
    top, low = (p[np.abs(p[:, 1] - y) < 0.03].mean(0) for y in (p[:, 1].max(), p[:, 1].min()))
    length = top[1] - low[1]
    end = np.array((top[0] + s * length, skin(top[0] + s * length, top[2], 1)[0] - 0.02, top[2]))
    now, then = low - top, end - top
    angle = np.degrees(np.arctan2(then[1], then[0]) - np.arctan2(now[1], now[0]))
    angle = (angle + 180) % 360 - 180
    print(f"INFO klapa {side}: zawias {top.round(3)}, obrót {angle:.1f}°")
    return top, rot("Z", angle), np.zeros(3)


hinges = {}
for part in sorted(owner):
    if part == "gear_tail":
        (y, z), deg, up = SPEC["tail"]
        # kółko idzie w górę i do tyłu; dodatni obrót wokół +X unosi to, co jest za zawiasem
        hinges[part] = np.array((0, y, z)), rot("X", deg), np.array((0, up, 0))
    elif part.startswith("gear_flap"):
        hinges[part] = flap_hinge(part[-1])
    else:
        hinges[part] = leg_hinge(part[-1])


def outside(p):
    """Ile punktów wystaje poza kadłub i skrzydło: nieparzysta liczba przecięć w pionie to wnętrze."""
    out = 0
    for q in p:
        start, n = blend(q), 0
        for _ in range(40):
            hit = wing.ray_cast(start, Vector((0, 0, 1)))[0]
            if hit is None:
                break
            start, n = hit + Vector((0, 0, 1e-4)), n + 1
        out += n % 2 == 0
    return out / len(p)


# --- części --------------------------------------------------------------------------------------------
def simplify(o, tris=None):
    pk.select_only(o)
    if tris is None:  # blacha: zlewa tylko ściany leżące w jednej płaszczyźnie
        m = o.modifiers.new("d", "DECIMATE")
        m.decimate_type, m.angle_limit, m.delimit = "DISSOLVE", np.radians(12), {"UV"}
        bpy.ops.object.modifier_apply(modifier="d")
    else:
        pk.decimate(o, tris)


def finish(o, name, at=(0, 0, 0)):
    for m in list(o.data.attributes):
        if m.name == "keep_n":
            o.data.attributes.remove(m)
    o.data.materials.clear()
    o.data.materials.append(plain)
    o.data.transform(Matrix.Translation(-blend(at)))
    o.matrix_world = Matrix.Translation(blend(at))
    o.name = o.data.name = name
    return o


def pick(source, faces, name):
    o = pk.duplicate(source, name)
    keep = set(faces)
    pk.delete_faces(o, [i for i in range(len(source.data.polygons)) if i not in keep])
    return o


def empty(name, matrix):
    o = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(o)
    o.matrix_world = matrix
    return o


nodes, total = [], {0: 0, 1: 0}
for part, (hinge, turn, shift) in hinges.items():
    full = pick(gear, owner[part], part)
    p = (points(full) - hinge) @ turn.T + hinge + shift
    print(f"INFO {part}: po schowaniu poza samolotem {100 * outside(p):.0f} % punktów")
    pk.thaw_normals(full)
    simple = []
    for k, faces in kind[part].items():
        o = pick(gear, faces, "s")
        tail = 0.7 if part == "gear_tail" else 1
        simplify(o, None if k == "sheet" else int(tail * SPEC["lod1"][("tyre", "hub", "leg").index(k)]))
        simple.append(o)
    low = pk.join(simple, "low")
    pk.smooth(low, 38)
    for lod, o in enumerate((full, low)):
        total[lod] += pk.tri_count(o)
        nodes.append(finish(o, f"{part}_lod{lod}", hinge))
    to_blend = pk.AXES.to_3x3() @ Matrix(turn.tolist()) @ pk.AXES.to_3x3().inverted()
    nodes.append(empty(f"{part}_up", Matrix.Translation(blend(hinge + shift)) @ to_blend.to_4x4()))

low = pk.duplicate(wells, "low")
simplify(low)
pk.smooth(low, 38)
total[1] += pk.tri_count(low)
nodes.append(finish(low, "wells_lod1"))
for side, s in (("L", 1), ("R", -1)):
    p = points(gear)
    p = p[(p[:, 2] > 0) & (p[:, 0] * s > 0)]
    h = np.array([(stance @ blend(q)).z for q in p])
    nodes.append(empty(f"wheel_{side}", Matrix.Translation(blend(p[h < h.min() + 0.004].mean(0)))))

size = pk.export_glb(nodes, OUT)
print("INFO", OUT, round(size / 1e3), "KB, trójkąty LOD0", total[0] + pk.tri_count(wells), "LOD1", total[1])

# --- podgląd: kolejne chwile chowania -------------------------------------------------------------------
if args.preview:
    os.makedirs(args.preview, exist_ok=True)
    paint = next(m for m in bpy.data.materials if m.name.startswith(f"{args.plane}_gear"))
    for o in bpy.data.objects:
        o.hide_render = True
    shown = [body, wells, *(o for o in bpy.data.objects if o.name in ("wing_L_outer_lod0", "wing_R_outer_lod0"))]
    for o in [*shown, *nodes]:
        if o.type == "MESH" and not o.name.endswith("_lod1"):
            o.hide_render = False
    for o in nodes:
        if o.type == "MESH":
            o.data.materials[0] = paint
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x, sc.render.resolution_y = 900, 520
    sc.world = bpy.data.worlds.new("w")
    sc.world.use_nodes = True
    sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.8, 0.85, 1)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    views = {"przod": ((1.5, -3.4, 8.5), (0, -0.9, 1.5), 40), "ogon": ((1.6, -1.2, -5.6), (0, -0.3, -3.6), 40)}
    if "gear_tail" not in hinges:
        del views["ogon"]
    for view, (eye, at, fov) in views.items():
        cam.location, cam.data.angle = blend(eye), np.radians(fov)
        cam.rotation_euler = (blend(at) - blend(eye)).to_track_quat("-Z", "Y").to_euler()
        for step, k in enumerate((0, 0.35, 0.7, 0.93, 1)):
            for part, (hinge, _, shift) in hinges.items():
                o = bpy.data.objects[f"{part}_lod0"]
                up = bpy.data.objects[f"{part}_up"].matrix_world
                turn = Matrix().to_quaternion().slerp(up.to_quaternion(), k)
                o.matrix_world = Matrix.Translation(blend(hinge + shift * k)) @ turn.to_matrix().to_4x4()
            sc.render.filepath = os.path.join(args.preview, f"{args.plane}-{view}-{step}.png")
            bpy.ops.render.render(write_still=True)
