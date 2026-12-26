"""Koronka piany i podmuchy wiatru na morzu, kafel bez szwów (`foam-v1.webp`).

    blender --background --python-exit-code 1 --python tools/blender/foam.py [-- --out <katalog>]

r = koronka piany, g = podmuchy (duże łagodne plamy). Same fale liczy gra (`packages/client/src/water-sim.ts`).
"""

import argparse
import os
import sys

import bpy
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))

ap = argparse.ArgumentParser()
ap.add_argument("--out", default=os.path.join(ROOT, "assets", "textures", "water"))
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])


def save(path, data, quality):
    """`data` [wiersz od góry, kolumna, kanał 0..1]."""
    h, w, channels = data.shape
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = data if channels == 3 else data[..., :1]
    img = bpy.data.images.new("out", w, h, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(rgba[::-1].ravel())
    img.file_format = "PNG" if path.endswith(".png") else "WEBP"
    img.save(filepath=path, quality=quality)
    print("INFO", path, os.path.getsize(path) // 1024, "KB")


def smooth_noise(n, sigma, rng, stretch=1.0):
    """Szum bez szwów o gładkości `sigma` pikseli (`stretch` = wydłużenie wzdłuż x), odchylenie 1."""
    fy, fx = np.meshgrid(np.fft.fftfreq(n), np.fft.fftfreq(n), indexing="ij")
    keep = np.exp(-2 * (np.pi * sigma) ** 2 * ((fx * stretch) ** 2 + fy**2))
    out = np.fft.ifft2(np.fft.fft2(rng.standard_normal((n, n))) * keep).real
    return (out - out.mean()) / out.std()


def cells(n, count, rng, warp):
    """Koronka: cienkie ścianki między komórkami Voronoi (różnica odległości do dwóch najbliższych punktów)."""
    points = rng.random((count, 2)) * n
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    x, y = x + warp[0], y + warp[1]
    best = np.full((2, n, n), 1e9, np.float32)
    for px, py in points:
        dx = np.abs(x - px) % n
        dy = np.abs(y - py) % n
        d = np.hypot(np.minimum(dx, n - dx), np.minimum(dy, n - dy))
        best[1] = np.minimum(best[1], np.maximum(best[0], d))
        best[0] = np.minimum(best[0], d)
    return (best[1] - best[0]) / (n / np.sqrt(count))


def foam_texture(n=512):
    rng = np.random.default_rng(5)
    warp = [smooth_noise(n, 9, rng) * 7 for _ in range(2)]
    fine = [w * 0.6 + smooth_noise(n, 4, rng) * 2.5 for w in warp]
    big = np.clip(1 - cells(n, 110, rng, warp) / 0.32, 0, 1) ** 1.4
    small = np.clip(1 - cells(n, 700, rng, fine) / 0.4, 0, 1) ** 1.3
    patches = 1 / (1 + np.exp(-1.6 * smooth_noise(n, 22, rng)))  # gdzie piana jest gęsta, a gdzie prawie jej nie ma
    grain = 0.12 * smooth_noise(n, 0.8, rng)
    lace = np.clip((0.75 * big + 0.55 * small) * (0.35 + 0.9 * patches) + 0.25 * patches + grain * patches, 0, 1)
    gusts = 0.6 * smooth_noise(n, 30, rng, 2.5) + 0.4 * smooth_noise(n, 11, rng, 3.0) + 0.18 * smooth_noise(n, 4, rng, 3.0)
    gusts = np.clip(0.5 + 0.2 * gusts / gusts.std(), 0, 1)
    return np.stack([lace, gusts, gusts], -1).astype(np.float32)


save(os.path.join(args.out, "foam-v1.webp"), foam_texture(), 82)
