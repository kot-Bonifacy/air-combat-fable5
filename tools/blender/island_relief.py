"""Rzeźba i mapy wyspy (docs/grafika-v3-rtx.md, etap W4) na kwadrat ±4 320 m.

    blender --background --python-exit-code 1 --python tools/blender/island_relief.py

Kształt liczy `tools/island-relief.ts` z terenu gry (ok. 35 s): erozja, żebra bazaltu, języki lawy, żużel i piargi. Tu
powstaje odsłonięcie nieba (Cycles), kontrola cieni i pliki w `assets/textures/terrain/`. Górny wiersz obrazów = najmniejsze z.
  island-height-v1.bin            różnica wysokości względem trójkątów 48 m, 721 × 721 bajtów co 12 m, skompresowane (deflate);
                                  odczyt: `reliefFromByte` w `packages/client/src/island-relief.ts`
  island-cover-v1.bin             co leży na gruncie, dla rozmieszczenia lasu: ta sama siatka, starsze 4 bity = skała, lawa i żużel, młodsze = piarg
                                  (poniżej 60 m n.p.m. rośliny); zapisuje go `tools/island-relief.ts`
  island-normal-<2k|4k|8k>-v2     normalna świata: szarość = x, alfa = z (0,5 = zero), y = √(1 − x² − z²)
  island-masks-v2                 R = lita skała, G = piarg (poniżej 60 m n.p.m. rośliny na piasku), B = lawa i żużel, alfa = wilgoć w żlebach i między wydmami (0,02..1);
                                  B razem z R to zakrzepła lawa, samo B to sypki czerwony żużel
  island-light-v3                 szarość = ile tarczy słońca widać (bez cieniowania normalną, inaczej niż w v1), alfa = odsłonięcie nieba
  island-relief.json              skrót terenu i słońca; pilnuje go `scripts/island-relief.test.ts`
Podgląd: `tools/blender/island_preview.py`.
"""

import json
import os
import subprocess
import tempfile
import zlib

import bpy
import numpy as np
import OpenImageIO as oiio

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
OUT = os.path.join(ROOT, "assets", "textures", "terrain")
PX = 2048  # maski i światło

work = tempfile.mkdtemp(prefix="wyspa-")
subprocess.run(["node", "--import", "tsx", os.path.join("tools", "island-relief.ts"), work], cwd=ROOT, check=True)
with open(os.path.join(work, "relief.json"), encoding="utf8") as f:
    meta = json.load(f)
n, step, half, sun = meta["n"], meta["stepM"], meta["halfM"], np.array(meta["sunDir"])


def numbers(name, kind, *shape):
    return np.fromfile(os.path.join(work, name), kind).reshape(shape)


height = numbers("fine.f32", np.float32, n, n)  # [z, x]
masks = numbers("masks.u8", np.uint8, n, n, 4)
seen = numbers("sun.u8", np.uint8, n, n)


def save(name, layers, quality):
    """AVIF: jedna warstwa (szarość) i alfa mają pełną rozdzielczość, a barwy połowę."""
    grey = layers[:-1] if len(layers) == 4 else [layers[0]] * 3
    buf = oiio.ImageBuf(np.ascontiguousarray(np.stack([*grey, layers[-1]], -1)))
    buf.specmod().attribute("compression", f"avif:{quality}")
    buf.specmod().attribute("oiio:UnassociatedAlpha", 1)
    path = os.path.join(OUT, name + ".avif")
    if not buf.write(path):
        raise SystemExit(buf.geterror())
    saved = oiio.ImageBuf(path).get_pixels(oiio.UINT8).astype(np.float32)
    loss = [float(np.sqrt(np.mean((saved[..., k] - layer) ** 2))) for k, layer in enumerate([*grey, layers[-1]])]
    print(f"INFO {name}: {os.path.getsize(path) // 1024} KB, błąd kompresji", " ".join(f"{e:.1f}" for e in loss), "na 255")
    if saved.shape[:2] != layers[0].shape or max(loss) > 8:
        raise SystemExit(f"{name}: zapis za bardzo odbiega od danych")


def to_pixels(grid):
    """Siatka węzłów → środki pikseli obrazu PX × PX (dwuliniowo)."""
    pos = (np.arange(PX) + 0.5) * (n - 1) / PX
    i = np.floor(pos).astype(int)
    f = (pos - i).astype(np.float32)
    tail = (1,) * (grid.ndim - 2)
    rows = grid[i] * (1 - f).reshape(-1, 1, *tail) + grid[i + 1] * f.reshape(-1, 1, *tail)
    return rows[:, i] * (1 - f).reshape(1, -1, *tail) + rows[:, i + 1] * f.reshape(1, -1, *tail)


# --- różnica wysokości, wypukłości, maski

