"""Atlas efektów (etap G5): wybuch, dym i plusk z symulacji gazu, 8 × 8 klatek 256 px.

    blender --background --python-exit-code 1 --python tools/blender/effects.py -- sim explosion|smoke|splash --work katalog
    blender --background --python-exit-code 1 --python tools/blender/effects.py -- render explosion|smoke|splash --part 0/2 --work katalog
    blender --background --python-exit-code 1 --python tools/blender/effects.py -- pack --work katalog

Symulacje są niezależne, a render dzieli się na części, więc wszystko idzie równolegle; `pack` składa klatki w
`assets/textures/fx/effects-v1.webp`. Klatki 0–31 wybuch, 32–47 dym, 48–63 plusk (ta sama tabela: `effects-atlas.ts`).
Barwa jest od razu ekranowa (sRGB) i wymnożona przez krycie: ogień może świecić ponad krycie, dym tylko zasłania.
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
ap = argparse.ArgumentParser()
ap.add_argument("mode", choices=["sim", "render", "pack"])
ap.add_argument("effect", nargs="?", choices=["explosion", "smoke", "splash"])
ap.add_argument("--work", required=True)
ap.add_argument("--res", type=int, default=64, help="siatka symulacji")
ap.add_argument("--part", default="0/1", help="która część klatek/ile części")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :])
TILE, GRID = 256, 8
WORK = os.path.abspath(args.work)

# first = pierwsza klatka atlasu, frames = klatki symulacji, z których powstają kolejne pola atlasu
EFFECTS = {
    "explosion": dict(first=0, frames=np.rint(np.linspace(2, 46, 32)).astype(int)),
    "smoke": dict(first=32, frames=np.rint(np.linspace(9, 48, 16)).astype(int)),
    "splash": dict(first=48, frames=np.rint(np.linspace(3, 46, 16)).astype(int)),
}


def frame_file(effect, i):
    return os.path.join(WORK, effect, f"{i:02d}.exr")


def volume_material(effect):
    m = bpy.data.materials.new("v")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new
    out, vol = N("ShaderNodeOutputMaterial"), N("ShaderNodeVolumePrincipled")
    L(vol.outputs[0], out.inputs["Volume"])
    vol.inputs["Density Attribute"].default_value = "density"
    white = effect != "explosion"
    vol.inputs["Color"].default_value = (0.86, 0.86, 0.86, 1) if white else (0.20, 0.17, 0.15, 1)
    vol.inputs["Density"].default_value = {"explosion": 26, "smoke": 9, "splash": 15}[effect]
    if effect == "explosion":
        at, ramp, mul = N("ShaderNodeAttribute"), N("ShaderNodeValToRGB"), N("ShaderNodeMath")
        at.attribute_name = "flame"
        mul.operation = "MULTIPLY"
        mul.inputs[1].default_value = 42
        r = ramp.color_ramp
        r.elements[0].position, r.elements[0].color = 0.02, (0.25, 0.012, 0.0, 1)
        r.elements[1].position, r.elements[1].color = 0.85, (1, 0.72, 0.30, 1)
        e = r.elements.new(0.35)
        e.color = (1, 0.19, 0.022, 1)
        L(at.outputs["Fac"], ramp.inputs[0])
        L(ramp.outputs[0], vol.inputs["Emission Color"])
        L(at.outputs["Fac"], mul.inputs[0])
        L(mul.outputs[0], vol.inputs["Emission Strength"])
    return m


def simulate(effect):
    bpy.ops.wm.read_homefile(use_empty=True)
    sc = bpy.context.scene
    frames = EFFECTS[effect]["frames"]
    sc.frame_start, sc.frame_end = 1, int(frames.max())
    rng = np.random.default_rng(5)

    dom, d = gas_domain(os.path.join(WORK, effect, "cache"), args.res, sc.frame_end)

    if effect == "explosion":
        d.alpha, d.beta = 0.05, 0.45
        d.burning_rate, d.flame_smoke, d.flame_vorticity = 0.55, 1.1, 0.6
        d.use_dissolve_smoke, d.dissolve_speed = True, 130
        for k in range(9):
            c = rng.normal(0, 0.15, 3) * (1.2, 1.2, 0.8) + (0, 0, -0.3)
            out = (c - np.array([0, 0, -0.42])) * 5
            flow(c, rng.uniform(0.11, 0.2), 5, flow_type="BOTH", fuel_amount=2.2, temperature=2.5, density=0.7,
                 use_initial_velocity=True, velocity_normal=1.6, velocity_coord=(out[0], out[1], abs(out[2]) + 0.3))
    elif effect == "smoke":
        d.alpha, d.beta = 0.0, 0.0
        d.vorticity = 0.3
        for k in range(16):  # kule rozłożone równo na sferze, żeby kłąb był okrągły z każdej strony
            z, a = 1 - 2 * (k + 0.5) / 16, 2.4 * k
            c = np.array([np.sqrt(1 - z * z) * np.cos(a), np.sqrt(1 - z * z) * np.sin(a), z]) * rng.uniform(0.2, 0.36)
            flow(c, rng.uniform(0.13, 0.24), 4, flow_type="SMOKE", density=1.0, temperature=0.6,
                 use_initial_velocity=True, velocity_normal=0.8, velocity_coord=tuple(c * 3.2 + rng.normal(0, 0.5, 3)))
    else:  # woda: ciężka mgła wyrzucona w górę, opada
        d.alpha, d.beta = -3.0, 0.0
        d.vorticity = 0.2
        d.use_dissolve_smoke, d.dissolve_speed = True, 60
        for k in range(14):
            a, r = rng.uniform(0, 6.28), rng.uniform(0.0, 0.3)
            c = (r * np.cos(a), r * np.sin(a), -0.93)
            up = rng.uniform(5, 11) * (1 - 1.7 * r)
            flow(c, rng.uniform(0.05, 0.1), 7, flow_type="SMOKE", density=1.0, temperature=0.0,
                 use_initial_velocity=True, velocity_coord=(c[0] * 3.2, c[1] * 3.2, up))

    dom.data.materials.append(volume_material(effect))
    bpy.context.view_layer.objects.active = dom
    dom.select_set(True)
    bpy.ops.fluid.bake_all()
    print("INFO symulacja gotowa", effect, flush=True)

    studio(sc, TILE, sun_energy=3.5 if effect == "explosion" else 3.2)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK, effect, "scena.blend"))


def render(effect):
    bpy.ops.wm.open_mainfile(filepath=os.path.join(WORK, effect, "scena.blend"))
    sc = bpy.context.scene
    part, parts = map(int, args.part.split("/"))
    for i, f in list(enumerate(EFFECTS[effect]["frames"]))[part::parts]:
        sc.frame_set(int(f))
        sc.render.filepath = frame_file(effect, i)
        bpy.ops.render.render(write_still=True)


def tile(effect, i, n):
    px = load_exr(frame_file(effect, i), TILE)
    g = (np.arange(TILE) + 0.5) / TILE * 2 - 1
    x, y = np.meshgrid(g, g)
    # miękki brzeg pola: nic nie urywa się na krawędzi kwadratu; plusk stoi na dole pola
    edge = smoothstep(1.0, 0.8, np.abs(x)) * (smoothstep(1.0, 0.8, np.abs(y)) if effect != "splash" else smoothstep(1.0, 0.8, y) * smoothstep(-0.995, -0.9, y))
    age = i / (n - 1)
    fade = 1 - smoothstep(0.55, 1.0, age) if effect != "smoke" else 1.0
    px *= (edge * fade)[..., None]
    rgb, a = to_screen(px)
    if effect != "explosion":
        rgb = np.repeat(rgb.mean(-1, keepdims=True), 3, -1)
        peak = {"smoke": 1.15, "splash": 1.25}[effect]  # biel; barwę dymu nadaje gra
        rgb = np.minimum(rgb * peak, a)
    return np.concatenate([np.clip(rgb, 0, 1), a], -1)


def pack():
    bpy.ops.wm.read_homefile(use_empty=True)
    atlas = np.zeros((TILE * GRID, TILE * GRID, 4), np.float32)
    for effect, e in EFFECTS.items():
        n = len(e["frames"])
        for i in range(n):
            k = e["first"] + i
            row, col = GRID - 1 - k // GRID, k % GRID  # klatka 0 w lewym górnym rogu
            atlas[row * TILE : (row + 1) * TILE, col * TILE : (col + 1) * TILE] = tile(effect, i, n)
    save_atlas(atlas, os.path.join(ROOT, "assets", "textures", "fx", "effects-v1.webp"))


if args.mode == "sim":
    simulate(args.effect)
elif args.mode == "render":
    render(args.effect)
else:
    pack()
