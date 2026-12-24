"""A6M2 Zero model 21 (etap G2b): bryła Saviniena B. + detal i malowanie z 1940 r. → assets/models/zero/zero-v2.glb.

    blender --background --python-exit-code 1 --python tools/blender/zero.py -- [--draft] [--out plik.glb]
            [--blend plik.blend] [--maps katalog]

Wszystkie współrzędne w układzie gry (m): x lewe skrzydło, y góra, z nos; środek = środek samolotu w grze.
"""

import argparse
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix
from mathutils.kdtree import KDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import planekit as pk
from planekit import blend, game, smoothstep, srgb

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC = os.path.join(ROOT, "assets-src", "zero")

ap = argparse.ArgumentParser()
ap.add_argument("--draft", action="store_true", help="bez nadpróbkowania, szybka próba malowania")
ap.add_argument("--out", default=os.path.join(ROOT, "assets", "models", "zero", "zero-v2.glb"))
ap.add_argument("--blend", default="")
ap.add_argument("--maps", default="")
ap.add_argument("--geometry-only", action="store_true")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
ATLAS = 2048
SS = 1 if args.draft else 2

# Ułożenie modelu źródłowego w grze zmierzone przed G2b (macierz z plane-mesh.ts: skala do rozpiętości 12 m,
# obrót −90°, pochylenie 12°, wyśrodkowanie po bbox z podwoziem i zbiornikiem). Wypalone, więc strefy trafień
# i lufy z JSON zostają na swoich miejscach.
GAME_FROM_SOURCE = Matrix(
    (
        (0, 0, -0.0189816151, -0.1163433194),
        (-0.0039464994, 0.0185668208, 0, -1.4822634459),
        (0.0185668208, 0.0039464994, 0, -1.0338457823),
        (0, 0, 0, 1),
    )
)

# etykiety części (atrybut ścian `part`)
FUS, WING, STAB, COWL, PATCH, FRAME, ENGINE, EXHAUST, SPINNER, BLADE, GUN, PIT, PILOT, MAST, HOOK, PANEL, CORE = range(17)
SKIN = (FUS, WING, STAB, COWL, PATCH)
WING_CUT_X = 3.2  # podział na wing_L/R_outer (urywane w G5)

GREY = srgb(143, 152, 138)  # szarozielony J3 z bursztynowym lakierem
BLACK = srgb(24, 26, 31)  # osłona silnika: czerń z odcieniem granatu
PIT_GREEN = srgb(94, 104, 70)
STEEL = srgb(74, 72, 70)
ALU = srgb(176, 178, 178)


