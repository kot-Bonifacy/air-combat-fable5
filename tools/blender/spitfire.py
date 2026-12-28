"""Spitfire Mk IIa (etapy G2c i W14): bryła i tekstury barking_dogo + poprawki → assets/models/spitfire/spitfire-v3.glb.

    blender --background --python-exit-code 1 --python tools/blender/spitfire.py -- [--draft] [--out plik.glb]
            [--blend plik.blend] [--maps katalog]

Obok zapisuje atlas 4K dla poziomu „ultra” (`spitfire-v3-color|orm|normal-4k.avif`) w tym samym układzie UV; `--draft` go pomija.
Lotki, stery i klapy to osobne węzły na osiach zawiasów (`planekit.MOVABLE`). Po zmianie modelu puścić `damage.py`, `debris.py`
i `gear_parts.py`.

Inaczej niż w Bf 109 i Zero blachy, nity i malowanie są ze źródła: skrypt przepieka jego trzy mapy do nowego atlasu,
a dorysowuje tylko to, czego brakowało. Współrzędne w układzie gry (m): x lewe skrzydło, y góra, z nos.
"""

import argparse
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix
from mathutils.kdtree import KDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import planekit as pk
from planekit import AILERON, ELEVATOR, FLAP, RUDDER, blend, game, smoothstep, srgb
from scankit import save_avif

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC = os.path.join(ROOT, "assets-src", "spitfire")

ap = argparse.ArgumentParser()
ap.add_argument("--draft", action="store_true", help="bez nadpróbkowania, szybka próba malowania")
ap.add_argument("--out", default=os.path.join(ROOT, "assets", "models", "spitfire", "spitfire-v3.glb"))
ap.add_argument("--blend", default="")
ap.add_argument("--maps", default="")
ap.add_argument("--geometry-only", action="store_true")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
ATLAS = 2048
SS = 1 if args.draft else 2

# etykiety części (atrybut ścian `part`)
FUS, WING, STAB, RUD, FRAME, EXHAUST, MAST, GUN, SPINNER, BLADE, WELL, PIT, PILOT, WHEEL, PLATE, NOSE, BAY = range(17)
SKIN = (FUS, WING, STAB, RUD, FRAME, EXHAUST, SPINNER, WELL, PLATE, WHEEL)
WING_CUT_X = 2.80  # podział na wing_L/R_outer (urywane w G5): tuż przed lotką, żeby odpadała w całości

# węzły źródła wg części; numery z eksportu Sketchfaba, podwozie główne pominięte świadomie
NODES = {
    FUS: (162, 134, 230, 232),
    WING: (166, 128, 130, 146, 212, 228),
    STAB: (164, 184, 186, 218, 220),
    RUD: (214, 216),
    FRAME: (126,),
    EXHAUST: (132, 222, 224),
    MAST: (136, 142, 144, 148, 152, 154, 156, 158, 176, 178, 188, 190, 192, 208),
    GUN: (180, 182),
    PLATE: (168, 170),  # klapki na burtach kadłuba
    BLADE: (150,),
    SPINNER: (160,),
    WHEEL: (140, 194, 196),  # kółko ogonowe: w Mk IIa stałe
}
GLASS = (138, 172, 174, 226)
WELL_C, WELL_R = (1.6215, 1.6615), 0.3235  # środek (|x|, z) i promień wnęki koła
LEG = (0.72, 1.93)  # nasada goleni
GUN_X = (2.15, 2.77, 3.06, 3.97)  # czerwone łaty na lufach

# ruchome części: węzły źródła, które do nich należą (lotki są w węźle 212 razem z okuciami skrzydła)
MOVES = {ELEVATOR: (184, 186, 220), RUDDER: (214, 216, 142, 144, 188, 190)}
AILERON_NODE = 212
# zawiasy (początek, koniec) na środku grubości steru; lotki i klapy lewe, prawe są lustrzane
AILERON_X = (2.83, 4.85)
ELEVATOR_HINGE = ((-1.05, 0.455, -3.631), (1.05, 0.455, -3.631))
RUDDER_HINGE = ((0, -0.05, -3.775), (0, 1.30, -3.775))
FLAP_X = (0.804, 2.766)  # obrys klapy narysowany w teksturze źródła
FLAP_Z = lambda x: 0.494 + 0.1233 * (x - 0.804)

