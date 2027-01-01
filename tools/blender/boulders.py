"""Bazaltowe głazy (docs/grafika-v3-rtx.md, etap W9): cztery skany Poly Haven (CC0) przebarwione na skałę wyspy.

    blender --background --python-exit-code 1 --python tools/blender/boulders.py [-- --cache <katalog>] [--preview <katalog>]

Skany (ok. 60 MB) skrypt pobiera sam i trzyma poza repo. Wynik w `assets/models/trees/`:
  boulders-v2.glb       `boulder_<a..d>_near/_mid/_far`; podstawa w y = 0, dół głazu schowany w gruncie
  boulders-v2-color-<1k|2k>.avif    barwa sRGB
  boulders-v2-detail-<1k|2k>.avif   RG normalna styczna (Y w górę obrazu), B szorstkość, alfa własny cień
"""

import argparse
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from planekit import decimate, dilate, select_only, srgb, to_linear, to_srgb, tri_count  # noqa: E402
from scankit import CACHE, build, fetch, halve, load_objects, realize, save_avif  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
OUT = os.path.join(ROOT, "assets", "models", "trees")
ap = argparse.ArgumentParser()
ap.add_argument("--cache", default=CACHE)
ap.add_argument("--preview")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])

# skan, najdłuższy bok w grze [m], ile wysokości chowa się w gruncie, obrót [stopnie] wokół X
BOULDERS = {
    "boulder_a": ("boulder_01", 3.4, 0.16, 0),
    "boulder_b": ("namaqualand_boulder_03", 4.6, 0.18, 0),
    "boulder_c": ("rock_07", 2.8, 0.2, 0),
    "boulder_d": ("rock_09", 2.2, 0.15, 0),
}
LEVELS = {"near": 2000, "mid": 450, "far": 100}
BASALT = (74, 69, 65)  # średnia barwa skały z `ground_textures.py`
KEEP_HUE = 0.15
TILE = 1024  # ćwiartka atlasu na głaz


