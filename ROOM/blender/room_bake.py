"""Bake the ASTRA room's lighting with Cycles into lightmaps and export room.glb.

blender --background <out>/room.blend --python room_bake.py -- <out dir> [samples]

The projection (the screen's emission), the lamps, the LED strip and the bounce
between them are baked as diffuse lighting without the albedo (direct and
indirect) into a second UV map, LightUV, for each static object: walls, floor
and rug get their own maps, the props share one atlas. The viewer draws the room
unlit with these lightmaps (rooms/astra/app/src/Room.jsx) and the MetaHuman with
real-time lights; plants stay real-time too (thin leaves bake poorly). The lounge
chair is real-time lit as well (its leather, lacquer and paint need the lights'
highlights), so its own map holds the indirect light only.

Writes <out>/room.glb (node extras: lightmap = map name, lightmap_uv = UV index;
live = 1 for real-time objects), <out>/lm_<name>.jpg and <out>/lightmaps.json
(file and scale: the JPEG stores lighting / scale in sRGB).
"""
import json
import os
import re
import sys

import bmesh
import bpy
import numpy as np
from bpy_extras.bmesh_utils import bmesh_linked_uv_islands

LIVE = re.compile(r"potted_plant|Plant|Vines|Leaves|Flowers")       # real-time lit
SKIP = re.compile(r"^(Screen|Skylight)")                          # emissive or out of the light
OWN = {"Walls": 2048, "Floor": 2048, "Rug": 1024, "Ceiling": 2048}                      # map size per own-map object
ATLAS, ATLAS_SIZE = "Props", 4096


def _log(msg):
    print(f"[bake] {msg}", flush=True)


def lights():
    """The set's light, as in the viewer: the projection, lamps, LED strip."""
    sc = bpy.context.scene
    wd = bpy.data.worlds.new("bake_world")
    sc.world = wd
    wd.use_nodes = True
    wd.node_tree.nodes["Background"].inputs["Color"].default_value = (0.003, 0.003, 0.004, 1)
    for m in bpy.data.materials:
        if m.name == "ScreenProjection":
            m.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 1.6
    sys.path.insert(0, os.path.dirname(__file__))
    import room_build
    room_build.set_lights(sc, "_bake")
    for name, watts, radius in (("FloorLamp_Light", 60, 0.12), ("ShelfLamp_Light", 12, 0.05)):
        lamp = bpy.data.lights.new(name + "_bake", "POINT")
        lamp.energy, lamp.color, lamp.shadow_soft_size = watts, (1.0, 0.7, 0.42), radius
        lo = bpy.data.objects.new(name + "_bake", lamp)
        sc.collection.objects.link(lo)
        lo.location = bpy.data.objects[name].matrix_world.translation


def _glows(m):
    b = m and m.node_tree and m.node_tree.nodes.get("Principled BSDF")
    if not b or b.inputs["Emission Strength"].default_value <= 0:
        return False
    c = b.inputs["Emission Color"]
    return c.is_linked or any(c.default_value[:3])


def classify():
    own, props, live, chair = [], [], [], []
    for o in bpy.data.objects:
        if o.type != "MESH" or SKIP.match(o.name):
            continue
        if o.material_slots and all(_glows(s.material) for s in o.material_slots):
            continue                                                  # lights itself (diffusers, LED strip)
        chain, p = [], o
        while p:
            chain.append(p.name)
            p = p.parent
        if any(LIVE.search(n) for n in chain):
            live.append(o)
        elif "LoungeChair" in chain:
            chair.append(o)
        elif o.name in OWN:
            own.append(o)
        else:
            props.append(o)
    return own, props, live, chair


