"""Atlas strzelania: płomień z luf, trafienia, kurz, bryzgi i dym prochowy, 8 × 8 klatek 128 px.

    blender --background --python-exit-code 1 --python tools/blender/gunfire.py -- render <efekt> --work katalog
    blender --background --python-exit-code 1 --python tools/blender/gunfire.py -- pack --work katalog

Efekty (można liczyć równolegle): flame_mg flame_cannon spark burst dirt spout puff. `pack` składa klatki w
`assets/textures/fx/gunfire-v1.webp`. Układ klatek (ta sama tabela: `EFFECT_CLIPS` w `effect-sprites.ts` i `gun-flash.ts`):

    rząd 0  płomień z boku, wylot przy lewej krawędzi: 4 × karabin, 4 × działko 20 mm (odmiany, nie animacja)
    rząd 1  te same płomienie widziane wzdłuż lufy
    rząd 2  iskry od pocisku karabinowego        rzędy 3–4  wybuch pocisku 20 mm
    rząd 5  kurz z ziemi    rząd 6  słupek wody    rząd 7  dym prochowy
"""

import argparse
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fxkit import flow, gas_domain, load_exr, save_atlas, studio, to_screen
from planekit import smoothstep

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TILE, GRID, RENDER = 128, 8, 256

# first = pierwsza klatka atlasu, frames = klatki symulacji (iskry i woda bez symulacji: kolejne chwile)
EFFECTS = {
    "flame_mg": dict(first=0, frames=[15, 19, 23, 27]),
    "flame_cannon": dict(first=4, frames=[13, 17, 21, 25]),
    "spark": dict(first=16, frames=list(range(8))),
    "burst": dict(first=24, frames=[2, 4, 7, 10, 12, 14, 16, 18, 20, 22, 25, 28, 31, 34, 37, 40]),
    "dirt": dict(first=40, frames=[3, 5, 8, 12, 17, 23, 29, 36]),
    "spout": dict(first=48, frames=list(range(8))),
    "puff": dict(first=56, frames=[5, 8, 11, 15, 19, 24, 29, 34]),
}
FLAMES = ("flame_mg", "flame_cannon")

ap = argparse.ArgumentParser()
ap.add_argument("mode", choices=["render", "pack"])
ap.add_argument("effect", nargs="?", choices=list(EFFECTS))
ap.add_argument("--work", required=True)
ap.add_argument("--podglad", help="PNG atlasu na tle nieba, do obejrzenia")
ap.add_argument("--res", type=int, default=72, help="siatka symulacji")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :])
WORK = os.path.abspath(args.work)


def frame_file(effect, i, view="bok"):
    return os.path.join(WORK, effect, f"{view}-{i:02d}.exr")


def volume_material(color, density, flame=0.0, hot=(1, 0.72, 0.30)):
    m = bpy.data.materials.new("v")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new
    out, vol = N("ShaderNodeOutputMaterial"), N("ShaderNodeVolumePrincipled")
    L(vol.outputs[0], out.inputs["Volume"])
    vol.inputs["Density Attribute"].default_value = "density"
    vol.inputs["Color"].default_value = (*color, 1)
    vol.inputs["Density"].default_value = density
    if flame:
        at, ramp, mul = N("ShaderNodeAttribute"), N("ShaderNodeValToRGB"), N("ShaderNodeMath")
        at.attribute_name = "flame"
        mul.operation = "MULTIPLY"
        mul.inputs[1].default_value = flame
        r = ramp.color_ramp
        r.elements[0].position, r.elements[0].color = 0.02, (0.30, 0.02, 0.0, 1)
        r.elements[1].position, r.elements[1].color = 0.80, (*hot, 1)
        r.elements.new(0.30).color = (1, 0.24, 0.03, 1)
        L(at.outputs["Fac"], ramp.inputs[0])
        L(ramp.outputs[0], vol.inputs["Emission Color"])
        L(at.outputs["Fac"], mul.inputs[0])
        L(mul.outputs[0], vol.inputs["Emission Strength"])
    return m


