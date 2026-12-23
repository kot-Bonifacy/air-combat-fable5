"""Spitfire Mk IIa (etap G2c): bryła i tekstury barking_dogo + poprawki → assets/models/spitfire/spitfire-v2.glb.

    blender --background --python-exit-code 1 --python tools/blender/spitfire.py -- [--draft] [--out plik.glb]
            [--blend plik.blend] [--maps katalog]

Inaczej niż w Bf 109 i Zero blachy, nity i malowanie są ze źródła: skrypt przepieka jego trzy mapy do nowego atlasu,
a dorysowuje tylko to, czego brakowało. Współrzędne w układzie gry (m): x lewe skrzydło, y góra, z nos.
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
from planekit import blend, smoothstep, srgb

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC = os.path.join(ROOT, "assets-src", "spitfire")

ap = argparse.ArgumentParser()
ap.add_argument("--draft", action="store_true", help="bez nadpróbkowania, szybka próba malowania")
ap.add_argument("--out", default=os.path.join(ROOT, "assets", "models", "spitfire", "spitfire-v2.glb"))
ap.add_argument("--blend", default="")
ap.add_argument("--maps", default="")
ap.add_argument("--geometry-only", action="store_true")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
ATLAS = 2048
SS = 1 if args.draft else 2

# Ułożenie modelu źródłowego w grze zmierzone przed G2c (macierz z plane-mesh.ts: skala do rozpiętości 11,23 m,
# wyśrodkowanie po bbox z podwoziem). Wypalone, więc strefy trafień i lufy z JSON zostają na swoich miejscach.
SCALE = 1.1172780075794888
GAME_FROM_SOURCE = Matrix.Translation((0, 0.0983499447, 0.0341188788)) @ Matrix.Scale(SCALE, 4)

# Mk IIa miał kółko ogonowe stałe; plan G2c chowa je dla czystej sylwetki. True przywraca je bez innych zmian.
TAILWHEEL = False

# etykiety części (atrybut ścian `part`)
FUS, WING, STAB, RUD, FRAME, EXHAUST, MAST, GUN, SPINNER, BLADE, WELL, TAILCAP, PIT, PILOT, WHEEL, PLATE = range(16)
SKIN = (FUS, WING, STAB, RUD, FRAME, EXHAUST, SPINNER, WELL, TAILCAP, PLATE)
WING_CUT_X = 2.9  # podział na wing_L/R_outer (urywane w G5)

# węzły źródła wg części; numery z eksportu Sketchfaba, podwozie i koła pominięte świadomie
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
    WHEEL: (140, 194, 196) if TAILWHEEL else (),
}
GLASS = (138, 172, 174, 226)
WELL_C, WELL_R = (1.6215, 1.6615), 0.3235  # środek (|x|, z) i promień wnęki koła
LEG = (0.72, 1.93)  # nasada goleni
GUN_X = (2.15, 2.77, 3.06, 3.97)  # czerwone łaty na lufach

SKY = srgb(176, 180, 150)
BLACK = srgb(24, 25, 27)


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

    plane = [use(node(i), part, textured["Plane"]) for part, ids in NODES.items() for i in ids]
    donor = pk.NormalDonor(pk.join([pk.duplicate(o, "d") for o in plane], "donor"))
    for o in plane:
        pk.drop_custom_normals(o)
        pk.weld(o, 1e-4)

    # --- wnęki kół i kółka ogonowego: gładkie płaty w głębi wycięte, otwory zasklepione na wysokości poszycia ---
    caps, outlines = [], {}

    def close(o, part, inside, down):
        lab = pk.smooth_patches(o)
        c, _ = pk.face_centers(o)
        gone = []
        for k in range(lab.max() + 1):
            f = np.flatnonzero(lab == k)
            if len(f) < 100 and inside(c[f].min(0), c[f].max(0)):
                gone += f.tolist()
        pk.delete_faces(o, gone)
        faces, outlines[part] = pk.fill_loops(o, inside, lambda c: down)
        cap = pk.separate(o, faces, "cap")
        use(cap, part, plain)
        caps.append(cap)
        print("INFO wnęka", part, "wycięte ściany", len(gone), "łaty", len(outlines[part]))

    def wheel_well(lo, hi):
        a, b = sorted((abs(lo[0]), abs(hi[0])))
        return a > 0.6 and b < 1.98 and lo[2] > 1.3 and hi[2] < 2.06 and hi[1] < -0.3

    close(node(166), WELL, wheel_well, (0, -1, 0))
    if not TAILWHEEL:
        close(node(162), TAILCAP, lambda lo, hi: hi[1] < -0.06 and lo[2] > -3.56 and hi[2] < -3.30 and hi[0] < 0.05, (0, -1, 0))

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
    full = pk.join(plane + caps + [pit] + crew, "full")
    for o in [o for o in bpy.data.objects if o not in (full, glass)]:
        bpy.data.objects.remove(o)
    donor.restrict(full)
    return full, glass, donor, prop, muzzles, outlines, plain


# =====================================================================================================
full, glass, donor, prop, muzzles, outlines, plain = build(pk.import_gltf(os.path.join(SRC, "scene.gltf"), GAME_FROM_SOURCE))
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
print("INFO ścian niewidocznych z zewnątrz", int(hidden.sum()), "z", len(faces))
pk.pack_atlas(
    full,
    (WELL, TAILCAP, PILOT),
    {PIT: 0.32, PILOT: 0.5, BLADE: 0.5, MAST: 0.5, EXHAUST: 0.7, SPINNER: 0.8},
    margin=0.0012,
    hidden=hidden,
)
maps = pk.bake_maps(full, ATLAS * SS, source_normals=True)
sk = pk.Skin(full, maps)
print("INFO pokrycie atlasu %.0f %%" % (100 * maps["mask"].mean()), "gęstość poszycia px/m w 2K: %.0f" % (np.median(sk.tri_density[np.isin(sk.tri_part, (FUS, WING))]) / SS))
print("INFO nałożone wyspy UV: %.2f %% pola" % (100 * sk.overlap()))


def wells():
    """Schowane podwozie: osłona goleni z połową koła, za jej krawędzią odsłonięta opona, jak w prawdziwym Mk II."""
    for q in outlines[WELL]:
        sk.contour([WING, WELL], q, 0.012, 0.003)
    for q in outlines.get(TAILCAP, ()):
        sk.contour([FUS, TAILCAP], q, 0.009, 0.002)
    if not TAILWHEEL:
        sk.line([TAILCAP], (0, 0, 0), (1, 0, 0), None, 0.008, 0.002)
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
    drawn = np.isin(part, (WELL, TAILCAP, PILOT))  # bez tekstury źródłowej
    skin = np.isin(part, (FUS, WING, STAB, RUD, FRAME, WELL, TAILCAP, MAST, PLATE))
    mixin = lambda a, tint: col * (1 - np.clip(a, 0, 1)[:, None]) + np.asarray(tint, np.float32) * np.clip(a, 0, 1)[:, None]

    # --- klapy wnęk w barwie spodu ---
    belly = source[(part == WING) & (n[:, 1] < -0.9) & (ax > 0.6) & (ax < 2.0) & (ao > 0.9)]
    col[drawn & (part != PILOT)] = np.median(belly, 0)
    i, door, tyre, hub, gap = well
    for m, tint in ((tyre, srgb(34, 33, 32)), (hub, srgb(96, 100, 100)), (gap, srgb(14, 14, 14))):
        col[i[m]] = tint
    col[drawn & (part != PILOT)] *= (1 + 0.16 * (coarse - 0.5) + 0.12 * (mid - 0.5))[drawn & (part != PILOT), None]

    # --- odpryski źródła: jasne plamy o wysokim metalu; reszta to matowa farba ---
    chips = smoothstep(0.34, 0.60, spec[:, 2]) * np.isin(part, (FUS, WING, STAB, RUD, FRAME, SPINNER, MAST, PLATE))

    # --- rowki i nity źródła: przyciemnione, żeby układ blach czytał się z kamery pościgowej ---
    slope = np.hypot(*(a.reshape(-1)[sk.idx] for a in sk.source_slopes()))
    seam = smoothstep(0.10, 0.45, slope) * np.isin(part, (FUS, WING, STAB, RUD))
    grime = srgb(48, 43, 36)
    col = mixin(0.32 * seam * (1 - chips), grime)
    col = mixin(0.30 * sk.dirt * (0.55 + 0.9 * mid) * skin, grime)
    col = mixin(0.35 * np.clip(1 - ao, 0, 1) * skin, grime)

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
    pit = part == PIT  # miętowa zieleń źródła → przygaszona szarozielona RAF
    lum = (col[pit] @ np.array((0.2126, 0.7152, 0.0722), np.float32))[:, None]
    col[pit] = (0.45 * col[pit] + 0.55 * lum * np.array((0.95, 1.03, 0.86), np.float32)) * 0.72
    col *= np.where(inside, 0.35 + 0.65 * ao, 1)[:, None]
    col *= (1 - 0.68 * sk.groove * skin)[:, None]

    rough = 0.50 + 0.55 * (spec[:, 1] - 0.31) + 0.14 * (mid - 0.5) + 0.12 * (coarse - 0.5) + 0.20 * np.clip(plume * (part == FUS) + 0.6 * seam, 0, 1)
    rough = np.where(part == SPINNER, 0.42 + 0.05 * (coarse - 0.5), rough)
    rough = np.where(chips > 0.3, 0.46 + 0.15 * mid, rough)
    rough = np.where(blade, 0.45 + 0.2 * (mid - 0.5), rough)
    rough = np.where(ex, 0.55, np.where(part == PIT, np.maximum(spec[:, 1], 0.4), rough))
    rough = np.where(part == PILOT, props[:, 1], rough)
    metal = np.where(part == PIT, spec[:, 2] * 0.6, 0.7 * chips)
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
imgs = [
    pk.save_image("spitfire_" + name, a, os.path.join(maps_dir, f"spitfire_{name}.png"), space)
    for name, a, space in zip(("color", "orm", "normal"), pk.compose(sk, *paint(), SS), ("sRGB", "Non-Color", "Non-Color"))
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
        dict(tris=1180, blades=60, glass=70, drop=(PIT, PILOT, GUN, MAST, WHEEL, PLATE), angle=65),
    ),
    prepare=tidy_lod,
    normals=source_normals,
)
if args.blend:
    bpy.ops.wm.save_as_mainfile(filepath=args.blend, compress=True)