def build_airframe(src):
    plain = pk.source_material("plain")
    body = pk.join([o for n, o in src.items() if n.startswith("Corps")], "body")
    donor = pk.NormalDonor(body)
    pk.drop_custom_normals(body)
    pk.weld(body, 1e-4)
    body.data.materials.clear()
    body.data.materials.append(plain)

    # --- podział zlanej siatki na części ---
    lab = pk.smooth_patches(body)
    c, _ = pk.face_centers(body)
    ax, y, z = np.abs(c[:, 0]), c[:, 1], c[:, 2]
    size = np.bincount(lab)
    largest = lambda m: lab[m][np.argmax(size[lab[m]])]
    halves = np.argsort(size)[-2:]  # lewa i prawa połowa poszycia
    skin = np.isin(lab, halves)
    cowl = lab == largest((z > 3.4) & ~skin)
    tank = lab == largest((y < -1.0) & ~skin)
    reach = np.zeros(len(size))  # największe |x| płatu: ściana w płaszczyźnie symetrii ma zero
    np.maximum.at(reach, lab, ax)
    wall = reach[lab] < 0.002

    gun = (ax > 2.3) & (ax < 2.5) & (y < -0.4) & (z > 2.74) & ~skin
    pitot = (c[:, 0] > 4) & ~skin
    hook = (ax < 0.045) & (y < -0.66) & (z < -2.5) & (z > -3.8) & ~skin & ~wall
    engine = (z > 3.38) & ~cowl & ~skin & ~wall
    rear = (z > 2.95) & (z <= 3.38) & ~cowl & ~skin & ~wall  # klapki osłony i wydechy
    pit = (y > -0.4) & (z > -0.3) & (z <= 2.95) & (ax < 0.5) & ~skin & ~wall
    keep = gun | pitot | hook | engine | rear | pit
    print("INFO zbiornik:", int(tank.sum()), "ścian; reszta wycięta:", int((~(keep | skin | cowl | tank)).sum()))

    for m, rays in ((engine | rear, 40), (pit, 200)):  # przez dziurę w kabinie byłoby widać morze
        idx = np.flatnonzero(m)
        keep[idx] = pk.seen_from_outside(body, idx, rays)

    def take(mask, name, part, tint, rough=0.55, metal=0.0, tris=None):
        o = pk.duplicate(body, name)
        pk.delete_faces(o, np.flatnonzero(~mask).tolist())
        if tris:
            pk.decimate(o, tris)
        pk.set_face_attrs(o, part, tint, rough, metal)
        return o

    out = []
    pipes = rear & (y < -0.55) & (ax > 0.17) & (ax < 0.31)
    out.append(take(cowl, "cowl", COWL, BLACK, tris=3000))
    out.append(take(rear & keep & ~pipes, "cowl_flaps", COWL, BLACK, tris=900))
    out.append(take(pipes & keep, "exhaust", EXHAUST, srgb(96, 82, 72), 0.5, 0.75, tris=700))
    out.append(take(engine & keep, "engine", ENGINE, STEEL, 0.5, 0.6, tris=4200))
    # czarny bęben za cylindrami zasłania prześwit przez osłonę i szczeliny klapek
    ring = lambda q: [(0.47 * np.cos(a), -0.19 + 0.47 * np.sin(a), q) for a in np.linspace(0, 2 * np.pi, 20, endpoint=False)]
    drum = pk.loft("drum", [ring(3.12), ring(3.92)], plain, caps=(False, True))
    pk.set_face_attrs(drum, CORE, srgb(20, 20, 21), 0.9)
    out.append(drum)
    guns = take(gun, "guns", GUN, STEEL, 0.4, 0.8, tris=500)
    out.append(guns)
    out.append(take(pitot, "pitot", GUN, ALU, 0.4, 0.8))
    hk = take(hook, "hook", HOOK, srgb(40, 40, 42), 0.5, 0.5, tris=300)
    pivot = blend((0, -0.76, -2.72))  # hak złożony: wciągnięty w stronę kadłuba
    hk.data.transform(Matrix.Translation(pivot) @ Matrix.Rotation(np.radians(2.5), 4, "X") @ Matrix.Translation(-pivot))
    out.append(hk)
    mast = pit & (y > 0.6) & (z < 0.45) & (ax < 0.03)
    out.append(take(mast & keep, "mast", MAST, GREY))

    # --- oszklenie: tylko zewnętrzna powłoka nad kadłubem ---
    glass = next(o for n, o in src.items() if n.startswith("Verriere"))
    pk.drop_custom_normals(glass)
    pk.weld(glass)
    gc, gn = pk.face_centers(glass)
    outer = (gn[:, 0] * gc[:, 0] + gn[:, 1] * (gc[:, 1] - 0.25)) > 0
    both = pk.join([pk.duplicate(glass, "g"), pk.duplicate(body, "b")], "probe")
    cand = np.flatnonzero(outer)
    vis = pk.seen_from_outside(both, cand, 24)
    bpy.data.objects.remove(both)
    # brzeg wyznaczony samą widocznością jest ząbkowany — zapas 4 cm chowa go pod poszyciem
    tree = KDTree(int(vis.sum()))
    for k, i in enumerate(cand[vis]):
        tree.insert(gc[i], k)
    tree.balance()
    hide = np.ones(len(gc), bool)
    hide[[i for i in cand if tree.find(gc[i])[2] < 0.04]] = False
    pk.delete_faces(glass, np.flatnonzero(hide).tolist())
    pk.decimate(glass, 1100)

    # ramy leżą na powłoce szyb, reszta to wnętrze
    dome = pk.surface_distance(glass, c[np.flatnonzero(pit)])
    near = np.zeros(len(c), bool)
    near[np.flatnonzero(pit)] = dome < 0.035
    out.append(take(pit & keep & near & ~mast, "frame", FRAME, GREY, tris=3200))
    inside = pit & keep & ~near & ~mast
    dense = inside & (size[lab] > 1000)  # fotel
    out.append(take(dense, "seat", PIT, PIT_GREEN, 0.7, tris=1100))
    pit_o = take(inside & ~dense, "pit", PIT, PIT_GREEN, 0.7, tris=2600)
    out.append(pit_o)

    # --- poszycie: łaty po wnękach kół, kółku, haku i wsporniku zbiornika ---
    pk.delete_faces(body, np.flatnonzero(~(skin | cowl)).tolist())
    donor.restrict(body)
    pk.delete_faces(body, np.flatnonzero(cowl[skin | cowl]).tolist())
    caps, outlines = pk.fill_loops(body, lambda lo, hi: hi[1] < -0.4 and hi[2] < 2.8 and abs(lo[0] + hi[0]) / 2 < 2 and hi[2] - lo[2] > 0.05, lambda c: (0, -1, 0))
    pk.set_face_attrs(body, FUS, GREY)
    part = np.zeros(len(body.data.polygons), np.float32)
    c, _ = pk.face_centers(body)
    ax, y, z = np.abs(c[:, 0]), c[:, 1], c[:, 2]
    part[(ax > 0.64) & (z > -0.5)] = WING
    part[(ax > np.interp(z, [-4.4, -2.3], [0.20, 0.44])) & (z < -2.3) & (y < -0.1)] = STAB
    part[caps] = PATCH
    body.data.attributes["part"].data.foreach_set("value", part)
    pk.delete_faces(body, np.flatnonzero((y > 1.42) & (z > -3.72)).tolist())  # drut anteny: nowy, zbędny od LOD1
    pk.decimate(body, 15000)
    wire = pk.tube("wire", (0, 1.53, 0.36), (0, 1.50, -3.85), 0.004, 0.004, plain, 3)
    pk.set_face_attrs(wire, MAST, srgb(38, 38, 38), 0.7)
    out.append(wire)
    out.append(body)
    doors = [q for q in outlines if np.ptp(q[..., 2]) > 0.5 and np.ptp(q[..., 0]) > 0.2]  # koła i kółko ogonowe

    # tablica przyrządów i pilot
    panel = pit_o
    c, nr = pk.face_centers(panel)
    face = (nr[:, 2] < -0.7) & (c[:, 2] > 2.0) & (c[:, 1] > -0.3)
    for i in np.flatnonzero(face):
        panel.data.attributes["part"].data[i].value = PANEL
        panel.data.attributes["tint"].data[i].vector = srgb(36, 38, 38)
    crew = pk.pilot(plain, PILOT, vest=srgb(116, 112, 74), suit=srgb(92, 68, 46), helmet=srgb(66, 44, 30))
    for o in crew:
        o.data.transform(Matrix.Translation(blend((0, -0.235, 0.72))) @ Matrix.Scale(0.97, 4))
    out += crew

    tip = lambda s: max((game(v.co) for v in guns.data.vertices if game(v.co).x * s > 0), key=lambda p: p.z)
    muzzles = {}
    for s, side in ((1, "L"), (-1, "R")):
        muzzles["mg97_" + side] = (0.2 * s, 0.33, 4.02)
        muzzles["mg99_" + side] = (2.401 * s, -0.505, tip(s).z)
    print("INFO lufy", {k: tuple(round(float(q), 3) for q in v) for k, v in muzzles.items()})
    return out, donor, glass, plain, muzzles, doors