SKY = srgb(176, 180, 150)
BAY_GREEN = srgb(120, 128, 104)  # wnętrze płatowca: szarozielona farba RAF
BLACK = srgb(24, 25, 27)


def cut_flap(wing, s, plain):
    """Klapa krokodylowa: płat spodu skrzydła na zawiasie, jego wewnętrzna strona i wnęka nad nim. Zwraca (klapa, części, zawias)."""
    x0, x1 = FLAP_X
    hinge_no = (-s * (FLAP_Z(x1) - FLAP_Z(x0)), 0, x1 - x0)
    bm = bmesh.new()
    bm.from_mesh(wing.data)
    low = lambda f: game(f.normal)[1] < -0.2 and 0.4 < s * game(f.calc_center_median())[0] < 3.2 and game(f.calc_center_median())[2] < 1.5
    for co, no in (((s * x0, 0, 0), (1, 0, 0)), ((s * x1, 0, 0), (1, 0, 0)), ((s * x0, 0, FLAP_Z(x0)), hinge_no)):
        faces = [f for f in bm.faces if low(f)]
        geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=blend(co), plane_no=blend(no))
    bm.to_mesh(wing.data)
    bm.free()
    hit = pk.surface(wing)
    c, n = pk.face_centers(wing)
    ax = s * c[:, 0]
    inside = (n[:, 1] < 0) & (ax > x0) & (ax < x1) & (c[:, 2] < FLAP_Z(ax))
    skin = pk.separate(wing, np.flatnonzero(inside).tolist(), "flap")
    print("INFO klapa", s, "ścian", int(inside.sum()))

    def edge(x):
        """Krawędź spływu skrzydła."""
        z = np.arange(0.2, 0.6, 0.002)
        return next(q for q in z if hit((s * x, 1, q), (0, -1, 0))) + 0.001

    skin_hit = pk.surface(skin)
    grid = lambda y, out: [[(s * x, y(s * x, z), z) for z in np.linspace(FLAP_Z(x) - 0.002, edge(x), 6)] for x in np.linspace(x0 - out, x1 + out, 12)]

    def at(x, z, k):
        """Wysokość między spodem (k = 0) a wierzchem (k = 1), odsunięta od poszycia o najwyżej 8 mm."""
        x = s * min(max(s * x, x0 + 0.003), x1 - 0.003)
        top, low = hit((x, 1, z), (0, -1, 0)), skin_hit((x, -2, z), (0, 1, 0))
        if top is None or low is None:
            near = skin_hit((x, -2, z + 0.004), (0, 1, 0))
            return near[1] if near else None
        gap = min(0.008, 0.4 * (top[1] - low[1]))
        return low[1] + gap if k == 0 else top[1] - gap

    inner = pk.sheet("inner", grid(lambda x, z: at(x, z, 0), -0.002), (0, 1, 0), plain)
    # wnęka zachodzi za brzeg otworu, żeby po otwarciu nie prześwitywało niebo
    roof_pts, floor = (grid(lambda x, z, k=k: at(x, z, k), 0.004) for k in (1, 0))
    roof = pk.sheet("roof", roof_pts, (0, -1, 0), plain)
    front = pk.sheet("front", [[(*r[0][:2], r[0][2]), (r[0][0], f[0][1] - 0.012, r[0][2])] for r, f in zip(roof_pts, floor)], (0, 0, -1), plain)
    sides = [pk.sheet("side", [[a, b] for a, b in zip(roof_pts[i], floor[i])], (s * d, 0, 0), plain) for i, d in ((0, 1), (-1, -1))]
    for o in (inner, roof, front, *sides):
        pk.set_face_attrs(o, BAY, BAY_GREEN, 0.6)
    pk.set_move(inner, FLAP)
    pk.set_move(skin, FLAP)
    hinge = [(s * x, skin_hit((s * x, -2, FLAP_Z(x) - 0.004), (0, 1, 0))[1], FLAP_Z(x)) for x in (x0 + 0.01, x1 - 0.01)]
    return skin, [inner, roof, front, *sides], hinge if s > 0 else hinge[::-1]


