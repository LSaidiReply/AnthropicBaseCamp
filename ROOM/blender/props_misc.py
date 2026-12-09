"""Procedural set dressing of the ASTRA room (the chair, laptop, pothos, ficus,
sideboard and vases are downloaded models, see room_build.py): the faceted
pedestal table, the mug, the black bean-to-cup coffee machine, the teal arch, the red mushroom lamps, the wall shelves, and the
laptop's desktop picture. Each builder returns its root object, modelled
around its own origin on the floor (or the wall) facing -Y.
"""
from __future__ import annotations

import math

import bmesh
import numpy as np
from mathutils import Matrix, Vector

import mesh_util as U

TABLE_TOP = 0.46            # the side table's top (the video's low pedestal table)


def side_table(m):
    """The video's faceted walnut pedestal table: a square top on a four-sided
    column that pinches to a waist and flares to a square foot."""
    root = U.empty("SideTable")
    k = math.sqrt(2.0)                                       # lathe radius at a corner, from the half side
    prof = [(0.0, 0.0), (0.17, 0.0), (0.17, 0.018), (0.068, 0.2), (0.062, 0.23), (0.2, TABLE_TOP - 0.032),
            (0.26, TABLE_TOP - 0.032), (0.26, TABLE_TOP), (0.0, TABLE_TOP)]
    bm = bmesh.new()
    U.lathe(bm, [(r * k, z) for r, z in prof], segs=4, matrix=Matrix.Rotation(math.pi / 4, 4, "Z"))
    bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.calc_face_angle(0) > 0.3], offset=0.0025, segments=2,
                    affect="EDGES")
    U.obj("SideTable_Body", bm, [m["walnut"]], smooth=True, sharp_deg=30).parent = root
    return root


def mug(m, parent, loc, yaw=0.6):
    """The red mug."""
    bm = bmesh.new()
    U.lathe(bm, [(0.0, 0.0), (0.038, 0.0), (0.041, 0.006), (0.042, 0.09), (0.038, 0.09), (0.036, 0.01),
                 (0.0, 0.01)], segs=40)
    U.tube(bm, [(0.042 + 0.022 * math.sin(a), 0, 0.045 + 0.028 * math.cos(a)) for a in np.linspace(0, math.pi, 12)],
           0.006, sides=8)
    root = U.empty("MugRoot", parent=parent, loc=loc, rot=(0, 0, yaw))
    U.obj("Mug", bm, [m["mug"]]).parent = root
    return root