def build_prop(src, plain):
    """Łopaty i kołpak rozdzielone po gładkich płatach; to, co siedzi w kołpaku, odpada."""
    rot = next(o for n, o in src.items() if n.startswith("Rotor"))
    pk.drop_custom_normals(rot)
    pk.weld(rot, 1e-4)
    rot.data.materials.clear()
    rot.data.materials.append(plain)
    lab = pk.smooth_patches(rot, 40)
    c, _ = pk.face_centers(rot)
    size = np.bincount(lab)
    order = np.argsort(size)[::-1]
    spin = [i for i in order[:4] if np.ptp(c[lab == i][:, 2]) > 0.3]
    blades = [i for i in order[:4] if i not in spin]
    assert len(spin) == 1 and len(blades) == 3, "inny podział śmigła niż oczekiwany"
    back = [i for i in order if size[i] > 60 and np.ptp(c[lab == i][:, 2]) < 0.005 and c[lab == i][0, 2] < 4.35]
    objs = []
    for k in blades:
        o = pk.duplicate(rot, "blade")
        pk.delete_faces(o, np.flatnonzero(lab != k).tolist())
        pk.decimate(o, 900)
        pk.set_face_attrs(o, BLADE, ALU, 0.4, 0.6)
        objs.append(o)
    spinner = pk.duplicate(rot, "spinner")
    pk.delete_faces(spinner, np.flatnonzero(~np.isin(lab, spin + back)).tolist())
    pk.fill_loops(spinner, lambda lo, hi: hi[2] > 4.38, lambda c: (c.x, c.y + 0.193, 0))  # wycięcia na łopaty
    pk.decimate(spinner, 1200)
    pk.set_face_attrs(spinner, SPINNER, ALU, 0.35, 0.6)
    axis = pk.prop_axis(objs, spinner)
    return objs + [spinner], axis


# =====================================================================================================
src = pk.import_gltf(os.path.join(SRC, "scene.gltf"), GAME_FROM_SOURCE)
parts, donor, glass, plain, muzzles, doors = build_airframe(src)
blades, prop = build_prop(src, plain)
for o in parts + blades:
    print("INFO  ", o.name, pk.tri_count(o))
full = pk.join(parts + blades, "full")
glass.name = "glass"
for o in [o for o in bpy.data.objects if o not in (full, glass)]:
    bpy.data.objects.remove(o)
pk.smooth(full, 38)
source_normals = lambda o: donor.apply(o, SKIN + (FRAME,))
source_normals(full)
print("INFO LOD0 bez szyb:", pk.tri_count(full), "szyby:", pk.tri_count(glass))
if args.geometry_only:
    bpy.ops.wm.save_as_mainfile(filepath=args.blend)
    sys.exit(0)

# --- atlas i wypiek map pomocniczych ------------------------------------------------------------------
pk.pack_atlas(
    full,
    (PATCH, PILOT),
    {ENGINE: 0.5, CORE: 0.2, PIT: 0.4, PANEL: 0.7, PILOT: 0.8, EXHAUST: 0.5, SPINNER: 0.8, BLADE: 0.7, HOOK: 0.5, FRAME: 0.7, GUN: 0.6},
)
maps = pk.bake_maps(full, ATLAS * SS)
sk = pk.Skin(full, maps)
print("INFO pokrycie atlasu %.0f %%" % (100 * maps["mask"].mean()), "gęstość px/m w 2K: %.0f" % (np.median(sk.tri_density) / SS))
print("INFO nałożone wyspy UV: %.2f %% pola" % (100 * sk.overlap()))

X, Y, Z = (lambda p: p[:, 0]), (lambda p: p[:, 1]), (lambda p: p[:, 2])
zone = pk.zone

# =====================================================================================================
# Podział blach A6M2 model 21 wg rysunków: wręgi kadłuba, złącze za skrzydłem, dźwigary i żebra, lotki
# i stery kryte płótnem, klapy tylko od spodu, składane końcówki skrzydeł.
# =====================================================================================================
SHEET = dict(width=0.0070, depth=0.0010, dirt=0.45, dark=0.55)
GAP = dict(width=0.011, depth=0.0025, dirt=0.8, dark=0.9)
BODY = [FUS, PATCH]
WINGS = [WING, PATCH]
FRAMES = (2.88, 2.52, 2.05, 1.60, 1.17, 0.72, 0.27, -0.18, -1.05, -1.50, -1.95, -2.40, -2.85, -3.30, -3.75)
JOINT = -0.62  # złącze przedniej i tylnej części kadłuba
RUDDER = ((0, 0.2, -4.02), (0, 0.06, 1.0))  # oś zawiasu steru kierunku
TAIL_TOP = 0.13  # dół steru kierunku
HULL = zone(x=(0, 0.66))
FIN = lambda p, n: (p[:, 1] > np.interp(p[:, 2], [-4.7, -2.9], [0.06, 0.24])) & (p[:, 2] < -2.9)
SHELL = lambda p, n: ~FIN(p, n)

# obrys skrzydła w rzucie: krawędź natarcia i spływu
LE = lambda x: 2.905 - 0.0514 * (x - 0.65)
TE = lambda x: 0.160 + 0.1450 * (x - 0.65)
FLAP_X, AILERON_X, FOLD_X = (0.70, 2.56), (2.62, 5.45), 5.47
HINGE_C = 0.79  # lotki i klapy: część cięciwy


def around(p):
    """Współrzędna po obwodzie kadłuba [m]."""
    r = np.interp(p[:, 2], [-4.8, -3, 0, 3.2, 4.3], [0.12, 0.38, 0.57, 0.58, 0.45])
    return np.arctan2(p[:, 1] + 0.27, p[:, 0]) * r