def build(src):
    img = lambda stem, kind: next(i.name for i in bpy.data.images if i.name.startswith(f"{stem}_{kind}"))
    for i in bpy.data.images:
        if "baseColor" not in i.name:
            i.colorspace_settings.name = "Non-Color"
    textured = {s: pk.source_material("src_" + s, *(img(s, k) for k in ("baseColor", "metallicRoughness", "normal"))) for s in ("Plane", "Cabin")}
    plain = pk.source_material("plain")
    node = lambda i: src[f"Object_{i}"]

    def use(o, part, material):
        o.data.materials.clear()
        o.data.materials.append(material)
        pk.set_face_attrs(o, part, SKY)
        return o

    def use_part(o, part):
        pk.set_face_attrs(o, part, SKY)
        return o

    plane = [use(node(i), part, textured["Plane"]) for part, ids in NODES.items() for i in ids]
    donor = pk.NormalDonor(pk.join([pk.duplicate(o, "d") for o in plane], "donor"))
    for o in plane:
        pk.drop_custom_normals(o)
        pk.weld(o, 1e-4)

    # --- wnęki kół: gładkie płaty w głębi wycięte, otwory zasklepione na wysokości poszycia ---
    def wheel_well(lo, hi):
        a, b = sorted((abs(lo[0]), abs(hi[0])))
        return a > 0.6 and b < 1.98 and lo[2] > 1.3 and hi[2] < 2.06 and hi[1] < -0.3

    wing = node(166)
    lab = pk.smooth_patches(wing)
    c, _ = pk.face_centers(wing)
    inner = [f for f in (np.flatnonzero(lab == k) for k in range(lab.max() + 1)) if len(f) < 100 and wheel_well(c[f].min(0), c[f].max(0))]
    pk.delete_faces(wing, np.concatenate(inner).tolist())
    faces, outlines = pk.fill_loops(wing, wheel_well, lambda c: (0, -1, 0))
    cap = use(pk.separate(wing, faces, "cap"), WELL, plain)

    # --- ruchome części: numery na ścianach, klapy wycięte ze spodu, noski w szczelinach ---
    for move, ids in MOVES.items():
        for i in ids:
            pk.set_move(node(i), move)
    ail = node(AILERON_NODE)
    big = [f for f, _, _ in pk.components(ail) if len(f) > 60]
    assert len(big) == 2, "inny podział lotek niż oczekiwany"
    pk.set_move(ail, AILERON, np.concatenate(big))
    hinges, noses = {}, []
    side = {1: "L", -1: "R"}
    for s in side:
        flap, inner, hinges[f"flap_{side[s]}"] = cut_flap(wing, s, plain)
        plane.append(use_part(flap, WING))
        noses += inner
        hit = pk.surface(ail)

        def middle(x):
            """Środek czoła lotki."""
            face = max((p.z for y in np.linspace(-0.28, 0.0, 57) if (p := hit((s * x, y, 3), (0, 0, -1)))), default=None)
            ends = [hit((s * x, d, face - 0.004), (0, -d, 0))[1] for d in (1, -1)]
            return (s * x, sum(ends) / 2, face)

        a, b = middle(AILERON_X[0]), middle(AILERON_X[1])
        hinges[f"aileron_{side[s]}"] = (a, b) if s > 0 else (b, a)
        nose = pk.hinge_nose("aileron", ail, a, b, (0, 1, 0), plain)
        pk.set_move(nose, AILERON)
        noses.append(nose)
        nose = pk.hinge_nose("elevator", node(184), (s * 0.06, *ELEVATOR_HINGE[0][1:]), (s * 1.05, *ELEVATOR_HINGE[0][1:]), (0, 1, 0), plain)
        pk.set_move(nose, ELEVATOR)
        noses.append(nose)
    nose = pk.hinge_nose("rudder", node(214), *RUDDER_HINGE, (1, 0, 0), plain, n=12)
    pk.set_move(nose, RUDDER)
    noses.append(nose)
    hinges |= {"elevator": ELEVATOR_HINGE, "rudder": RUDDER_HINGE}
    for o in noses:
        if "part" not in o.data.attributes:
            pk.set_face_attrs(o, NOSE, srgb(52, 48, 38), 0.8)
    print("INFO zawiasy", {k: tuple(tuple(round(float(q), 3) for q in p) for p in v) for k, v in hinges.items()})

    # --- wnętrze kabiny: zostaje to, co widać przez szyby ---
    pit = [o for o in src.values() if o.name not in {f"Object_{i}" for i in GLASS} and o not in plane and o.data.materials and o.data.materials[0].name.startswith("Cabin")]
    pit = use(pk.join(pit, "pit"), PIT, textured["Cabin"])
    pk.drop_custom_normals(pit)
    probe = pk.join([pk.duplicate(o, "p") for o in [pit] + plane], "probe")
    n = len(pit.data.polygons)
    vis = pk.seen_from_outside(probe, list(range(n)), 200)
    bpy.data.objects.remove(probe)
    for f, _, _ in pk.components(pit):  # element widoczny w co najmniej 30 % zostaje cały, inaczej ma poszarpany brzeg
        if vis[f].mean() > 0.3:
            vis[f] = True
    pk.delete_faces(pit, np.flatnonzero(~vis).tolist())
    print("INFO kabina: widocznych ścian", int(vis.sum()), "z", n)
    pk.decimate(pit, 6500)

    crew = pk.pilot(plain, PILOT, vest=srgb(128, 104, 58), suit=srgb(70, 78, 92), helmet=srgb(74, 50, 34))
    for o in crew:
        o.data.transform(Matrix.Translation(blend((0, 0.015, -0.125))) @ Matrix.Scale(0.97, 4))

    # --- szyby: sama zewnętrzna powłoka ---
    glass = pk.join([node(i) for i in GLASS], "glass")
    pk.drop_custom_normals(glass)
    pk.weld(glass)
    c, nr = pk.face_centers(glass)
    out = nr[:, 0] * c[:, 0] + nr[:, 1] * (c[:, 1] - 0.35) + nr[:, 2] * (c[:, 2] - 0.5) * 0.3
    pk.delete_faces(glass, np.flatnonzero(out < 0).tolist())

    # --- śmigło ---
    blades = node(150)
    spinner = node(160)
    lab = [f for f, _, _ in pk.components(blades) if len(f) > 300]
    assert len(lab) == 3, "inny podział śmigła niż oczekiwany"
    prop = pk.prop_axis([pk.separate(pk.duplicate(blades, "b"), f, "blade") for f in lab], spinner)

    hit = pk.surface(node(166))
    muzzles = {}
    for s, side in ((1, "L"), (-1, "R")):
        for k, x in enumerate(GUN_X, 1):
            le = max((hit((s * x, y, 4), (0, 0, -1)) for y in np.linspace(-0.6, 0.1, 71)), key=lambda p: p.z if p else -9)
            muzzles[f"mg303_{side}{k}"] = tuple(le)
    print("INFO lufy", {k: tuple(round(float(q), 3) for q in v) for k, v in muzzles.items()})
    full = pk.join(plane + [cap, pit] + crew + noses, "full")
    for o in [o for o in bpy.data.objects if o not in (full, glass)]:
        bpy.data.objects.remove(o)
    donor.restrict(full)
    return full, glass, donor, prop, muzzles, outlines, hinges, plain


