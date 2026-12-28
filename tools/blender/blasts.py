"""Wybuchy, plusk i dym z danymi zamiast gotowej barwy (docs/grafika-v3-rtx.md, etap W12): 160 klatek w jednym atlasie.

    blender --background --python-exit-code 1 --python tools/blender/blasts.py -- sim <efekt> --work katalog
    blender --background --python-exit-code 1 --python tools/blender/blasts.py -- render <efekt> --part 0/2 --work katalog
    blender --background --python-exit-code 1 --python tools/blender/blasts.py -- pack --work katalog
    (`szkic <efekt> --out plik.png`: szybki podgląd samej symulacji, bez renderu)

Efekty: fireball ground water airburst smoke. Symulacje i części renderu nie zależą od siebie. Wynik w `assets/textures/fx/`:

    blasts-v1-a-<2k|4k>.avif   R/G/B = światło z prawej, od kamery, z góry (pierwiastek), alfa = krycie
    blasts-v1-b-<2k|4k>.avif   R/G/B = światło z lewej, zza kłębu, z dołu (pierwiastek), alfa = temperatura
    blasts-v1-motion.png       R/G = przesunięcie obrazu do następnej klatki (128 = stoi, pierwiastek ze znakiem)

Pola 256 px („2k”) albo 512 px („4k”, tylko „ultra”), 16 w rzędzie, klatka 0 w lewym górnym rogu; tę samą tabelę ma
`packages/client/src/blast-frames.ts`. Jasność ognia = temperatura do sześcianu; barwę dobiera gra.
"""

import argparse
import os
import sys
from concurrent.futures import ThreadPoolExecutor

import bpy
import numpy as np
import OpenImageIO as oiio
import openvdb
from mathutils import Euler

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fxkit import flow, gas_domain
from planekit import smoothstep
from scankit import SPARE, halve, save_avif

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
COLS, ROWS = 16, 10
RENDER = 512
MOTION = 64  # bok pola w mapie ruchu [px]
STIFF = 0.08  # im więcej, tym gładszy ruch między klatkami
MOTION_MAX = 0.25  # największe przesunięcie między klatkami, w bokach pola
GLOW_POWER = 3  # jasność ognia = temperatura ** GLOW_POWER
GLOW_MAX = 4.0  # jasność renderu, której odpowiada temperatura 1

# first, count = klatki atlasu; last = ostatnia klatka symulacji; pace = wykładnik czasu (klatki gęściej na początku);
# light = najjaśniejsze światło zapisane jako 1; upright = stoi na dolnej krawędzi pola; albedo, thick = materiał dymu
EFFECTS = {
    "fireball": dict(first=0, count=48, last=72, pace=1.35, light=0.36, upright=False, albedo=0.55, thick=34),
    "ground": dict(first=48, count=32, last=64, pace=1.35, light=0.36, upright=True, albedo=0.60, thick=30),
    "water": dict(first=80, count=32, last=64, pace=1.25, light=0.70, upright=True, albedo=0.97, thick=24),
    "airburst": dict(first=112, count=32, last=56, pace=1.35, light=0.36, upright=False, albedo=0.55, thick=34),
    "smoke": dict(first=144, count=16, last=48, pace=1.0, light=0.60, upright=False, albedo=0.90, thick=12),
}
# skąd świeci słońce, w układzie kamery patrzącej wzdłuż +y
LIGHTS = {"prawa": (1, 0, 0), "kamera": (0, -1, 0), "gora": (0, 0, 1), "lewa": (-1, 0, 0), "tyl": (0, 1, 0), "dol": (0, 0, -1)}

ap = argparse.ArgumentParser()
ap.add_argument("mode", choices=["sim", "szkic", "render", "pack"])
ap.add_argument("effect", nargs="?", choices=list(EFFECTS))
ap.add_argument("--work", required=True)
ap.add_argument("--res", type=int, default=160, help="siatka symulacji")
ap.add_argument("--part", default="0/1", help="która część klatek/ile części")
ap.add_argument("--missing", action="store_true", help="renderuje tylko klatki, których jeszcze nie ma")
ap.add_argument("--samples", type=int, default=48)
ap.add_argument("--out", help="plik szkicu albo katalog atlasu")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :])
WORK = os.path.abspath(args.work)


def sim_frames(effect):
    """Klatki symulacji, z których powstają kolejne pola: pierwsza to 2., bo w 1. nic jeszcze nie ma."""
    e = EFFECTS[effect]
    t = np.linspace(0, 1, e["count"]) ** e["pace"]
    f = np.rint(2 + t * (e["last"] - 2)).astype(int)
    for i in range(1, len(f)):  # na początku krok byłby krótszy od klatki
        f[i] = max(f[i], f[i - 1] + 1)
    return f


# --- symulacja ----------------------------------------------------------------------------------------


def sphere_points(n):
    k = np.arange(n) + 0.5
    z, a = 1 - 2 * k / n, 2.4 * k
    return np.stack([np.sqrt(1 - z * z) * np.cos(a), np.sqrt(1 - z * z) * np.sin(a), z], -1)