def fuselage():
    for z in FRAMES:
        sk.line(BODY, (0, 0, z), (0, 0, 1), lambda p, n: HULL(p, n) & SHELL(p, n), **SHEET)
        sk.rows(BODY, (0, 0, z), (0, 0, 1), around, lambda p, n: HULL(p, n) & SHELL(p, n), 0.055, (-0.018, 0.018))
        sk.ridge(BODY, (0, 0, z), (0, 0, 1), HULL, 0.045, -0.0005)
    mid = np.sort(np.array(FRAMES + (JOINT,)))
    for z in (mid[:-1] + mid[1:]) / 2:
        sk.rows(BODY, (0, 0, z), (0, 0, 1), around, lambda p, n: HULL(p, n) & SHELL(p, n), 0.06)
        sk.ridge(BODY, (0, 0, z), (0, 0, 1), HULL, 0.04, -0.0005)
    sk.line(BODY, (0, 0, JOINT), (0, 0, 1), HULL, **GAP)
    sk.rows(BODY, (0, 0, JOINT), (0, 0, 1), around, HULL, 0.09, (-0.026, 0.026), 0.010, 0.0009)
    sk.line([FUS], (0, 0, -4.36), (0, 0, 1), SHELL, **GAP)  # stożek ogonowy
    # podłużnice zbiegają się ku ogonowi
    for y0, y1, plate in ((0.18, 0.02, True), (0.02, -0.08, False), (-0.14, -0.18, True), (-0.36, -0.32, False), (-0.55, -0.44, True), (-0.70, -0.54, False)):
        n = (0, 1, (y1 - y0) / 7.1)
        w = lambda p, n_: HULL(p, n_) & (p[:, 2] < 2.88) & (p[:, 2] > -4.36) & (np.abs(p[:, 0]) > 0.03)
        if plate:
            sk.line(BODY, (0, y0, 2.9), n, w, **SHEET)
        sk.rows(BODY, (0, y0, 2.9), n, Z, w, 0.055, (-0.018, 0.018) if plate else (0,))
        sk.ridge(BODY, (0, y0, 2.9), n, w, 0.04, -0.0005)
    for y in ((0.2, 0.4), (-2, -0.5)):  # styk połówek na grzbiecie i na brzuchu
        w = lambda p, n, y=y: HULL(p, n) & SHELL(p, n) & (p[:, 1] > y[0]) & (p[:, 1] < y[1]) & (p[:, 2] < 2.88)
        sk.line(BODY, (0, 0, 0), (1, 0, 0), w, **SHEET)
        sk.rows(BODY, (0, 0, 0), (1, 0, 0), Z, w, 0.055, (-0.018, 0.018))
    # luki: skrytka radiowa, stopień i uchwyty wejścia (lewa burta), zawory tlenu, wlew oleju
    sk.hatch(FUS, (-1.42, -1.13), (-0.40, -0.10), 1)
    sk.hatch(FUS, (-0.98, -0.72), (-0.34, -0.12), -1)
    sk.hatch(FUS, (0.02, 0.16), (-0.02, 0.08), 1)
    sk.hatch(FUS, (0.86, 1.00), (0.02, 0.12), 1)
    sk.hatch(FUS, (2.58, 2.82), (-0.10, 0.12), 1)
    sk.hatch(FUS, (2.58, 2.82), (-0.10, 0.12), -1)
    sk.hatch(FUS, (-3.68, -3.42), (-0.50, -0.36), 0)
    # statecznik i ster kierunku
    p0, n = RUDDER
    sk.line([FUS], p0, n, lambda p, q: p[:, 1] > TAIL_TOP, **GAP)
    sk.line([FUS], (0, TAIL_TOP, 0), (0, 1, 0), lambda p, q: p[:, 2] < p0[2], **GAP)
    fixed = lambda p, q: FIN(p, q) & (p[:, 2] > p0[2])
    for k, y in enumerate((0.42, 0.66, 0.90, 1.14, 1.36)):
        if k % 2:
            sk.line([FUS], (0, y, 0), (0, 1, 0), fixed, **SHEET)
        sk.rows([FUS], (0, y, 0), (0, 1, 0), Z, fixed, 0.05, (-0.016, 0.016) if k % 2 else (0,))
    spar = (0, 0.30, 1.0)
    sk.rows([FUS], (0, 0.7, -3.72), spar, Y, fixed, 0.05, (-0.016, 0.016))
    moving = lambda p, q: (p[:, 1] > TAIL_TOP) & ((p - np.array(p0)) @ np.array(n) < -0.03)
    for y in np.arange(0.27, 1.5, 0.165):
        sk.ridge([FUS], (0, y, 0), (0, 1, 0), moving, 0.020, 0.0020)
        sk.line([FUS], (0, y, 0), (0, 1, 0), moving, 0.004, 0.0, 0.35, 0.4)
    sk.line([FUS], (0, 0, -4.44), (0, 0, 1), lambda p, q: (p[:, 1] > 0.38) & (p[:, 1] < 0.82), 0.006, 0.001)  # klapka


def cowling():
    sk.line([COWL], (0, 0, 3.97), (0, 0, 1), None, **GAP)  # pierścień wlotu
    sk.rows([COWL], (0, 0, 3.97), (0, 0, 1), around, None, 0.075, (-0.022, 0.022))
    sk.rows([COWL], (0, 0, 3.42), (0, 0, 1), around, None, 0.085, (0,))
    side = lambda p, n: (np.abs(p[:, 0]) > 0.2) & (p[:, 2] < 3.97) & (p[:, 2] > 3.38)
    sk.line([COWL], (0, -0.19, 0), (0, 1, 0), side, **GAP)  # zamki dzielonej osłony
    sk.rows([COWL], (0, -0.19, 0), (0, 1, 0), Z, side, 0.14, (-0.028, 0.028), 0.0115, 0.0010)
    low = zone(y=(-2, -0.4), z=(3.38, 3.97))
    sk.line([COWL], (0, 0, 0), (1, 0, 0), low, **GAP)
    sk.rows([COWL], (0, 0, 0), (1, 0, 0), Z, low, 0.14, (-0.028, 0.028), 0.0115, 0.0010)


