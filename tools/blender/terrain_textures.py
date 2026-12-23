"""Tekstury terenu (Poly Haven, CC0): JPG 2K z `assets-src/terrain/` → WebP w `assets/textures/terrain/`.

    blender --background --python-exit-code 1 --python tools/blender/terrain_textures.py
"""

import os

import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
SRC = os.path.join(ROOT, "assets-src", "terrain")
OUT = os.path.join(ROOT, "assets", "textures", "terrain")
QUALITY = 78  # drobny szum powierzchni: powyżej rośnie głównie plik

os.makedirs(OUT, exist_ok=True)
for name in ("grass", "rock", "snow", "sand"):
    src, out = os.path.join(SRC, name + ".jpg"), os.path.join(OUT, name + ".webp")
    img = bpy.data.images.load(src)
    img.file_format = "WEBP"
    img.save(filepath=out, quality=QUALITY)
    print(f"{name}: {os.path.getsize(src) / 1024:.0f} → {os.path.getsize(out) / 1024:.0f} KB, {tuple(img.size)}")