def build(effect, d, rng):
    fire = dict(flow_type="BOTH", use_initial_velocity=True)
    cold = dict(flow_type="SMOKE", temperature=0.0)
    if effect == "fireball":  # benzyna rozlana w powietrzu: kula z wielu pękających kłębów, potem czarny dym
        d.alpha, d.beta = 0.0, 0.085
        d.burning_rate, d.flame_smoke, d.flame_vorticity = 0.40, 1.6, 1.0
        d.vorticity = 0.3
        for p in sphere_points(46):
            c = p * rng.uniform(0.10, 0.31) + (0, 0, -0.16)
            flow(c, rng.uniform(0.04, 0.11), 5, fuel_amount=2.2, temperature=2.2, density=0.8, velocity_normal=1.2,
                 velocity_coord=tuple(p * rng.uniform(1.4, 4.6) + rng.normal(0, 0.7, 3)), **fire)
    elif effect == "ground":  # uderzenie: ogień rozlany po gruncie; wyrzuconą ziemię dokłada `spray`
        d.alpha, d.beta = -0.06, 0.17
        d.burning_rate, d.flame_smoke, d.flame_vorticity = 0.42, 1.4, 1.0
        d.vorticity = 0.3
        for k in range(34):
            a, r = 2.4 * k, 0.04 + 0.31 * (k / 34) ** 0.5
            flow((r * np.cos(a), r * np.sin(a), -0.87 + rng.uniform(0, 0.07)), rng.uniform(0.045, 0.10), 5, fuel_amount=2.0, temperature=2.2, density=0.9, velocity_normal=1.0,
                 velocity_coord=(3.4 * np.cos(a) * r / 0.3 + rng.normal(0, 0.6), 3.4 * np.sin(a) * r / 0.3 + rng.normal(0, 0.6), rng.uniform(0.8, 4.2) * (1.4 - r / 0.35)), **fire)
        for k in range(9):  # kurz podniesiony przez wyrzuconą ziemię
            a, r = 2.4 * k, 0.12 * (k / 9) ** 0.5
            flow((r * np.cos(a), r * np.sin(a), -0.92), rng.uniform(0.05, 0.09), 7, density=1.0, use_initial_velocity=True,
                 velocity_coord=(9 * r * np.cos(a), 9 * r * np.sin(a), rng.uniform(2, 4.5)), **cold)
    elif effect == "water":  # sama mgła; słup i koronę z kropel dokłada `spray`
        d.alpha, d.beta = -0.9, 0.0
        d.vorticity = 0.25
        d.use_dissolve_smoke, d.dissolve_speed = True, 90
        for k in range(8):  # mgła niesiona przez słup
            a, r = 2.4 * k, 0.08 * (k / 8) ** 0.5
            flow((r * np.cos(a), r * np.sin(a), -0.93), rng.uniform(0.04, 0.07), 10, density=0.35, use_initial_velocity=True,
                 velocity_coord=(6 * r * np.cos(a), 6 * r * np.sin(a), rng.uniform(1.5, 4.5)), **cold)
        for k in range(14):  # piana przy tafli
            a = 2 * np.pi * (k + rng.uniform(-0.3, 0.3)) / 14
            flow((0.16 * np.cos(a), 0.16 * np.sin(a), -0.94), rng.uniform(0.04, 0.07), 10, density=1.0, use_initial_velocity=True,
                 velocity_coord=(4.2 * np.cos(a), 4.2 * np.sin(a), rng.uniform(0.6, 2.2)), **cold)
    elif effect == "airburst":  # rozpad: ogień w kilku miejscach; smugi za odłamkami dokłada `trails`
        d.alpha, d.beta = 0.0, 0.05
        d.burning_rate, d.flame_smoke, d.flame_vorticity = 0.65, 1.5, 1.0
        d.vorticity = 0.3
        for p in sphere_points(34):
            c = p * rng.uniform(0.05, 0.24)
            flow(c, rng.uniform(0.035, 0.09), 4, fuel_amount=1.9, temperature=1.2, density=1.0, velocity_normal=1.4,
                 velocity_coord=tuple(p * rng.uniform(1.5, 6.0) + rng.normal(0, 0.9, 3)), **fire)
    else:  # kłąb dymu, okrągły z każdej strony
        d.alpha, d.beta = 0.0, 0.0
        d.vorticity = 0.3
        lean = np.array(Euler((0.7, 0.5, 0.3)).to_matrix())  # inaczej kule z biegunów, w osi siatki, wystrzeliwały ogonki
        for p in sphere_points(26) @ lean.T:
            c = p * rng.uniform(0.22, 0.34)
            flow(c, rng.uniform(0.12, 0.2), 4, flow_type="SMOKE", density=1.0, temperature=0.0, use_initial_velocity=True, velocity_normal=0.8,
                 velocity_coord=tuple(p * rng.uniform(0.3, 1.3)))