def panel(x, z, up, s):
    """Prostokątny luk na skrzydle."""
    r = zone(x=(x[0] - 0.004, x[1] + 0.004), z=(z[0] - 0.004, z[1] + 0.004), up=up, side=s)
    for q in x:
        sk.line(WINGS, (s * q, 0, 0), (1, 0, 0), r, 0.008, 0.0014)
    for q in z:
        sk.line(WINGS, (0, 0, q), (0, 0, 1), r, 0.008, 0.0014)
        sk.rows(WINGS, (0, 0, q), (0, 0, 1), X, r, 0.075, (0.018 if q == z[0] else -0.018,), 0.009, 0.0009)


def wings():
    at = lambda c, x: LE(x) - c * (LE(x) - TE(x))
    for s in (1, -1):
        on = lambda x, up=None, z=None: zone(x=x, up=up, side=s, z=z)
        span = lambda c: pk.span_line(LE, TE, c, s)
        for c in (0.30, 0.66):  # dźwigary
            sk.line(WINGS, *span(c), on((0.67, FOLD_X)), **SHEET)
            sk.rows(WINGS, *span(c), X, on((0.67, FOLD_X)), 0.055, (-0.018, 0.018))
        sk.line(WINGS, *span(0.10), on((0.67, FOLD_X)), **SHEET)
        sk.rows(WINGS, *span(0.10), X, on((0.67, FOLD_X)), 0.055, (-0.018,))
        for c in (0.17, 0.235, 0.39, 0.48, 0.57, 0.74):
            sk.rows(WINGS, *span(c), X, on((0.67, FOLD_X)), 0.06)
            sk.ridge(WINGS, *span(c), on((0.67, FOLD_X)), 0.04, -0.0006)
        sk.line(WINGS, *span(HINGE_C), on(FLAP_X, False), **GAP)
        sk.rows(WINGS, *span(HINGE_C), X, on(FLAP_X, False), 0.055, (0.022,))
        sk.line(WINGS, *span(HINGE_C), on(AILERON_X), **GAP)
        for x, up in ((FLAP_X[0], False), (FLAP_X[1], False), (AILERON_X[0], None)):
            sk.line(WINGS, (s * x, 0, 0), (1, 0, 0), on((0, 9), up, (-9, at(HINGE_C, x))), **GAP)
        # żebra: rowek co drugi, między nimi same nity; na płótnie lotki łagodne grzbiety
        for k, x in enumerate((1.02, 1.36, 1.70, 2.04, 2.38, 2.72, 3.10, 3.48, 3.86, 4.24, 4.62, 5.00)):
            r = on((0, 9), None, (at(HINGE_C - 0.01, x), at(0.015, x)))
            if k % 2:
                sk.line(WINGS, (s * x, 0, 0), (1, 0, 0), r, **SHEET)
            sk.rows(WINGS, (s * x, 0, 0), (1, 0, 0), Z, r, 0.055, (-0.018, 0.018) if k % 2 else (0,))
            sk.ridge(WINGS, (s * x, 0, 0), (1, 0, 0), r, 0.045, -0.0006)
        for x in np.arange(AILERON_X[0] + 0.12, AILERON_X[1], 0.19):
            r = on((0, 9), None, (-9, at(HINGE_C + 0.015, x)))
            sk.ridge(WINGS, (s * x, 0, 0), (1, 0, 0), r, 0.022, 0.0022)
            sk.line(WINGS, (s * x, 0, 0), (1, 0, 0), r, 0.004, 0.0, 0.35, 0.4)
        # składana końcówka i owiewka przy kadłubie
        sk.line(WINGS, (s * FOLD_X, 0, 0), (1, 0, 0), zone(side=s), **GAP)
        sk.rows(WINGS, (s * FOLD_X, 0, 0), (1, 0, 0), Z, zone(side=s), 0.06, (-0.022, 0.022))
        sk.line([FUS] + WINGS, (s * 0.672, 0, 0), (1, 0, 0), on((0.6, 0.7), None, (0.2, 2.86)), **SHEET)
        sk.rows([FUS] + WINGS, (s * 0.672, 0, 0), (1, 0, 0), Z, on((0.6, 0.7), None, (0.2, 2.86)), 0.06, (-0.02, 0.02))
        # działka: komory Typ 99, magazynki od spodu, wyrzutnik łusek
        panel((2.20, 2.60), (2.10, 2.50), True, s)
        panel((2.24, 2.56), (1.72, 2.02), False, s)
        panel((2.32, 2.48), (2.14, 2.60), False, s)
        panel((1.10, 1.32), (1.20, 1.46), True, s)  # wlew paliwa
        panel((3.60, 3.78), (0.98, 1.16), False, s)
        # usterzenie
        for x in (0.62, 1.06, 1.50, 1.94):
            r = zone(side=s, z=(-3.62, -2))
            sk.line([STAB], (s * x, 0, 0), (1, 0, 0), r, **SHEET)
            sk.rows([STAB], (s * x, 0, 0), (1, 0, 0), Z, r, 0.05, (-0.016, 0.016))
        hinge = (s * 0.3, 0, -3.64), (s * 0.05, 0, 1.0)
        sk.line([STAB], *hinge, zone(x=(0.28, 2.25), side=s), **GAP)
        sk.rows([STAB], *hinge, X, zone(x=(0.28, 2.2), side=s), 0.05, (0.024,))
        sk.rows([STAB], (s * 0.3, 0, -3.18), (s * 0.22, 0, 1.0), X, zone(side=s), 0.05, (-0.016, 0.016))
        sk.line([STAB], (s * 0.30, 0, 0), (1, 0, 0), zone(side=s, z=(-9, -3.65)), **GAP)
        for x in np.arange(0.44, 2.2, 0.18):
            r = zone(side=s, z=(-9, -3.70 - 0.05 * (x - 0.3)))
            sk.ridge([STAB], (s * x, 0, 0), (1, 0, 0), r, 0.020, 0.0020)
            sk.line([STAB], (s * x, 0, 0), (1, 0, 0), r, 0.004, 0.0, 0.35, 0.4)
        sk.line([STAB], (0, 0, -4.05), (0, 0, 1), zone(x=(0.62, 1.30), side=s), 0.006, 0.001)  # klapka wyważająca