# =====================================================================================================
full, glass, donor, prop, muzzles, outlines, hinges, plain = build(pk.import_gltf(os.path.join(SRC, "scene.gltf"), pk.GAME_FROM_SOURCE["spitfire"]))
pk.smooth(full, 38)
source_normals = lambda o: donor.apply(o, SKIN)
source_normals(full)
print("INFO LOD0 bez szyb:", pk.tri_count(full), "szyby:", pk.tri_count(glass))
if args.geometry_only:
    bpy.ops.wm.save_as_mainfile(filepath=args.blend)
    sys.exit(0)

# --- atlas i wypiek map pomocniczych ------------------------------------------------------------------
faces = list(range(len(full.data.polygons)))
hidden = ~pk.seen_from_outside(full, faces, 40)
part_of = np.empty(len(faces), np.float32)
full.data.attributes["part"].data.foreach_get("value", part_of)
hidden &= ~np.isin(np.rint(part_of), (NOSE, BAY))  # widać je dopiero po wychyleniu
print("INFO ścian niewidocznych z zewnątrz", int(hidden.sum()), "z", len(faces))
pk.pack_atlas(
    full,
    (WELL, PILOT, NOSE, BAY),
    {NOSE: 0.35, BAY: 0.4, WHEEL: 0.6, PIT: 0.32, PILOT: 0.5, BLADE: 0.5, MAST: 0.5, EXHAUST: 0.7, SPINNER: 0.8},
    margin=0.0012,
    hidden=hidden,
)
maps = pk.bake_maps(full, ATLAS * SS, source_normals=True)
sk = pk.Skin(full, maps)
print("INFO pokrycie atlasu %.0f %%" % (100 * maps["mask"].mean()), "gęstość poszycia px/m w 2K: %.0f" % (np.median(sk.tri_density[np.isin(sk.tri_part, (FUS, WING))]) / SS))
print("INFO nałożone wyspy UV: %.2f %% pola" % (100 * sk.overlap()))