# (ile strug, kąt od pionu [°]: od, do, prędkość [boki pola / 2 na klatkę]: od, do, gęstość)
SPRAY = {
    "water": [(150, 0, 13, 0.105, 0.185, 1.0), (190, 24, 55, 0.045, 0.092, 0.7)],
    "ground": [(110, 0, 20, 0.090, 0.180, 1.5), (150, 25, 62, 0.050, 0.105, 1.1)],
}
DROPS = 900  # kropel w strudze
FALL = 0.0068  # przyspieszenie spadania
AIR = 0.018  # hamowanie w powietrzu


def splat(p, mass, layers):
    """Rozkłada punkty (układ pola −1..1) po wokselach; `layers` = wagi punktów w kolejnych siatkach wyniku."""
    n = args.res
    q = (p.reshape(-1, 3) + 1) * n / 2 - 0.5
    i = np.floor(q).astype(int)
    ok = ((i >= 0) & (i < n - 1)).all(1) & (mass.ravel() > 0)
    i, f, mass = i[ok], (q - i)[ok], mass.ravel()[ok]
    layers = [np.broadcast_to(w, p.shape[:-1]).ravel()[ok] for w in layers]
    out = np.zeros((len(layers), n**3))
    for c in range(8):
        o = np.array([c >> 2 & 1, c >> 1 & 1, c & 1])
        w = np.prod(np.where(o, f, 1 - f), 1) * mass
        k = (i + o) @ (n * n, n, 1)
        for grid, layer in zip(out, layers):
            grid += np.bincount(k, w * layer, n**3)
    return (out * (n / 160) ** 3).reshape(-1, n, n, n).astype(np.float32)


def spray(effect, t):
    """Woda albo ziemia wyrzucona z punktu na dole pola po `t` klatkach. Krople jednej strugi mają różną prędkość,
    więc struga wyciąga się w szpikulec, a potem strzępi i opada. Siatki: gęstość, ogień, pęd (x, y, z)."""
    rng = np.random.default_rng(21)
    total = 0
    for count, lo, hi, slow, fast, amount in SPRAY[effect]:
        tilt = np.radians(lo + (hi - lo) * rng.random(count) ** (0.7 if lo else 0.6))
        turn = 2 * np.pi * (np.arange(count) + rng.random(count)) / count * 7
        speed = (slow + (fast - slow) * rng.random(count)) * (1 - 0.35 * (tilt - np.radians(lo)) / np.radians(hi - lo))
        way = np.stack([np.sin(tilt) * np.cos(turn), np.sin(tilt) * np.sin(turn), np.cos(tilt)], -1)
        start = rng.uniform(0, 5, count)
        u = rng.random((count, DROPS)) ** 1.4  # 0 = czoło strugi
        v = way[:, None] * (speed[:, None] * (1 - 0.72 * u))[..., None]
        fray = rng.normal(0, 1, (count, DROPS, 3))
        weight = rng.uniform(0.3, 1.7, (count, DROPS))
        s = np.maximum(t - start, 0)[:, None, None]
        p = v * (1 - np.exp(-AIR * s)) / AIR + fray * (0.010 + 0.0026 * s) * np.minimum(s / 6, 1)
        p[..., 2] += -0.95 - 0.5 * FALL * s[..., 0] ** 2
        p[..., :2] += rng.normal(0, 0.05, (count, 1, 2))
        now = v * np.exp(-AIR * s)
        now[..., 2] -= FALL * s[..., 0]
        weight = weight * (s[..., 0] > 0) * (p[..., 2] > -0.98) / (1 + 0.035 * s[..., 0]) * amount * 3400 / DROPS
        total = total + splat(p, weight, [1, 0, *np.moveaxis(now, -1, 0)])
    return total


# (ile odłamków, prędkość, spadanie, jak długo się palą [klatki], 0 = we wszystkie strony, 1 = tylko w górę)
TRAILS = {"fireball": (11, 0.084, 0.0004, 22, 0.45), "airburst": (20, 0.108, 0.0005, 28, 0.0)}
PUFF = 26  # punktów w jednym kłębku smugi


