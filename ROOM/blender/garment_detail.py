"""Fold detail for the MetaHuman's garments (the stage 02 tee and trousers).

blender --background --factory-startup --python garment_detail.py -- <ignis.glb> <out dir>

The garments' normal maps hold seams, hems and stitching (garment_look.py) on
smooth cloth, which reads as plastic. This adds the folds cloth makes on a body,
placed from each atlas texel's rest-pose position and the skeleton's joints:
vertical drape down the legs and torso, the bunching ("break") above the trouser
hems, folds behind the knees, radiating from the crotch and the armpits. A
second map adds what sitting does: the hip crease, deeper knee and crotch
folds, the tee bunched over the belly. The viewer blends the two by how seated
the MetaHuman is (Character.jsx).

Writes <out>/<garment>_nrm.png, <out>/<garment>_nrm_seated.png (tangent space,
OpenGL, the garment's own UV atlas) and <out>/garments.json (each atlas's size
in metres, for tiling the fabric weave over it).
"""
import json
import math
import os
import sys

import bpy
import numpy as np

GARMENTS = {"Garment_Trousers": "trousers", "Garment_TShirt": "tee"}


def _log(msg):
    print(f"[garment-detail] {msg}", flush=True)


# ------------------------------------------------------------------ noise

_G = np.random.default_rng(5).random((64, 64, 64)).astype(np.float32)


def noise3(x, y, z):
    """Smooth value noise in [0, 1] (trilinear, smoothstep weights, period 64)."""
    i, j, k = (np.floor(c).astype(np.int64) for c in (x, y, z))
    fx, fy, fz = (c - np.floor(c) for c in (x, y, z))
    sx, sy, sz = (f * f * (3 - 2 * f) for f in (fx, fy, fz))
    g = lambda a, b, c: _G[a & 63, b & 63, c & 63]
    lerp = lambda a, b, t: a + (b - a) * t
    x00 = lerp(g(i, j, k), g(i + 1, j, k), sx)
    x10 = lerp(g(i, j + 1, k), g(i + 1, j + 1, k), sx)
    x01 = lerp(g(i, j, k + 1), g(i + 1, j, k + 1), sx)
    x11 = lerp(g(i, j + 1, k + 1), g(i + 1, j + 1, k + 1), sx)
    return lerp(lerp(x00, x10, sy), lerp(x01, x11, sy), sz)


def folds(x, y, z):
    """Fold relief in [-1, 1]: rounded crests along the noise's mid contours,
    broad valleys between (two octaves)."""
    r = 1 - np.abs(2 * noise3(x, y, z) - 1)
    r2 = 1 - np.abs(2 * noise3(x * 2.1 + 17, y * 2.1 + 5, z * 2.1 + 9) - 1)
    return (r ** 2 * 0.75 + r2 ** 2 * 0.25) * 2 - 1


def band(v, lo, hi, soft):
    """1 inside [lo, hi], easing to 0 over `soft` outside."""
    a = np.clip((v - lo) / soft + 1, 0, 1)
    b = np.clip((hi - v) / soft + 1, 0, 1)
    return a * a * (3 - 2 * a) * b * b * (3 - 2 * b)


# ------------------------------------------------------------------ geometry

def landmarks():
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE" and "calf_l" in o.data.bones)
    M = arm.matrix_world
    return {b.name: np.array(M @ b.head_local) for b in arm.data.bones}


def raster(ob, W, H):
    """Rest-pose position of each atlas texel (rows bottom-up), its mask, and
    the atlas's millimetres per pixel."""
    me = ob.data
    me.calc_loop_triangles()
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    co = co @ np.array(ob.matrix_world.to_3x3()).T + np.array(ob.matrix_world.translation)
    uvd = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers[0].data.foreach_get("uv", uvd)
    uvd = uvd.reshape(-1, 2) * np.array([W, H]) - 0.5
    tv = np.empty(len(me.loop_triangles) * 3, np.int32)
    tl = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get("vertices", tv)
    me.loop_triangles.foreach_get("loops", tl)
    tv, tl = tv.reshape(-1, 3), tl.reshape(-1, 3)
    pos = np.zeros((H, W, 3), np.float32)
    mask = np.zeros((H, W), bool)
    ratios = []
    for v3, l3 in zip(tv, tl):
        P, T = co[v3], uvd[l3]
        x0, y0 = np.floor(T.min(0)).astype(int)
        x1, y1 = np.ceil(T.max(0)).astype(int)
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, W - 1), min(y1, H - 1)
        if x1 < x0 or y1 < y0:
            continue
        d = (T[1, 1] - T[2, 1]) * (T[0, 0] - T[2, 0]) + (T[2, 0] - T[1, 0]) * (T[0, 1] - T[2, 1])
        if abs(d) < 1e-9:
            continue
        uv_len = np.linalg.norm(T[1] - T[0]) + np.linalg.norm(T[2] - T[0])
        if uv_len > 1:
            ratios.append((np.linalg.norm(P[1] - P[0]) + np.linalg.norm(P[2] - P[0])) / uv_len)
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        a = ((T[1, 1] - T[2, 1]) * (xs - T[2, 0]) + (T[2, 0] - T[1, 0]) * (ys - T[2, 1])) / d
        b = ((T[2, 1] - T[0, 1]) * (xs - T[2, 0]) + (T[0, 0] - T[2, 0]) * (ys - T[2, 1])) / d
        c = 1 - a - b
        inside = (a >= -0.02) & (b >= -0.02) & (c >= -0.02)
        if not inside.any():
            continue
        p = a[..., None] * P[0] + b[..., None] * P[1] + c[..., None] * P[2]
        pos[ys[inside], xs[inside]] = p[inside]
        mask[ys[inside], xs[inside]] = True
    return pos, mask, 1000 * float(np.median(ratios))


