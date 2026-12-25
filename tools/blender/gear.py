"""Podwozie na ziemi (docs/menu-v2.md, etapy M1-M3) → assets/models/<samolot>/<samolot>-gear-v1.glb.

    blender --background --python-exit-code 1 --python tools/blender/gear.py -- --plane spitfire [--draft]
            [--out plik.glb] [--preview katalog]

Osobny plik dokładany do modelu z gry tylko w menu. Węzły: `gear` (golenie, osłony, koła), `wells` (otwarte wnęki tuż
pod namalowanymi klapami) i pusty `stance` — obrót i wysokość, które stawiają samolot razem z podwoziem na y = 0.
Współrzędne w układzie gry (m): x lewe skrzydło, y góra, z nos.
"""

import argparse
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import groundkit as gk
import planekit as pk
from planekit import blend, game, smoothstep, srgb

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))

# etykiety części (atrybut ścian `part`)
LEG, DOOR, HUB, TYRE, WELL, RIM = range(6)


def spitfire_well(lo, hi):
    """Wnęka koła w skrzydle źródła; ten sam warunek zasklepia ją w spitfire.py."""
    a, b = sorted((abs(lo[0]), abs(hi[0])))
    return a > 0.6 and b < 1.98 and lo[2] > 1.3 and hi[2] < 2.06 and hi[1] < -0.3


# Wszystko, co zależy od samolotu. Kolejny samolot to kolejny wiersz.
PLANES = {
    "spitfire": dict(
        parts={
            LEG: ("Object_198", "Object_202", "Object_206", "Object_236", "Object_238"),
            DOOR: ("Object_210", "Object_234"),
            HUB: ("Object_204", "Object_240"),
            TYRE: ("Object_200", "Object_242"),
        },
        textures="Plane",  # początek nazw trzech map źródła
        wing="Object_166",  # siatka z wnękami
        well=spitfire_well,
        door_top=-0.63,  # wierzch osłony kończy się kilka mm pod skrzydłem: punkty powyżej idą w górę
        rim_r=0.136,  # od tego promienia opona, głębiej piasta
        tail_z=-3.0,  # za tym z najniższy punkt modelu to kółko ogonowe
        bay=srgb(128, 134, 116),
        bay_ribs=0.17,
    ),
}

ap = argparse.ArgumentParser()
ap.add_argument("--plane", choices=PLANES, required=True)
ap.add_argument("--draft", action="store_true", help="szybka próba: bez nadpróbkowania, luźniejszy atlas")
ap.add_argument("--out", default="")
ap.add_argument("--preview", default="", help="katalog na podglądy")
ap.add_argument("--shots", default="", help="tylko te ujęcia, po przecinku")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
SPEC = PLANES[args.plane]
MODELS = os.path.join(ROOT, "assets", "models", args.plane)
OUT = args.out or os.path.join(MODELS, f"{args.plane}-gear-v1.glb")

ATLAS = 1024
SS = 1 if args.draft else 2
SAG = 0.022  # ugięcie opony pod ciężarem [m]
TAIL_SINK = 0.003  # kółko ogonowe jest w modelu z gry i się nie ugina, tylko lekko wciska w grunt
SEGMENTS = 46  # opony na obwodzie
WELL_GAP = 0.004  # wnęka pod klapą [m]
RIM_WIDTH = 0.012  # ramka zakrywa rowek namalowany wokół klapy
RUBBER = srgb(33, 33, 33)
DUST = srgb(150, 134, 108)  # piasek z plaży


def points(o):
    return np.array([game(v.co) for v in o.data.vertices])


# --- opony i ustawienie na ziemi -----------------------------------------------------------------------