def trails(effect, t):
    """Płonące odłamki: każdy zostawia na torze kłębki dymu, które rosną i rzedną, a pali się tylko przy samym odłamku."""
    count, speed, fall, burn, up = TRAILS[effect]
    rng = np.random.default_rng(33)
    way = sphere_points(count) @ np.array(Euler((0.9, 0.4, 0.2)).to_matrix()).T
    way[:, 2] += up
    way = way / np.linalg.norm(way, axis=1, keepdims=True) * speed * rng.uniform(0.4, 1.2, (count, 1))
    size, span = rng.uniform(0.6, 1.3, count), burn * rng.uniform(0.6, 1.0, count)
    born = np.arange(0, burn, 0.2)
    wobble = rng.normal(0, 1, (count, len(born), 3))
    spread_ = rng.normal(0, 1, (count, len(born), PUFF, 3))
    lump = rng.uniform(0.2, 1.8, (count, len(born)))
    age = t - born
    left = np.clip(1 - born / span[:, None], 0, 1)  # odłamek się wypala
    alive = (age >= 0) * (left > 0) * lump
    path = way[:, None] * ((1 - np.exp(-0.07 * born)) / 0.07)[None, :, None]
    path[..., 2] -= fall * born**2
    path = path + (0, 0, {"fireball": -0.14}.get(effect, 0.03))
    a = np.maximum(age, 0)
    grow = (0.007 + 0.0085 * a**0.6)[None, :, None] * size[:, None, None]
    p = (path + wobble * grow * 0.8)[:, :, None] + spread_ * grow[:, :, None]
    near = np.clip(1 - a / 2.2, 0, 1)
    head = way[:, None] * np.exp(-0.07 * born)[None, :, None] * (a < 2)[None, :, None]
    amount = (alive * size[:, None] * (0.35 + 0.65 * left) / (1 + 0.05 * a))[:, :, None] * np.ones(PUFF)
    return splat(p, amount, [1.8, (near * 1.5)[None, :, None], *np.moveaxis(head[:, :, None], -1, 0)])


def particles(effect, t):
    """Wszystko, czego nie liczy symulacja: gęstość, ogień, pęd (x, y, z); None, gdy efekt nic nie dokłada."""
    return spray(effect, t) if effect in SPRAY else trails(effect, t) if effect in TRAILS else None


def simulate(effect):
    bpy.ops.wm.read_homefile(use_empty=True)
    sc = bpy.context.scene
    sc.frame_start, sc.frame_end = 1, int(sim_frames(effect)[-1])
    dom, d = gas_domain(os.path.join(WORK, effect, "cache"), args.res, sc.frame_end)
    d.cache_data_format = "OPENVDB"
    build(effect, d, np.random.default_rng(5))
    bpy.context.view_layer.objects.active = dom
    dom.select_set(True)
    bpy.ops.fluid.bake_all()
    print("INFO symulacja gotowa", effect, flush=True)


def grids(effect, frame, names):
    """Siatki z pamięci symulacji jako tablice (x, y, z[, 3]) całej domeny."""
    path = os.path.join(WORK, effect, "cache", "data", f"fluid_data_{frame:04d}.vdb")
    have = {g.name for g in openvdb.readAllGridMetadata(path)}
    out = []
    for name in names:
        a = np.zeros((args.res,) * 3 + ((3,) if name == "velocity" else ()), np.float32)
        if name in have:
            openvdb.read(path, name).copyToArray(a)
        out.append(a)
    return out


def wall_fade(n):
    """Gaśnięcie przy brzegu pola wzdłuż jednej osi."""
    return smoothstep(0.97, 0.80, np.abs((np.arange(n) + 0.5) / n * 2 - 1)).astype(np.float32)


def shaped(effect, i, density):
    """Gęstość do renderu: nic nie dotyka ścian pola, a pod koniec kłąb rzednie od brzegów."""
    e = EFFECTS[effect]
    wall = wall_fade(args.res)
    floor = wall.copy()
    if e["upright"]:  # od dołu tylko tyle, żeby podstawa nie była ucięta linijką
        half = args.res // 2
        floor[:half] = smoothstep(0.0, 0.05, (np.arange(half) + 0.5) / args.res)
    density = density * wall[:, None, None] * wall[None, :, None] * floor[None, None, :]
    if e["upright"]:  # kopuła zamiast pudełka: kurz i mgła rozlewają się aż po ściany symulacji
        g = (np.arange(args.res) + 0.5) / args.res * 2 - 1
        side, top = np.hypot(g[:, None], g[None]), np.maximum(g, 0)
        density = density * smoothstep(0.97, 0.66, (side[..., None] ** 3 + top**3) ** (1 / 3)).astype(np.float32)
    if effect != "smoke":
        density = density * (1 - smoothstep(0.5, 1.0, i / (e["count"] - 1)))
    return density


# --- szkic --------------------------------------------------------------------------------------------


