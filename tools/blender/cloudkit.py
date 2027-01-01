"""Kształty chmur wspólne dla obrazków (`clouds.py`) i brył (`cloud_volumes.py`): na każdym poziomie grafiki to te same kłęby."""

import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from planekit import smoothstep

VARIANTS = 8
VOXEL = 1 / 128
BOX = np.array([2.0, 1.6, 1.25])  # szerokość, głębokość, wysokość pola (w Blenderze x, y, z)


def noise(shape, cell, rng):
    """Szum wartości: losowa kratka powiększona gładko do siatki."""
    grid = rng.standard_normal([int(np.ceil(s / cell)) + 3 for s in shape]).astype(np.float32)
    for axis, s in enumerate(shape):
        u = np.arange(s) / cell
        i = u.astype(int)
        t = (u - i).astype(np.float32)
        t = t * t * (3 - 2 * t)
        t = t.reshape([-1 if a == axis else 1 for a in range(3)])
        grid = np.take(grid, i, axis) * (1 - t) + np.take(grid, i + 1, axis) * t
    return grid


def density(variant):
    """Kalafior z kul w trzech skalach, brzeg poszarpany szumem, spód lekko spłaszczony. Zwraca gęstość i głębokość pod brzegiem."""
    rng = np.random.default_rng(100 + variant)
    shape = tuple(np.rint(BOX / VOXEL).astype(int))
    axes = [((np.arange(s) + 0.5) / s - 0.5) * b for s, b in zip(shape, BOX)]
    inside = np.full(shape, -1.0, np.float32)  # odległość w głąb najbliższej kuli

    def ball(c, r):
        span = [slice(*np.clip(np.searchsorted(a, (v - r - 0.12, v + r + 0.12)), 0, len(a))) for a, v in zip(axes, c)]
        dx, dy, dz = (a[s] - v for a, s, v in zip(axes, span, c))
        d = r - np.sqrt(dx[:, None, None] ** 2 + dy[None, :, None] ** 2 + dz[None, None, :] ** 2)
        np.maximum(inside[tuple(span)], d, out=inside[tuple(span)])

    def around(c, r, count, scale):
        for _ in range(count):
            v = rng.normal(0, 1, 3)
            v /= np.linalg.norm(v)
            v[2] = abs(v[2]) if rng.random() < 0.8 else v[2]  # nowe kłęby rosną głównie w górę
            yield c + v * r * rng.uniform(0.75, 1.0), r * rng.uniform(*scale)

    heaps = rng.integers(4, 7)
    for k in range(heaps):
        x = (k + 0.5) / heaps * 2 - 1 + rng.uniform(-0.12, 0.12)
        r = 0.31 * (1 - 0.45 * x * x) * rng.uniform(0.8, 1.12)
        c = np.array([x * 0.58, rng.uniform(-0.18, 0.18), -0.2 + r * 0.55 + rng.uniform(-0.04, 0.12)])
        ball(c, r)
        for c1, r1 in around(c, r, 11, (0.3, 0.52)):
            ball(c1, r1)
            for c2, r2 in around(c1, r1, 7, (0.28, 0.5)):
                ball(c2, r2)
    for cell, amp in ((36, 0.028), (18, 0.022), (9, 0.016), (4.5, 0.010)):
        inside += amp * noise(shape, cell, rng)
    x, y, z = np.meshgrid(*axes, indexing="ij", sparse=True)
    bottom = -0.36 + 0.03 * noise((shape[0], shape[1], 1), 30, rng)
    out = smoothstep(-0.015, 0.06, inside) * smoothstep(0, 0.16, z - bottom)
    # nic nie dotyka krawędzi pola
    for a, half in ((x, BOX[0] / 2), (y, BOX[1] / 2), (z, BOX[2] / 2)):
        out = out * smoothstep(0.99, 0.86, np.abs(a) / half)
    return out.astype(np.float32), inside
