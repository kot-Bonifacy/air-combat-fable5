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


def spitfire_bay(src):
    """Skrzydło i wnęka; w Spitfirze to jedna siatka, więc wnęka jest wycięta po gładkich płatach."""
    wing = src["Object_166"]
    pk.drop_custom_normals(wing)
    pk.weld(wing, 1e-4)
    lab = pk.smooth_patches(wing)
    c, _ = pk.face_centers(wing)
    groups = [np.flatnonzero(lab == k) for k in range(lab.max() + 1)]
    inner = [f for f in groups if len(f) < 100 and spitfire_well(c[f].min(0), c[f].max(0))]
    return wing, pk.separate(wing, np.concatenate(inner).tolist(), "bay")


def bf109_well(lo, hi):
    """Wnęka razem ze szczeliną na goleń, chowana na zewnątrz."""
    a, b = sorted((abs(lo[0]), abs(hi[0])))
    return a > 0.4 and b < 1.95 and lo[2] > 1.3 and hi[2] < 2.3 and lo[0] * hi[0] > 0


def bf109_bay(src):
    """W Bf 109 wnęki są osobnymi kawałkami siatki z drobnym metalem; ten sam wybór co w bf109.py."""
    wing, metal = src["Gen_1.036_109_Wings_0"], src["Gen_1.036_109_General_Metal_0"]
    for o in (wing, metal):
        pk.drop_custom_normals(o)
        pk.weld(o, 1e-4)
    inner = [i for f, lo, hi in pk.components(metal) if hi[2] < 2.4 and lo[2] > 1.3 for i in f]
    return wing, pk.separate(metal, inner, "bay")


def patch_boxes(o, lab):
    """Skrajne punkty (min, max) gładkich płatów, z lewą stroną odbitą na prawą: |x|."""
    p = np.abs(points(o) * (1, 0, 0)) + points(o) * (0, 1, 1)
    lo, hi = np.full((lab.max() + 1, 3), 99.0), np.full((lab.max() + 1, 3), -99.0)
    for k, f in zip(lab, o.data.polygons):
        q = p[list(f.vertices)]
        lo[k], hi[k] = np.minimum(lo[k], q.min(0)), np.maximum(hi[k], q.max(0))
    return lo, hi


def zero_parts(src):
    """W Zero każda goleń jest jedną siatką, a kółko ogonowe i klapy są zlane z kadłubem: podział po gładkich płatach."""

    def take(o, mask, name):
        src[name] = pk.duplicate(o, name)
        pk.delete_faces(src[name], np.flatnonzero(~mask).tolist())

    def patches(names, name):
        o = pk.join([src.pop(n) for n in names], name)
        pk.drop_custom_normals(o)
        pk.weld(o, 1e-4)
        lab = pk.smooth_patches(o)
        lo, hi = patch_boxes(o, lab)
        return o, lab, lo, hi, pk.face_centers(o)[0]

    names = [n for n in src if n.startswith("Leg ")]
    middle = np.mean([np.ptp(p := points(src[n])[:, 0]) / 2 + p.min() for n in names])
    for n in names:  # prawa goleń stoi w źródle o 13 mm dalej od osi samolotu niż lewa
        src[n].data.transform(Matrix.Translation((-2 * middle * (points(src[n])[0, 0] < 0), 0, 0)))
    legs, lab, lo, hi, c = patches(names, "legs_src")
    span = hi - lo
    tyre = (hi[:, 1] < -1.7) & (span[:, 2] > 0.45) & (span[:, 0] > 0.10)
    hub = (hi[:, 1] < -1.8) & (span[:, 2] > 0.15) & ~tyre & (lo[:, 0] < 2.08)
    door = lo[:, 0] > 2.0845
    piston = (lo[:, 1] < -1.67) & (hi[:, 1] > -1.51) & (span[:, 1] > 0.1) & (span[:, 0] < 0.07) & (span[:, 0] > 0.03)
    for name, k in dict(hubs=hub, doors=door, pistons=piston, legs=~(tyre | hub | door | piston)).items():
        take(legs, k[lab], name)
    for name, s in (("wheel_L", 1), ("wheel_R", -1)):
        take(legs, tyre[lab] & (c[:, 0] * s > 0), name)

    body, lab, lo, hi, c = patches([n for n in src if n.startswith("Corps")], "body")
    skin = np.zeros(len(lo), bool)
    skin[np.argsort(np.bincount(lab))[-2:]] = True
    bay = (lo[:, 0] > 0.2) & (hi[:, 0] < 2.2) & (lo[:, 2] > 2.0) & (hi[:, 2] < 2.8) & (hi[:, 1] < -0.4)
    flap = bay & (lo[:, 0] > 2.05) & (hi[:, 1] < -0.54)  # osłona zawiasu goleni
    inner = bay & (hi[:, 0] < 0.33)  # klapa koła przy kadłubie, na ziemi otwarta
    tail = (hi[:, 2] < -3.8) & (hi[:, 1] < -0.4) & ~skin
    fork = tail & (lo[:, 1] < -0.66)
    wheel = fork & (hi[:, 2] < -4.18)
    rubber = wheel & (hi[:, 2] - lo[:, 2] > 0.15)
    take(body, (flap | (inner & (lo[:, 1] < -0.763)))[lab], "flaps")  # zawiasy klapy chowają się w skrzydle
    take(body, (fork & ~wheel)[lab], "tail_leg")
    take(body, (wheel & ~rubber)[lab], "tail_hub")
    take(body, rubber[lab], "tail_wheel")
    take(body, ((bay & ~flap & ~inner) | (tail & ~fork))[lab], "bay")
    take(body, skin[lab], "skin")
    for o in (legs, body):
        bpy.data.objects.remove(o)


