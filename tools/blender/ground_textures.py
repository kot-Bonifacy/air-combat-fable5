"""Tekstury gruntu z bliska (docs/grafika-v3-rtx.md, etap W4): osiem materiałów z Poly Haven (CC0).

    blender --background --python-exit-code 1 --python tools/blender/ground_textures.py [-- --only basalt,scree] [--cache katalog]

Oryginały 4K (ok. 250 MB) skrypt pobiera sam i trzyma poza repo; sumy MD5 podaje serwis. Wynik w `assets/textures/ground/`:
  <materiał>-color-<1k|2k|4k>-v1.avif   barwa sRGB, wyrównana do średniej z `MATERIALS` i bez wielkich jasnych plam
  <materiał>-detail-<2k|4k>-v1.avif     RG = normalna styczna (OpenGL: Y w górę obrazu), B = szorstkość, alfa = wysokość 0..1
oraz `ground.json` z bokiem kafla w metrach i średnią barwą. Wszystkie materiały mają te same rozmiary, więc mieszczą się
w jednej tablicy tekstur.
"""

import argparse
import hashlib
import json
import os
import sys
import tempfile
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import OpenImageIO as oiio

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from planekit import srgb, to_linear, to_srgb  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
OUT = os.path.join(ROOT, "assets", "textures", "ground")
ap = argparse.ArgumentParser()
ap.add_argument("--only", default="", help="które materiały, po przecinku; domyślnie wszystkie")
ap.add_argument("--cache", default=os.path.join(tempfile.gettempdir(), "air-combat-ground"), help="katalog na oryginały")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])

# nazwa: (tekstura Poly Haven, bok kafla w grze [m], docelowa średnia barwa sRGB, ile odcienia źródła zostaje, kontrast)
MATERIALS = {
    "basalt": ("rock_face_04", 11, (74, 69, 65), 0.45, 1.0),
    "scree": ("rocks_ground_01", 9, (112, 106, 98), 0.5, 1.0),
    "cinder": ("terrain_red_01", 8, (98, 63, 51), 0.8, 0.9),
    "grass": ("rocky_terrain_02", 45, (74, 80, 44), 0.8, 1.0),
    "earth": ("aerial_ground_rock", 18, (106, 85, 63), 0.9, 1.0),
    "sand": ("aerial_beach_01", 22, (160, 143, 115), 0.8, 1.0),
    "wetsand": ("aerial_beach_02", 20, (99, 86, 70), 0.7, 0.9),
    "snow": ("snow_02", 14, (190, 193, 198), 0.15, 0.8),
}
MAPS = {"color": "Diffuse", "normal": "nor_gl", "rough": "Rough", "height": "Displacement"}
SIZES = {1024: "1k", 2048: "2k", 4096: "4k"}
AGENT = {"User-Agent": "texture-fetch/1.0"}
QUALITY = 62
# na gładkich materiałach ta sama jakość ściera 40 % drobnego wzoru
SMOOTH_QUALITY = {"sand": 85, "wetsand": 85, "snow": 85}


def fetch(asset):
    """Ścieżki czterech map 4K; pobiera brakujące i sprawdza MD5."""
    os.makedirs(args.cache, exist_ok=True)
    request = urllib.request.Request(f"https://api.polyhaven.com/files/{asset}", headers=AGENT)
    with urllib.request.urlopen(request, timeout=60) as r:
        listing = json.load(r)
    paths = {}
    for key, name in MAPS.items():
        entry = listing[name]["4k"]["jpg"]
        path = paths[key] = os.path.join(args.cache, f"{asset}_{key}.jpg")
        for attempt in range(3):
            if os.path.exists(path):
                with open(path, "rb") as f:
                    if hashlib.md5(f.read()).hexdigest() == entry["md5"]:
                        break
            with urllib.request.urlopen(urllib.request.Request(entry["url"], headers=AGENT), timeout=300) as r:
                data = r.read()
            with open(path, "wb") as f:
                f.write(data)
        else:
            raise SystemExit(f"{asset} {name}: suma kontrolna się nie zgadza")
    return paths


def read(path, channels):
    buf = oiio.ImageBuf(path)
    px = buf.get_pixels(oiio.FLOAT)
    if px.shape[0] != 4096 or px.shape[1] != 4096:
        raise SystemExit(f"{path}: {px.shape} zamiast 4096²")
    return px[..., :channels] if px.shape[2] >= channels else np.repeat(px[..., :1], channels, 2)