def sketch(effect):
    """Każda klatka z rozproszeniem pojedynczym liczonym w numpy: do strojenia ruchu i kształtu."""
    e = EFFECTS[effect]
    n = args.res
    rows = (e["count"] + 15) // 16
    sheet = np.zeros((rows * n, 16 * n, 3), np.float32)
    step = 2 / n
    for i, f in enumerate(sim_frames(effect)):
        dens, flame = grids(effect, int(f), ("density", "flame"))
        if (more := particles(effect, f - 1)) is not None:
            dens, flame = dens + more[0], np.maximum(flame, np.clip(more[1], 0, 1))
        tau = shaped(effect, i, dens) * e["thick"] * step
        through = np.exp(-(np.cumsum(tau, 1) - tau / 2))  # do kamery (−y)
        sun = 0.65 * np.exp(-0.6 * (np.cumsum(tau[:, :, ::-1], 2)[:, :, ::-1])) + 0.35 * np.exp(-0.6 * np.cumsum(tau, 1))
        albedo = {"water": 0.9, "smoke": 0.8}.get(effect, 0.22)
        a = 1 - np.exp(-tau.sum(1))
        grey = (through * tau * (albedo * sun + 0.12 * albedo)).sum(1)
        hot = (through * np.clip(flame, 0, 1.2) ** 2).sum(1) * step * 14
        fire = np.stack([hot * 1.0, hot * 0.42, hot * 0.10], -1)
        rgb = grey[..., None] * 1.3 + fire + np.array([0.24, 0.36, 0.52]) * (1 - a[..., None])
        rgb = np.clip(1 - np.exp(-1.3 * rgb), 0, 1) ** (1 / 2.2)
        r, c = i // 16, i % 16
        y = (rows - 1 - r) * n
        sheet[y : y + n, c * n : (c + 1) * n] = rgb.transpose(1, 0, 2)
        sheet[y, :], sheet[:, c * n] = 0, 0
    img = bpy.data.images.new("s", sheet.shape[1], sheet.shape[0])
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.dstack([sheet, np.ones(sheet.shape[:2], np.float32)]).ravel())
    img.file_format = "PNG"
    img.save(filepath=os.path.abspath(args.out))


# --- render -------------------------------------------------------------------------------------------


def volume_material(name, albedo, thick, glow):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out, vol = nt.nodes.new("ShaderNodeOutputMaterial"), nt.nodes.new("ShaderNodeVolumePrincipled")
    vol.inputs["Color"].default_value = (albedo,) * 3 + (1,)
    vol.inputs["Density"].default_value = thick
    vol.inputs["Anisotropy"].default_value = 0.3
    vol.inputs["Density Attribute"].default_value = "density"
    nt.links.new(vol.outputs[0], out.inputs["Volume"])
    if glow:
        at, power, mul = nt.nodes.new("ShaderNodeAttribute"), nt.nodes.new("ShaderNodeMath"), nt.nodes.new("ShaderNodeMath")
        at.attribute_name = "flame"
        power.operation, mul.operation = "POWER", "MULTIPLY"
        power.inputs[1].default_value = 3.0  # rdzeń świeci dużo mocniej niż brzeg płomienia
        mul.inputs[1].default_value = 60
        nt.links.new(at.outputs["Fac"], power.inputs[0])
        nt.links.new(power.outputs[0], mul.inputs[0])
        nt.links.new(mul.outputs[0], vol.inputs["Emission Strength"])
    return m


def studio():
    """Sama kamera z boku i słońce; bez nieba, bo światło z każdej strony ma trafić do osobnego obrazu."""
    bpy.ops.wm.read_homefile(use_empty=True)
    sc = bpy.context.scene
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.refresh_devices()
    for d in prefs.devices:
        d.use = d.type == "OPTIX"
    sc.render.engine = "CYCLES"
    c = sc.cycles
    c.device, c.samples, c.use_denoising = "GPU", args.samples, True
    c.max_bounces = c.volume_bounces = 8
    r = sc.render
    r.film_transparent = True
    r.resolution_x = r.resolution_y = RENDER
    r.image_settings.file_format, r.image_settings.color_mode = "OPEN_EXR", "RGBA"
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.angle = np.pi, 0.3
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type, cam.data.ortho_scale = "ORTHO", 2.0
    cam.location, cam.rotation_euler = (0, -6, 0), (np.pi / 2, 0, 0)
    sc.collection.objects.link(sun)
    sc.collection.objects.link(cam)
    sc.camera = cam
    return sc, sun


def frame_file(effect, i, name):
    return os.path.join(WORK, effect, "klatki", f"{i:02d}-{name}.exr")


def projected_motion(effect, i, frames):
    """Średnia prędkość tego, co widać z kamery, między klatką `i` a następną (x, z w wokselach na jednostkę czasu)."""
    first, last = int(frames[i]), int(frames[min(i + 1, len(frames) - 1)])
    flux, mass = 0, 0
    drops, drop_mass = 0, 0
    for f in range(first, max(last, first + 1)):
        dens, vel = grids(effect, f, ("density", "velocity"))
        seen = dens * np.exp(-np.cumsum(dens, 1) * EFFECTS[effect]["thick"] * 2 / args.res)
        flux, mass = flux + (vel[..., (0, 2)] * seen[..., None]).sum(1), mass + seen.sum(1)
        if (more := particles(effect, f - 0.5)) is not None:
            drops, drop_mass = drops + np.stack([more[2], more[4]], -1).sum(1) * args.res / 2, drop_mass + more[0].sum(1)
    # gaz ma prędkość w jednostkach symulacji, krople od razu w wokselach na klatkę; łączy je dopiero `pack`
    zero = np.zeros_like(mass)
    return np.stack([flux[..., 0], flux[..., 1], mass, *((drops[..., 0], drops[..., 1], drop_mass) if effect in SPRAY or effect in TRAILS else (zero,) * 3)]).astype(np.float32)


