"""Fetch the room's Poly Haven assets (CC0, https://polyhaven.com/license) and
grade the textures to the set's palette.

python -I assets_fetch.py [<assets dir> [<garment tiles dir>]]
(assets default: $ASTRA_ASSETS or D:/astra_assets/ph; tiles default: ../app/public/garments)

Needs Pillow and numpy. Models come as glTF with their textures; textures as
diffuse, OpenGL normal and roughness maps. Graded diffuse maps are written next
to the originals as <id>_diff_graded.jpg, which room_build.py prefers.
"""
import json
import os
import sys
import urllib.request

import numpy as np
from PIL import Image

RES = "2k"
MODELS = ["mid_century_lounge_chair", "modern_wooden_cabinet", "side_table_01", "potted_plant_01",
          "potted_plant_04", "ceramic_vase_01", "ceramic_vase_03", "brass_vase_02"]
TEXTURES = ["smooth_concrete_floor", "plastered_wall_04", "hessian_380", "cotton_jersey", "denim_fabric_04"]
FABRIC = {"tee": "cotton_jersey", "trousers": "denim_fabric_04"}        # weave detail per garment
# target mean sRGB colour and contrast (1 = as photographed) per texture
GRADE = {
    "smooth_concrete_floor": ((150, 148, 144), 0.9, 0.0),  # pale grey polished concrete (the video's floor reads light), scratches kept
    "plastered_wall_04": ((214, 210, 204), 0.55, 0.0),    # warm white plaster, soft mottling
    "hessian_380": ((90, 62, 46), 1.2, 0.8),              # deep brown jute rug, as in the video
}
UA = {"User-Agent": "astra-room-builder"}


def _get(url, path=None):
    data = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120).read()
    if path:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(data)
    return data


def fetch(out):
    for aid in MODELS + TEXTURES:
        d = os.path.join(out, aid)
        if os.path.isdir(d):
            continue
        files = json.loads(_get(f"https://api.polyhaven.com/files/{aid}"))
        if aid in MODELS:
            g = files["gltf"][RES]["gltf"]
            _get(g["url"], os.path.join(d, os.path.basename(g["url"])))
            for rel, inc in g.get("include", {}).items():
                _get(inc["url"], os.path.join(d, rel))
        else:
            for m in ("Diffuse", "nor_gl", "Rough"):
                f = files[m][RES]["jpg"]
                _get(f["url"], os.path.join(d, os.path.basename(f["url"])))
        print("fetched", aid, flush=True)


def rgb_maps(out):
    """Single-channel maps as RGB: Blender's glTF export writes WebP, which has no 1-channel form."""
    for aid in MODELS:
        for f in os.listdir(os.path.join(out, aid, "textures")):
            path = os.path.join(out, aid, "textures", f)
            im = Image.open(path)
            if im.mode not in ("RGB", "RGBA"):
                im.convert("RGB").save(path)
                print("rgb", f, flush=True)


def grade(out):
    for aid, (mean, contrast, sat) in GRADE.items():
        src = os.path.join(out, aid, f"{aid}_diff_{RES}.jpg")
        a = np.asarray(Image.open(src).convert("RGB"), dtype=np.float32)
        lum = a @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
        a = lum[..., None] + sat * (a - lum[..., None])                  # saturation
        m = a.reshape(-1, 3).mean(0)
        a = (a - m) * contrast + np.array(mean, dtype=np.float32)        # contrast about the mean, new mean
        Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(
            os.path.join(out, aid, f"{aid}_diff_graded.jpg"), quality=92)
        print("graded", aid, flush=True)


def fabric_tiles(out, dest):
    """1k weave tiles for the garments' detail layer (garments.js): OpenGL
    normal, roughness, and the weave's brightness as a colour multiplier
    stored at half (0.5 = x1, linear), contrast cut to +-25 %."""
    os.makedirs(dest, exist_ok=True)
    for kind, aid in FABRIC.items():
        src = lambda m: Image.open(os.path.join(out, aid, f"{aid}_{m}_{RES}.jpg"))
        src("nor_gl").convert("RGB").resize((1024, 1024), Image.LANCZOS).save(
            os.path.join(dest, f"{kind}_weave_nrm.jpg"), quality=92)
        r = np.asarray(src("rough").convert("L").resize((1024, 1024), Image.LANCZOS), np.float32) / 255
        r = np.clip(0.88 + (r - r.mean()) * 0.5, 0, 1)          # matte cotton: mean 0.88, the weave's variation halved
        Image.fromarray((r * 255).astype(np.uint8)).save(os.path.join(dest, f"{kind}_weave_rough.jpg"), quality=92)
        lum = np.asarray(src("diff").convert("L").resize((1024, 1024), Image.LANCZOS), np.float32)
        mul = 1 + np.clip((lum / lum.mean() - 1) * 0.6, -0.25, 0.25)
        Image.fromarray((mul * 127.5).astype(np.uint8)).save(os.path.join(dest, f"{kind}_weave_col.jpg"), quality=92)
        print("tiles", kind, flush=True)


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("ASTRA_ASSETS", "D:/astra_assets/ph")
    dest = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), "..", "app", "public", "garments")
    fetch(out)
    rgb_maps(out)
    grade(out)
    fabric_tiles(out, dest)
    print("ASSETS_DONE", out)