def build_gas(effect, d, rng):
    """Źródła gazu danego efektu; zwraca materiał objętości."""
    d.alpha, d.beta = 0.0, 0.0
    if effect in FLAMES:  # strumień wzdłuż +X: wylot przy lewej ścianie
        cannon = effect == "flame_cannon"
        d.burning_rate, d.flame_smoke, d.flame_vorticity = (0.9 if cannon else 1.25), 0.15, 0.9
        d.vorticity = 0.35
        d.use_dissolve_smoke, d.dissolve_speed = True, 12
        for k in range(5):  # kilka skośnych strug: języki zamiast gładkiego stożka
            a = 2 * np.pi * k / 5 + 0.4
            off = 0.05 if cannon else 0.025
            spread = rng.uniform(1.0, 3.2) * (1.5 if cannon else 1.0)
            flow((-0.9, off * np.cos(a), off * np.sin(a)), 0.09 if cannon else 0.06, 99, flow_type="FIRE", fuel_amount=1.6,
                 use_initial_velocity=True, velocity_coord=(rng.uniform(13, 21), spread * np.cos(a), spread * np.sin(a)))
        return volume_material((0.3, 0.28, 0.26), 1.0, flame=30)
    if effect == "burst":  # odłamkowo-zapalający 20 mm: błysk, potem szary kłąb
        d.burning_rate, d.flame_smoke, d.flame_vorticity = 1.5, 0.9, 0.6
        d.vorticity = 0.25
        for k in range(20):
            z, a = 1 - 2 * (k + 0.5) / 20, 2.4 * k
            c = np.array([np.sqrt(1 - z * z) * np.cos(a), np.sqrt(1 - z * z) * np.sin(a), z]) * rng.uniform(0.05, 0.12)
            flow(c, rng.uniform(0.07, 0.11), 3, flow_type="BOTH", fuel_amount=1.8, temperature=0.5, density=0.6,
                 use_initial_velocity=True, velocity_normal=1.0, velocity_coord=tuple(c * rng.uniform(50, 120)))
        return volume_material((0.13, 0.12, 0.11), 20, flame=60, hot=(1, 0.80, 0.45))
    if effect == "puff":
        d.vorticity = 0.3
        for k in range(8):
            z, a = 1 - 2 * (k + 0.5) / 8, 2.4 * k
            c = np.array([np.sqrt(1 - z * z) * np.cos(a), np.sqrt(1 - z * z) * np.sin(a), z]) * rng.uniform(0.1, 0.25)
            flow(c, rng.uniform(0.12, 0.2), 4, flow_type="SMOKE", density=1.0, temperature=0.0,
                 use_initial_velocity=True, velocity_coord=tuple(c * 6 + rng.normal(0, 0.6, 3)))
        return volume_material((0.86, 0.86, 0.86), 6)
    # kurz: wyrzut z gruntu, który opada
    d.alpha = -1.2
    d.vorticity = 0.25
    d.use_dissolve_smoke, d.dissolve_speed = True, 60
    for k in range(13):
        a, r = rng.uniform(0, 6.28), rng.uniform(0.0, 0.16)
        side = rng.uniform(1.0, 4.5)
        flow((r * np.cos(a), r * np.sin(a), -0.93), rng.uniform(0.05, 0.09), 5, flow_type="SMOKE", density=1.0, temperature=0.0,
             use_initial_velocity=True, velocity_coord=(side * np.cos(a), side * np.sin(a), rng.uniform(3, 9)))
    return volume_material((0.86, 0.86, 0.86), 16)


def build_spout():
    """Słupek wody z kropel: wąski, wysoki rdzeń i niższa korona; każda kropla leci po paraboli i rzednie."""
    rng = np.random.default_rng(3)
    m = bpy.data.materials.new("woda")
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.9, 0.93, 0.95, 1)
    bsdf.inputs["Roughness"].default_value = 0.6
    n = 420
    core = rng.random(n) < 0.6
    up = np.where(core, rng.uniform(0.5, 1.9, n), rng.uniform(0.25, 0.85, n))  # wysokość szczytu
    out = np.where(core, rng.normal(0, 0.10, n), rng.uniform(0.15, 0.5, n) * rng.choice([-1, 1], n))
    turn = rng.uniform(0, np.pi, n)
    start = rng.uniform(0, 0.16, n)
    size = rng.uniform(0.012, 0.045, n) * np.where(core, 1.15, 0.8)
    objs = []
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=1)
    first = bpy.context.object
    first.data.materials.append(m)
    for k in range(n):
        o = first if k == 0 else first.copy()
        if k:
            bpy.context.scene.collection.objects.link(o)
        objs.append(o)

    def pose(i):
        t = (i + 0.8) / 8 * 1.05
        for k, o in enumerate(objs):
            s = max(0.0, t - start[k])
            z = -0.95 + up[k] * (4 * s * (1 - s))  # szczyt w połowie życia
            r = out[k] * s
            speed = abs(1 - 2 * s) * up[k]
            fade = size[k] * (1.0 if 0 < s < 0.98 and z > -0.96 else 0.0) * (1 - 0.45 * s)
            o.location = (r * np.cos(turn[k]), r * np.sin(turn[k]), z)
            o.scale = (fade, fade, fade * (1 + 2.2 * speed))

    return pose