def gear_doors():
    """Obrys klap dokładnie po krawędziach zasklepionych wnęk; podział na pokrywę koła i osłonę goleni."""
    for q in doors:
        sk.contour([FUS, WING, PATCH], q, 0.012, 0.003)
    for s in (1, -1):
        low = zone(up=False, side=s, z=(2.2, 2.62))
        for x in (0.98, 1.74):
            sk.line([PATCH], (s * x, 0, 0), (1, 0, 0), low, **GAP)
        sk.rows([PATCH], (0, 0, 2.43), (0, 0, 1), X, zone(x=(1.0, 2.1), up=False, side=s), 0.06, (-0.075, 0.075))
    sk.line([PATCH], (0, 0, 0), (1, 0, 0), zone(z=(-4.7, -3.8)), **GAP)  # dwie klapki kółka


print("INFO linie i nity…")
fuselage()
cowling()
wings()
gear_doors()

# =====================================================================================================
# Malowanie: szarozielony J3 na całości, czarna osłona silnika, hinomaru bez obwódki
# =====================================================================================================
RED = srgb(172, 30, 34)
DISCS = (((4.30, 1.70), 0.56), ((-1.72, -0.29), 0.36))  # skrzydło (|x|, z), kadłub (z, y)
CODE = "3-112"  # numer na stateczniku: 12. Kōkūtai, pierwszy użytkownik Zero (Chiny 1940)
GLYPHS = {
    "3": [(0, 1), (0.55, 1), (0.25, 0.58), (0.55, 0.42), (0.55, 0.14), (0.40, 0), (0.12, 0), (0, 0.14)],
    "-": [(0.1, 0.5), (0.45, 0.5)],
    "1": [(0.1, 0.8), (0.3, 1), (0.3, 0)],
    "2": [(0, 0.82), (0.14, 1), (0.42, 1), (0.55, 0.84), (0.55, 0.64), (0, 0), (0.55, 0)],
}


def code_mask(u, v, height=0.21, stroke=0.030):
    """Numer rysowany kreskami: u w prawo, v w górę [m], środek w zerze."""
    out = np.zeros(len(u), np.float32)
    step = 0.80 * height
    u = u + step * len(CODE) / 2 - 0.12 * height
    for k, ch in enumerate(CODE):
        pts = np.array(GLYPHS[ch]) * height + (k * step, -height / 2)
        for a, b in zip(pts[:-1], pts[1:]):
            d = b - a
            t = np.clip(((u - a[0]) * d[0] + (v - a[1]) * d[1]) / (d @ d), 0, 1)
            r = np.hypot(u - a[0] - t * d[0], v - a[1] - t * d[1])
            out = np.maximum(out, 1 - smoothstep(stroke / 2 - 0.004, stroke / 2 + 0.002, r))
    return out