# ------------------------------------------------------------------ folds (mm)

def around(p, centre, radius):
    """Unit-circle coordinates around a vertical axis (no seam), scaled."""
    d = p[..., :2] - centre[..., :2]
    th = np.arctan2(d[..., 1], d[..., 0])
    return np.cos(th) * radius, np.sin(th) * radius


def trousers(p, L, seated):
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    hip_z = L["thigh_l"][2]
    crotch_z = hip_z - 0.09
    H = np.zeros(z.shape, np.float32)
    for s, sgn in (("l", 1), ("r", -1)):
        side = (x * sgn) > 0
        hip, knee, ank = L[f"thigh_{s}"], L[f"calf_{s}"], L[f"foot_{s}"]
        # leg axis through hip, knee and ankle, by height
        t_up = np.clip((z - knee[2]) / (hip[2] - knee[2]), 0, 1)
        t_dn = np.clip((z - ank[2]) / (knee[2] - ank[2]), 0, 1)
        c = np.where((z > knee[2])[..., None], knee + (hip - knee) * t_up[..., None],
                     ank + (knee - ank) * t_dn[..., None])
        cx, cy = around(p, c, 1.3)
        leg = side & (z < crotch_z + 0.05)
        # drape: vertical folds, deeper down the leg
        down = np.clip((crotch_z - z) / (crotch_z - ank[2]), 0, 1)
        H += leg * folds(cx, cy, z / 0.22 + 3 * sgn) * (0.6 + 2.0 * down)
        # the break: horizontal bunching above the hem
        brk = band(z, ank[2] - 0.08, ank[2] + 0.1, 0.05)
        H += leg * brk * folds(cx * 0.45, cy * 0.45, z / 0.03 + 7 * sgn) * 2.8
        # behind the knee (+Y is the back): horizontal folds; seated, deep, and some in front
        back = np.clip((y - c[..., 1]) / 0.05, 0, 1)
        front = np.clip((c[..., 1] - y) / 0.05, 0, 1)
        kn = band(z, knee[2] - 0.07, knee[2] + 0.07, 0.05) * leg
        H += kn * back * folds(cx * 0.5, cy * 0.5, z / 0.028 + 11 * sgn) * (3.2 if seated else 1.1)
        if seated:
            H += kn * front * folds(cx * 0.5, cy * 0.5, z / 0.045 + 13 * sgn) * 1.2
            # hip crease: the thigh folds up against the belly
            crease = band(z, crotch_z - 0.04, hip_z + 0.06, 0.05) * front * side
            H += crease * folds(cx * 0.6, cy * 0.6, z / 0.03 + 19 * sgn) * 3.0
    # radiating from the crotch (front and back), stronger seated
    C = np.array([0.0, L["pelvis"][1], crotch_z])
    dz, dx = z - C[2], x - C[0]
    rho = np.hypot(dx, dz)
    phi = np.arctan2(dz, dx)
    near = np.clip(1 - rho / 0.2, 0, 1) ** 1.5 * np.clip(rho / 0.04, 0, 1) * (np.abs(dx) < 0.17)   # none at the very centre: no star
    H += near * folds(np.cos(phi) * 1.6, np.sin(phi) * 1.6, rho / 0.12 + 23) * (2.6 if seated else 0.7)
    # gathers under the waistband
    top = z.max()
    H += band(z, top - 0.07, top - 0.035, 0.01) * folds(*around(p, np.array([0, L["pelvis"][1], 0]), 4.0),
                                                        z / 0.3) * 0.5
    return H