def build_sparks():
    """Iskry: 64 smużki z jednego punktu, hamowanych powietrzem; każda klatka to kreska między dwiema chwilami."""
    rng = np.random.default_rng(11)
    m = bpy.data.materials.new("iskra")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    em, out = nt.nodes.new("ShaderNodeEmission"), nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(em.outputs[0], out.inputs[0])
    n = 64
    v = rng.normal(0, 1, (n, 3))
    v /= np.linalg.norm(v, axis=1, keepdims=True)
    reach = rng.uniform(0.3, 0.95, n)[:, None]
    life = rng.uniform(0.45, 1.0, n)
    objs = []
    for _ in range(n):
        bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=1, radius2=0.15, depth=1)
        o = bpy.context.object
        o.data.materials.append(m)
        o.rotation_mode = "QUATERNION"
        objs.append(o)

    def pose(i):
        from mathutils import Vector

        t = (i + 0.9) / 8
        far = lambda s: v * reach * (1 - np.exp(-3.2 * max(s, 0))) + np.array([0, 0, -0.10]) * s * s
        a, b = far(t), far(t - 0.2)
        for k, o in enumerate(objs):
            d = Vector(a[k] - b[k])
            o.location = Vector((a[k] + b[k]) / 2)
            o.rotation_quaternion = Vector((0, 0, -1)).rotation_difference(d)
            thick = 0.014 * max(0.0, 1 - t / life[k]) ** 0.5
            o.scale = (thick, thick, d.length)
        heat = 1 - t
        em.inputs["Color"].default_value = (1, 0.35 + 0.4 * heat, 0.08 + 0.35 * heat, 1)
        em.inputs["Strength"].default_value = 3 + 14 * heat

    return pose


def render(effect):
    bpy.ops.wm.read_homefile(use_empty=True)
    sc = bpy.context.scene
    frames = EFFECTS[effect]["frames"]
    sc.frame_start, sc.frame_end = 1, max(max(frames), 2)
    pose = None
    if effect in ("spark", "spout"):
        pose = build_sparks() if effect == "spark" else build_spout()
    else:
        dom, d = gas_domain(os.path.join(WORK, effect, "cache"), args.res, sc.frame_end)
        dom.data.materials.append(build_gas(effect, d, np.random.default_rng(5)))
        bpy.context.view_layer.objects.active = dom
        dom.select_set(True)
        bpy.ops.fluid.bake_all()
    cam = studio(sc, RENDER)
    for i, f in enumerate(frames):
        if pose:
            pose(i)
        else:
            sc.frame_set(f)
        sc.render.filepath = frame_file(effect, i)
        bpy.ops.render.render(write_still=True)
        if effect in FLAMES:  # drugi raz wzdłuż lufy, od przodu
            side = cam.location.copy(), cam.rotation_euler.copy()
            cam.location, cam.rotation_euler = (6, 0, 0), (np.pi / 2, 0, np.pi / 2)
            sc.render.filepath = frame_file(effect, i, "przod")
            bpy.ops.render.render(write_still=True)
            cam.location, cam.rotation_euler = side
    print("INFO gotowe", effect, flush=True)


def glow(px, sigma):
    """Rozmycie Gaussa barwy (poświata), w dziedzinie częstotliwości."""
    f = np.fft.fftfreq(px.shape[0])
    kernel = np.exp(-2 * (np.pi * sigma) ** 2 * (f[:, None] ** 2 + f[None] ** 2))
    return np.stack([np.maximum(np.fft.ifft2(np.fft.fft2(px[..., c]) * kernel).real, 0) for c in range(3)], -1)