def measure_tyre(o):
    """Środek, oś obrotu (na zewnątrz) i przekrój opony: punkty (wzdłuż osi, promień) dookoła przekroju."""
    p = points(o)
    p = p[np.linalg.norm(p - (p.min(0) + p.max(0)) / 2, axis=1) > SPEC["rim_r"]]
    c = (p.min(0) + p.max(0)) / 2
    axis = np.linalg.eigh(np.cov((p - c).T))[1][:, 0]
    axis *= np.sign(axis[0] * c[0])
    t = (p - c) @ axis
    c = c + axis * (t.min() + t.max()) / 2
    t = (p - c) @ axis
    r = np.linalg.norm(p - c - t[:, None] * axis, axis=1)
    keep = r > SPEC["rim_r"]
    profile = []
    for q in np.stack([t, r], -1)[keep]:
        if all(np.hypot(*(q - k)) > 0.004 for k in profile):
            profile.append(q)
    mid = (r[keep].min() + r.max()) / 2
    profile.sort(key=lambda q: np.arctan2(q[1] - mid, q[0]))
    profile = [q for q in profile if abs(q[0]) > 0.004]  # środek bieżnika leży na prostej między sąsiadami
    for q in profile:  # brzeg opony wsunięty w obręcz: inna liczba boków zostawiłaby szparę
        q[1] -= 0.004 * (q[1] < SPEC["rim_r"] + 0.004)
    return c, axis, np.array(profile)


def build_tyre(c, axis, profile, material):
    """Opona o tym samym przekroju co w źródle, ale gładsza na obwodzie (źródło ma 32 boki)."""
    u = np.cross(axis, (0, 0, 1))
    u /= np.linalg.norm(u)
    v = np.cross(axis, u)
    m = len(profile)
    verts, faces = [], []
    for i in range(SEGMENTS):
        a = 2 * np.pi * i / SEGMENTS
        verts += [c + axis * t + (u * np.cos(a) + v * np.sin(a)) * r for t, r in profile]
        k = (i + 1) % SEGMENTS
        faces += [(i * m + j, i * m + (j + 1) % m, k * m + (j + 1) % m, k * m + j) for j in range(m)]
    return pk.mesh_from("tyre", verts, faces, material)


def find_stance(wheels, tail):
    """Pochylenie [rad] i wysokość początku układu: ugięte koła główne i kółko ogonowe na y = 0."""
    height = lambda p, a: p[:, 1] * np.cos(a) + p[:, 2] * np.sin(a)
    lo, hi = 0.0, 0.5
    for _ in range(50):
        a = (lo + hi) / 2
        main, back = height(wheels, a).min() + SAG, height(tail, a).min() + TAIL_SINK
        lo, hi = (a, hi) if main < back else (lo, a)
    return a, -main


def visible(o, screen, rays=160):
    """Ściany `o`, których choć kawałek widać z zewnątrz: próba w środku i przy każdym rogu, z zasłoną `screen`."""
    bm = bmesh.new()
    for m in (o.data, screen.data):
        bm.from_mesh(m)
    tree = BVHTree.FromBMesh(bm)
    bm.free()
    dirs = np.random.default_rng(0).normal(size=(rays, 3))
    dirs = [Vector(d).normalized() for d in dirs]
    out = np.zeros(len(o.data.polygons), bool)
    for f in o.data.polygons:
        n = f.normal
        for c in (f.center, *(o.data.vertices[i].co.lerp(f.center, 0.12) for i in f.vertices)):
            start = c + n * 1e-3
            if any(tree.ray_cast(start, d if d.dot(n) > 0 else -d)[0] is None for d in dirs):
                out[f.index] = True
                break
    return out


def flatten(o, wheels, pitch, lift):
    """Styk z ziemią: bieżnik płaski, a boki opony nad nim lekko wybrzuszone."""
    up = np.array((0, np.cos(pitch), np.sin(pitch)))
    p = points(o)
    h = p @ up + lift
    for c, axis, profile in wheels:
        t = (p - c) @ axis
        near = np.linalg.norm(p - c, axis=1) < profile[:, 1].max() * 1.1
        bulge = 0.010 * np.exp(-np.clip(h, 0, None) / 0.045) * t / np.abs(profile[:, 0]).max()
        p += np.outer(near * bulge, axis)
    h = p @ up + lift
    p += np.outer(np.clip(-h, 0, None), up)
    for v, q in zip(o.data.vertices, p):
        v.co = blend(q)


# --- wnęki ------------------------------------------------------------------------------------------------


