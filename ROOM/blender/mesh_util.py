"""Small mesh, texture and material helpers for the room build (Blender 5.x).

Textures are generated with numpy (tileable fractal noise, wood grain) and
packed into the .blend, so the glTF export embeds them.
"""
from __future__ import annotations

import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector


# ---------------------------------------------------------------- textures

def _ss(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3 - 2 * x)


def noise(h, w, base=4, octaves=5, seed=0, falloff=0.5, aspect=1):
    """Tileable fractal value noise in [0, 1]; `aspect` stretches it along x."""
    rng = np.random.default_rng(seed)
    out, amp, tot = np.zeros((h, w)), 1.0, 0.0
    for o in range(octaves):
        ny, nx = base * 2 ** o, max(1, base * 2 ** o // aspect)
        g = rng.random((ny + 1, nx + 1))
        g[-1], g[:, -1] = g[0], g[:, 0]
        n = _up_rect(g, h, w)
        out += amp * n
        tot += amp
        amp *= falloff
    return out / tot


def _up_rect(g, h, w):
    ny, nx = g.shape[0] - 1, g.shape[1] - 1
    y, x = np.arange(h) * ny / h, np.arange(w) * nx / w
    y0, x0 = y.astype(int), x.astype(int)
    fy, fx = _ss(y - y0)[:, None], _ss(x - x0)[None, :]
    a, b = g[y0][:, x0], g[y0][:, x0 + 1]
    c, d = g[y0 + 1][:, x0], g[y0 + 1][:, x0 + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def normal_map(height, strength=2.0):
    """Tangent-space normal map (OpenGL, +Y up) from a tileable height field."""
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 0.5
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 0.5
    n = np.stack([-dx * strength, dy * strength, np.ones_like(height)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def ramp(t, colours):
    """Piecewise-linear colour ramp; colours: [(pos, (r, g, b)), ...] in sRGB."""
    pos = np.array([p for p, _ in colours])
    cols = np.array([c for _, c in colours], float)
    t = np.clip(t, pos[0], pos[-1])
    return np.stack([np.interp(t, pos, cols[:, k]) for k in range(3)], -1)


def wood(h, w, seed=0, rings=38, dark=(0.20, 0.11, 0.06), light=(0.47, 0.29, 0.16)):
    """Walnut-like veneer: grain lines along x, warped by noise (sRGB, HxWx3)."""
    warp = noise(h, w, base=2, octaves=4, seed=seed, aspect=4)
    fine = noise(h, w, base=16, octaves=3, seed=seed + 1, aspect=8)
    y = np.linspace(0, 1, h, endpoint=False)[:, None]
    g = np.sin(2 * np.pi * (y * rings + 3.0 * warp)) * 0.5 + 0.5
    g = g ** 2.2 * 0.7 + fine * 0.3
    return ramp(g, [(0.0, light), (0.55, tuple((a + b) / 2 for a, b in zip(light, dark))), (1.0, dark)])


def image(name, arr, non_color=False):
    """Packed Blender image from an HxWx3/4 float array (row 0 = top)."""
    h, w = arr.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=arr.shape[2] == 4)
    px = np.ones((h, w, 4), np.float32)
    px[..., :arr.shape[2]] = np.clip(arr, 0, 1)
    img.pixels.foreach_set(px[::-1].ravel())
    img.file_format = "PNG"
    img.pack()
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    return img


# ---------------------------------------------------------------- materials

def material(name, color=(0.5, 0.5, 0.5), rough=0.5, metal=0.0, tex=None, nrm=None,
             nrm_strength=1.0, emit=None, emit_strength=1.0, ior_level=0.5, alpha=1.0, sheen=0.0):
    """Principled material that exports cleanly to glTF. color is linear RGB;
    tex/nrm/emit are images (emit may also be an RGB tuple)."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1.0)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Specular IOR Level"].default_value = ior_level
    if sheen:
        b.inputs["Sheen Weight"].default_value = sheen
    if alpha < 1.0:
        b.inputs["Alpha"].default_value = alpha
    if tex is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = tex
        nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
    if nrm is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = nrm
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = nrm_strength
        nt.links.new(t.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    if emit is not None:
        if isinstance(emit, bpy.types.Image):
            t = nt.nodes.new("ShaderNodeTexImage")
            t.image = emit
            nt.links.new(t.outputs["Color"], b.inputs["Emission Color"])
        else:
            b.inputs["Emission Color"].default_value = (*emit, 1.0)
        b.inputs["Emission Strength"].default_value = emit_strength
    return m


# ---------------------------------------------------------------- objects

def obj(name, bm, mats, parent=None, smooth=True, sharp_deg=None):
    """Object from a bmesh (freed here); faces keep their material_index."""
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
        if sharp_deg is not None:
            me.set_sharp_from_angle(angle=math.radians(sharp_deg))
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if parent is not None:
        ob.parent = parent
    return ob


def empty(name, parent=None, loc=(0, 0, 0), rot=(0, 0, 0)):
    ob = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(ob)
    ob.location, ob.rotation_euler = loc, rot
    if parent is not None:
        ob.parent = parent
    return ob


def apply_mods(ob):
    """Apply all modifiers of ob (in stack order)."""
    for md in list(ob.modifiers):
        with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob]):
            bpy.ops.object.modifier_apply(modifier=md.name)


def box(bm, size, center=(0, 0, 0), mat=0, matrix=None):
    """Axis box (size = full extents) into bm, optionally transformed."""
    M = Matrix.Translation(Vector(center)) @ Matrix.Diagonal((*size, 1.0))
    if matrix is not None:
        M = matrix @ M
    r = bmesh.ops.create_cube(bm, size=1.0, matrix=M)
    for f in {f for v in r["verts"] for f in v.link_faces}:
        f.material_index = mat
    return r["verts"]


def lathe(bm, profile, segs=48, mat=0, matrix=None, cap_top=True, cap_bottom=True):
    """Surface of revolution about Z from profile [(r, z), ...] (bottom to top).
    Zero radius at an end closes it to a point; else the end is capped."""
    M = matrix or Matrix()
    rings = []
    for r, z in profile:
        if r <= 1e-6:
            rings.append([bm.verts.new(M @ Vector((0, 0, z)))])
            continue
        rings.append([bm.verts.new(M @ Vector((r * math.cos(a), r * math.sin(a), z)))
                      for a in np.linspace(0, 2 * np.pi, segs, endpoint=False)])
    for A, B in zip(rings, rings[1:]):
        if len(A) == 1 and len(B) == 1:
            continue
        for j in range(segs):
            if len(A) == 1:
                f = bm.faces.new((A[0], B[j], B[(j + 1) % segs]))
            elif len(B) == 1:
                f = bm.faces.new((A[j], B[0], A[(j + 1) % segs]))
            else:
                f = bm.faces.new((A[j], B[j], B[(j + 1) % segs], A[(j + 1) % segs]))
            f.material_index = mat
    for ring, top in ((rings[0], False), (rings[-1], True)):
        if len(ring) > 1 and (cap_top if top else cap_bottom):
            f = bm.faces.new(ring if top else ring[::-1])
            f.material_index = mat
    return rings


def tube(bm, pts, radius, sides=8, mat=0, closed=False, taper=None):
    """Round tube along pts (parallel-transport frames); taper(u) scales the radius."""
    pts = [Vector(p) for p in pts]
    n = len(pts)
    tang = []
    for i in range(n):
        a, b = pts[max(i - 1, 0)], pts[min(i + 1, n - 1)]
        if closed:
            a, b = pts[i - 1], pts[(i + 1) % n]
        tang.append((b - a).normalized())
    nrm = tang[0].orthogonal().normalized()
    rings = []
    for i in range(n):
        nrm = (nrm - tang[i] * nrm.dot(tang[i])).normalized()
        bi = tang[i].cross(nrm)
        r = radius * (taper(i / max(n - 1, 1)) if taper else 1.0)
        rings.append([bm.verts.new(pts[i] + r * (math.cos(2 * math.pi * j / sides) * nrm
                                                + math.sin(2 * math.pi * j / sides) * bi))
                      for j in range(sides)])
    pairs = list(zip(rings, rings[1:])) + ([(rings[-1], rings[0])] if closed else [])
    for A, B in pairs:
        for j in range(sides):
            bm.faces.new((A[j], B[j], B[(j + 1) % sides], A[(j + 1) % sides])).material_index = mat
    if not closed:
        bm.faces.new(rings[0][::-1]).material_index = mat
        bm.faces.new(rings[-1]).material_index = mat
    return rings


def resample(path, n):
    """n points evenly spaced along a polyline (smoothly, via arc length)."""
    P = np.asarray(path, float)
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    s = np.linspace(0, d[-1], n)
    return np.stack([np.interp(s, d, P[:, k]) for k in range(P.shape[1])], 1), d[-1]


def chaikin(path, iters=3):
    """Corner-cutting smoothing of an open polyline (keeps the end points)."""
    P = np.asarray(path, float)
    for _ in range(iters):
        Q = [P[0]]
        for a, b in zip(P[:-1], P[1:]):
            Q += [0.75 * a + 0.25 * b, 0.25 * a + 0.75 * b]
        Q.append(P[-1])
        P = np.array(Q)
    return P