def tile(effect, i, view="bok"):
    px = load_exr(frame_file(effect, i, view), RENDER)
    g = (np.arange(RENDER) + 0.5) / RENDER * 2 - 1
    x, y = np.meshgrid(g, g)
    age = i / (len(EFFECTS[effect]["frames"]) - 1)
    side = smoothstep(1.0, 0.8, np.abs(x)) * smoothstep(1.0, 0.8, np.abs(y))
    if effect in FLAMES:
        # płomień stygnie z odległością od wylotu: biały u nasady, pomarańczowy na językach
        cool = np.exp(-1.5 * (x + 0.9)) if view == "bok" else np.exp(-3.0 * np.hypot(x, y)) * 2.2
        px *= (0.9 * cool)[..., None]
        px[..., :3] *= np.array([1, 0.62, 0.30])
        px[..., :3] += (0.22 * glow(px[..., :3], 5) + 0.16 * glow(px[..., :3], 14)) * np.array([1, 0.62, 0.32])
        if view == "bok":  # wylot dotyka lewej krawędzi
            taper = 0.95 - 0.55 * smoothstep(0.0, 1.0, x)
            side = smoothstep(0.98, 0.35, x) * smoothstep(taper, 0.35 * taper, np.abs(y)) * smoothstep(-1.0, -0.94, x)
    elif effect == "spark":
        r2 = (x * x + y * y)[..., None]
        flash = np.exp(-r2 / 0.012) * 7 * max(0, 1 - 2.4 * age) + np.exp(-r2 / 0.07) * 0.8 * max(0, 1 - 1.6 * age)
        px[..., :3] += flash * np.array([1, 0.55, 0.16])
        px[..., :3] += glow(px[..., :3], 2.5) * np.array([1, 0.6, 0.25])
    elif effect == "burst":
        px[..., :3] *= np.array([0.6, 0.36, 0.14]) if i < 3 else 1.0
        px[..., :3] += 0.4 * glow(px[..., :3], 14) * np.array([1, 0.55, 0.2]) * max(0, 1 - 6 * age)
        px *= 1 - smoothstep(0.6, 1.0, age)
    elif effect in ("dirt", "spout"):
        if effect == "spout":  # mgiełka między kroplami
            px = np.maximum(px, 0.55 * np.concatenate([glow(px[..., :3], 5), glow(np.repeat(px[..., 3:], 3, -1), 5)[..., :1]], -1))
        side = smoothstep(1.0, 0.8, np.abs(x)) * smoothstep(1.0, 0.8, y) * smoothstep(-0.995, -0.9, y)
        px *= 1 - smoothstep(0.55, 1.0, age)
    px *= side[..., None]
    rgb, a = to_screen(px)
    if effect in FLAMES or effect == "spark" or (effect == "burst" and i < 3):  # samo dodane światło bieleje na tle nieba, więc jasne miejsca też zasłaniają
        a = np.maximum(a, 0.95 * rgb.max(-1, keepdims=True))
    if effect in ("dirt", "spout", "puff"):  # biel; barwę nadaje gra
        rgb = np.minimum(np.repeat(rgb.mean(-1, keepdims=True), 3, -1) * 1.2, a)
    out = np.concatenate([np.clip(rgb, 0, 1), a], -1)
    k = RENDER // TILE
    return out.reshape(TILE, k, TILE, k, 4).mean((1, 3))


def pack():
    bpy.ops.wm.read_homefile(use_empty=True)
    atlas = np.zeros((TILE * GRID, TILE * GRID, 4), np.float32)

    def put(k, t):
        row, col = GRID - 1 - k // GRID, k % GRID  # klatka 0 w lewym górnym rogu
        atlas[row * TILE : (row + 1) * TILE, col * TILE : (col + 1) * TILE] = t

    for effect, e in EFFECTS.items():
        for i in range(len(e["frames"])):
            put(e["first"] + i, tile(effect, i))
            if effect in FLAMES:
                put(e["first"] + GRID + i, tile(effect, i, "przod"))
    if args.podglad:
        sky = np.array([0.42, 0.55, 0.68], np.float32)
        img = bpy.data.images.new("podglad", TILE * GRID, TILE * GRID)
        img.colorspace_settings.name = "Non-Color"
        over = np.clip(atlas[..., :3] + sky * (1 - atlas[..., 3:]), 0, 1)
        img.pixels.foreach_set(np.concatenate([over, np.ones_like(over[..., :1])], -1).astype(np.float32).ravel())
        img.file_format = "PNG"
        img.save(filepath=os.path.abspath(args.podglad))
    save_atlas(atlas, os.path.join(ROOT, "assets", "textures", "fx", "gunfire-v1.webp"))


if args.mode == "render":
    render(args.effect)
else:
    pack()
