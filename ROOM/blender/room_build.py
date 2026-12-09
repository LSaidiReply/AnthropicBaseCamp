"""ASTRA presentation set, built procedurally and exported as room.glb for the
React Three Fiber viewer (rooms/astra/app).

The set (reference: the GPT-6 Astra presentation video) is a three-wall
studio room: a projection covering the back wall, a lounge chair on a rug
facing it, a side table on its left, a walnut sideboard on the right wall, a red mushroom
floor lamp and a potted plant on the left, shelves with trailing plants.

blender --background --factory-startup --python room_build.py -- <out dir> [preview]

The lounge chair is the video's Eames 670: "Eames Lounge Chair and Ottoman 4k"
by Greg.T.Finnie (CC BY 4.0, Sketchfab, via Objaverse), $ASTRA_EAMES (default
D:/astra_assets/eames/eames_670.glb), split into named parts that the physics
reads (phys/model.py). Other downloaded models (CC0 / CC BY, credits in
D:/astra_assets/CREDITS.txt) come from $ASTRA_MODELS. The sideboard, vases, the
floor plant and the floor, wall and rug textures are Poly Haven assets (CC0), fetched and graded
by assets_fetch.py into $ASTRA_ASSETS (default D:/astra_assets/ph). The roof,
lamps, shelves and the projection stay procedural.

Layout and camera are fitted to the video's seated wide shot (13-14 s): the
vanishing points of the sideboard/rug lines and the projection's edges give
a ~63 deg vertical field of view, the camera ~1 m high, 14 deg right of the
room axis; the chair's width and the sideboard's top put the room at 4.6 m
wide with a 2.6 m projection (D:/astra_tools/refframes, kept local).

Blender frame: back wall (projection) at +Y, the open front at -Y, Z up;
glTF export turns it Y-up. 1 unit = 1 m.
"""
from __future__ import annotations

import glob
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(__file__))
import mesh_util as U  # noqa: E402
import props_misc as P  # noqa: E402

ASSETS = os.environ.get("ASTRA_ASSETS", "D:/astra_assets/ph")
MODELS = os.environ.get("ASTRA_MODELS", "D:/astra_assets/models")
EAMES = os.environ.get("ASTRA_EAMES", "D:/astra_assets/eames/eames_670.glb")
EAMES_WIDEN = 1.1          # the model is 0.71 m across the arms, the real 670 is 0.83 m
ROOM = dict(half_w=2.3, back=3.0, front=-3.6, height=3.0, wall=0.15)
SCREEN = (0.10, 2.72)      # projection bottom and top: 4.6 x 2.62 m, ~1.76:1 as in the video
RIDGE = 4.3                # roof ridge height (the side walls are the eaves)
CHAIR = dict(loc=(0.10, 0.88), yaw=0.0)   # the video's lounge chair, facing the screen
HERO = dict(cam=(-0.61, -1.09, 0.95), target=(0.625, 3.755, 1.04), vfov=63.0)   # the video's wide shot


def _log(msg):
    print(f"[room] {msg}", flush=True)


# ------------------------------------------------------------------ Poly Haven

def _ph_model(aid, name, parent=None, loc=(0, 0, 0), yaw=0.0):
    """A Poly Haven glTF model under an empty `name` (its origin on the floor,
    facing -Y as the procedural props)."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=glob.glob(os.path.join(ASSETS, aid, "*.gltf"))[0])
    new = set(bpy.data.objects) - before
    root = U.empty(name, parent=parent, loc=loc, rot=(0.0, 0.0, yaw))
    for o in new:
        if o.parent is None:
            o.parent = root
        for c in o.users_collection:
            c.objects.unlink(o)
        bpy.context.scene.collection.objects.link(o)
    return root


def _glb_model(path, name, parent=None, loc=(0, 0, 0), yaw=0.0, size=None, axis=2, turn=0.0):
    """A downloaded glTF model under an empty `name`: its meshes baked into the
    root's frame (turned `turn` about Z first, so it faces -Y as the props),
    centred on its footprint with its base on the floor, scaled so its extent
    along `axis` (0 x, 1 y, 2 z) is `size` metres."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    bpy.context.view_layer.update()
    meshes = [o for o in new if o.type == "MESH"]
    R = Matrix.Rotation(turn, 4, "Z")
    co = np.concatenate([np.array([(R @ o.matrix_world @ v.co)[:] for v in o.data.vertices]) for o in meshes])
    lo, hi = co.min(0), co.max(0)
    k = size / (hi[axis] - lo[axis]) if size else 1.0
    M = Matrix.Diagonal((k, k, k, 1.0)) @ Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2])) @ R
    root = U.empty(name, parent=parent, loc=loc, rot=(0.0, 0.0, yaw))
    for o in meshes:
        o.data = o.data.copy()
        o.data.transform(M @ o.matrix_world)
        o.parent, o.matrix_parent_inverse = root, Matrix.Identity(4)
        o.location, o.rotation_euler, o.scale = (0, 0, 0), (0, 0, 0), (1, 1, 1)
        o.rotation_mode = "XYZ"
        for c in o.users_collection:
            c.objects.unlink(o)
        bpy.context.scene.collection.objects.link(o)
    for o in new:
        if o.type != "MESH":
            bpy.data.objects.remove(o)
    _log(f"{name}: {os.path.basename(path)} scaled {k:.3f}, {(hi - lo) * k} m")
    return root