def bake(high, low, kind):
    """Przenosi obraz ze skanu na siatkę `low`; wynik TILE², wiersz 0 = dół."""
    sc = bpy.context.scene
    img = bpy.data.images.new("bake", TILE, TILE, float_buffer=True, is_data=True)
    m = low.data.materials[0]
    n = m.node_tree.nodes
    tex = next((x for x in n if x.type == "TEX_IMAGE"), None) or n.new("ShaderNodeTexImage")
    tex.image = img
    n.active = tex
    select_only(*([low] if kind == "AO" else [high, low]))
    bpy.context.view_layer.objects.active = low
    size = max(low.dimensions)
    sc.render.bake.use_selected_to_active = kind != "AO"
    sc.render.bake.cage_extrusion = 0.03 * size
    sc.render.bake.max_ray_distance = 0.08 * size
    sc.render.bake.margin = 16
    if kind == "DIFFUSE":
        sc.render.bake.use_pass_direct = sc.render.bake.use_pass_indirect = False
        sc.render.bake.use_pass_color = True
    sc.cycles.samples = 48 if kind == "AO" else 4
    bpy.ops.object.bake(type=kind)
    a = np.empty(TILE * TILE * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(TILE, TILE, 4)[..., :3].copy()


def main():
    bpy.ops.wm.read_homefile(use_empty=True)
    os.makedirs(OUT, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.refresh_devices()
    for d in prefs.devices:
        d.use = d.type == "OPTIX"
    sc.cycles.device = "GPU"
    sc.world = bpy.data.worlds.new("w")

    color = np.zeros((2 * TILE, 2 * TILE, 3), np.float32)
    detail = np.zeros((2 * TILE, 2 * TILE, 4), np.float32)
    exported = []
    plain = bpy.data.materials.new("boulder")
    for i, (name, (asset, length, sunk, tilt)) in enumerate(BOULDERS.items()):
        scan = load_objects(fetch(asset, "2k", args.cache), [asset + "_LOD0"])[asset + "_LOD0"]
        g = realize(scan)
        scan.hide_render = True  # usunięcie obiektu z modyfikatorem wywraca Blendera przy następnym wypieku
        turn = np.array(Matrix.Rotation(math.radians(tilt), 3, "X"))
        g.v = g.v @ turn.T
        g.v *= length / np.ptp(g.v, axis=0).max()
        height = np.ptp(g.v[:, 2])
        g.v -= np.array([(g.v[:, 0].min() + g.v[:, 0].max()) / 2, (g.v[:, 1].min() + g.v[:, 1].max()) / 2, g.v[:, 2].min() + sunk * height])
        high = build(name + "_scan", g)
        low = build(name + "_near", g)
        decimate(low, LEVELS["near"])
        low.data.materials.clear()
        paint = bpy.data.materials.new(name)
        paint.use_nodes = True
        low.data.materials.append(paint)
        for o in (high, low):
            o.data.polygons.foreach_set("use_smooth", np.ones(len(o.data.polygons), bool))
        # nowe UV: wyspy skanu mają po odchudzeniu poszarpane brzegi
        select_only(low)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(80), island_margin=0.012)
        bpy.ops.object.mode_set(mode="OBJECT")
        maps = {k: bake(high, low, k) for k in ("DIFFUSE", "NORMAL", "ROUGHNESS")}
        high.hide_render = True  # własny cień liczy sama lekka siatka
        maps["AO"] = bake(high, low, "AO")
        high.hide_render = low.hide_render = True

        rgb = maps["DIFFUSE"]
        used = rgb.sum(-1) > 0
        luma = rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)
        rgb = luma[..., None] + (rgb - luma[..., None]) * KEEP_HUE
        rgb = np.maximum(rgb / rgb[used].mean(0), 1e-3) ** 0.7  # słabszy kontrast: jasne żyły skanów wyglądają obco
        rgb = rgb / rgb[used].mean(0) * np.array(srgb(*BASALT), np.float32)
        box = (slice((i // 2) * TILE, (i // 2 + 1) * TILE), slice((i % 2) * TILE, (i % 2 + 1) * TILE))
        color[box] = dilate(rgb, used, 24)
        data = np.concatenate([maps["NORMAL"][..., :2], maps["ROUGHNESS"][..., :1], np.clip(maps["AO"][..., :1], 0.02, 1)], -1)
        detail[box] = dilate(data, used, 24)

        uv = low.data.uv_layers.active.data
        a = np.empty(len(uv) * 2, np.float32)
        uv.foreach_get("uv", a)
        uv.foreach_set("uv", (a.reshape(-1, 2) / 2 + np.array([i % 2, i // 2]) / 2).astype(np.float32).ravel())
        for level, tris in LEVELS.items():
            o = low
            if level != "near":
                o = low.copy()
                o.data = low.data.copy()
                sc.collection.objects.link(o)
                decimate(o, tris)
            o.name = o.data.name = f"{name}_{level}"
            o["heightM"] = round(float(max(v.co.z for v in o.data.vertices)), 3)
            o.data.materials.clear()
            o.data.materials.append(plain)
            print(f"{o.name}: {tri_count(o)} trójkątów, {[round(x, 1) for x in o.dimensions]} m")
            exported.append(o)

    select_only(*exported)
    path = os.path.join(OUT, "boulders-v2.glb")
    bpy.ops.export_scene.gltf(
        filepath=path,
        use_selection=True,
        export_yup=True,
        export_animations=False,
        export_extras=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=12,
        export_draco_normal_quantization=9,
        export_draco_texcoord_quantization=12,
    )
    print(f"boulders-v2.glb: {os.path.getsize(path) // 1024} KB")
    for label, c, d in (("2k", color, detail), ("1k", halve(color), halve(detail))):
        save_avif(os.path.join(OUT, f"boulders-v2-color-{label}.avif"), to_srgb(c)[::-1], 58)
        save_avif(os.path.join(OUT, f"boulders-v2-detail-{label}.avif"), d[::-1], 56)
    if args.preview:
        save_avif(os.path.join(args.preview, "boulders-color.avif"), to_srgb(color)[::-1], 80)


main()