def open_wells(wing, plain):
    """Płaska przykrywka klapy z ramką oraz prawdziwa wnęka źródła, z której powstanie jej malowanie."""
    pk.drop_custom_normals(wing)
    pk.weld(wing, 1e-4)
    lab = pk.smooth_patches(wing)
    c, _ = pk.face_centers(wing)
    groups = [np.flatnonzero(lab == k) for k in range(lab.max() + 1)]
    inner = [f for f in groups if len(f) < 100 and SPEC["well"](c[f].min(0), c[f].max(0))]
    bay = pk.separate(wing, np.concatenate(inner).tolist(), "bay")
    faces, _ = pk.fill_loops(wing, SPEC["well"], lambda c: (0, -1, 0))
    cap = pk.separate(wing, faces, "wells")
    cap.data.materials.clear()
    cap.data.materials.append(plain)
    pk.set_face_attrs(cap, WELL, SPEC["bay"], 0.8)
    skin = BVHTree.FromObject(wing, bpy.context.evaluated_depsgraph_get())

    bm = bmesh.new()
    bm.from_mesh(cap.data)
    part = bm.faces.layers.float["part"]
    bm.normal_update()
    edge_out = {}  # kierunek na zewnątrz łaty w każdym wierzchołku brzegu
    border = [e for e in bm.edges if e.is_boundary]
    for e in border:
        f = e.link_faces[0]
        d = (e.verts[1].co - e.verts[0].co).cross(f.normal).normalized()
        if d.dot(f.calc_center_median() - e.verts[0].co) > 0:
            d = -d
        for v in e.verts:
            edge_out.setdefault(v, []).append(d)
    down = {v: v.normal.copy() for v in bm.verts}
    outer = {}
    for v, ds in edge_out.items():
        d = sum(ds, Vector()).normalized()
        q = v.co + d * RIM_WIDTH / max(d.dot(ds[0]), 0.5)
        hit, normal, _, _ = skin.find_nearest(q)
        outer[v] = bm.verts.new(hit + (normal if normal.z < 0 else -normal) * 0.0012)
    for v, n in down.items():
        v.co += n * WELL_GAP
    for e in border:
        a, b = e.verts
        f = bm.faces.new((a, b, outer[b], outer[a]))
        f[part] = RIM
        f.normal_update()
        if f.normal.z > 0:
            f.normal_flip()
    bm.to_mesh(cap.data)
    bm.free()
    return cap, bay


def look_into(bay, p, tilt_deg=32, rays=64, probes=2500):
    """Co widać przez otwór w punktach `p`, patrząc od dołu i trochę od przodu: punkt, normalna, jasność 0-1.

    Jasność (udział odsłoniętej półkuli) zmienia się łagodnie: liczona w `probes` punktach i rozprowadzana na resztę.
    """
    tree = BVHTree.FromObject(bay, bpy.context.evaluated_depsgraph_get())
    a = np.radians(tilt_deg)
    look = blend((0, np.cos(a), -np.sin(a)))
    q, n = p.copy(), np.tile(np.float32((0, -1, 0)), (len(p), 1))
    seen = np.zeros(len(p), bool)
    for i, c in enumerate(p):
        hit, normal, _, _ = tree.ray_cast(blend(c) - look * 0.003, look)
        if hit is not None:
            q[i], n[i], seen[i] = game(hit), game(-normal if normal.dot(look) > 0 else normal), True
    rng = np.random.default_rng(0)
    dirs = [Vector(d).normalized() for d in rng.normal(size=(rays, 3))]
    pick = rng.choice(np.flatnonzero(seen), min(probes, seen.sum()), replace=False)
    lit = np.zeros(len(pick), np.float32)
    known = KDTree(len(pick))
    key = lambda i: Vector(q[i] + n[i] * 0.05)  # ściana i dno przy tej samej krawędzi to różne miejsca
    for j, i in enumerate(pick):
        normal = blend(n[i])
        start = blend(q[i]) + normal * 1e-3
        k = [d.dot(normal) for d in dirs]
        free = [abs(w) * (tree.ray_cast(start, d if w > 0 else -d)[0] is None) for d, w in zip(dirs, k)]
        lit[j] = sum(free) / sum(map(abs, k))
        known.insert(key(i), j)
    known.balance()
    light = np.zeros(len(p), np.float32)
    for i in np.flatnonzero(seen):
        near = known.find_n(key(i), 6)
        w = np.array([1 / (d + 0.004) for _, _, d in near])
        light[i] = w @ lit[[j for _, j, _ in near]] / w.sum()
    return q, n, light


