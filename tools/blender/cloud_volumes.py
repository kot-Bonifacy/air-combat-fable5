"""Chmury jako bryły (grafika v3, etap W7): te same 8 kłębów co w atlasie z `clouds.py`, ale w trzech wymiarach.

    blender --background --python-exit-code 1 --python tools/blender/cloud_volumes.py

Zapisuje (wszystko spakowane `deflate`, po bajcie na punkt):
- `assets/textures/fx/cloud-shapes-v1.bin`: 8 brył 128 × 102 × 80 (szerokość, głębokość, wysokość; szerokość zmienia się
  najszybciej, bryły leżą jedna na drugiej). 0 = powietrze, 128 = tuż pod brzegiem chmury, 255 = głęboko w środku;
- `assets/textures/fx/cloud-noise-v1.bin`: kafelkowy szum 128³ ze średnią 0,5, który strzępi brzegi;
- `assets/textures/fx/cloud-cover-v1.bin`: krycie obrazków z atlasu, pomniejszone do 64 × 40: z niego gra liczy cienie chmur
  (`cloud-shadow.ts`), a `scripts/cloud-shapes.test.ts` sprawdza zgodność brył z obrazkami.

Kształtów pilnuje wspólny `cloudkit.py`. Po zmianie kształtów puścić także `clouds.py`.
"""

import os
import sys
import zlib

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cloudkit import VARIANTS, density
from planekit import smoothstep

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
FX = os.path.join(ROOT, "assets", "textures", "fx")
# od tej głębokości pod brzegiem chmura rzednie i dotąd dochodzi (w jednostkach pola: 1 = pół szerokości kłębu)
DEEP = (0.06, 0.22)
NOISE_PX = 128


def halve(a, axes):
    for axis in axes:
        n = a.shape[axis] // 2 * 2
        a = np.take(a, range(n), axis)
        a = a.reshape(*a.shape[:axis], n // 2, 2, *a.shape[axis + 1 :]).mean(axis + 1)
    return a


def save(folder, name, values):
    data = np.rint(np.clip(values, 0, 1) * 255).astype(np.uint8).tobytes()
    path = os.path.join(folder, name)
    with open(path, "wb") as f:
        f.write(zlib.compress(data, 9))
    print("INFO", path, len(data) // 1024, "KB, spakowane", os.path.getsize(path) // 1024, "KB")


def shapes():
    out = []
    for v in range(VARIANTS):
        full, inside = density(v)
        solid = halve(full * (0.5 + 0.5 * smoothstep(*DEEP, inside)), (0, 1, 2))
        out.append(solid.transpose(2, 1, 0))  # wysokość, głębokość, szerokość
    return np.stack(out)


def billows(cells, rng):
    """Odwrócony szum Worleya: okrągłe kłębki, powtarza się na brzegu."""
    points = rng.random((cells, cells, cells, 3)).astype(np.float32)
    at = (np.arange(NOISE_PX, dtype=np.float32) + 0.5) * cells / NOISE_PX
    cell = at.astype(int)
    best = np.full((NOISE_PX,) * 3, 9.0, np.float32)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                ids = [cell + d for d in (dx, dy, dz)]
                p = points[np.ix_(*[i % cells for i in ids])]
                gaps = [
                    ids[a].reshape([-1 if b == a else 1 for b in range(3)]) + p[..., a] - at.reshape([-1 if b == a else 1 for b in range(3)])
                    for a in range(3)
                ]
                np.minimum(best, sum(g * g for g in gaps), out=best)
    return 1 - np.sqrt(best)


def noise():
    rng = np.random.default_rng(7)
    n = sum(w * billows(cells, rng) for cells, w in ((4, 0.5), (8, 0.28), (16, 0.15), (32, 0.07)))
    return 0.5 + 0.2 * (n - n.mean()) / n.std()


def atlas_cover():
    img = bpy.data.images.load(os.path.join(FX, "clouds-v1.webp"))
    img.alpha_mode = "CHANNEL_PACKED"
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    a = np.clip((px.reshape(h, w, 4)[::-1, :, 3] * 255 - 2) / 253, 0, 1)  # górny wiersz pierwszy
    cells = [a[v // 4 * 320 :][:320, v % 4 * 512 :][:, :512] for v in range(VARIANTS)]
    return halve(np.stack(cells), (1, 2) * 3)


save(FX, "cloud-shapes-v1.bin", shapes())
save(FX, "cloud-noise-v1.bin", noise())
save(FX, "cloud-cover-v1.bin", atlas_cover())