def _ph_material(name, aid, nrm_strength=1.0, rough_scale=1.0):
    """Principled material from a Poly Haven texture set: graded diffuse (or
    the original), OpenGL normal map, roughness map."""
    d = os.path.join(ASSETS, aid)
    pick = lambda *pats: next(f for p in pats for f in glob.glob(os.path.join(d, p)))
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Specular IOR Level"].default_value = 0.5

    def img(path, non_color):
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(path)
        if non_color:
            t.image.colorspace_settings.name = "Non-Color"
        return t

    nt.links.new(img(pick(f"{aid}_diff_graded.jpg", f"{aid}_diff_*.jpg"), False).outputs["Color"], b.inputs["Base Color"])
    r = img(pick(f"{aid}_rough_*.jpg"), True)
    if rough_scale != 1.0:
        mul = nt.nodes.new("ShaderNodeMath")
        mul.operation, mul.inputs[1].default_value = "MULTIPLY", rough_scale
        nt.links.new(r.outputs["Color"], mul.inputs[0])
        nt.links.new(mul.outputs[0], b.inputs["Roughness"])
    else:
        nt.links.new(r.outputs["Color"], b.inputs["Roughness"])
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nm.inputs["Strength"].default_value = nrm_strength
    nt.links.new(img(pick(f"{aid}_nor_gl_*.jpg"), True).outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    return m


# ------------------------------------------------------------------ textures

def _textures():
    T = {}
    T["walnut"] = U.image("walnut", U.wood(1024, 1024, seed=6))
    T["walnut_n"] = U.image("walnut_n", U.normal_map(U.noise(1024, 1024, base=32, octaves=2, seed=7, aspect=8), 1.0),
                            non_color=True)
    T["screen"] = U.image("screen", _screen_image(3360, 1914))
    T["timber"] = U.image("timber", U.wood(1024, 1024, seed=11, rings=22, dark=(0.20, 0.11, 0.055), light=(0.42, 0.25, 0.13)))
    return T


def _screen_image(w, h):
    """Desktop projected on the back wall, as in the video: a maximised paint
    program, light grey chrome (menu bar, tool column, colour palette) round a
    near-black canvas, with a yellow circle and a few stars drawn on it
    (original art in the video's style: the room is lit mostly by the chrome)."""
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    y, x = y / h, x / w
    ar = w / h
    canvas = np.array([0.105, 0.094, 0.086])                  # sRGB ~ #1b1816, the video's dark brown-black
    chrome, shade, edge = np.array([0.80, 0.80, 0.79]), np.array([0.55, 0.55, 0.55]), np.array([0.97, 0.97, 0.97])
    img = np.empty((h, w, 3), np.float32)
    img[:] = canvas
    top, left, bottom = 0.026, 0.030, 0.062                   # chrome sizes (fractions of h, w, h)
    img[y < top] = chrome
    img[(x < left) & (y >= top)] = chrome
    img[y > 1 - bottom] = chrome
    # menu words on the top bar
    for k in range(6):
        x0 = 0.012 + k * 0.034
        img[(y > top * 0.32) & (y < top * 0.68) & (x > x0) & (x < x0 + 0.018 + 0.004 * (k % 3))] = shade
    # tool buttons: two columns of eight, upper left
    for r in range(8):
        for c in range(2):
            bx, by = 0.004 + c * 0.0125, top + 0.012 + r * 0.032
            btn = (x > bx) & (x < bx + 0.011) & (y > by) & (y < by + 0.028)
            img[btn] = edge if (r + c) % 5 else np.array([0.70, 0.70, 0.70])
            icon = (x > bx + 0.003) & (x < bx + 0.008) & (y > by + 0.008) & (y < by + 0.02)
            img[icon] = np.array([0.18, 0.18, 0.2])
    # palette: two rows of fourteen colours, lower left
    pal = [(0, 0, 0), (0.5, 0.5, 0.5), (0.5, 0, 0), (0.5, 0.5, 0), (0, 0.5, 0), (0, 0.5, 0.5), (0, 0, 0.5),
           (0.5, 0, 0.5), (0.5, 0.5, 0.25), (0, 0.25, 0.25), (0, 0.5, 1), (0, 0.25, 0.5), (0.5, 0, 1), (0.5, 0.25, 0),
           (1, 1, 1), (0.75, 0.75, 0.75), (1, 0, 0), (1, 1, 0), (0, 1, 0), (0, 1, 1), (0, 0, 1),
           (1, 0, 1), (1, 1, 0.5), (0, 1, 0.5), (0.5, 1, 1), (0.5, 0.5, 1), (1, 0, 0.5), (1, 0.5, 0.25)]
    for i, col in enumerate(pal):
        r, c = divmod(i, 14)
        px, py = 0.052 + c * 0.0115, 1 - bottom + 0.010 + r * 0.023
        img[(x > px) & (x < px + 0.010) & (y > py) & (y < py + 0.020)] = np.array(col) * 0.92 + 0.04
    # canvas edge (the program's sunken frame)
    inner = (x >= left) & (y >= top) & (y <= 1 - bottom)
    img[inner & ((x < left + 0.0016) | (y < top + 0.0027) | (y > 1 - bottom - 0.0027))] = shade
    # drawing: a yellow disc and sparse four-point stars
    cx, cy, r = 0.63 * ar, 0.30, 0.045
    d = np.hypot(x * ar - cx, y - cy)
    img = np.where((d < r)[..., None], np.array([0.98, 0.86, 0.18]) * (1 - 0.12 * (d / r) ** 4)[..., None], img)
    rng = np.random.default_rng(3)
    for sx, sy in rng.uniform((left + 0.05, top + 0.08), (0.96, 0.82), (14, 2)):
        if abs(sx * ar - cx) < 0.12 and abs(sy - cy) < 0.12:
            continue
        s = rng.uniform(0.004, 0.009)
        ux, uy = np.abs(x * ar - sx * ar), np.abs(y - sy)
        star = ((ux < s) & (uy < s * 0.18)) | ((uy < s) & (ux < s * 0.18))
        img[star] = np.array([0.95, 0.95, 0.92])
    # outer window border, the brightest line (it glows in the video)
    img[(x < 0.0012) | (x > 1 - 0.0012) | (y < 0.002) | (y > 1 - 0.002)] = edge
    return np.clip(img, 0, 1)


# ------------------------------------------------------------------ geometry

def _box_uv(ob, scale, vertical=False):
    """World-aligned box projection UVs (`scale` metres per texture tile);
    vertical: the texture's x (the wood grain) runs up the side faces."""
    me = ob.data
    uv = me.uv_layers.new(name="UVMap") if not me.uv_layers else me.uv_layers[0]
    M = ob.matrix_world
    for p in me.polygons:
        n = M.to_3x3() @ p.normal
        ax = int(np.argmax(np.abs(n)))
        a, b = [(1, 2), (0, 2), (0, 1)][ax]
        if vertical and ax != 2:
            a, b = b, a
        for li in p.loop_indices:
            co = M @ me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = (co[a] / scale, co[b] / scale)


def _shell(mats):
    R = ROOM
    hw, back, front, H, t = R["half_w"], R["back"], R["front"], R["height"], R["wall"]
    bm = bmesh.new()
    U.box(bm, (2 * hw + 2 * t, t, H), (0, back + t / 2, H / 2))
    U.box(bm, (t, back - front + t, H), (-hw - t / 2, (back + front + t) / 2, H / 2))
    U.box(bm, (t, back - front + t, H), (hw + t / 2, (back + front + t) / 2, H / 2))
    # the gable over the back wall, up to the roof ridge
    x0, y0, y1 = hw + t, back, back + t
    g = [bm.verts.new(v) for v in ((-x0, y0, H), (x0, y0, H), (0, y0, RIDGE), (-x0, y1, H), (x0, y1, H), (0, y1, RIDGE))]
    for f in ((0, 2, 1), (3, 4, 5), (0, 1, 4, 3), (1, 2, 5, 4), (2, 0, 3, 5)):
        bm.faces.new([g[i] for i in f])
    walls = U.obj("Walls", bm, [mats["plaster"]], smooth=False)
    _box_uv(walls, 3.2)        # plastered_wall_04: 3.2 m
    bm = bmesh.new()
    U.box(bm, (16.0, 14.0, 0.05), (0, -1.0, -0.025))
    floor = U.obj("Floor", bm, [mats["concrete"]], smooth=False)
    _box_uv(floor, 2.0)        # smooth_concrete_floor: 2 m
    # projection: the whole inside of the back wall
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    z0, z1 = SCREEN
    vs = [bm.verts.new(v) for v in ((-hw, back - 0.003, z0), (hw, back - 0.003, z0),
                                     (hw, back - 0.003, z1), (-hw, back - 0.003, z1))]
    f = bm.faces.new(vs)
    for lp, c in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        lp[uv].uv = c
    U.obj("Screen", bm, [mats["screen"]], smooth=False)
    return walls, floor


def _rug(mats):
    bm = bmesh.new()
    U.box(bm, (2.7, 3.3, 0.012), (0, 0, 0.006))
    ob = U.obj("Rug", bm, [mats["rug"]], smooth=False)
    ob.location = (0.2, 0.3, 0.0)                  # under the chair and table, as in the video
    ob.rotation_euler = (0, 0, math.radians(5))
    bev = ob.modifiers.new("Edge", "BEVEL")
    bev.width, bev.segments = 0.005, 2
    U.apply_mods(ob)
    _box_uv(ob, 0.55)        # hessian_380 (0.27 m) at twice its weave: a chunky jute
    return ob


def _beam(bm, a, b, w, h, mat=0):
    """Timber beam from a to b, w wide, h deep (its depth in the plane of a-b and Z)."""
    a, b = Vector(a), Vector(b)
    d = b - a
    M = Matrix.Translation((a + b) / 2) @ d.to_track_quat("X", "Z").to_matrix().to_4x4()
    U.box(bm, (d.length, w, h), matrix=M, mat=mat)


def _ceiling(mats):
    """The video's loft roof, closed over the set: a gable roof on the side
    walls (ridge along the room at RIDGE), a plank deck on exposed timber
    rafters every 0.6 m, purlins, a ridge beam and steel-tied king-post trusses
    every 2.4 m. The projector's steel trapeze hangs over the middle; a skylight
    in the left slope lets in the blue night that lights the gable above the
    projection in the video."""
    R = ROOM
    hw, back, front, H, t = R["half_w"], R["back"], R["front"], R["height"], R["wall"]
    x0 = hw + t
    slope = math.atan2(RIDGE - H, x0)
    span = math.hypot(x0, RIDGE - H)
    y_lo, y_hi = front - 0.6, back + t
    L, yc = y_hi - y_lo, (y_hi + y_lo) / 2
    bm = bmesh.new()
    for s in (-1, 1):
        M = Matrix.Translation((s * x0 / 2, yc, (H + RIDGE) / 2)) @ Matrix.Rotation(s * slope, 4, "Y")
        U.box(bm, (span + 0.3, L, 0.03), matrix=M @ Matrix.Translation((0, 0, 0.015)))            # plank deck
        for y in np.arange(y_lo + 0.3, y_hi - 0.05, 0.6):                                          # rafters
            U.box(bm, (span, 0.06, 0.16), matrix=M @ Matrix.Translation((0, y - yc, -0.08)))
        for u in (-0.22, 0.12):                                                                    # purlins
            U.box(bm, (0.1, L, 0.14), matrix=M @ Matrix.Translation((u * span, 0, -0.23)))
    U.box(bm, (0.12, L, 0.26), (0.0, yc, RIDGE - 0.13))                                           # ridge beam
    for y in np.arange(back - 0.4, y_lo + 0.5, -2.4):                                            # trusses: tie, king post, struts
        _beam(bm, (-x0, y, H + 0.05), (x0, y, H + 0.05), 0.1, 0.18)
        _beam(bm, (0.0, y, H + 0.05), (0.0, y, RIDGE - 0.2), 0.1, 0.12)
        for s in (-1, 1):
            _beam(bm, (0.0, y, H + 0.2), (s * x0 * 0.5, y, H + (RIDGE - H) * 0.5 - 0.15), 0.08, 0.1)
    ceil = U.obj("Ceiling", bm, [mats["timber"]], smooth=False)
    _box_uv(ceil, 1.0)
    # projector on a steel trapeze from the ridge, over the room, aiming at the back wall
    bm = bmesh.new()
    yp, zb = 0.4, H + 0.35
    for x in (-0.5, 0.5):
        U.box(bm, (0.03, 0.03, RIDGE - 0.26 - zb), (x, yp, (RIDGE - 0.26 + zb) / 2))
    U.box(bm, (1.2, 0.04, 0.04), (0.0, yp, zb))
    U.box(bm, (0.03, 0.03, 0.14), (0.0, yp, zb - 0.09))
    U.obj("ProjectorMount", bm, [mats["steel"]], smooth=False)
    bm = bmesh.new()
    U.box(bm, (0.44, 0.38, 0.15), (0.0, yp, zb - 0.24), mat=0)
    U.box(bm, (0.09, 0.02, 0.09), (0.11, yp + 0.2, zb - 0.24), mat=1)
    U.obj("Projector", bm, [mats["black"], mats["dark"]], smooth=False)
    # skylight in the left slope, near the back: the night's blue
    bm = bmesh.new()
    M = Matrix.Translation((-x0 * 0.45, back - 1.3, H + (RIDGE - H) * 0.55 - 0.012)) @ Matrix.Rotation(-slope, 4, "Y")
    U.box(bm, (0.9, 1.6, 0.01), matrix=M)
    U.obj("Skylight", bm, [mats["sky"]], smooth=False)


def _materials(T):
    return {
        "plaster": _ph_material("Plaster", "plastered_wall_04", nrm_strength=0.5),
        "concrete": _ph_material("Concrete", "smooth_concrete_floor", nrm_strength=0.6, rough_scale=0.85),
        "rug": _ph_material("RugJute", "hessian_380", nrm_strength=1.5),
        "walnut": U.material("Walnut", tex=T["walnut"], nrm=T["walnut_n"], nrm_strength=0.2, rough=0.42),
        "screen": U.material("ScreenProjection", color=(0.02, 0.02, 0.02), rough=0.9, emit=T["screen"],
                             emit_strength=1.0),
        "timber": U.material("Timber", tex=T["timber"], rough=0.8),
        "sky": U.material("SkylightNight", color=(0.0, 0.0, 0.0), rough=1.0, emit=(0.25, 0.4, 1.0), emit_strength=8.0),
        "steel": U.material("Steel", color=(0.30, 0.31, 0.33), metal=1.0, rough=0.4),
        "pot_dark": U.material("PotDark", color=(0.03, 0.035, 0.04), rough=0.6),
        "pot_terracotta": U.material("PotTerracotta", color=(0.42, 0.17, 0.09), rough=0.75),
        "teal": U.material("CeramicTeal", color=(0.04, 0.30, 0.31), rough=0.45),
        "book_yellow": U.material("BookYellow", color=(0.66, 0.45, 0.06), rough=0.7),
        "coffee_black": U.material("CoffeeBlack", color=(0.008, 0.008, 0.009), rough=0.3),
        "coffee_metal": U.material("CoffeeChrome", color=(0.7, 0.7, 0.7), metal=1.0, rough=0.15),
        "coffee_glow": U.material("CoffeeDisplay", color=(0.02, 0.02, 0.02), rough=0.2, emit=(1.0, 0.6, 0.28),
                                  emit_strength=6.0),
        "led_white": U.material("LedWhite", color=(0.9, 0.9, 0.9), emit=(0.85, 0.9, 1.0), emit_strength=4.0),
        "alu": U.material("Aluminium", color=(0.55, 0.56, 0.58), metal=1.0, rough=0.3),
        "dark": U.material("Graphite", color=(0.02, 0.02, 0.023), rough=0.5),
        "black": U.material("BlackSatin", color=(0.012, 0.012, 0.013), rough=0.42),
        "laptop_screen": U.material("LaptopScreen", color=(0.01, 0.01, 0.01), rough=0.2, emit=(0.55, 0.65, 0.95),
                                    emit_strength=1.5),
        "mug": U.material("MugRed", color=(0.5, 0.06, 0.03), rough=0.22),
        "ceramic": U.material("CeramicWhite", color=(0.72, 0.7, 0.66), rough=0.35),
        "book_red": U.material("BookRed", color=(0.33, 0.05, 0.04), rough=0.7),
        "book_cream": U.material("BookCream", color=(0.68, 0.6, 0.48), rough=0.7),
        "red_lacquer": U.material("RedLacquer", color=(0.45, 0.035, 0.025), rough=0.25),
        "lamp_glow": U.material("LampGlow", color=(0.9, 0.85, 0.78), rough=0.5, emit=(1.0, 0.75, 0.5),
                                emit_strength=12.0),
        "led": U.material("LedWarm", color=(0.9, 0.8, 0.7), emit=(1.0, 0.62, 0.32), emit_strength=10.0),
    }


def _sideboard(mats, loc, yaw):
    """Walnut cabinet (Poly Haven, 2.44 m) with a warm LED strip under it;
    vases, a small plant and books on top (0.68 m)."""
    root = _ph_model("modern_wooden_cabinet", "Sideboard", loc=loc, yaw=yaw)
    top = 0.68
    bm = bmesh.new()
    U.box(bm, (2.2, 0.03, 0.006), (0, 0.0, 0.155))
    U.obj("Sideboard_LED", bm, [mats["led"]], smooth=False).parent = root
    # as in the video, from the back wall forward: the black bean-to-cup coffee
    # machine with its lit display, two yellow books lying flat, a small ficus
    # in a dark pot, a white vase, the teal arch, a brass vase
    m = P.espresso_machine(mats)
    m.parent, m.location, m.rotation_euler = root, (-0.93, 0.02, top), (0, 0, 0.12)
    bm = bmesh.new()
    for k, (w, d, h) in enumerate(((0.25, 0.18, 0.028), (0.22, 0.16, 0.022))):
        U.box(bm, (w, d, h), (0.0, 0.0, 0.028 * k + h / 2), mat=k)
    bk = U.obj("BooksYellow", bm, [mats["book_yellow"], mats["book_cream"]], smooth=False)
    bk.parent, bk.location, bk.rotation_euler = root, (-0.63, -0.04, top), (0, 0, 0.15)
    _glb_model(os.path.join(MODELS, "ficus_pot.glb"), "SideboardPlant", parent=root, loc=(-0.37, 0.04, top), yaw=0.8, size=0.5)
    _ph_model("ceramic_vase_03", "VaseWhite", parent=root, loc=(-0.1, 0.06, top))
    P.teal_arch(mats).parent = root
    bpy.data.objects["TealArch"].location = (0.13, 0.02, top)
    _ph_model("brass_vase_02", "VaseBrass", parent=root, loc=(0.42, 0.04, top), yaw=0.9)
    return root


def _eames_part(mat, c):
    """Named part for a piece of the chair with centre c (chair frame: front -Y, the sitter's left +X)."""
    x, y, z = c
    if "LEATHER" in mat:
        if abs(x) > 0.25 and z > 0.33:
            return "Eames_ArmPad_" + ("l" if x > 0 else "r")
        if z > 0.55:
            return "Eames_HeadCushion"
        return "Eames_BackCushion" if y > 0.17 and z > 0.27 else "Eames_SeatCushion"
    if "OAK" in mat:
        if z > 0.55:
            return "Eames_HeadShell"
        return "Eames_BackShell" if y > 0.18 and z > 0.25 else "Eames_SeatShell"
    return "Eames_Base" if z < 0.2 else "Eames_Metal"


def _grade(img, mean, contrast, sat, out):
    """A copy of img with the given mean (encoded) colour, contrast and saturation, cached as out."""
    if not os.path.exists(out):
        w, h = img.size
        px = np.empty(w * h * 4, np.float32)
        img.pixels.foreach_get(px)
        a = px.reshape(h, w, 4)[..., :3]
        lum = (a @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
        a = lum + sat * (a - lum)
        a = (a - a.reshape(-1, 3).mean(0)) * contrast + np.array(mean, np.float32)
        res = bpy.data.images.new(os.path.basename(out), w, h)
        res.pixels.foreach_set(np.concatenate([np.clip(a, 0, 1), np.ones((h, w, 1), np.float32)], 2).ravel())
        res.filepath_raw, res.file_format = out, "JPEG"
        res.save()
    return bpy.data.images.load(out)


def _eames(loc, yaw):
    """The video's chair, an Eames 670 lounge chair (EAMES): the ottoman dropped,
    turned to face -Y like the other props, widened to the real chair's 0.83 m,
    its loose pieces regrouped by material and place into named parts (cushions,
    shells, metal, base: the physics reads them by name), the veneer graded to
    the video's warm walnut, the leather a deep black."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=EAMES)
    new = [o for o in bpy.data.objects if o not in before]
    bpy.context.view_layer.update()
    T = Matrix.Diagonal((-EAMES_WIDEN, -1.0, 1.0, 1.0))      # half a turn about Z, and wider (det > 0: no mirror)
    meshes = [o for o in new if o.type == "MESH"]
    for o in meshes:
        o.data = o.data.copy()
        o.data.transform(T @ o.matrix_world)
        o.parent = None
        o.matrix_world = Matrix.Identity(4)
    for o in new:
        if o.type != "MESH":
            bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.separate(type="LOOSE")
    bpy.ops.object.mode_set(mode="OBJECT")
    pieces = list(bpy.context.selected_objects)
    groups, drop = {}, []
    for o in pieces:
        n = len(o.data.vertices)
        co = np.empty(n * 3)
        o.data.vertices.foreach_get("co", co)
        c = co.reshape(-1, 3).mean(0)
        mi = np.empty(len(o.data.polygons), np.int64)
        o.data.polygons.foreach_get("material_index", mi)
        mat = o.data.materials[int(np.bincount(mi).argmax())].name if len(mi) else ""
        if c[1] < -0.37:                                       # in front of the chair: the ottoman
            drop.append(o)
            continue
        groups.setdefault(_eames_part(mat, c), []).append(o)
    for o in drop:
        bpy.data.objects.remove(o)
    root = U.empty("LoungeChair", loc=loc, rot=(0.0, 0.0, yaw))
    for name, obs in sorted(groups.items()):
        bpy.ops.object.select_all(action="DESELECT")
        for o in obs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = obs[0]
        if len(obs) > 1:
            bpy.ops.object.join()
        ob = bpy.context.view_layer.objects.active
        ob.name = ob.data.name = name
        ob.parent = root
        _log(f"eames {name}: {len(obs)} pieces, {len(ob.data.vertices)} verts")
    # The source multiplies veneer and leather by vertex colours, which the joined pieces
    # carry as black (black in the bake and in three.js): colours and multiply nodes dropped.
    # The veneer graded to the video's warm walnut (cached next to the model). The leather
    # (black texture) and the black base (black at metallic 0.9: no light at all) become
    # what they are, dielectrics with a real albedo: black leather, black paint.
    for o in root.children:
        for a in list(o.data.color_attributes):
            o.data.color_attributes.remove(a)
    for m in {s.material for o in root.children for s in o.material_slots if s.material}:
        nt = m.node_tree
        b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        base, metal = b.inputs["Base Color"], b.inputs["Metallic"]
        if base.is_linked and base.links[0].from_node.type == "MIX":
            mix = base.links[0].from_node
            src = [lk.from_node for i in mix.inputs if i.is_linked for lk in i.links]
            tex = next((n for n in src if n.type == "TEX_IMAGE"), None)
            if tex:
                nt.links.new(tex.outputs["Color"], base)
            for n in [mix] + [n for n in src if n.type == "VERTEX_COLOR"]:
                nt.nodes.remove(n)
        tex = base.links[0].from_node if base.is_linked and base.links[0].from_node.type == "TEX_IMAGE" else None
        if "OAK" in m.name and tex:
            tex.image = _grade(tex.image, (0.50, 0.29, 0.165), 1.0, 1.0, EAMES.replace(".glb", "_walnut.jpg"))
        elif "LEATHER" in m.name or "BlackMetal" in m.name:
            for lk in list(base.links):
                nt.links.remove(lk)
            base.default_value = (0.025, 0.022, 0.02, 1) if "LEATHER" in m.name else (0.025, 0.025, 0.027, 1)
        if "OAK" in m.name or "LEATHER" in m.name or "BlackMetal" in m.name:
            for lk in list(metal.links):
                nt.links.remove(lk)
            metal.default_value = 0.0
    return root


def _chair_anchors(root):
    """Seat anchors measured on the chair by rays (chair frame: front -Y, the
    sitter's left +X): SitAnchor, the pelvis (hip joints) ~8.5 cm over the seat
    surface and ~13 cm before the back cushion; BackAnchor on the back cushion
    20 cm above it; ArmRest_<side>_front/back on the armrest pads' top line."""
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    M = root.matrix_world
    Mi = M.inverted()

    def cast(o, d, prefix="Eames_"):
        hit, p, _n, _i, ob, _m = bpy.context.scene.ray_cast(dg, M @ Vector(o), (M.to_3x3() @ Vector(d)).normalized())
        return Mi @ p if hit and ob.name.startswith(prefix) else None

    def seat(y):
        return cast((0.0, y, 1.6), (0, 0, -1)).z

    def back(z):                                       # from over the seat's middle: past the cushion's front bulge
        return cast((0.0, 0.0, z), (0, 1, 0)).y

    def safe(f, v):
        try:
            return f"{f(v):+.3f}"
        except AttributeError:                             # the ray missed the chair
            return "-"

    _log("seat profile (y: z) " + ", ".join(f"{y:+.2f}: {safe(seat, y)}" for y in np.arange(-0.3, 0.21, 0.1)))
    _log("back profile (z: y) " + ", ".join(f"{z:.2f}: {safe(back, z)}" for z in np.arange(0.44, 0.65, 0.04)))
    y = 0.0
    for _ in range(10):
        z = seat(y) + 0.085
        y = 0.5 * y + 0.5 * min(max(back(z) - 0.13, -0.2), 0.15)
    U.empty("SitAnchor", parent=root, loc=(0.0, y, z))
    zc = z + 0.2
    U.empty("BackAnchor", parent=root, loc=(0.0, back(zc), zc))
    for side in ("l", "r"):
        pad = bpy.data.objects[f"Eames_ArmPad_{side}"]
        xs = [v.co.x for v in pad.data.vertices]
        x = (min(xs) + max(xs)) / 2
        hits = []
        for yy in np.arange(-0.45, 0.4, 0.01):
            p = cast((x, yy, 1.6), (0, 0, -1), "Eames_ArmPad")
            if p is not None:
                hits.append((yy, p.z))
        (yf, zf), (yb, zb) = hits[0], hits[-1]
        U.empty(f"ArmRest_{side}_front", parent=root, loc=(x, yf + 0.03, zf))
        U.empty(f"ArmRest_{side}_back", parent=root, loc=(x, yb - 0.03, zb))
        _log(f"armrest {side}: x {x:+.3f} y {yf:+.2f}..{yb:+.2f} z {zf:.3f}..{zb:.3f}")
    _log(f"SitAnchor y {y:+.3f} z {z:.3f}")


def _laptop(parent, loc, yaw):
    """Laptop (MODELS/laptop.glb, a 13 inch aluminium notebook) open on the
    table, its screen a desktop of our own: a dark editor window."""
    root = _glb_model(os.path.join(MODELS, "laptop.glb"), "Laptop", parent=parent, loc=loc, yaw=yaw, size=0.304, axis=0)
    for i, o in enumerate([c for c in root.children if c.type == "MESH"]):
        if len(o.data.vertices) == 4 and o.dimensions.x > 0.25:   # the screen panel
            o.name = "LaptopScreen"
            img = U.image("laptop_screen", P.laptop_desktop(1280, 800))
            o.data.materials.clear()
            o.data.materials.append(U.material("LaptopDesktop", color=(0.0, 0.0, 0.0), rough=0.12, emit=img,
                                               emit_strength=1.0))
        else:
            o.name = f"Laptop_{i}"
    return root


def _pothos(name, parent, loc, scale, yaw, pot_r, pot_h, mat):
    """Pothos (MODELS/pothos.glb: its leaves, 0.7 m, rising from its pot rim at
    0.5 m) scaled and set on a pot of our own."""
    root = U.empty(name, parent=parent, loc=loc, rot=(0.0, 0.0, yaw))
    bm = bmesh.new()
    U.lathe(bm, [(0.0, 0.0), (pot_r * 0.82, 0.0), (pot_r * 0.86, 0.006), (pot_r, pot_h), (pot_r * 0.9, pot_h),
                 (pot_r * 0.86, pot_h * 0.9), (0.0, pot_h * 0.9)], segs=40)
    U.obj(name + "_Pot", bm, [mat]).parent = root
    leaves = _glb_model(os.path.join(MODELS, "pothos.glb"), name + "_Leaves", parent=root)
    for o in list(leaves.children):
        if "WOOD" in o.name.upper():
            bpy.data.objects.remove(o)
    leaves.scale = (scale, scale, scale)
    leaves.location = (0.0, 0.0, pot_h * 0.88 - 0.5 * scale)
    return root


def _table_dressing(mats, table, top):
    """On the table, as in the video: the open laptop facing the screen, a small
    pothos on two red books at its left, the red mug."""
    _laptop(table, (0.0, 0.08, top), math.radians(60))           # its screen to the chair and the camera
    bm = bmesh.new()
    for k, (w, d, h) in enumerate(((0.2, 0.14, 0.025), (0.18, 0.13, 0.02))):
        U.box(bm, (w, d, h), (0.0, 0.0, 0.025 * k + h / 2), mat=k)
    bk = U.obj("BooksRed", bm, [mats["book_red"], mats["book_cream"]], smooth=False)
    bk.parent, bk.location, bk.rotation_euler = table, (-0.15, -0.12, top), (0, 0, 0.3)
    _pothos("TablePlant", table, (-0.15, -0.12, top + 0.045), 0.3, 0.4, 0.055, 0.09, mats["pot_terracotta"])
    P.mug(mats, table, (0.16, -0.15, top))


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    T = _textures()
    mats = _materials(T)
    _shell(mats)
    _rug(mats)
    _ceiling(mats)
    # the video's Eames lounge chair facing the screen; the anchors guide the
    # motion capture, the physics (phys/) seats him for real
    chair = _eames((*CHAIR["loc"], 0.0), math.pi + CHAIR["yaw"])
    _chair_anchors(chair)

    def put(ob, loc, yaw=0.0):
        ob.location, ob.rotation_euler = loc, (0.0, 0.0, yaw)
        return ob

    hw, (cx, cy) = ROOM["half_w"], CHAIR["loc"]
    # the faceted walnut pedestal table by the chair's left arm
    table = put(P.side_table(mats), (cx - 0.68, cy + 0.12, 0.0), math.radians(8))
    table.name = "SideTableWood"
    _table_dressing(mats, table, P.TABLE_TOP)
    bpy.context.view_layer.update()
    for name in ("SideTable_Body",):
        _box_uv(bpy.data.objects[name], 0.6, vertical=True)
    _sideboard(mats, (hw - 0.26, 0.45, 0.0), -math.pi / 2)            # along the right wall, doors to the room (-X)
    put(P.floor_lamp(mats), (-hw + 0.24, 1.72, 0.0))
    # the photoscanned plant in its terracotta urn in front of the lamp, where the video has its
    # fig (the user preferred it to our procedural fig); yaw pi shows its fullest side to the camera
    _ph_model("potted_plant_01", "FloorPlant", loc=(-1.75, 1.12, 0.0), yaw=math.pi)
    right = put(P.shelf(mats, "ShelfRight", length=0.7), (hw, 0.95, 2.0), -math.pi / 2)
    lamp = P.table_lamp(mats)
    lamp.parent, lamp.location = right, (0.2, -0.11, 0.015)
    _pothos("ShelfRightPlant", right, (-0.17, -0.11, 0.015), 0.55, 1.2, 0.075, 0.13, mats["ceramic"])
    left = put(P.shelf(mats, "ShelfLeft", length=0.9), (-hw, 2.35, 2.55), math.pi / 2)
    _pothos("ShelfLeftPlant", left, (0.15, -0.11, 0.015), 0.8, 0.3, 0.085, 0.15, mats["ceramic"])
    bpy.context.view_layer.update()
    for name in ("ShelfRight_Board", "ShelfLeft_Board"):
        _box_uv(bpy.data.objects[name], 0.6)
    # the film's lights off camera, read by the bake (room_bake.lights) and the app (Lights.jsx):
    # a soft warm key from behind the camera, left and high, on the chair and the rug; the
    # blue night from the roof on the gable over the projection
    U.empty("KeyLight", loc=(-1.7, -2.3, 2.6))
    U.empty("KeyLight_Target", loc=(0.1, 0.9, 0.6))
    U.empty("MoonLight", loc=(0.0, 1.6, 4.0))
    U.empty("MoonLight_Target", loc=(0.0, 3.0, 3.3))
    _rgb_images()
    U.empty("HeroCamera", loc=HERO["cam"])           # the video's wide shot (see the module notes)
    U.empty("HeroTarget", loc=HERO["target"])
    bpy.context.view_layer.update()
    return mats


def _rgb_images():
    """Grey textures as RGB: the glTF exporter's WebP writer takes no 1- or 2-channel image
    (it drops the texture). Blender reports 4 channels for any 8-bit file; its depth tells
    grey (8 bits) and grey with alpha (16 bits)."""
    for img in list(bpy.data.images):
        if img.size[0] > 0 and (img.channels == 1 or (not img.is_float and img.depth in (8, 16))):
            w, h = img.size
            px = np.empty(w * h * 4, np.float32)
            img.pixels.foreach_get(px)
            new = bpy.data.images.new(img.name + "_rgb", w, h, alpha=img.depth == 16)
            new.pixels.foreach_set(px)
            new.colorspace_settings.name = img.colorspace_settings.name
            new.file_format = "PNG"
            new.pack()
            img.user_remap(new)


def set_lights(sc, suffix):
    """The film's off-camera lights (KeyLight, MoonLight empties) as Cycles area lights."""
    for name, color, watts, size in (("KeyLight", (1.0, 0.76, 0.52), 70, 1.2), ("MoonLight", (0.33, 0.48, 1.0), 90, 1.4)):
        lamp = bpy.data.lights.new(name + suffix, "AREA")
        lamp.energy, lamp.color, lamp.size = watts, color, size
        lo = bpy.data.objects.new(name + suffix, lamp)
        sc.collection.objects.link(lo)
        a = bpy.data.objects[name].matrix_world.translation
        b = bpy.data.objects[name + "_Target"].matrix_world.translation
        lo.location = a
        lo.rotation_euler = (b - a).to_track_quat("-Z", "Y").to_euler()


def export(path):
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_apply=True, export_yup=True,
                              export_image_format="WEBP", export_cameras=False, export_lights=False,
                              export_extras=False)
    _log(f"exported {path} ({os.path.getsize(path) / 1e6:.1f} MB)")


def preview(path, samples=48):
    """Quick Cycles look from the hero camera: the projection glows, a warm
    lamp on the left, a dim fill (the viewer's lighting is set in the app)."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            for d in prefs.devices:
                d.use = d.type == kind
            sc.cycles.device = "GPU"
            break
        except TypeError:
            continue
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 1272, 800          # the video's 1.59:1 frame
    sc.view_settings.view_transform = "AgX"
    wd = bpy.data.worlds.new("w")
    sc.world = wd
    wd.use_nodes = True
    wd.node_tree.nodes["Background"].inputs["Color"].default_value = (0.004, 0.004, 0.005, 1)
    sc.view_settings.look = "AgX - Medium High Contrast"
    for m in bpy.data.materials:
        if m.name == "ScreenProjection":
            m.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 2.2
    set_lights(sc, "_preview")
    for name, watts in (("FloorLamp_Light", 60), ("ShelfLamp_Light", 12)):
        lamp = bpy.data.lights.new(name, "POINT")
        lamp.energy, lamp.color, lamp.shadow_soft_size = watts, (1.0, 0.7, 0.42), 0.12
        lo = bpy.data.objects.new(name + "_preview", lamp)
        sc.collection.objects.link(lo)
        lo.location = bpy.data.objects[name].matrix_world.translation
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.sensor_fit = "VERTICAL"
    cam.data.angle_y = math.radians(HERO["vfov"])
    a, b = bpy.data.objects["HeroCamera"].location, bpy.data.objects["HeroTarget"].location
    cam.location = a
    cam.rotation_euler = (b - a).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    _log(f"preview {path}")


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = args[0] if args else os.path.join(os.path.dirname(__file__), "..", "build")
    os.makedirs(out, exist_ok=True)
    build()
    export(os.path.join(out, "room.glb"))
    # saved before the preview: its lights, camera and screen strength in room.blend would
    # light room_bake.py's bake a second time
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, "room.blend"))
    if "preview" in args[1:]:
        preview(os.path.join(out, "preview.png"))
    print("ROOM_DONE")
