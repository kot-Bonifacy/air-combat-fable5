"""Wspólne części atlasów efektów (effects.py, gunfire.py): symulacja gazu, światło i kamera, zapis atlasu."""

import os

import bpy
import numpy as np
from planekit import to_srgb


def flow(center, radius, until, **settings):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=radius, location=center)
    o = bpy.context.object
    o.hide_render = True
    m = o.modifiers.new("f", "FLUID")
    m.fluid_type = "FLOW"
    f = m.flow_settings
    f.flow_behavior = "INFLOW"
    f.surface_distance = 0.5
    for k, v in settings.items():
        setattr(f, k, v)
    f.use_inflow = True
    f.keyframe_insert("use_inflow", frame=1)
    f.use_inflow = False
    f.keyframe_insert("use_inflow", frame=until)


def gas_domain(cache, resolution, last_frame):
    """Sześcian symulacji o boku 2 pośrodku sceny, z otwartymi ścianami."""
    bpy.ops.mesh.primitive_cube_add(size=2, location=(0, 0, 0))
    dom = bpy.context.object
    mod = dom.modifiers.new("d", "FLUID")
    mod.fluid_type = "DOMAIN"
    d = mod.domain_settings
    d.domain_type = "GAS"
    d.resolution_max = resolution
    d.cache_directory = cache
    d.cache_type = "ALL"
    d.cache_frame_start, d.cache_frame_end = 1, last_frame
    d.vorticity = 0.12
    for side in ("front", "back", "left", "right", "top", "bottom"):
        setattr(d, f"use_collision_border_{side}", False)
    return dom, d


def studio(sc, tile, sun_energy=3.2):
    """Słońce z góry i lekko z boku (to samo dla każdego efektu), niebo, kamera z boku, Cycles na karcie."""
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.angle = sun_energy, 0.2
    sun.rotation_euler = (0.65, -0.55, 0)
    sc.collection.objects.link(sun)
    sc.world = bpy.data.worlds.new("w")
    sc.world.use_nodes = True
    sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.6, 0.68, 1)
    sc.world.node_tree.nodes["Background"].inputs[1].default_value = 0.55
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type, cam.data.ortho_scale = "ORTHO", 2.0
    cam.location, cam.rotation_euler = (0, -6, 0), (np.pi / 2, 0, 0)
    sc.collection.objects.link(cam)
    sc.camera = cam
    sc.render.engine = "CYCLES"
    sc.cycles.device = "GPU"
    sc.cycles.samples = 24
    sc.cycles.use_denoising = True
    sc.cycles.volume_bounces = 3
    sc.render.film_transparent = True
    sc.render.resolution_x = sc.render.resolution_y = tile
    sc.render.image_settings.file_format = "OPEN_EXR"
    sc.render.image_settings.color_mode = "RGBA"
    return cam


def load_exr(path, tile):
    img = bpy.data.images.load(path)
    px = np.empty(tile * tile * 4, np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return np.maximum(px.reshape(tile, tile, 4), 0)


def to_screen(px):
    """Liniowy render → (barwa ekranowa wymnożona przez krycie, krycie); ogień świeci ponad krycie."""
    a = np.clip(px[..., 3:], 0, 1)
    straight = px[..., :3] / np.maximum(a, 1e-4)
    glow = np.maximum(px[..., :3] - a, 0)  # emisja ponad krycie
    rgb = to_srgb(1 - np.exp(-1.25 * straight)) * a + to_srgb(1 - np.exp(-0.5 * glow)) * (1 - a)
    return rgb, a


def save_atlas(atlas, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    # WebP podmienia barwę pod zerowym kryciem (kropki na brzegach), więc krycie zaczyna się od 2/255; shader to odejmuje
    atlas[..., 3] = 2 / 255 + atlas[..., 3] * 253 / 255
    size = atlas.shape[0]
    img = bpy.data.images.new("fx", size, size, alpha=True)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(atlas.ravel())
    img.file_format = "WEBP"
    img.save(filepath=path, quality=88)
    print("INFO", path, os.path.getsize(path) // 1024, "KB")