def wells():
    """Schowane podwozie: osłona goleni z połową koła, za jej krawędzią odsłonięta opona, jak w prawdziwym Mk II."""
    for q in outlines:
        sk.contour([WING, WELL], q, 0.012, 0.003)
    i = sk.select([WELL])
    dx, dz = np.abs(sk.p[i, 0]) - WELL_C[0], sk.p[i, 2] - WELL_C[1]
    d = np.hypot(dx, dz)
    out = np.array((WELL_C[0] - LEG[0], WELL_C[1] - LEG[1]))
    out /= np.linalg.norm(out)
    edge = dx * out[0] + dz * out[1] - 0.05  # > 0: za krawędzią osłony
    door = edge < 0
    tyre, hub, gap = ~door & (d > 0.165) & (d < 0.292), ~door & (d <= 0.165), ~door & (d >= 0.292)
    sk._groove(i, edge, 0.012, 0.004, 1.0)
    sk._groove(i, np.where(door, 9, np.minimum(np.abs(d - 0.165), np.abs(d - 0.292))), 0.010, 0.003, 0.6)
    sk.height[i] += np.where(tyre, 0.010 * np.sqrt(np.clip(1 - ((d - 0.2285) / 0.064) ** 2, 0, 1)), 0)
    return i, door, tyre, hub, gap


well = wells()


def small_rivets():
    """Rzędy drobnych nitów na żebrach i wręgach: widać je z bliska, głównie w atlasie 4K. Lotki są kryte płótnem, więc bez nitów."""
    metal = lambda p, n: (np.abs(p[:, 0]) < 2.8) | (p[:, 2] > 0.90 + 0.1945 * (np.abs(p[:, 0]) - 2.83))
    for s in (1, -1):
        for x in np.arange(0.72, 5.3, 0.17):
            sk.rows([WING], (s * x, 0, 0), (1, 0, 0), lambda p: p[:, 2], metal, 0.045, (0.0,), 0.0045, 0.0007)
            sk.ridge([WING], (s * x, 0, 0), (1, 0, 0), metal, 0.045, -0.0005)  # blacha lekko wciągnięta na żebrze
    for z in np.arange(-3.2, 2.3, 0.21):
        sk.rows([FUS], (0, 0, z), (0, 0, 1), lambda p: np.arctan2(p[:, 0], p[:, 1] - 0.15) * 0.45, None, 0.045, (0.0,), 0.0045, 0.0007)
        sk.ridge([FUS], (0, 0, z), (0, 0, 1), None, 0.05, -0.0005)


small_rivets()