def light_uv(objs, margin, keep_islands=False):
    """LightUV on each object, packed together (one map for all of objs): angle-based
    islands, or with keep_islands the islands of the texture UV (see pack_islands)."""
    for o in objs:
        if o.data.users > 1:
            o.data = o.data.copy()
        # three.js reads 4 UV sets (uv to uv3): drop the ones no material uses (scans bring up to 6)
        used = {getattr(n, "uv_map", "") for s in o.material_slots if s.material and s.material.node_tree
                for n in s.material.node_tree.nodes} | {"LightUV"}
        for name in [u.name for u in o.data.uv_layers][1:]:         # by name: removal shifts the layers
            if name not in used:
                o.data.uv_layers.remove(o.data.uv_layers[name])
        if keep_islands:
            o.data.uv_layers.active_index = 0                   # the new layer starts as a copy of it
        uv = o.data.uv_layers.get("LightUV") or o.data.uv_layers.new(name="LightUV")
        o.data.uv_layers.active = uv
    if keep_islands:
        pack_islands(objs, margin)
        return
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=margin, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin=margin, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def pack_islands(objs, margin):
    """Shelf-pack the LightUV islands of objs (UV-connected faces) into the unit square,
    each scaled to its surface area (even texel density) and turned to lie wide.
    Blender's own pack and average-scale operators see a dense scan such as the Eames
    as ~4k fragments per cushion and shrink them below a texel."""
    def uv_area(f, uv):
        p = np.array([l[uv].uv[:] for l in f.loops])
        return 0.5 * abs(p[:, 0] @ np.roll(p[:, 1], -1) - p[:, 1] @ np.roll(p[:, 0], -1))

    isl = []                                                  # (bm, uv, faces, lo, k, w, h, turned)
    meshes = []
    for o in objs:
        bm = bmesh.new()
        bm.from_mesh(o.data)
        uv = bm.loops.layers.uv["LightUV"]
        meshes.append((o, bm))
        for faces in bmesh_linked_uv_islands(bm, uv):
            pts = np.array([l[uv].uv[:] for f in faces for l in f.loops])
            a3 = sum(f.calc_area() for f in faces)
            auv = sum(uv_area(f, uv) for f in faces)
            # metres of surface per UV unit; capped for islands whose UVs collapsed to a line
            k = min(np.sqrt(a3 / max(auv, 1e-12)), 20 * np.sqrt(a3) / max(np.ptp(pts, 0).max(), 1e-9))
            lo = pts.min(0)
            w, h = np.ptp(pts, 0) * k
            isl.append([bm, uv, faces, lo, k, max(w, h), min(w, h), h > w])
    total = sum(i[5] * i[6] for i in isl)
    gap = margin * np.sqrt(total / 0.6)                       # the margin, in metres of surface
    width = np.sqrt(total / 0.6)
    x = y = row = 0.0
    place = []
    for i in sorted(isl, key=lambda i: -i[6]):                # shelves, tallest first
        if x + i[5] > width and x > 0:
            x, y, row = 0.0, y + row + gap, 0.0
        place.append((i, x, y))
        x += i[5] + gap
        row = max(row, i[6])
    side = max(width, y + row)
    for (bm, uv, faces, lo, k, w, h, turned), px, py in place:
        for f in faces:
            for l in f.loops:
                u, v = (np.array(l[uv].uv[:]) - lo) * k
                if turned:                                    # transposed to lie wide (mirroring is fine for light)
                    u, v = v, u
                l[uv].uv = ((px + u) / side, (py + v) / side)
    for o, bm in meshes:
        bm.to_mesh(o.data)
        bm.free()
    _log(f"packed {len(isl)} islands of {len(objs)} objects, {total / side ** 2:.0%} of the map")


def bake(objs, name, size, samples, direct=True):
    img = bpy.data.images.new("lm_" + name, size, size, alpha=True, float_buffer=True)
    img.generated_color = (0, 0, 0, 0)                        # alpha 0: texels no face covers
    for o in objs:
        o.data.uv_layers.active = o.data.uv_layers["LightUV"]
        for slot in o.material_slots:
            m = slot.material
            if m is None:
                continue
            nt = m.node_tree
            node = nt.nodes.get("LM_TARGET") or nt.nodes.new("ShaderNodeTexImage")
            node.name = "LM_TARGET"
            node.image = img
            nt.nodes.active = node
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    sc = bpy.context.scene
    sc.cycles.samples = samples
    b = sc.render.bake
    b.use_pass_direct, b.use_pass_indirect, b.use_pass_color = direct, True, False
    b.margin, b.margin_type = 6, "EXTEND"
    b.target = "IMAGE_TEXTURES"
    bpy.ops.object.bake(type="DIFFUSE")
    _log(f"baked {name} ({len(objs)} objects, {size}px)")
    return img