def laptop_desktop(w, h, seed=5):
    """The laptop's screen (sRGB, row 0 = top): a dark desktop with a code
    editor window, its lines of syntax-coloured text (original, no marks)."""
    rng = np.random.default_rng(seed)
    y = np.linspace(0, 1, h)[:, None, None]
    img = np.array([0.05, 0.055, 0.075]) + 0.06 * (1 - y) * np.array([0.25, 0.35, 0.8]) + np.zeros((h, w, 3))
    img[: int(h * 0.028)] = (0.1, 0.1, 0.115)                               # menu bar
    x0, x1, y0, y1 = int(w * 0.07), int(w * 0.93), int(h * 0.08), int(h * 0.88)
    img[y0:y1, x0:x1] = (0.105, 0.11, 0.125)                                # editor
    tb = int(h * 0.034)
    img[y0:y0 + tb, x0:x1] = (0.15, 0.155, 0.17)                            # title bar
    for k in range(3):
        cx, cy, r = x0 + int(w * (0.012 + 0.013 * k)), y0 + tb // 2, max(2, tb // 5)
        yy, xx = np.ogrid[:h, :w]
        img[(yy - cy) ** 2 + (xx - cx) ** 2 <= r * r] = (0.32, 0.32, 0.34)
    side = x0 + int(w * 0.15)
    img[y0 + tb:y1, x0:side] = (0.085, 0.09, 0.105)                         # file list
    lh = max(4, int(h * 0.024))
    for yy in range(y0 + tb + lh, y1 - lh, lh):
        img[yy:yy + lh // 2, x0 + int(w * 0.015):x0 + int(w * rng.uniform(0.06, 0.12))] = (0.45, 0.47, 0.52)
    cols = [(0.45, 0.68, 0.95), (0.8, 0.52, 0.82), (0.55, 0.8, 0.55), (0.9, 0.76, 0.48), (0.7, 0.71, 0.74),
            (0.5, 0.5, 0.55)]
    for yy in range(y0 + tb + lh, y1 - 2 * lh, lh):
        if rng.random() < 0.12:
            continue
        xx = side + int(w * 0.02) + int(rng.integers(0, 4)) * int(w * 0.02)
        for _ in range(int(rng.integers(1, 6))):
            n = int(rng.integers(int(w * 0.015), int(w * 0.08)))
            if xx + n > x1 - int(w * 0.03):
                break
            img[yy:yy + max(2, int(lh * 0.42)), xx:xx + n] = cols[int(rng.integers(0, len(cols)))]
            xx += n + int(w * 0.007)
    img[y1 - lh:y1, x0:x1] = (0.2, 0.32, 0.6)                               # status bar
    return np.clip(img, 0, 1)


# ------------------------------------------------------------------ sideboard things

def espresso_machine(m):
    """The video's black bean-to-cup coffee machine: a tall rounded body, the
    dispensing recess with a chrome spout over a drip tray, the amber display
    slot glowing, two small white status lights, a smoked bean-hopper lid."""
    root = U.empty("Espresso")
    W, D, H = 0.30, 0.42, 0.46
    bm = bmesh.new()
    U.box(bm, (W, D, H), (0, 0, H / 2))
    vert = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > H * 0.9]
    bmesh.ops.bevel(bm, geom=vert, offset=0.045, segments=8, affect="EDGES")
    top = [e for e in bm.edges if e.verts[0].co.z > H - 1e-4 and e.verts[1].co.z > H - 1e-4 and e.calc_face_angle(0) > 0.5]
    bmesh.ops.bevel(bm, geom=top, offset=0.012, segments=3, affect="EDGES")
    U.obj("Espresso_Body", bm, [m["coffee_black"]], sharp_deg=60).parent = root
    fy = -D / 2
    bm = bmesh.new()
    U.box(bm, (0.2, 0.004, 0.17), (0, fy - 0.001, 0.135), mat=0)               # dispensing recess (matte)
    U.box(bm, (0.24, 0.15, 0.026), (0, fy - 0.045, 0.013), mat=0)              # drip tray
    U.box(bm, (0.22, 0.12, 0.003), (0, fy - 0.05, 0.0275), mat=1)              # its grille
    U.box(bm, (0.06, 0.05, 0.03), (0, fy - 0.02, 0.215), mat=1)                # spout block
    for x in (-0.012, 0.012):
        U.lathe(bm, [(0.0, 0.17), (0.005, 0.17), (0.006, 0.2), (0.0, 0.2)], segs=12, mat=1,
                matrix=Matrix.Translation((x, fy - 0.03, 0.0)))
    U.lathe(bm, [(0.0, H - 0.002), (0.075, H - 0.002), (0.074, H + 0.016), (0.0, H + 0.02)], segs=40, mat=2,
            matrix=Matrix.Translation((0.0, 0.06, 0.0)))                        # bean hopper lid
    U.obj("Espresso_Details", bm, [m["dark"], m["coffee_metal"], m["black"]], sharp_deg=40).parent = root
    bm = bmesh.new()
    U.box(bm, (0.11, 0.003, 0.016), (0, fy - 0.0015, 0.29))                    # the amber display
    U.obj("Espresso_Display", bm, [m["coffee_glow"]], smooth=False).parent = root
    bm = bmesh.new()
    for x in (-0.018, 0.018):
        U.box(bm, (0.008, 0.003, 0.008), (x, fy - 0.0015, 0.405))
    U.obj("Espresso_Lights", bm, [m["led_white"]], smooth=False).parent = root
    return root