def zero_well(lo, hi):
    """Wnęki kół głównych i kółka ogonowego."""
    main = lo[2] > 2.0 and hi[2] < 2.8 and min(abs(lo[0]), abs(hi[0])) > 0.2 and hi[0] - lo[0] > 1
    return main or (hi[2] < -3.8 and lo[2] > -4.7 and hi[1] < -0.4)


def zero_rivets(sk):
    """Źródłowa osłona goleni jest gładka: dwa rzędy nitów wzdłuż i trzy w poprzek, na paskach goleni."""
    along, across = (lambda p: p[:, 1]), (lambda p: p[:, 2])
    outside = lambda p, n: (np.abs(n[:, 0]) > 0.9) & (np.abs(p[:, 0]) > 1.9)
    for z in (2.335, 2.525):
        sk.rows([DOOR], (0, 0, z), (0, 0, 1), along, outside, 0.045, r=0.005)
    for y in (-0.782, -1.075, -1.370, -1.62):
        sk.rows([DOOR], (0, y, 0), (0, 1, 0), across, outside, 0.045, r=0.005)


# Wszystko, co zależy od samolotu. Kolejny samolot to kolejny wiersz.
PLANES = {
    "spitfire": dict(
        parts={
            LEG: ("Object_198", "Object_202", "Object_206", "Object_236", "Object_238"),
            DOOR: ("Object_210", "Object_234"),
            HUB: ("Object_204", "Object_240"),
            TYRE: ("Object_200", "Object_242"),
        },
        textures=dict.fromkeys((LEG, DOOR, HUB, TYRE), "Plane"),  # początek nazw map źródła; część bez wpisu jest gładka
        kinds=("baseColor", "metallicRoughness", "normal"),
        bay_of=spitfire_bay,
        well=spitfire_well,
        raise_top={DOOR: (-0.63, 0.015)},  # wierzch części kończy się pod skrzydłem: punkty powyżej y idą w górę o tyle
        rim_r=0.136,  # od tego promienia opona, głębiej piasta
        tail_z=-3.0,  # za tym z najniższy punkt modelu to kółko ogonowe
        bay=srgb(128, 134, 116),
        bay_ribs=0.17,
    ),
    "bf109": dict(
        parts={
            LEG: ("Cylinder.023_109_Landing_Gear_and_Exausts_0", "Cylinder.030_109_Landing_Gear_and_Exausts_0"),
            DOOR: ("Cylinder.024_109_Body_0", "Cylinder.031_109_Body_0"),
            HUB: (
                "Cylinder.022_109_General_Metal_0",
                "Cylinder.029_109_General_Metal_0",
                *(f"{n}_109_General_Metal_0" for n in ("Cylinder.011", "Cylinder.019", "Cube.034")),  # kółko ogonowe
            ),
            TYRE: ("Cylinder.022_Tire_0", "Cylinder.029_Tire_0", "Cylinder.011_Tire_0"),
        },
        textures={LEG: "109_Landing_Gear_and_Exausts", DOOR: "109_Body"},
        kinds=("diffuse", "specularGlossiness", "normal"),
        bay_of=bf109_bay,
        well=bf109_well,
        raise_top={LEG: (-0.42, 0.05), DOOR: (-0.45, 0.05)},
        rim_r=0.20,
        fresh_uv=True,  # w źródle połówki części leżą w UV jedna na drugiej
        lid_from_game=True,
        split_rim=True,
        tail_rim_r=0.025,  # kółko ogonowe jest w tym pliku, a nie w modelu z gry
        skin=((0.65, 1.10), (1.0, 1.4)),  # |x| i z spodu skrzydła, do którego odcienia dobrana jest farba goleni i osłon
        paint=srgb(104, 109, 92),  # RLM 02: piasty i widelec kółka ogonowego
        bay=srgb(104, 109, 92),
        bay_ribs=0.17,
    ),
    "zero": dict(
        prepare=zero_parts,
        parts={
            LEG: ("legs", "pistons", "tail_leg"),
            DOOR: ("doors", "flaps"),
            HUB: ("hubs", "tail_hub"),
            TYRE: ("wheel_L", "wheel_R", "tail_wheel"),
        },
        textures={},  # źródło ma zieleń z późniejszych lat wojny, obitą do rdzy: wszystko malowane od nowa
        kinds=("baseColor", "metallicRoughness", "normal"),
        paints={  # barwa, szorstkość, metal
            "legs": (srgb(34, 35, 38), 0.42, 0.0),
            "tail_leg": (srgb(34, 35, 38), 0.42, 0.0),
            "pistons": (srgb(196, 198, 200), 0.16, 1.0),
            "hubs": (srgb(150, 153, 152), 0.42, 0.6),
            "tail_hub": (srgb(150, 153, 152), 0.42, 0.6),
        },
        bay_of=lambda src: (src["skin"], src["bay"]),
        well=zero_well,
        raise_top={},
        rim_r=0.158,
        split_rim=True,
        tris=dict(hubs=800),  # nie osłony: płaskie blachy gną się przy upraszczaniu
        profile_points=(13, 9),  # koło główne, kółko ogonowe
        fresh_uv=True,
        tail_rim_r=0.04,
        skin=((1.2, 2.2), (1.2, 1.9)),
        bay=srgb(132, 140, 128),
        bay_ribs=10,  # żebra są w siatce wnęki, malowanych nie trzeba
        detail=zero_rivets,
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
TAIL_SAG = 0.008  # to samo dla kółka ogonowego z tego pliku
TAIL_SINK = 0.003  # kółko ogonowe jest w modelu z gry i się nie ugina, tylko lekko wciska w grunt
SEGMENTS, TAIL_SEGMENTS = 46, 32  # opony na obwodzie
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
    rim = SPEC["rim_r" if p[:, 2].mean() > 0 else "tail_rim_r"]
    p = p[np.linalg.norm(p - (p.min(0) + p.max(0)) / 2, axis=1) > rim]
    c = (p.min(0) + p.max(0)) / 2
    axis = np.linalg.eigh(np.cov((p - c).T))[1][:, 0]
    axis *= 1 if axis[0] * c[0] >= 0 else -1
    t = (p - c) @ axis
    c = c + axis * (t.min() + t.max()) / 2
    t = (p - c) @ axis
    r = np.linalg.norm(p - c - t[:, None] * axis, axis=1)
    keep = r > rim
    profile = []
    for q in np.stack([t, r], -1)[keep]:
        if all(np.hypot(*(q - k)) > 0.004 for k in profile):
            profile.append(q)
    mid = (r[keep].min() + r.max()) / 2
    profile.sort(key=lambda q: np.arctan2(q[1] - mid, q[0]))
    profile = [q for q in profile if abs(q[0]) > 0.004]  # środek bieżnika leży na prostej między sąsiadami
    if "profile_points" in SPEC:  # gęsty przekrój: równe odcinki od obręczy do obręczy
        profile = np.array(sorted(profile, key=lambda q: np.arctan2(q[0], mid - q[1])))
        s = np.append(0, np.cumsum(np.hypot(*np.diff(profile, axis=0).T)))
        at = np.linspace(0, s[-1], SPEC["profile_points"][0 if c[2] > 0 else 1])
        profile = list(np.stack([np.interp(at, s, profile[:, k]) for k in (0, 1)], -1))
    for q in profile:  # brzeg opony wsunięty w obręcz: inna liczba boków zostawiłaby szparę
        q[1] -= 0.004 * (q[1] < rim + 0.004)
    return c, axis, np.array(profile)


def build_tyre(c, axis, profile, material):
    """Opona o tym samym przekroju co w źródle, ale gładsza na obwodzie (źródła mają 32 boki)."""
    segments = SEGMENTS if c[2] > 0 else TAIL_SEGMENTS
    u = np.cross(axis, (0, 0, 1))
    u /= np.linalg.norm(u)
    v = np.cross(axis, u)
    m = len(profile)
    verts, faces = [], []
    for i in range(segments):
        a = 2 * np.pi * i / segments
        verts += [c + axis * t + (u * np.cos(a) + v * np.sin(a)) * r for t, r in profile]
        k = (i + 1) % segments
        faces += [(i * m + j, i * m + (j + 1) % m, k * m + (j + 1) % m, k * m + j) for j in range(m)]
    return pk.mesh_from("tyre", verts, faces, material)


def find_stance(wheels, tail, tail_sink):
    """Pochylenie [rad] i wysokość początku układu: ugięte koła główne i kółko ogonowe na y = 0."""
    height = lambda p, a: p[:, 1] * np.cos(a) + p[:, 2] * np.sin(a)
    lo, hi = 0.0, 0.5
    for _ in range(50):
        a = (lo + hi) / 2
        main, back = height(wheels, a).min() + SAG, height(tail, a).min() + tail_sink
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
        k = 1 if c[2] > 0 else TAIL_SAG / SAG
        bulge = 0.010 * k * np.exp(-np.clip(h, 0, None) / (0.045 * k)) * t / np.abs(profile[:, 0]).max()
        p += np.outer(near * bulge, axis)
    h = p @ up + lift
    p += np.outer(np.clip(-h, 0, None), up)
    for v, q in zip(o.data.vertices, p):
        v.co = blend(q)


# --- wnęki ------------------------------------------------------------------------------------------------


def underside(o):
    """Barwa spodu skrzydła w modelu z gry (mediana z jego atlasu), żeby podwozie było z tej samej farby."""
    c, n = pk.face_centers(o)
    (x0, x1), (z0, z1) = SPEC["skin"]
    ax = np.abs(c[:, 0])
    faces = np.flatnonzero((n[:, 1] < -0.8) & (ax > x0) & (ax < x1) & (c[:, 2] > z0) & (c[:, 2] < z1) & (c[:, 1] < 0.1))
    tree = next(m for m in o.data.materials).node_tree
    bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    link = bsdf.inputs["Base Color"].links[0].from_node
    while link.type != "TEX_IMAGE":
        link = next(i for i in link.inputs if i.links).links[0].from_node
    w, h = link.image.size
    px = np.empty(w * h * 4, np.float32)
    link.image.pixels.foreach_get(px)
    uv = o.data.uv_layers[0].uv
    rng, found = np.random.default_rng(0), []
    for i in faces:
        corners = np.array([uv[l].vector for l in o.data.polygons[i].loop_indices])
        found.append(rng.dirichlet(np.ones(len(corners)), 40) @ corners)
    q = np.concatenate(found) % 1
    # glTF wczytany do Blendera ma już odwrócone v, a wiersz 0 obrazu leży na dole
    rgb = px.reshape(h, w, 4)[(q[:, 1] * h).astype(int) % h, (q[:, 0] * w).astype(int) % w, :3]
    return np.median(pk.to_linear(rgb), 0)


def game_lid(body, outlines):
    """Klapa wprost z modelu z gry: ten sam podział na trójkąty, więc przykrywka nigdzie się z nią nie przetnie."""
    rim = KDTree(sum(len(o) * 2 for o in outlines))
    for i, q in enumerate(np.concatenate(outlines).reshape(-1, 3)):
        rim.insert(blend(q), i)
    rim.balance()
    on_rim = [rim.find(v.co)[2] < 0.002 for v in body.data.vertices]
    # tylko ściany patrzące w dół: przy prawej wnęce Bf 109 obrys ma też wąskie pionowe ścianki, które pozaginałyby ramkę
    lid = {f.index for f in body.data.polygons if f.normal.z < -0.6 and all(on_rim[i] for i in f.vertices)}
    o = pk.duplicate(body, "wells")
    pk.delete_faces(o, [f.index for f in body.data.polygons if f.index not in lid])
    pk.weld(o, 0.006)  # bardzo krótkie krawędzie obrysu dawałyby drzazgi w ramce
    o.data.uv_layers[0].name = "src"
    return o


def open_wells(wing, bay, body, plain):
    """Płaska przykrywka klapy z ramką; `bay` to prawdziwa wnęka źródła, z której powstanie jej malowanie."""
    faces, outlines = pk.fill_loops(wing, SPEC["well"], lambda c: (0, -1, 0))
    cap = pk.separate(wing, faces, "wells")
    if SPEC.get("lid_from_game"):
        filled, area = cap, lambda o: sum(f.area for f in o.data.polygons)
        cap = game_lid(body, outlines)
        print("INFO klapa: pole z gry %.4f, z obrysu źródła %.4f m²" % (area(cap), area(filled)))
        assert abs(area(cap) / area(filled) - 1) < 0.02
        bpy.data.objects.remove(filled)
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
    # ramka jako osobna wyspa UV: granica z wnęką biegnie wtedy po krawędzi, a nie ząbkami po tekselach
    inner = {v: bm.verts.new(v.co) if SPEC.get("split_rim") else v for v in edge_out}
    for e in border:
        a, b = (inner[v] for v in e.verts)
        outer_a, outer_b = (outer[v] for v in e.verts)
        f = bm.faces.new((a, b, outer_b, outer_a))
        f[part] = RIM
        f.normal_update()
        if f.normal.z > 0:
            f.normal_flip()
    bm.to_mesh(cap.data)
    bm.free()
    return cap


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
    if not seen.all():  # źródło ma we wnęce dziury: tam to samo, co widać tuż obok
        around = KDTree(int(seen.sum()))
        for i in np.flatnonzero(seen):
            around.insert(p[i], i)
        around.balance()
        for i in np.flatnonzero(~seen):
            j = around.find(p[i])[1]
            q[i], n[i], light[i] = p[i] + q[j] - p[j], n[j], light[j]
    return q, n, light


# =====================================================================================================
src = pk.import_gltf(os.path.join(ROOT, "assets-src", args.plane, "scene.gltf"), pk.GAME_FROM_SOURCE[args.plane])
for i in bpy.data.images:
    if SPEC["kinds"][0] not in i.name:
        i.colorspace_settings.name = "Non-Color"
image = lambda stem, kind: next(i.name for i in bpy.data.images if i.name.startswith(f"{stem}_{kind}"))
textured = {t: pk.source_material("source", *(image(t, k) for k in SPEC["kinds"])) for t in dict.fromkeys(SPEC["textures"].values())}
plain = pk.source_material("plain")
if "prepare" in SPEC:
    SPEC["prepare"](src)

tyres = [measure_tyre(src[n]) for n in SPEC["parts"][TYRE]]
parts = []
for part, names in SPEC["parts"].items():
    for name in names:
        o = src[name]
        if part == TYRE:  # zostaje tylko to, co siedzi w piaście
            c = tyres[names.index(name)][0]
            middle, _ = pk.face_centers(o)
            rim = SPEC["rim_r" if c[2] > 0 else "tail_rim_r"]
            pk.delete_faces(o, np.flatnonzero(np.linalg.norm(middle - c, axis=1) > rim).tolist())
            if not o.data.polygons:
                continue
        o.data.materials.clear()
        o.data.materials.append(textured.get(SPEC["textures"].get(part), plain))
        paint = SPEC.get("paints", {}).get(name, (SPEC.get("paint", RUBBER),))
        pk.set_face_attrs(o, HUB if part == TYRE else part, *paint)
        pk.drop_custom_normals(o)
        pk.weld(o, 1e-4)
        if name in SPEC.get("tris", {}):
            before = pk.tri_count(o)
            pk.decimate(o, SPEC["tris"][name])
            print("INFO odchudzone", name, before, "→", pk.tri_count(o))
        if part in SPEC["raise_top"]:
            top, up = SPEC["raise_top"][part]
            for v in o.data.vertices:
                v.co.z += up * (v.co.z > top)
        parts.append(o)
for wheel in tyres:
    o = build_tyre(*wheel, plain)
    print("INFO opona: środek", wheel[0].round(3), "promień %.3f, punktów przekroju %d" % (wheel[2][:, 1].max(), len(wheel[2])))
    pk.set_face_attrs(o, TYRE, RUBBER, 0.9)
    parts.append(o)
# model z gry: kółko ogonowe do ustawienia (jeśli w nim zostało), barwa farby, a dla wypieku zasłona nad podwoziem
known = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS, pk.MODEL_FILE[args.plane] + ".glb"))
new = [o for o in bpy.data.objects if o not in known]
airframe = [o for o in new if o.type == "MESH" and (o.name.endswith("_lod0"))]
for o in new:
    if o not in airframe:
        bpy.data.objects.remove(o)