def render(effect):
    from mathutils import Vector

    e = EFFECTS[effect]
    frames = sim_frames(effect)
    sc, sun = studio()
    lit, hot = volume_material("dym", e["albedo"], e["thick"], False), volume_material("ogien", e["albedo"], e["thick"], True)
    part, parts = map(int, args.part.split("/"))
    voxel = 2 / args.res
    os.makedirs(os.path.join(WORK, effect, "klatki"), exist_ok=True)
    for i in range(e["count"])[part::parts]:
        done = os.path.join(WORK, effect, "klatki", f"{i:02d}-ruch.npy")  # powstaje na końcu, więc znaczy: klatka gotowa
        if args.missing and os.path.exists(done):
            continue
        dens, flame = grids(effect, int(frames[i]), ("density", "flame"))
        if (more := particles(effect, int(frames[i]) - 1)) is not None:
            dens, flame = dens + more[0], np.maximum(flame, np.clip(more[1], 0, 1))
        dens = shaped(effect, i, dens)
        path = os.path.join(WORK, effect, "klatki", f"{i:02d}.vdb")
        out = []
        for name, a in (("density", dens), ("flame", np.clip(flame, 0, 1.5))):
            g = openvdb.FloatGrid()
            g.copyFromArray(np.where(a > 1e-3, a, 0).astype(np.float32), tolerance=0)
            g.transform = openvdb.createLinearTransform([[voxel, 0, 0, 0], [0, voxel, 0, 0], [0, 0, voxel, 0], [voxel / 2 - 1] * 3 + [1]])
            g.name, g.gridClass, g.saveFloatAsHalf = name, openvdb.GridClass.FOG_VOLUME, True
            out.append(g)
        openvdb.write(path, grids=out)
        data = bpy.data.volumes.new("v")
        data.filepath = path
        data.materials.append(lit)
        o = bpy.data.objects.new("v", data)
        sc.collection.objects.link(o)
        burning = float(flame.max()) > 0.02
        last = "ogien" if burning else "dol"
        for seed, (name, d) in enumerate((*LIGHTS.items(), ("ogien", None))):
            if d is None and not burning:
                continue
            sun.hide_render = d is None
            data.materials[0] = hot if d is None else lit
            sc.cycles.seed = seed
            if d is not None:
                sun.rotation_euler = Vector(d).to_track_quat("Z", "Y").to_euler()
            sc.render.filepath = frame_file(effect, i, name)
            # siatka zostaje na karcie w obrębie klatki; ostatni obraz bez tego zwalnia ją, inaczej następna klatka byłaby pusta
            sc.render.use_persistent_data = name != last
            bpy.ops.render.render(write_still=True)
        bpy.data.objects.remove(o)
        bpy.data.volumes.remove(data)
        np.save(done, projected_motion(effect, i, frames))
        print("INFO", effect, i, flush=True)


# --- atlas --------------------------------------------------------------------------------------------


def shrink(a, k):
    h, w = a.shape[0] // k, a.shape[1] // k
    return a.reshape(h, k, w, k, *a.shape[2:]).mean((1, 3))


def spread(v, w):
    """Wartości `v` tam, gdzie waga `w` jest duża, a poza kłębem wartość z najbliższego brzegu (filtrowanie nie wciąga czerni)."""
    levels = [(v * w[..., None], w)]
    while levels[-1][1].shape[0] > 4:
        levels.append(tuple(shrink(a, 2) for a in levels[-1]))
    c, m = levels.pop()
    fill = c / np.maximum(m, 1e-6)[..., None]
    for c, m in reversed(levels):
        k = np.clip(m * 8, 0, 1)[..., None]
        fill = np.repeat(np.repeat(fill, 2, 0), 2, 1) * (1 - k) + c / np.maximum(m, 1e-6)[..., None] * k
    return fill


def load_exr(path):
    """Obraz RGBA, wiersz 0 = dół; działa na wątkach, w odróżnieniu od wczytywania przez Blendera."""
    return np.maximum(oiio.ImageBuf(path).get_pixels(oiio.FLOAT)[::-1], 0)