# =====================================================================================================
src = pk.import_gltf(os.path.join(ROOT, "assets-src", args.plane, "scene.gltf"), pk.GAME_FROM_SOURCE[args.plane])
for i in bpy.data.images:
    if "baseColor" not in i.name:
        i.colorspace_settings.name = "Non-Color"
image = lambda kind: next(i.name for i in bpy.data.images if i.name.startswith(f"{SPEC['textures']}_{kind}"))
textured = pk.source_material("source", *(image(k) for k in ("baseColor", "metallicRoughness", "normal")))
plain = pk.source_material("plain")

tyres = [measure_tyre(src[n]) for n in SPEC["parts"][TYRE]]
parts = []
for part, names in SPEC["parts"].items():
    for name in names:
        o = src[name]
        if part == TYRE:  # zostaje tylko to, co siedzi w piaście
            c = tyres[names.index(name)][0]
            middle, _ = pk.face_centers(o)
            pk.delete_faces(o, np.flatnonzero(np.linalg.norm(middle - c, axis=1) > SPEC["rim_r"]).tolist())
            if not o.data.polygons:
                continue
        o.data.materials.clear()
        o.data.materials.append(textured)
        pk.set_face_attrs(o, HUB if part == TYRE else part, RUBBER)
        pk.drop_custom_normals(o)
        pk.weld(o, 1e-4)
        if part == DOOR:
            for v in o.data.vertices:
                v.co.z += 0.015 * (v.co.z > SPEC["door_top"])
        parts.append(o)
for wheel in tyres:
    o = build_tyre(*wheel, plain)
    pk.set_face_attrs(o, TYRE, RUBBER, 0.9)
    parts.append(o)
wells, bay = open_wells(src[SPEC["wing"]], plain)
for o in [o for o in bpy.data.objects if o not in (wells, bay, *parts)]:
    bpy.data.objects.remove(o)

# model z gry: kółko ogonowe do ustawienia, a dla wypieku zasłona nad podwoziem
known = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS, f"{args.plane}-v2.glb"))
new = [o for o in bpy.data.objects if o not in known]
airframe = [o for o in new if o.type == "MESH" and (o.name.endswith("_lod0"))]
for o in new:
    if o not in airframe:
        bpy.data.objects.remove(o)
body = next(o for o in airframe if o.name == "airframe_lod0")

tail = points(body)
tail = tail[tail[:, 2] < SPEC["tail_z"]]
rubber = np.concatenate([points(o) for o in parts if o.name.startswith("tyre")])
pitch, lift = find_stance(rubber, tail)
print("INFO ustawienie: pochylenie %.2f°, wysokość środka %.3f m" % (np.degrees(pitch), lift))

gear = pk.join(parts, "gear")
flatten(gear, tyres, pitch, lift)
# ściany, których nie widać (wnętrze piasty, goleń w skrzydle), oddają trójkąty oponom
before = pk.tri_count(gear)
pk.delete_faces(gear, np.flatnonzero(~visible(gear, body)).tolist())
pk.smooth(gear, 38)
pk.smooth(wells, 38)
print("INFO podwozie: trójkątów", before, "→", pk.tri_count(gear), "wnęki", pk.tri_count(wells))

# --- atlas ---------------------------------------------------------------------------------------------
full = pk.join([gear, wells], "full")
bay.hide_render = True
pk.pack_atlas(full, (TYRE, WELL, RIM), {TYRE: 0.8, WELL: 0.7, RIM: 0.7}, margin=0.003, shape="AABB" if args.draft else "CONCAVE")
maps = pk.bake_maps(full, ATLAS * SS, source_normals=True)
sk = pk.Skin(full, maps)
print("INFO pokrycie atlasu %.0f %%" % (100 * maps["mask"].mean()), "gęstość px/m w 1K: %.0f" % (np.median(sk.tri_density) / SS))
print("INFO nałożone wyspy UV: %.2f %% pola" % (100 * sk.overlap()))