def paint():
    p, n, part = sk.p, sk.n, sk.part
    x, y, z = p.T
    ax = np.abs(x)
    fine, mid, coarse = sk.get("noise_a").T
    st_fus, _, blotch = sk.get("noise_b").T
    source = sk.get("color").copy()
    spec = sk.get("spec").copy()  # G = szorstkość, B = metal
    props = sk.get("props")
    ao = sk.get("ao")[:, 0].copy()
    # pod klapkami na burtach źródło ma puste ciemne pole, które wychodzi na LOD2 — przejmuje barwę i mapy klapki
    plate = np.flatnonzero((part == PLATE) & (np.abs(n[:, 0]) > 0.4))[::3]
    tree = KDTree(len(plate))
    for k, i in enumerate(plate):
        tree.insert(p[i], k)
    tree.balance()
    lo, hi = p[plate].min(0) - 0.02, p[plate].max(0) + 0.02
    under = np.flatnonzero((part == FUS) & ((p > lo) & (p < hi)).all(1) & (source.max(1) < 0.055))
    near = np.array([tree.find(p[i])[1:] for i in under])
    ok = near[:, 1] < 0.03
    src_i = plate[near[ok, 0].astype(int)]
    print("INFO pola pod klapkami:", int(ok.sum()), "tekseli")
    for a in (source, spec):
        a[under[ok]] = a[src_i]
    col = source.copy()
    ao[under[ok]] = 1
    drawn = np.isin(part, (WELL, PILOT, NOSE, BAY))  # bez tekstury źródłowej
    skin = np.isin(part, (FUS, WING, STAB, RUD, FRAME, WELL, MAST, PLATE))
    mixin = lambda a, tint: col * (1 - np.clip(a, 0, 1)[:, None]) + np.asarray(tint, np.float32) * np.clip(a, 0, 1)[:, None]

    # --- klapy wnęk w barwie spodu ---
    belly = source[(part == WING) & (n[:, 1] < -0.9) & (ax > 0.6) & (ax < 2.0) & (ao > 0.9)]
    col[part == WELL] = np.median(belly, 0)
    i, door, tyre, hub, gap = well
    for m, tint in ((tyre, srgb(34, 33, 32)), (hub, srgb(96, 100, 100)), (gap, srgb(14, 14, 14))):
        col[i[m]] = tint
    col[part == WELL] *= (1 + 0.16 * (coarse - 0.5) + 0.12 * (mid - 0.5))[part == WELL, None]

    # --- odpryski źródła: jasne plamy o wysokim metalu; reszta to matowa farba ---
    chips = smoothstep(0.34, 0.60, spec[:, 2]) * np.isin(part, (FUS, WING, STAB, RUD, FRAME, SPINNER, MAST, PLATE))

    # --- rowki i nity źródła: przyciemnione, żeby układ blach czytał się z kamery pościgowej ---
    slope = np.hypot(*(a.reshape(-1)[sk.idx] for a in sk.source_slopes()))
    seam = smoothstep(0.10, 0.45, slope) * np.isin(part, (FUS, WING, STAB, RUD))
    grime = srgb(48, 43, 36)
    col = mixin(0.32 * seam * (1 - chips), grime)
    col = mixin(0.30 * sk.dirt * (0.55 + 0.9 * mid) * skin, grime)
    col = mixin(0.35 * np.clip(1 - ao, 0, 1) * skin, grime)

    # --- drobne nity: ciemniejsza obwódka, na co którymś starta farba ---
    col *= (1 - 0.26 * sk.rivets)[:, None]
    rubbed = smoothstep(0.55, 0.9, sk.rivets) * smoothstep(0.62, 0.72, mid) * smoothstep(0.45, 0.6, blotch)
    col = mixin(0.55 * rubbed, srgb(150, 152, 150))
    # przetarcia od butów i osłon przy nasadzie skrzydła, na wierzchu
    walk = np.isin(part, (WING, FUS)) * (n[:, 1] > 0.6) * np.interp(ax, [0.45, 0.6, 1.0, 1.25], [0, 1, 1, 0]) * np.interp(z, [0.3, 0.6, 1.5, 1.9], [0, 1, 1, 0])
    scuff = walk * smoothstep(0.60, 0.74, 0.65 * fine + 0.35 * coarse)
    col = mixin(0.45 * scuff, srgb(146, 146, 138))

    # --- smugi i okopcenia ---
    v = 1 + 0.10 * (coarse - 0.5) + 0.08 * (blotch - 0.5) - 0.10 * smoothstep(0.50, 0.72, st_fus) * (0.4 + 0.6 * smoothstep(0.35, 0.65, coarse))
    col *= np.where(skin, v, 1)[:, None]
    soot = srgb(34, 31, 28)
    plume = np.exp(-(((y - (0.30 + 0.030 * (z - 2.5))) / np.interp(z, [-0.8, 2.6], [0.17, 0.060])) ** 2))
    plume *= np.interp(z, [-0.9, 1.0, 2.45, 3.60, 3.70], [0, 0.45, 1, 0.6, 0]) * (np.abs(n[:, 0]) > 0.25)
    col = mixin(0.72 * plume * (0.45 + 0.95 * st_fus) * (part == FUS), soot)
    oil = np.exp(-((x / 0.15) ** 2)) * (n[:, 1] < -0.3) * np.interp(z, [-2.6, 0.5, 2.6, 3.6], [0, 0.6, 0.6, 0.1])
    col = mixin(0.50 * oil * smoothstep(0.45, 0.66, st_fus) * np.isin(part, (FUS, WING)), srgb(44, 35, 25))

    # --- wydechy: przepalona stal zamiast miedzi ---
    ex = part == EXHAUST
    lum = np.clip(col[ex].mean(1) / 0.12, 0.35, 1.3)[:, None]
    k = (0.65 * smoothstep(0.40, 0.62, mid))[ex, None]
    burnt = np.array(srgb(84, 76, 70), np.float32) * (1 - k) + np.array(srgb(100, 70, 52), np.float32) * k
    col[ex] = burnt * lum * (0.25 + 0.75 * ao[ex, None] ** 1.5)

    # --- śmigło: czarne łopaty, żółte końce, starta krawędź natarcia ---
    hub_c, axis, radius = prop
    rel = p - hub_c.astype(np.float32)
    r = np.linalg.norm(rel - (rel @ axis)[:, None] * axis, axis=1) / radius
    blade = part == BLADE
    tint = np.where((r > 0.938)[:, None], srgb(206, 160, 38), BLACK) * (0.80 + 0.40 * mid)[:, None]
    col[blade] = tint[blade]
    worn = blade * smoothstep(0.64, 0.72, 0.2 * fine + 0.45 * mid + 0.35 * coarse + 0.10 * smoothstep(0.35, 0.65, spec[:, 2]) * r) * (r < 0.93)
    col = mixin(0.55 * worn, srgb(150, 152, 150))

    # --- wnętrze ---
    inside = np.isin(part, (PIT, PILOT))
    # wnęka klapy: żebra co 20 cm i podłużnica, brud w głębi; w spoczynku jest zamknięta, więc wypieczony cień by ją zaczernił
    bay = part == BAY
    rib = np.abs(np.mod(ax, 0.20) - 0.10)
    long = np.abs((z - 0.494 - 0.1233 * (ax - 0.804)) + 0.17)
    frame = np.maximum(1 - smoothstep(0.006, 0.010, rib), 1 - smoothstep(0.006, 0.010, long))
    shade = (0.62 + 0.38 * frame) * (0.80 + 0.35 * mid) * (0.75 + 0.25 * smoothstep(0.0, 0.05, np.minimum(rib, long)))
    col[bay] *= shade[bay, None]
    sk.height[bay] += 0.004 * frame[bay]
    ao[bay], ao[part == NOSE] = 0.75, 0.7
    pit = part == PIT  # miętowa zieleń źródła → przygaszona szarozielona RAF
    lum = (col[pit] @ np.array((0.2126, 0.7152, 0.0722), np.float32))[:, None]
    col[pit] = (0.45 * col[pit] + 0.55 * lum * np.array((0.95, 1.03, 0.86), np.float32)) * 0.72
    col *= np.where(inside, 0.35 + 0.65 * ao, 1)[:, None]
    col *= (1 - 0.68 * sk.groove * skin)[:, None]

    rough = 0.43 + 0.55 * (spec[:, 1] - 0.31) + 0.10 * (blotch - 0.5) + 0.14 * (mid - 0.5) + 0.12 * (coarse - 0.5) + 0.20 * np.clip(plume * (part == FUS) + 0.6 * seam, 0, 1)
    rough = np.where(part == SPINNER, 0.42 + 0.05 * (coarse - 0.5), rough)
    rough = np.where(chips > 0.3, 0.46 + 0.15 * mid, rough)
    rough = np.where(blade, 0.45 + 0.2 * (mid - 0.5), rough)
    rough = np.where(ex, 0.55, np.where(part == PIT, np.maximum(spec[:, 1], 0.4), rough))
    rough = np.where(part == PILOT, props[:, 1], rough)
    rough = np.where(np.isin(part, (NOSE, BAY)), 0.7, rough)
    metal = np.where(part == PIT, spec[:, 2] * 0.6, 0.7 * np.maximum(chips, 0.6 * np.maximum(rubbed, scuff)))
    metal = np.where(ex, 0.6, np.where(blade, 0.6 * worn, metal))
    metal = np.where(drawn, 0, metal)
    rough[i[tyre | gap]] = 0.88
    metal[i[hub]] = 0.4

    # oznaczenia, godło i numery mają zostać jak w źródle: porównanie barwy tam, gdzie nic nie domalowano
    flat = np.isin(part, (FUS, WING, RUD)) & (seam < 0.05) & (sk.groove < 0.05) & (chips < 0.05) & (ao > 0.9) & (plume < 0.05)
    sat = source.max(1) - source.min(1)
    for name, m in (("czerwień", source[:, 0] > 3 * source[:, 2]), ("granat", source[:, 2] > 1.8 * source[:, 0]), ("biel", source.min(1) > 0.5)):
        m = m & flat & ((sat > 0.05) | (name == "biel"))
        same = np.abs(col[m] - source[m]).max(1) < 0.25 * source[m].max(1)
        print("INFO oznaczenia,", name, "— zachowane %.1f %% z %d tekseli" % (100 * same.mean(), m.sum()))

    sk.height += np.where(np.isin(part, (FUS, WING, STAB)), 0.0012 * (blotch - 0.5) + 0.0010 * (coarse - 0.5), 0)
    return np.clip(col, 0, 1), np.clip(rough, 0.05, 1), np.clip(metal, 0, 1), ao