def tee(p, L, seated):
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    torso_c = np.array([0.0, L["spine_03"][1] + 0.02, 0.0])
    hem = np.percentile(z[z > 0.5], 1)                          # (texels outside the islands sit at 0)
    H = np.zeros(z.shape, np.float32)
    body = np.abs(x) < 0.17
    cx, cy = around(p, torso_c, 1.5)
    low = np.clip((L["spine_05"][2] - z) / (L["spine_05"][2] - hem), 0, 1)
    # drape from the chest to the hem, looser low
    H += body * folds(cx, cy, z / 0.3) * (0.4 + 1.1 * low)
    H += body * band(z, hem - 0.02, hem + 0.06, 0.03) * folds(cx * 0.5, cy * 0.5, z / 0.04 + 5) * 1.0
    # sleeves: soft folds around each arm
    for s, sgn in (("l", 1), ("r", -1)):
        sh, el = L[f"upperarm_{s}"], L[f"lowerarm_{s}"]
        ax = (el - sh) / np.linalg.norm(el - sh)
        d = p - sh
        t = d @ ax
        r = d - t[..., None] * ax
        u = np.cross(ax, [0, 1, 0])
        u /= np.linalg.norm(u)
        v = np.cross(ax, u)
        th = np.arctan2(r @ v, r @ u)
        sleeve = (x * sgn > 0.17)
        H += sleeve * folds(np.cos(th) * 1.1, np.sin(th) * 1.1, t / 0.05 + 3 * sgn) * 1.1
        # armpit: folds radiating down and across the chest and back
        A = sh + np.array([-0.03 * sgn, 0.0, -0.07])
        dd = p - A
        rho = np.linalg.norm(dd, axis=-1)
        phi = np.arctan2(dd[..., 2], dd[..., 1])
        H += np.clip(1 - rho / 0.15, 0, 1) ** 1.5 * folds(np.cos(phi) * 2.5, np.sin(phi) * 2.5, rho / 0.1 + 7) * 1.8
    if seated:
        # reclined: the jersey bunches over the belly and the small of the back
        front = np.clip((torso_c[1] - y) / 0.06, 0, 1)
        belly = band(z, hem, hem + 0.17, 0.05) * body
        H += belly * front * folds(cx * 0.6, cy * 0.6, z / 0.03 + 31) * 2.4
        H += belly * (1 - front) * folds(cx * 0.6, cy * 0.6, z / 0.035 + 37) * 1.0
    return H


# ------------------------------------------------------------------ maps

def fill(H, mask, n=6):
    """Spread the relief a few pixels past the islands so gradients at their edges stay sane."""
    H, m = H * mask, mask.astype(np.float32)
    for _ in range(n):
        s = sum(np.roll(np.roll(H, a, 0), b, 1) for a in (-1, 0, 1) for b in (-1, 0, 1))
        w = sum(np.roll(np.roll(m, a, 0), b, 1) for a in (-1, 0, 1) for b in (-1, 0, 1))
        H = np.where(m > 0, H, s / np.maximum(w, 1e-6))
        m = np.maximum(m, (w > 0).astype(np.float32))
    return H


def normal_map(H, mm_px, base):
    gy, gx = np.gradient(H, mm_px)
    n = np.dstack([-gx, -gy, np.ones_like(H)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    b = base * 2 - 1                                           # the seams' map; whiteout blend
    out = np.dstack([b[..., 0] + n[..., 0], b[..., 1] + n[..., 1], b[..., 2] * n[..., 2]])
    out /= np.linalg.norm(out, axis=2, keepdims=True)
    return out * 0.5 + 0.5


def save(rgb, path):
    h, w, _ = rgb.shape
    img = bpy.data.images.new(os.path.basename(path), w, h, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.dstack([rgb, np.ones((h, w, 1))]).astype(np.float32).ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()


def main():
    args = sys.argv[sys.argv.index("--") + 1:]
    glb, out = args
    os.makedirs(out, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=glb)
    L = landmarks()
    info = {}
    for name, kind in GARMENTS.items():
        ob = bpy.data.objects[name]
        img = next(n.image for n in ob.data.materials[0].node_tree.nodes if n.type == "TEX_IMAGE")
        W, H = img.size
        base = np.empty(W * H * 4, np.float32)
        img.pixels.foreach_get(base)
        base = base.reshape(H, W, 4)[..., :3]
        pos, mask, mm_px = raster(ob, W, H)
        _log(f"{name}: {W}x{H}, {mask.mean() * 100:.0f}% covered, {mm_px:.2f} mm/px")
        for seated, suffix in ((False, ""), (True, "_seated")):
            Hm = (trousers if kind == "trousers" else tee)(pos, L, seated) * mask
            Hm = fill(Hm, mask)
            save(normal_map(Hm, mm_px, base), os.path.join(out, f"{name}_nrm{suffix}.png"))
        info[name] = {"atlas_m": [round(W * mm_px / 1000, 4), round(H * mm_px / 1000, 4)]}
    with open(os.path.join(out, "garments.json"), "w") as f:
        json.dump(info, f, indent=1)
    print("GARMENTS_DONE", json.dumps(info))


main()