def paint():
    p, n, part = sk.p, sk.n, sk.part
    fine, mid, coarse = sk.get("noise_a").T
    source = sk.get("color").copy()
    spec = sk.get("spec")  # G = szorstkość, B = metal
    ao = sk.get("ao")[:, 0].copy()
    col = source.copy()
    rough, metal = np.full(len(p), 0.6, np.float32), np.zeros(len(p), np.float32)

    def mix(k, tint):
        k = np.clip(k, 0, 1)[:, None]
        col[:] = col * (1 - k) + np.asarray(tint, np.float32) * k

    leg, door, hub, tyre = (part == k for k in (LEG, DOOR, HUB, TYRE))
    metalwork = leg | hub
    ground = p[:, 1] * np.cos(pitch) + p[:, 2] * np.sin(pitch) + lift  # wysokość nad ziemią
    chips = smoothstep(0.34, 0.60, spec[:, 2])

    # --- farba matowa jak na samolocie; źródło błyszczy ---
    col[door] = (col * (1 - 0.6 * chips[:, None]) + np.median(col[door & (chips < 0.1)], 0) * 0.6 * chips[:, None])[door]
    rough[door] = (0.50 + 0.55 * (spec[:, 1] - 0.31) + 0.14 * (mid - 0.5))[door]
    metal[door] = 0.3 * chips[door]
    rough[metalwork] = (0.46 + 0.20 * (mid - 0.5) + 0.12 * (coarse - 0.5))[metalwork]
    metal[metalwork] = np.where(hub, 0.15, 0.45)[metalwork]
    sk.maps["src_nrm"][sk.image(hub) > 0, :2] *= 0.25  # odlew w źródle jest pofalowany jak stopiony

    # --- brud: zakamarki, a niżej kurz z lotniska ---
    grime = srgb(48, 43, 36)
    mix((0.55 * np.clip(1 - ao, 0, 1) + 0.18 * smoothstep(0.45, 0.70, mid)) * (metalwork | door), grime)
    dust = smoothstep(0.75, 0.10, ground) * (0.35 + 0.65 * smoothstep(0.35, 0.65, coarse))
    mix(0.34 * dust * (metalwork | door), DUST)

    # --- opony: matowa guma, przybrudzony bieżnik, cień przy styku z ziemią ---
    for c, axis, profile in tyres:
        i = np.flatnonzero(tyre & (np.linalg.norm(p - c, axis=1) < 0.5))
        t = (p[i] - c) @ axis
        r = np.linalg.norm(p[i] - c - t[:, None] * axis, axis=1)
        r_max, half = profile[:, 1].max(), np.abs(profile[:, 0]).max()
        tread = smoothstep(0.93, 0.985, r / r_max)
        k = (0.085 * tread + 0.012) * (0.35 + 0.9 * smoothstep(0.30, 0.70, 0.5 * mid[i] + 0.5 * coarse[i]))
        col[i] = np.array(RUBBER) * (0.85 + 0.3 * mid[i])[:, None]
        col[i] = col[i] * (1 - k[:, None]) + np.array(DUST) * k[:, None]
        side = np.abs(t) > 0.4 * half
        for ring in (0.62, 0.86):  # obwódki na boku opony
            sk._groove(i, np.where(side, r - ring * r_max, 9), 0.006, 0.0016, 0)
        for ring in (-0.028, 0.0, 0.028):  # rowki bieżnika
            sk._groove(i, np.where(r > 0.95 * r_max, t - ring, 9), 0.007, 0.003, 0)
        rough[i] = 0.88 + 0.08 * (fine[i] - 0.5)
        ao[i] *= 0.35 + 0.65 * smoothstep(0.0, 0.09, ground[i])
    col[:] = col * (1 - 0.45 * sk.groove * tyre)[:, None]

    # --- wnęka: widok w głąb przeniesiony na przykrywkę ---
    i = np.flatnonzero(part == WELL)
    q, qn, light = look_into(bay, p[i])
    floor = qn[:, 1] < -0.7
    pitch_m = SPEC["bay_ribs"]
    rib = np.abs(np.mod(np.abs(q[:, 0]) + 0.05, pitch_m) - pitch_m / 2)
    tint = np.array(SPEC["bay"]) * (0.92 + 0.25 * (mid[i] - 0.5) + 0.25 * (coarse[i] - 0.5))[:, None]
    tint *= np.where(floor, np.where(rib < 0.011, 1.22, 1 - 0.45 * np.exp(-(((rib - 0.011) / 0.012) ** 2))), 1)[:, None]
    rivet = floor & (np.hypot(np.abs(rib - 0.032), np.mod(q[:, 2], 0.045) - 0.0225) < 0.0045)
    tint[rivet] *= 0.6
    col[i] = tint * (0.06 + 0.60 * light)[:, None]
    ao[i] = np.clip(0.25 + 0.75 * light, 0, 1) * np.clip(ao[i] + 0.15, 0, 1)
    rough[i] = 0.85
    print("INFO głębokość wnęk [m]", np.percentile(q[:, 1] - p[i, 1], (5, 50, 95)).round(3), "światło", np.percentile(light, (5, 50, 95)).round(2))

    # --- ramka wnęki w barwie osłony goleni, czyli spodu samolotu ---
    i = part == RIM
    col[i] = np.median(source[door & (ao > 0.8)], 0) * (0.80 + 0.2 * mid[i])[:, None]
    rough[i] = 0.55
    return np.clip(col, 0, 1), np.clip(rough, 0.05, 1), np.clip(metal, 0, 1), ao