with open(os.path.join(OUT, "island-height-v1.bin"), "wb") as f:
    f.write(zlib.compress(numbers("offsets.u8", np.uint8, -1).tobytes(), 9))
    print("INFO island-height-v1", f.tell() // 1024, "KB")

size = meta["normalPx"]
normal = numbers("normal.u8", np.uint8, size, size, 2)
for label, quality in (("8k", 78), ("4k", 70), ("2k", 62)):
    save(f"island-normal-{label}-v2", [normal[..., 0], normal[..., 1]], quality)
    if label != "2k":
        half_px = normal.shape[0] // 2
        normal = np.rint(normal.reshape(half_px, 2, half_px, 2, 2).mean((1, 3))).astype(np.uint8)

mask_px = np.rint(to_pixels(masks.astype(np.float32))).astype(np.uint8)
mask_px[..., 3] = np.maximum(mask_px[..., 3], 5)  # pod zerową alfą przeglądarka mogłaby zgubić barwę
save("island-masks-v2", [mask_px[..., k] for k in range(4)], 80)

# --- światło: x gry → x, z gry → −y, wysokość → z

bpy.ops.wm.read_homefile(use_empty=True)
sc = bpy.context.scene
axis = np.linspace(-half, half, n, dtype=np.float32)
X, Z = np.meshgrid(axis, axis)
mesh = bpy.data.meshes.new("wyspa")
mesh.vertices.add(n * n)
mesh.vertices.foreach_set("co", np.stack([X, -Z, height], -1).ravel())
i = (np.arange(n - 1)[:, None] * n + np.arange(n - 1)[None]).ravel()
quads = np.stack([i, i + n, i + n + 1, i + 1], -1).astype(np.int32)
mesh.loops.add(quads.size)
mesh.loops.foreach_set("vertex_index", quads.ravel())
mesh.polygons.add(len(quads))
mesh.polygons.foreach_set("loop_start", np.arange(0, quads.size, 4, dtype=np.int32))
mesh.update(calc_edges=True)
mesh.polygons.foreach_set("use_smooth", np.ones(len(quads), bool))
white = bpy.data.materials.new("biel")
white.use_nodes = True
white.node_tree.nodes.clear()
diffuse, surface = white.node_tree.nodes.new("ShaderNodeBsdfDiffuse"), white.node_tree.nodes.new("ShaderNodeOutputMaterial")
diffuse.inputs["Color"].default_value = (1, 1, 1, 1)
white.node_tree.links.new(diffuse.outputs[0], surface.inputs["Surface"])
mesh.materials.append(white)
sc.collection.objects.link(bpy.data.objects.new("wyspa", mesh))

from mathutils import Vector  # noqa: E402

lamp = bpy.data.objects.new("slonce", bpy.data.lights.new("slonce", "SUN"))
lamp.data.angle = np.radians(1.5)
lamp.rotation_euler = Vector((sun[0], -sun[2], sun[1])).to_track_quat("Z", "Y").to_euler()
sc.collection.objects.link(lamp)
sc.world = bpy.data.worlds.new("niebo")
sc.world.use_nodes = True
sky = sc.world.node_tree.nodes["Background"]
sky.inputs[0].default_value = (1, 1, 1, 1)

cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
cam.data.type, cam.data.ortho_scale = "ORTHO", 2 * half
cam.data.clip_end = 10_000
cam.location = (0, 0, 5000)
sc.collection.objects.link(cam)
sc.camera = cam
prefs = bpy.context.preferences.addons["cycles"].preferences
for kind in ("OPTIX", "CUDA", "HIP", "ONEAPI", "METAL"):
    try:
        prefs.compute_device_type = kind
    except TypeError:
        continue
    prefs.get_devices()
    if any(d.type == kind for d in prefs.devices):
        for d in prefs.devices:
            d.use = d.type == kind
        break
sc.render.engine = "CYCLES"
sc.cycles.device = "GPU"
sc.cycles.use_denoising = True
sc.cycles.max_bounces = 0  # samo światło bezpośrednie
sc.render.use_persistent_data = True  # drugi obraz bez ponownego wczytywania siatki
sc.render.resolution_x = sc.render.resolution_y = PX
sc.render.image_settings.file_format = "OPEN_EXR"


def render(name, sun_w, sky_w, samples):
    lamp.data.energy = sun_w
    sky.inputs[1].default_value = sky_w
    sc.cycles.samples = samples
    sc.render.filepath = os.path.join(work, name + ".exr")
    bpy.ops.render.render(write_still=True)
    return oiio.ImageBuf(sc.render.filepath).get_pixels(oiio.FLOAT)[..., 0]  # górny wiersz = najmniejsze z


direct = render("slonce", np.pi, 0.0, 32)
open_sky = render("niebo", 0.0, 1.0, 128)
sea = to_pixels(height) < -20

# --- kontrola: cienie z rachunku po rzeźbie kontra niezależny render

gz, gx = np.gradient(height, step)
lambert = np.maximum((-gx * sun[0] + sun[1] - gz * sun[2]) / np.sqrt(gx * gx + 1 + gz * gz), 0)
visible = to_pixels(seen.astype(np.float32)) / 255
wrong = np.abs(to_pixels(lambert) * visible - direct)[~sea]
print(f"INFO cień na {np.mean(visible[~sea] < 0.5):.1%} lądu, zgodność z renderem {np.mean(wrong < 0.15):.1%}, średni błąd {wrong.mean():.3f}")
if np.mean(wrong < 0.15) < 0.9:
    raise SystemExit("cienie nie zgadzają się z renderem — sprawdź osie i kierunek słońca")

light = np.stack([visible, np.clip(open_sky, 0.1, 1)], -1)
light[sea] = 1  # dna nie widać, a jednolite pole mniej waży
light = np.rint(light * 255).astype(np.uint8)
save("island-light-v3", [light[..., 0], light[..., 1]], 80)
with open(os.path.join(OUT, "island-relief.json"), "w", encoding="utf8", newline="\n") as f:
    f.write(json.dumps({"key": meta["key"]}) + "\n")