def teal_arch(m):
    """The teal ceramic arch on the sideboard."""
    R, r, T = 0.08, 0.036, 0.05
    a1 = np.linspace(0, math.pi, 28)
    outline = [(R * math.cos(a), R * math.sin(a)) for a in a1] + [(r * math.cos(a), r * math.sin(a)) for a in a1[::-1]]
    bm = bmesh.new()
    front = [bm.verts.new((x, -T / 2, z + 0.004)) for x, z in outline]
    backv = [bm.verts.new((x, T / 2, z + 0.004)) for x, z in outline]
    bm.faces.new(front[::-1])
    bm.faces.new(backv)
    n = len(outline)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((front[i], front[j], backv[j], backv[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    U.box(bm, (0.2, 0.06, 0.004), (0, 0, 0.002))
    root = U.empty("TealArch")
    U.obj("TealArch_Body", bm, [m["teal"]], sharp_deg=35).parent = root
    return root


# ------------------------------------------------------------------ lamps, shelves

def floor_lamp(m):
    """Red mushroom floor lamp: round base, slim stem, lacquered dome (0.42 m,
    its rim at 1.43 m as in the video), glowing diffuser."""
    root = U.empty("FloorLamp")
    bm = bmesh.new()
    U.lathe(bm, [(0.0, 0.0), (0.15, 0.0), (0.155, 0.012), (0.14, 0.022), (0.0, 0.022)], segs=48)
    U.tube(bm, [(0, 0, 0.02), (0, 0, 1.44)], 0.011, sides=16)
    U.lathe(bm, [(0.0, 1.6), (0.05, 1.596), (0.13, 1.565), (0.19, 1.5), (0.21, 1.445), (0.205, 1.43),
                 (0.0, 1.43)], segs=64, cap_bottom=False)
    U.obj("FloorLamp_Body", bm, [m["red_lacquer"]]).parent = root
    bm = bmesh.new()
    U.lathe(bm, [(0.0, 1.425), (0.19, 1.425), (0.0, 1.45)], segs=48, cap_bottom=False, cap_top=False)
    U.obj("FloorLamp_Diffuser", bm, [m["lamp_glow"]]).parent = root
    U.empty("FloorLamp_Light", parent=root, loc=(0, 0, 1.39))
    return root


def shelf(m, name, length=0.9):
    """Floating walnut wall shelf (the wall behind at +Y)."""
    root = U.empty(name)
    bm = bmesh.new()
    U.box(bm, (length, 0.22, 0.03), (0, -0.11, 0))
    U.obj(name + "_Board", bm, [m["walnut"]], smooth=False).parent = root
    return root


def table_lamp(m, name="ShelfLamp"):
    """Small red mushroom table lamp."""
    root = U.empty(name)
    bm = bmesh.new()
    U.lathe(bm, [(0.0, 0.0), (0.06, 0.0), (0.06, 0.012), (0.0, 0.012)], segs=32)
    U.tube(bm, [(0, 0, 0.01), (0, 0, 0.2)], 0.007, sides=12)
    U.lathe(bm, [(0.0, 0.27), (0.05, 0.262), (0.1, 0.23), (0.11, 0.205), (0.0, 0.205)], segs=40, cap_bottom=False)
    U.obj(name + "_Body", bm, [m["red_lacquer"]]).parent = root
    bm = bmesh.new()
    U.lathe(bm, [(0.0, 0.203), (0.1, 0.203), (0.0, 0.22)], segs=32, cap_bottom=False, cap_top=False)
    U.obj(name + "_Diffuser", bm, [m["lamp_glow"]]).parent = root
    U.empty(name + "_Light", parent=root, loc=(0, 0, 0.18))
    return root