work = args.preview or bpy.app.tempdir
os.makedirs(work, exist_ok=True)
images = [
    pk.save_image(f"{args.plane}_gear_{name}", a, os.path.join(work, f"{args.plane}_gear_{name}.png"), space)
    for name, a, space in zip(("color", "orm", "normal"), pk.compose(sk, *paint(), SS), ("sRGB", "Non-Color", "Non-Color"))
]
material = pk.paint_material(f"{args.plane}_gear", *images)

# --- eksport -------------------------------------------------------------------------------------------
pk.freeze_normals(full)
nodes = pk.split_by_part(full, {"wells": lambda part, c: np.isin(part, (WELL, RIM)), "gear": lambda part, c: np.ones(len(part), bool)})
bpy.data.objects.remove(full)
for name, o in nodes.items():
    pk.thaw_normals(o)
    pk.finish_mesh(o, material)
    o.name = o.data.name = name
stance = bpy.data.objects.new("stance", None)
bpy.context.scene.collection.objects.link(stance)
# nos w górę = obrót o −pochylenie wokół +X gry
stance.matrix_world = pk.AXES @ Matrix.Translation((0, lift, 0)) @ Matrix.Rotation(-pitch, 4, "X") @ pk.AXES.inverted()
size = pk.export_glb([nodes["gear"], nodes["wells"], stance], OUT)
print("INFO", OUT, round(size / 1e6, 2), "MB", {k: pk.tri_count(o) for k, o in nodes.items()})

if args.preview:
    for o in [*airframe, *nodes.values()]:
        o.matrix_world = stance.matrix_world @ o.matrix_world
    ground = pk.box("ground", (0, -0.05, 0), (60, 0.1, 60), pk.simple_material("sand", srgb(188, 168, 128), 1, 0.95))
    c = game(stance.matrix_world @ blend(tyres[-1][0]))
    x, z = abs(c[0]), c[2]
    shots = {
        "caly": ((9.5, 1.7, 9.0), (0, 1.0, 0.3), 40),
        "bok": ((13, 1.6, -0.6), (0, 1.0, -0.6), 40),
        "przod": ((0.5, 1.3, 11), (0, 1.0, 0), 36),
        "kolo": ((x + 1.7, 0.75, z + 2.0), (x - 0.1, 0.65, z), 34),
        "kolo-od-srodka": ((-0.3, 0.45, z + 1.6), (x - 0.05, 0.6, z), 40),
        "styk": ((x + 0.9, 0.12, z + 0.35), (x, 0.13, z), 32),
        "nasada": ((x + 0.7, 0.55, z + 0.9), (x - 0.1, 1.05, z - 0.05), 34),
        "wneka": ((x + 0.7, 0.12, z + 0.9), (x + 0.55, 1.1, z - 0.25), 58),
        "ogon": ((1.6, 0.4, -3.0), (0, 0.3, -3.7), 30),
    }
    for name in args.shots.split(",") if args.shots else shots:
        eye, target, fov = shots[name]
        gk.preview(os.path.join(args.preview, f"{name}.png"), blend(eye), blend(target), fov, (1600, 900))