def load_frame(effect, i):
    """(światło (6), krycie, jasność ognia) jednej klatki, wiersz 0 = dół."""
    maps = [load_exr(frame_file(effect, i, name)) for name in LIGHTS]
    a = np.clip(np.mean([m[..., 3] for m in maps], 0), 0, 1)  # odszumianie nie rusza krycia
    light = np.stack([m[..., :3].mean(-1) for m in maps], -1) / np.maximum(a, 0.02)[..., None]
    fire = frame_file(effect, i, "ogien")
    glow = load_exr(fire)[..., :3].mean(-1) if os.path.exists(fire) else np.zeros_like(a)
    side = wall_fade(RENDER)
    glow = glow * side * np.where(EFFECTS[effect]["upright"] & (np.arange(RENDER) < RENDER // 2), 1, side)[:, None]
    return spread(light, np.where(a > 0.02, a, 0)), a, glow


def sample(img, x, y):
    """Odczyt dwuliniowy `img` (h, w, k) w pikselach (x, y)."""
    n = img.shape[0]
    x, y = np.clip(x, 0, n - 1.001), np.clip(y, 0, n - 1.001)
    i, j = y.astype(int), x.astype(int)
    fy, fx = (y - i)[..., None], (x - j)[..., None]
    return (img[i, j] * (1 - fx) + img[i, j + 1] * fx) * (1 - fy) + (img[i + 1, j] * (1 - fx) + img[i + 1, j + 1] * fx) * fy


def blur(a, times=1):
    for _ in range(times):
        for ax in (0, 1):
            p = np.concatenate([np.take(a, [0], ax), a, np.take(a, [-1], ax)], ax)
            n = a.shape[ax]
            a = (np.take(p, range(n), ax) + 2 * a + np.take(p, range(2, n + 2), ax)) / 4
    return a


def mismatch(a, b, move):
    """Ile brakuje, żeby klatka `a` przesunięta o pół kroku zgadzała się z `b` cofniętą o pół kroku."""
    y, x = np.mgrid[: a.shape[0], : a.shape[1]]
    half = move * a.shape[0] / 2
    return np.abs(sample(a, x - half[..., 0], y - half[..., 1]) - sample(b, x + half[..., 0], y + half[..., 1])).mean()


def refine(a, b, move):
    """Przepływ optyczny (Horn–Schunck) od grubej siatki do drobnej, zaczynając od ruchu z symulacji."""
    n = a.shape[0]
    for size in (32, 64, 128):
        k = n // size
        sa, sb = shrink(a, k), shrink(b, k)
        m = shrink(move, move.shape[0] // size) if move.shape[0] >= size else np.repeat(np.repeat(move, size // move.shape[0], 0), size // move.shape[0], 1)
        y, x = np.mgrid[:size, :size]
        for _ in range(4):
            half = m * size / 2
            wa, wb = sample(sa, x - half[..., 0], y - half[..., 1]), sample(sb, x + half[..., 0], y + half[..., 1])
            mean = (wa + wb) / 2
            gy, gx = np.gradient(mean, axis=(0, 1))
            gt = wb - wa
            xx, xy, yy = (gx * gx).sum(-1), (gx * gy).sum(-1), (gy * gy).sum(-1)
            xt, yt = (gx * gt).sum(-1), (gy * gt).sum(-1)
            stiff = STIFF
            d = np.zeros_like(m)
            for _ in range(24):
                avg = blur(d)
                r1 = xx * avg[..., 0] + xy * avg[..., 1] + xt
                r2 = xy * avg[..., 0] + yy * avg[..., 1] + yt
                det = (xx + stiff) * (yy + stiff) - xy * xy
                d = avg - np.stack([(yy + stiff) * r1 - xy * r2, (xx + stiff) * r2 - xy * r1], -1) / det[..., None]
            m = blur(m + np.clip(d, -1.5, 1.5) / size)  # bez wygładzania pole się zawija i kłąb robi młynki
        move = m
    return move


def motion_maps(effect, looks):
    """Przesunięcia do następnej klatki (boki pola) dla każdej klatki efektu, (count, MOTION, MOTION, 2), wiersz 0 = dół."""
    e = EFFECTS[effect]
    raw = [np.load(os.path.join(WORK, effect, "klatki", f"{i:02d}-ruch.npy")).transpose(0, 2, 1) for i in range(e["count"])]
    k = raw[0].shape[1]
    grid = (np.arange(MOTION) + 0.5) / MOTION * k - 0.5
    gx, gy = np.meshgrid(grid, grid)

    def guess(i, scale):
        gas, mass, drops, drop_mass = raw[i][:2] * scale, raw[i][2], raw[i][3:5], raw[i][5]
        steps = sim_frames(effect)
        step = steps[i + 1] - steps[i]
        w = mass + drop_mass
        v = ((gas + drops) / np.maximum(w, 1e-5)).transpose(1, 2, 0) * step / k
        v = spread_any(sample(np.concatenate([v * w[..., None], w[..., None]], -1), gx, gy))
        return blur(v, 1)

    pairs = range(0, e["count"] - 1)
    small = [shrink(x, x.shape[0] // MOTION) for x in looks]
    probe = [i for i in pairs if looks[i + 1][..., 0].max() > 0.2]
    scales = np.linspace(0, 0.16, 17)
    cost = [sum(mismatch(small[i], small[i + 1], guess(i, s)) for i in probe[::3]) for s in scales]
    scale = scales[int(np.argmin(cost))]
    out = np.zeros((e["count"], MOTION, MOTION, 2), np.float32)
    fine = (np.arange(128) + 0.5) / 128 * MOTION - 0.5
    fx, fy = np.meshgrid(fine, fine)

    def solve(i):
        a, b = looks[i], looks[i + 1]
        flow0 = guess(i, scale)
        out[i] = np.clip(shrink(refine(a, b, flow0), 128 // MOTION), -MOTION_MAX, MOTION_MAX)
        gy, gx = np.gradient(out[i] * MOTION / 2, axis=(0, 1))
        fold = ((1 + gx[..., 0]) * (1 + gy[..., 1]) - gx[..., 1] * gy[..., 0] < 0.15) & (shrink(a[..., 0], 128 // MOTION) > 0.05)
        # tak jak w grze: z małej mapy, rozciągniętej na całe pole
        return [*(mismatch(a, b, sample(m, fx, fy)) for m in (np.zeros_like(flow0), flow0, out[i])), fold.mean()]

    with ThreadPoolExecutor(6) as pool:
        err = np.sum(list(pool.map(solve, pairs)), 0)
    print(f"INFO {effect}: ruch, skala {scale:.3f}, niezgodność klatek: przenikanie 100 %, z symulacji {err[1] / err[0]:.0%}, po poprawieniu {err[2] / err[0]:.0%}, "
          f"zawinięte {err[3] / len(pairs):.2%} pola, największe przesunięcie {np.abs(out).max():.2f} boku", flush=True)
    return out


def spread_any(vw):
    """`vw` = wartości wymnożone przez wagę i waga: wartości rozlane poza kłąb."""
    w = vw[..., -1]
    w = w / max(w.max(), 1e-6)
    v = vw[..., :-1] / np.maximum(vw[..., -1:], 1e-6)
    return spread(v, np.where(w > 1e-3, w, 0))


def pack():
    bpy.ops.wm.read_homefile(use_empty=True)
    big = [np.zeros((ROWS * RENDER, COLS * RENDER, 4), np.float32) for _ in range(2)]
    for img in big:
        img[..., 3] = SPARE
    motion = np.full((ROWS * MOTION, COLS * MOTION, 4), 128 / 255, np.float32)
    motion[..., 2], motion[..., 3] = 0, 1
    for effect, e in EFFECTS.items():
        if not os.path.exists(frame_file(effect, e["count"] - 1, "gora")):
            print("INFO brak klatek", effect)
            continue

        def place(i, effect=effect, e=e):
            light, a, glow = load_frame(effect, i)
            heat = np.clip(glow / GLOW_MAX, 0, 1) ** (1 / GLOW_POWER)
            k = e["first"] + i
            x, y = k % COLS * RENDER, k // COLS * RENDER
            stored = np.sqrt(np.clip(light / e["light"], 0, 1))
            for img, three, extra in zip(big, (stored[..., :3], stored[..., 3:]), (a, heat)):
                cell = img[y : y + RENDER, x : x + RENDER]
                cell[..., :3] = three[::-1]
                cell[..., 3] = SPARE + extra[::-1] * (1 - SPARE)
            q = RENDER // 128
            look = np.concatenate([shrink(a, q)[..., None], shrink(stored[..., 1:3] * a[..., None], q), shrink(heat, q)[..., None]], -1)
            return look, np.percentile(light[a > 0.3], 99.7) if (a > 0.3).any() else 0, np.percentile(glow, 99.95)

        with ThreadPoolExecutor(6) as pool:
            looks, peak, hottest = zip(*pool.map(place, range(e["count"])))
        print(f"INFO {effect}: najjaśniejsze światło {max(peak):.2f} (w tabeli {e['light']}), ogień do {max(hottest):.2f} (w tabeli {GLOW_MAX})", flush=True)
        for i, m in enumerate(motion_maps(effect, looks)):
            k = e["first"] + i
            x, y = k % COLS * MOTION, k // COLS * MOTION
            m = m * smoothstep(1, 0.86, np.abs((np.arange(MOTION) + 0.5) / MOTION * 2 - 1))[None, :, None]
            motion[y : y + MOTION, x : x + MOTION, :2] = (np.rint(np.sign(m) * np.sqrt(np.abs(m) / MOTION_MAX) * 127) + 128)[::-1] / 255
    out = os.path.abspath(args.out) if args.out else os.path.join(ROOT, "assets", "textures", "fx")
    os.makedirs(out, exist_ok=True)
    for img, name in zip(big, "ab"):
        for size, px, quality in (("4k", img, 78), ("2k", halve(img), 84)):
            save_avif(os.path.join(out, f"blasts-v1-{name}-{size}.avif"), px, quality)
    img = bpy.data.images.new("ruch", motion.shape[1], motion.shape[0], alpha=False)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(motion[::-1].ravel())
    img.file_format = "PNG"
    path = os.path.join(out, "blasts-v1-motion.png")
    img.save(filepath=path)
    print("INFO ruch", os.path.getsize(path) // 1024, "KB")


if args.mode == "sim":
    simulate(args.effect)
elif args.mode == "szkic":
    sketch(args.effect)
elif args.mode == "render":
    render(args.effect)
else:
    pack()