print("INFO malowanie…")
maps_dir = args.maps or bpy.app.tempdir
os.makedirs(maps_dir, exist_ok=True)
painted = paint()
KINDS = ("color", "orm", "normal")
if not args.draft:  # „ultra” dostaje mapy sprzed zmniejszenia
    for name, a, quality in zip(KINDS, pk.compose(sk, *painted, 1), (84, 76, 84)):
        save_avif(f"{os.path.splitext(args.out)[0]}-{name}-4k.avif", a[::-1], quality)
imgs = [
    pk.save_image("spitfire_" + name, a, os.path.join(maps_dir, f"spitfire_{name}.png"), space)
    for name, a, space in zip(KINDS, pk.compose(sk, *painted, SS), ("sRGB", "Non-Color", "Non-Color"))
]
pit_tri = np.flatnonzero(sk.tri_part == PIT)
PIT_UV = sk.tri_uv[pit_tri[np.argmax(sk.tri_density[pit_tri])]].mean(0)
del maps, sk
paint_mat = pk.paint_material("spitfire_paint", *imgs)
glass_mat = pk.simple_material("glass", srgb(60, 74, 78), 0.22, 0.06)
disc_mat = pk.simple_material("prop_disc", (1, 1, 1), 1, 0.9, pk.disc_image([(0.90, (196, 158, 60))]))


def tidy_lod(rest, lod):
    if lod == 1:  # drut anteny
        pk.delete_faces(rest, [i for f, lo, hi in pk.components(rest) if hi[2] - lo[2] > 3 and hi[0] - lo[0] < 0.02 for i in f])
    # wnętrze kabiny z tej odległości znika, a jego trójkąty idą w poszycie; wypełnienie pod szybami zasłania otwór:
    # na LOD1 niskie (nad nim siedzi pilot), na LOD2 pod samo oszklenie
    top = 0.14 if lod == 1 else 0.50
    plug = pk.ellipsoid("plug", (0, 0.40 if lod == 1 else 0.42, 0.50), (0.26, top, 0.68), plain, 10, 6)
    pk.set_face_attrs(plug, PIT, SKY)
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
        dict(tris=6400, blades=240, glass=260, drop=(PIT,), angle=50),
        dict(tris=1180, blades=60, glass=70, drop=(PIT, PILOT, GUN, MAST, WHEEL, PLATE, NOSE, BAY), angle=65),
    ),
    prepare=tidy_lod,
    normals=source_normals,
    hinges=hinges,
)
if args.blend:
    bpy.ops.wm.save_as_mainfile(filepath=args.blend, compress=True)