def halve(px):
    return (px[::2, ::2] + px[1::2, ::2] + px[::2, 1::2] + px[1::2, 1::2]) / 4


def save(path, px, quality):
    buf = oiio.ImageBuf(np.ascontiguousarray(np.clip(px, 0, 1).astype(np.float32)))
    buf.set_write_format("uint8")
    buf.specmod().attribute("compression", f"avif:{quality}")
    buf.specmod().attribute("oiio:UnassociatedAlpha", 1)
    if not buf.write(path):
        raise SystemExit(buf.geterror())
    saved = oiio.ImageBuf(path).get_pixels(oiio.FLOAT)
    side = px.shape[0] // 64
    blotch = np.abs((saved - px).reshape(side, 64, side, 64, -1).mean((1, 3))).max() * 255
    if saved.shape != px.shape or blotch > 6:
        raise SystemExit(f"{path}: zapis odbiega od danych o {blotch:.1f}/255")
    return os.path.getsize(path) // 1024


def slow_part(luma):
    """Wielkie jasne i ciemne plamy (większe niż ok. ⅙ kafla), liczone na zawijającym się obrazie."""
    small = luma.reshape(64, 64, 64, 64).mean((1, 3))
    freq = np.hypot(np.fft.fftfreq(64)[:, None], np.fft.rfftfreq(64)[None]) * 64
    small = np.fft.irfft2(np.fft.rfft2(small) * np.exp(-((freq / 5) ** 2)), (64, 64))
    pos = (np.arange(4096) + 0.5) / 64 - 0.5
    i = np.floor(pos).astype(int)
    f = (pos - i).astype(np.float32)
    f = f * f * (3 - 2 * f)
    rows = small[i % 64] * (1 - f)[:, None] + small[(i + 1) % 64] * f[:, None]
    return rows[:, i % 64] * (1 - f) + rows[:, (i + 1) % 64] * f


def build(name):
    asset, tile, target, keep_hue, contrast = MATERIALS[name]
    paths = fetch(asset)
    rgb = to_linear(read(paths["color"], 3))
    luma = rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    rgb = luma[..., None] + (rgb - luma[..., None]) * keep_hue
    rgb = rgb / (slow_part(luma)[..., None] / luma.mean()) ** 0.7
    rgb = np.maximum(rgb / rgb.mean((0, 1)), 1e-3) ** contrast
    color = np.array(srgb(*target), np.float32) * rgb / rgb.mean((0, 1))
    normal = read(paths["normal"], 3) * 2 - 1
    # część skanów jest przechylona nawet o 10°; płaski kafel ma średnio patrzeć prosto w górę
    slope = normal[..., :2] / np.maximum(normal[..., 2:], 0.2)
    slope -= slope.mean((0, 1))
    normal = slope / np.sqrt(1 + (slope**2).sum(-1, keepdims=True)) / 2 + 0.5
    rough, height = read(paths["rough"], 1), read(paths["height"], 1)
    lo, hi = np.percentile(height[::8, ::8], [1, 99])
    # alfa nigdy nie schodzi do zera, bo przeglądarka mogłaby zgubić barwę pod nią
    height = 0.02 + 0.98 * np.clip((height - lo) / max(hi - lo, 1e-3), 0, 1)
    detail = np.concatenate([normal, rough, height], -1)
    sizes = []
    for px, label in reversed(SIZES.items()):
        sizes.append(save(os.path.join(OUT, f"{name}-color-{label}-v1.avif"), to_srgb(color), SMOOTH_QUALITY.get(name, QUALITY)))
        if px >= 2048:
            sizes.append(save(os.path.join(OUT, f"{name}-detail-{label}-v1.avif"), detail, QUALITY))
        color, detail = halve(color), halve(detail)
    print(f"INFO {name}: {asset}, KB 4k {sizes[0]}+{sizes[1]}, 2k {sizes[2]}+{sizes[3]}, 1k {sizes[4]}")
    return name, {"tileM": tile, "color": list(target), "source": asset}


os.makedirs(OUT, exist_ok=True)
names = [n for n in MATERIALS if not args.only or n in args.only.split(",")]
with ThreadPoolExecutor(3) as pool:
    built = dict(pool.map(build, names))
if len(built) == len(MATERIALS):
    with open(os.path.join(OUT, "ground.json"), "w", encoding="utf8", newline="\n") as f:
        json.dump(built, f, indent=2)
        f.write("\n")