def denoise(px, size):
    """Light 5x5 bilateral-free smoothing of the Monte Carlo noise (lighting is low frequency)."""
    a = px.reshape(size, size, 4)[..., :3]
    k = np.array([1, 4, 6, 4, 1], np.float32) / 16
    for ax in (0, 1):
        a = sum(w * np.roll(a, s, axis=ax) for w, s in zip(k, range(-2, 3)))
    return a


def save(img, name, out):
    size = img.size[0]
    px = np.empty(size * size * 4, np.float32)
    img.pixels.foreach_get(px)
    rgb = denoise(px, size)
    covered = px.reshape(size, size, 4)[..., 3] > 0
    scale = float(max(1e-3, np.percentile(rgb[covered], 99.7))) if covered.any() else 1.0
    srgb = np.clip(rgb / scale, 0, 1)
    srgb = np.where(srgb <= 0.0031308, 12.92 * srgb, 1.055 * srgb ** (1 / 2.4) - 0.055)
    o = bpy.data.images.new("lm_out_" + name, size, size)
    o.colorspace_settings.name = "Non-Color"                 # bytes as written: already sRGB-encoded
    o.pixels.foreach_set(np.dstack([srgb, np.ones((size, size, 1), np.float32)]).ravel())
    o.filepath_raw = os.path.join(out, f"lm_{name.lower()}.jpg")
    o.file_format = "JPEG"
    bpy.context.scene.render.image_settings.quality = 92
    o.save()
    _log(f"saved {o.filepath_raw} scale {scale:.2f}")
    return {"file": os.path.basename(o.filepath_raw), "scale": round(scale, 4)}


def main():
    args = sys.argv[sys.argv.index("--") + 1:]
    out = args[0]
    samples = int(args[1]) if len(args) > 1 else 512
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            if any(d.type == kind for d in prefs.devices):
                for d in prefs.devices:
                    d.use = d.type == kind
                sc.cycles.device = "GPU"
                _log(f"device {kind}")
                break
        except TypeError:
            continue
    lights()
    own, props, live, chair = classify()
    _log(f"own {[o.name for o in own]}, props {len(props)}, chair {len(chair)}, live {len(live)}")
    maps = {}
    for o in own:
        light_uv([o], 0.004)
        maps[o.name] = (bake([o], o.name, OWN[o.name], samples), [o])
    light_uv(props, 0.003)
    maps[ATLAS] = (bake(props, ATLAS, ATLAS_SIZE, samples), props)
    light_uv(chair, 0.002, keep_islands=True)                 # the chair, the hero prop, on a map of its own
    maps["Chair"] = (bake(chair, "Chair", 2048, samples, direct=False), chair)   # real-time lit: indirect only
    manifest = {}
    for name, (img, objs) in maps.items():
        manifest[name] = save(img, name, out)
        for o in objs:
            o["lightmap"] = name
            o["lightmap_uv"] = list(o.data.uv_layers.keys()).index("LightUV")
            if o["lightmap_uv"] > 3:
                _log(f"WARNING {o.name}: LightUV is UV set {o['lightmap_uv']}, out of three.js's reach")
    for o in live + chair:
        o["live"] = 1
    # export: no bake nodes, the render UV active again
    for m in bpy.data.materials:
        if m.node_tree and "LM_TARGET" in m.node_tree.nodes:
            m.node_tree.nodes.remove(m.node_tree.nodes["LM_TARGET"])
    for o in own + props + chair:
        o.data.uv_layers.active = o.data.uv_layers[0]
    for name in ("FloorLamp_Light_bake", "ShelfLamp_Light_bake", "KeyLight_bake", "MoonLight_bake"):
        bpy.data.objects.remove(bpy.data.objects[name])
    with open(os.path.join(out, "lightmaps.json"), "w") as f:
        json.dump(manifest, f, indent=1)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, "room.glb"), export_format="GLB", export_apply=True,
                              export_yup=True, export_image_format="WEBP", export_cameras=False,
                              export_lights=False, export_extras=True)
    _log("exported room.glb")
    print("BAKE_DONE")


main()