def paint():
    p, n, part = sk.p, sk.n, sk.part
    x, y, z = p.T
    ax = np.abs(x)
    fine, mid, coarse = sk.get("noise_a").T
    st_fus, _, blotch = sk.get("noise_b").T
    col = sk.get("color").copy()  # bez tekstury źródłowej: same barwy części
    props = sk.get("props")
    ao = sk.get("ao")[:, 0]
    grey = np.isin(part, (FUS, WING, STAB, PATCH, FRAME, MAST))
    cowl = (part == COWL) | ((part == FUS) & (z > 3.09) & (y > -0.62))  # z krawędzią kadłuba pod klapkami
    grey &= ~cowl
    skin = grey | cowl
    mixin = lambda a, tint: col * (1 - np.clip(a, 0, 1)[:, None]) + np.asarray(tint, np.float32) * np.clip(a, 0, 1)[:, None]

    # wnętrza: ramy i osłona od środka
    inner = (part == FRAME) & (n[:, 1] * (y - 0.25) + n[:, 0] * x < 0)
    col[inner] = PIT_GREEN
    hollow = cowl & (n[:, 0] * x + n[:, 1] * (y + 0.19) < -0.05) & (np.hypot(x, y + 0.19) < 0.56)
    col[hollow] = srgb(44, 48, 46)
    duct = (part == FUS) & (z > 2.95) & (np.hypot(x, y + 0.83) < 0.15) & (n[:, 0] * x + n[:, 1] * (y + 0.83) < 0) & (y < -0.7)
    col[duct] = srgb(26, 27, 27)

    col[cowl & (part == FUS)] = BLACK

    # oznaczenia
    (wx, wz), wr = DISCS[0]
    (fz, fy), fr = DISCS[1]
    disc = np.where(np.isin(part, (WING, PATCH)), np.hypot(ax - wx, z - wz) - wr, 9)
    disc = np.where((part == FUS) & (np.abs(n[:, 0]) > 0.35), np.hypot(z - fz, y - fy) - fr, disc)
    red = 1 - smoothstep(-0.003, 0.003, disc)
    col = mixin(red, RED)
    fin = (part == FUS) & (y > 0.4) & (z < -3)
    col = mixin(code_mask(np.where(x > 0, -1, 1) * (z + 3.95), y - 0.80) * fin, BLACK)
    # czerwona linia „nie stawać” nad klapami
    c = (LE(ax) - z) / (LE(ax) - TE(ax))
    top = (part == WING) & (n[:, 1] > 0)
    box = np.maximum(np.abs(ax - 1.63) - 0.90, (0.765 - c) * 2.5)
    col = mixin(top * (1 - smoothstep(0.004, 0.008, np.abs(box))) * 0.85, RED)

    # --- pola blach różnią się odcieniem ---
    stations = np.sort(np.array(FRAMES + (JOINT, -4.36)))
    ribs = np.array((0.67, 1.36, 2.04, 2.72, 3.48, 4.24, 5.00, FOLD_X))
    cell_f = np.searchsorted(stations, z) * 7 + np.searchsorted((-0.5, -0.16, 0.1), y) + (x > 0) * 211
    cell_w = np.searchsorted(ribs, ax) * 5 + np.searchsorted((0.10, 0.30, 0.66, HINGE_C), c) + (x > 0) * 57 + (n[:, 1] > 0) * 311
    cell = np.where(np.isin(part, (WING, STAB)), cell_w + 1000, cell_f)
    tone = np.random.default_rng(21).uniform(-1, 1, 2000)[np.mod(cell, 2000)] * np.isin(part, (FUS, WING, STAB))
    hinge = (z < RUDDER[0][2] - 0.06 * (y - 0.2)) & (y > TAIL_TOP) & (part == FUS)
    fabric = hinge | ((part == WING) & (c > HINGE_C) & (ax > AILERON_X[0]) & (ax < AILERON_X[1])) | ((part == STAB) & (z < -3.64 - 0.05 * (ax - 0.3)) & (ax > 0.3))

    v = 1 + 0.050 * tone + 0.15 * (coarse - 0.5) + 0.08 * (mid - 0.5) + 0.10 * (blotch - 0.5) + 0.05 * fabric
    v -= 0.16 * smoothstep(0.50, 0.72, st_fus) * (0.4 + 0.6 * smoothstep(0.35, 0.65, coarse))
    col *= np.where(skin, v, 1 + 0.10 * (mid - 0.5))[:, None]
    amber = smoothstep(0.42, 0.66, 0.6 * coarse + 0.4 * blotch) * grey * (1 - red)  # pożółkły lakier
    col *= 1 - 0.16 * amber[:, None] * np.array((0.0, 0.25, 1.0), np.float32)
    faded = red * smoothstep(0.45, 0.7, coarse)
    col = mixin(0.18 * faded, srgb(196, 92, 80))

    # --- brud, zacieki, okopcenia ---
    grime = srgb(66, 60, 48)
    col = mixin(0.30 * sk.dirt * (0.55 + 0.9 * mid) * skin, grime)
    col = mixin(0.50 * np.clip(1 - ao, 0, 1) * grey, grime)
    soot = srgb(30, 27, 24)
    pipe = np.exp(-(((ax - np.interp(z, [0, 3.2], [0.34, 0.27])) / np.interp(z, [0, 3.2], [0.20, 0.07])) ** 2))
    pipe *= np.interp(z, [-0.9, 0.8, 2.6, 3.15], [0, 0.35, 0.95, 1.0]) * (n[:, 1] < 0.1) * (y < -0.45)
    col = mixin(0.90 * pipe * (0.45 + 0.9 * st_fus) * np.isin(part, (FUS, WING, PATCH)), soot)
    gun = np.exp(-(((ax - 2.401) / 0.05) ** 2)) * np.interp(z, [1.9, 2.5, 2.8], [0, 0.5, 0.9])
    col = mixin(0.70 * gun * (0.45 + st_fus) * (part == WING), soot)
    case = np.exp(-(((ax - 2.40) / 0.06) ** 2)) * (n[:, 1] < 0) * np.interp(z, [0.7, 2.1, 2.14], [0, 0.6, 0])
    col = mixin(0.45 * case * (0.3 + st_fus) * (part == WING), soot)
    mg = np.exp(-(((ax - 0.2) / 0.035) ** 2)) * np.interp(z, [2.9, 3.4, 4.0], [0, 0.4, 0.9]) * (y > 0.2)
    oil = np.exp(-((x / 0.20) ** 2)) * (n[:, 1] < -0.3) * np.interp(z, [-2.8, 1.8, 2.9], [0, 0.55, 0.8])
    col = mixin(0.55 * oil * smoothstep(0.45, 0.66, st_fus) * np.isin(part, (FUS, PATCH)), srgb(48, 38, 26))
    walk = smoothstep(0.50, 0.62, coarse) * (n[:, 1] > 0.3) * np.interp(ax, [0.6, 0.75, 1.0, 1.3], [0, 1, 0.8, 0]) * (z > 0.5) * (z < 2.3)
    col = mixin(0.28 * walk * (part == WING), grime)

    # --- odpryski: nieliczne, tam gdzie chodzi obsługa i na krawędziach natarcia ---
    edge = np.clip(sk.dirt * 1.2, 0, 1) * np.where(cowl, 1.0, np.interp(ax, [0.6, 1.5, 2.6], [0.9, 0.5, 0.12]))
    lead = np.isin(part, (WING, STAB)) * (n[:, 2] > 0.75) * 0.5
    chips = smoothstep(0.66, 0.70, 0.55 * fine + 0.45 * mid + np.where(cowl, 0.05, 0.10) * np.maximum(np.maximum(edge, lead), walk)) * skin * ~hollow
    bare = np.array(srgb(168, 170, 166), np.float32) * (0.75 + 0.5 * fine)[:, None]
    col = col * (1 - chips[:, None]) + bare * chips[:, None]

    # --- rowki i nity ---
    col *= (1 - np.where(cowl, 0.55, 0.68) * sk.groove * skin)[:, None]
    worn = sk.rivets * skin
    col = np.where(cowl[:, None], col + 0.035 * worn[:, None], col * (1 - 0.28 * worn)[:, None])
    shiny = worn * smoothstep(0.62, 0.74, fine) * 0.7

    # --- śmigło: polerowane z przodu, od strony pilota brązowe, dwa czerwone paski ---
    hub, axis, radius = prop
    r = np.linalg.norm((p - hub) - ((p - hub) @ axis)[:, None] * axis, axis=1) / radius
    blade = part == BLADE
    back = blade & (n @ axis.astype(np.float32) < 0.05)
    col[back] = np.array(srgb(74, 46, 36), np.float32) * (0.85 + 0.3 * mid[back])[:, None]
    stripes = blade & (((r > 0.845) & (r < 0.875)) | ((r > 0.905) & (r < 0.935)))
    col[stripes] = np.array(RED, np.float32) * (0.85 + 0.3 * mid[stripes])[:, None]

    # --- silnik, wydechy, wnętrze ---
    eng = part == ENGINE
    front = eng & (np.hypot(x, y + 0.19) < 0.24)  # skrzynia korbowa
    col[front] = srgb(98, 106, 108)
    col[eng] *= (0.20 + 0.80 * ao[eng] ** 1.5)[:, None]
    ex = part == EXHAUST
    k = (0.55 * smoothstep(0.42, 0.62, mid))[ex, None]
    col[ex] = (col[ex] * (1 - k) + np.array(srgb(120, 72, 46), np.float32) * k) * (0.15 + 0.85 * ao[ex] ** 2)[:, None]
    pk.dials(col, p, (part == PANEL) & (n[:, 2] < -0.5))
    col *= np.where(np.isin(part, (PIT, PILOT, PANEL)), 0.35 + 0.65 * ao, 1)[:, None]

    rough = np.where(grey, 0.46 + 0.05 * tone + 0.20 * (mid - 0.5) + 0.12 * (coarse - 0.5), props[:, 1])
    rough = np.where(cowl, 0.38 + 0.25 * (mid - 0.5) + 0.12 * (coarse - 0.5), rough)
    rough += 0.25 * np.clip(sk.dirt * 0.5 + pipe * grey + gun * (part == WING) + mg * cowl, 0, 1) * skin
    rough = np.where(fabric, rough + 0.12, rough)
    rough = np.where(part == SPINNER, 0.34 + 0.2 * (mid - 0.5), np.where(blade, 0.40 + 0.2 * (mid - 0.5), rough))
    rough = np.where(back | stripes, 0.6, rough)
    rough = rough * (1 - chips) + (0.46 + 0.15 * mid) * chips
    metal = np.where(skin, 0, props[:, 2])
    metal = np.where(back | stripes | front, 0.1, metal)
    metal = np.maximum(np.maximum(metal, 0.7 * chips), shiny) * (1 - 0.7 * sk.groove)

    m = red > 0.99
    hue = col[m] / np.maximum(col[m].sum(1, keepdims=True), 1e-6)
    ok = np.abs(hue - np.array(RED) / sum(RED)).max(1) < 0.12
    print("INFO hinomaru: czerwonych tekseli w kołach %.1f %% z %d" % (100 * ok.mean(), m.sum()))

    # nierówność blach między żebrami — widać ją w odbiciach
    sk.height += np.where(np.isin(part, (FUS, WING, STAB, PATCH)) & ~fabric, 0.0018 * (blotch - 0.5) + 0.0014 * (coarse - 0.5), 0)
    return np.clip(col, 0, 1), np.clip(rough, 0.05, 1), np.clip(metal, 0, 1), ao