body = next(o for o in airframe if o.name == "airframe_lod0")

wing, bay = SPEC["bay_of"](src)
wells = open_wells(wing, bay, body, plain)
for o in [o for o in bpy.data.objects if o not in (wells, bay, *parts, *airframe)]:
    bpy.data.objects.remove(o)

rubber = np.concatenate([points(o) for o in parts if o.name.startswith("tyre")])
if "tail_rim_r" in SPEC:
    tail, tail_sink = rubber[rubber[:, 2] < 0], TAIL_SAG
else:
    tail, tail_sink = points(body), TAIL_SINK
    tail = tail[tail[:, 2] < SPEC["tail_z"]]
pitch, lift = find_stance(rubber[rubber[:, 2] > 0], tail, tail_sink)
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
skin = underside(body) if "skin" in SPEC else None
full = pk.join([gear, wells], "full")
bay.hide_render = True
fresh = range(6) if SPEC.get("fresh_uv") else (TYRE, WELL, RIM)
pk.pack_atlas(full, fresh, {TYRE: 0.8, WELL: 0.7, RIM: 0.7}, margin=0.003, shape="AABB" if args.draft else "CONCAVE")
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

    if "detail" in SPEC:
        SPEC["detail"](sk)
    leg, door, hub, tyre = (part == k for k in (LEG, DOOR, HUB, TYRE))
    metalwork = leg | hub
    ground = p[:, 1] * np.cos(pitch) + p[:, 2] * np.sin(pitch) + lift  # wysokość nad ziemią
    own = "paints" in SPEC  # farba podana wprost; odpryski z szumu, rzadkie i tylko na czerni
    if own:
        props = sk.get("props")
        chips, shine = smoothstep(0.66, 0.71, 0.55 * fine + 0.45 * mid) * leg * (props[:, 2] < 0.5), 0
        col[chips > 0.5] = srgb(120, 120, 116)
    elif SPEC["kinds"][1] == "metallicRoughness":
        chips, shine = smoothstep(0.34, 0.60, spec[:, 2]), spec[:, 1] - 0.31
    else:  # odpryski to jasny połysk; szorstkości źródła nie ma w barwie, więc zostaje sam szum
        chips, shine = smoothstep(0.30, 0.60, spec[:, 0]), 0
    if skin is not None:  # ta sama farba co na spodzie skrzydła; ze źródła zostają jaśniejsze i ciemniejsze miejsca
        for k in (door,) if own else (leg, door):
            tone = source[k].mean(1) / np.median(source[k & (chips < 0.1)].mean(1))
            col[k] = skin * np.clip(tone, 0.45, 1.25)[:, None]

    # --- farba matowa jak na samolocie; źródło błyszczy ---
    col[door] = (col * (1 - 0.6 * chips[:, None]) + np.median(col[door & (chips < 0.1)], 0) * 0.6 * chips[:, None])[door]
    rough[door] = (0.50 + 0.55 * shine + 0.14 * (mid - 0.5))[door]
    metal[door] = 0.3 * chips[door]
    rough[metalwork] = ((0.46 if skin is None else 0.56) + 0.20 * (mid - 0.5) + 0.12 * (coarse - 0.5))[metalwork]
    metal[metalwork] = np.where(hub, 0.15, 0.45 if skin is None else 0.3 * chips)[metalwork]
    if own:
        rough[metalwork] = (props[:, 1] + 0.20 * (mid - 0.5) * (props[:, 1] > 0.3) + 0.2 * chips)[metalwork]
        metal[metalwork] = np.maximum(props[:, 2], 0.6 * chips)[metalwork]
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
    col[:] = col * (1 - 0.45 * sk.groove * tyre)[:, None] * (1 - 0.28 * sk.rivets * door)[:, None]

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
    col[i] = (np.median(source[door & (ao > 0.8)], 0) if skin is None else skin) * (0.80 + 0.2 * mid[i])[:, None]
    rough[i] = 0.55
    if skin is not None:
        clean = lambda k: np.median(col[k & (ao > 0.8) & (ground > 0.75)], 0)
        print("INFO farba sRGB: spód", *(np.rint(255 * pk.to_srgb(c)) for c in (skin, clean(leg), clean(door))), "(spód, goleń, osłona)")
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
    c = game(stance.matrix_world @ blend([w[0] for w in tyres if w[0][2] > 0][-1]))
    x, z = abs(c[0]), c[2]
    tz = min((game(stance.matrix_world @ blend(q)) for q in tail), key=lambda q: q[1])[2]
    shots = {
        "caly": ((9.5, 1.7, 9.0), (0, 1.0, 0.3), 40),
        "bok": ((13, 1.6, -0.6), (0, 1.0, -0.6), 40),
        "przod": ((0.5, 1.3, 11), (0, 1.0, 0), 36),
        "kolo": ((x + 1.7, 0.75, z + 2.0), (x - 0.1, 0.65, z), 34),
        "kolo-od-srodka": ((-0.3, 0.45, z + 1.6), (x - 0.05, 0.6, z), 40),
        "styk": ((x + 0.9, 0.12, z + 0.35), (x, 0.13, z), 32),
        "nasada": ((x + 0.7, 0.55, z + 0.9), (x - 0.1, 1.05, z - 0.05), 34),
        "wneka": ((x + 0.7, 0.12, z + 0.9), (x + 0.55, 1.1, z - 0.25), 58),
        "wneka-prawa": ((-x - 0.7, 0.12, z + 0.9), (-x - 0.55, 1.1, z - 0.25), 58),
        "ogon-spod": ((0.5, 0.12, tz + 0.75), (0, 0.4, tz + 0.1), 38),
        "ogon": ((1.6, 0.4, tz + 0.7), (0, 0.3, tz), 30),
    }
    for name in args.shots.split(",") if args.shots else shots:
        eye, target, fov = shots[name]
        gk.preview(os.path.join(args.preview, f"{name}.png"), blend(eye), blend(target), fov, (1600, 900))