print("INFO malowanie…")
maps_dir = args.maps or bpy.app.tempdir
os.makedirs(maps_dir, exist_ok=True)
color, orm, normal = pk.compose(sk, *paint(), SS)
imgs = [
    pk.save_image("zero_color", color, os.path.join(maps_dir, "zero_color.png"), "sRGB"),
    pk.save_image("zero_orm", orm, os.path.join(maps_dir, "zero_orm.png"), "Non-Color"),
    pk.save_image("zero_normal", normal, os.path.join(maps_dir, "zero_normal.png"), "Non-Color"),
]
pit_tri = np.flatnonzero(sk.tri_part == PIT)
PIT_UV = sk.tri_uv[pit_tri[np.argmax(sk.tri_density[pit_tri])]].mean(0)  # teksel zieleni kabiny
del maps, sk
paint_mat = pk.paint_material("zero_paint", *imgs)
glass_mat = pk.simple_material("glass", srgb(60, 74, 78), 0.22, 0.06)
bands = [(0.83, (150, 52, 46)), (0.93, (72, 58, 50))]
disc_mat = pk.simple_material("prop_disc", (1, 1, 1), 1, 0.9, pk.disc_image(bands, base=(66, 56, 50)))

def tidy_lod(rest, lod):
    if lod == 1:  # drut anteny
        pk.delete_faces(rest, [i for f, lo, hi in pk.components(rest) if hi[2] - lo[2] > 3 and hi[0] - lo[0] < 0.02 for i in f])
        return
    # LOD2 nie ma wnętrza: wypełnienie pod szybami, żeby przez otwór kabiny nie było widać morza
    plug = pk.ellipsoid("plug", (0, 0.27, 1.22), (0.27, 0.36, 1.22), plain, 8, 6)
    pk.set_face_attrs(plug, PIT, PIT_GREEN)
    uv = plug.data.uv_layers.new(name="atlas").uv
    uv.foreach_set("vector", np.tile(np.array(PIT_UV, np.float32), len(plug.data.loops)))
    pk.join([rest, plug], rest.name)


# --- LOD-y i eksport -----------------------------------------------------------------------------------
pk.export_plane(
    args.out,
    full,
    glass,
    prop,
    muzzles,
    paint_mat,
    glass_mat,
    disc_mat,
    blade=BLADE,
    spinner=SPINNER,
    wing_parts=(WING,),
    outer_parts=(WING, GUN),
    cut_x=WING_CUT_X,
    lods=(
        dict(tris=6000, blades=240, glass=300, drop=(PANEL, HOOK), angle=50),
        dict(tris=1120, blades=60, glass=90, drop=(PANEL, PIT, PILOT, GUN, HOOK, MAST, EXHAUST, ENGINE), angle=65),
    ),
    prepare=tidy_lod,
    normals=source_normals,
)
if args.blend:
    bpy.ops.wm.save_as_mainfile(filepath=args.blend, compress=True)
