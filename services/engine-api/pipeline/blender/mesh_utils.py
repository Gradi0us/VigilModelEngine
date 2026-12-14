"""Vectorized mesh construction, UV generation, and NumPy PBR texture painting for Blender 5.3."""
import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector


def smooth_path(pts, n):
    """Catmull-Rom spline interpolation returning n+1 Vectors."""
    pts = [Vector(p) for p in pts]
    if len(pts) < 2:
        return pts
    out = []
    m = len(pts) - 1
    for k in range(n + 1):
        u = (k / n) * m
        i = min(int(u), m - 1)
        f = u - i
        p0 = pts[max(i - 1, 0)]
        p1 = pts[i]
        p2 = pts[i + 1]
        p3 = pts[min(i + 2, m)]
        pos = 0.5 * (
            (2.0 * p1)
            + (-p0 + p2) * f
            + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * (f * f)
            + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * (f * f * f)
        )
        out.append(pos)
    return out


def fbm2(u, v, octaves=3, seed=1.0):
    """Fast vectorized 2D pseudo-FBM in [-1, 1] using trig harmonics."""
    acc = np.zeros_like(u, dtype=np.float32)
    amp = 0.5
    freq = 1.0
    for k in range(octaves):
        s = seed * 3.17 + k * 7.13
        acc += amp * (
            np.sin(u * freq * 6.28318 + s) * np.cos(v * freq * 6.28318 - s * 0.7)
            + 0.5 * np.sin((u * 0.8 + v * 0.6) * freq * 9.42 + s * 1.3)
        ) / 1.5
        amp *= 0.5
        freq *= 2.07
    return np.clip(acc, -1.0, 1.0)


def fbm3(P, scale=20.0, octaves=3, seed=1.0):
    """Fast vectorized 3D pseudo-FBM on (N, 3) world positions returning [-1, 1]."""
    x, y, z = P[:, 0] * scale, P[:, 1] * scale, P[:, 2] * scale
    acc = np.zeros(len(P), dtype=np.float32)
    amp = 0.55
    freq = 1.0
    for k in range(octaves):
        s = seed * 2.31 + k * 5.71
        acc += amp * (
            np.sin(x * freq + s) * np.cos(y * freq - s * 0.6) * np.cos(z * freq + s * 0.4)
            + 0.6 * np.sin((x + z * 0.7) * freq * 1.37 + s * 1.9)
        ) / 1.6
        amp *= 0.5
        freq *= 2.11
    return np.clip(acc, -1.0, 1.0)


def smoothstep(a, b, x):
    diff = b - a
    pos_diff = np.where(np.abs(diff) < 1e-6, 1e-6, diff)
    t = np.clip((x - a) / pos_diff, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def make_obj_from_bmesh(name, bm, mat=None, shade_smooth=True):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    if shade_smooth:
        for p in me.polygons:
            p.use_smooth = True
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    return obj


def loft_grid(
    name,
    rows,
    closed_u=False,
    u_range=(0.02, 0.98),
    v_range=(0.02, 0.98),
    shade_smooth=True,
    solidify=0.0,
):
    """Create a lofted quad mesh from rows[r][c] (list of lists of Vectors) with clean UVs."""
    nr = len(rows)
    nc = len(rows[0])
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    vgrid = []
    for r in range(nr):
        vrow = []
        for c in range(nc):
            vrow.append(bm.verts.new(Vector(rows[r][c])))
        vgrid.append(vrow)
    bm.verts.ensure_lookup_table()

    c_end = nc if closed_u else nc - 1
    u0, u1 = u_range
    v0, v1 = v_range
    for r in range(nr - 1):
        vr0 = v0 + (v1 - v0) * (r / max(nr - 1, 1))
        vr1 = v0 + (v1 - v0) * ((r + 1) / max(nr - 1, 1))
        for c in range(c_end):
            c_next = (c + 1) % nc
            uc0 = u0 + (u1 - u0) * (c / max(nc if closed_u else nc - 1, 1))
            uc1 = u0 + (u1 - u0) * ((c + 1) / max(nc if closed_u else nc - 1, 1))
            verts = (vgrid[r][c], vgrid[r][c_next], vgrid[r + 1][c_next], vgrid[r + 1][c])
            if len({v for v in verts}) < 3:
                continue
            try:
                f = bm.faces.new(verts)
            except ValueError:
                continue
            uvs = ((uc0, vr0), (uc1, vr0), (uc1, vr1), (uc0, vr1))
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = make_obj_from_bmesh(name, bm, shade_smooth=shade_smooth)
    if solidify > 0.0:
        mod = obj.modifiers.new("Solidify", "SOLIDIFY")
        mod.thickness = solidify
        mod.offset = 0.0
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj


def hair_lock_mesh(
    name,
    pts,
    widths,
    thick=0.34,
    seg=8,
    up=Vector((0.0, -1.0, 0.0)),
    curl=0.0,
    subdiv=4,
    u_range=(0.03, 0.97),
    v_range=(0.03, 0.97),
):
    """Create a tapered sculptural hair strand mesh along spline pts."""
    path = smooth_path(pts, max(8, subdiv * (len(pts) - 1)))
    n = len(path)
    t_arr = np.linspace(0.0, 1.0, n)
    w_arr = np.interp(t_arr, np.linspace(0.0, 1.0, len(widths)), widths)
    rows = []
    for i, p in enumerate(path):
        t = float(t_arr[i])
        w = float(w_arr[i])
        tang = (path[min(i + 1, n - 1)] - path[max(i - 1, 0)]).normalized()
        side = tang.cross(up)
        if side.length < 1e-4:
            side = tang.cross(Vector((1.0, 0.0, 0.0)))
        side.normalize()
        nrm = side.cross(tang).normalized()
        ring = []
        for j in range(seg):
            th = 2.0 * math.pi * j / seg
            offset = side * (w * math.cos(th)) + nrm * (
                w * thick * math.sin(th) + curl * w * (math.cos(th) ** 2)
            )
            ring.append(p + offset)
        rows.append(ring)
    obj = loft_grid(name, rows, closed_u=True, u_range=u_range, v_range=v_range, shade_smooth=True)
    return obj, path


def create_bi_disc(name, center, outer_r, inner_r, thickness, seg=48, tilt=(0.0, 0.0, 0.0)):
    """Create a beveled circular jade bi-disc facing -Y."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    # 6 profile rings around the cross section of the torus-like flat disc
    profile = [
        (inner_r, -thickness * 0.45),
        (inner_r + (outer_r - inner_r) * 0.14, -thickness * 0.55),
        (outer_r - (outer_r - inner_r) * 0.14, -thickness * 0.55),
        (outer_r, -thickness * 0.28),
        (outer_r, thickness * 0.28),
        (outer_r - (outer_r - inner_r) * 0.14, thickness * 0.55),
        (inner_r + (outer_r - inner_r) * 0.14, thickness * 0.55),
        (inner_r, thickness * 0.45),
    ]
    rot = Euler(tilt, "XYZ").to_matrix()
    cvec = Vector(center)
    rings = []
    for i in range(seg):
        th = 2.0 * math.pi * i / seg
        ct, st = math.cos(th), math.sin(th)
        ring = []
        for r, y_off in profile:
            local = Vector((r * ct, y_off, r * st))
            ring.append(bm.verts.new(cvec + rot @ local))
        rings.append(ring)

    npf = len(profile)
    for i in range(seg):
        inext = (i + 1) % seg
        u0 = 0.04 + 0.92 * (i / seg)
        u1 = 0.04 + 0.92 * ((i + 1) / seg)
        for j in range(npf):
            jnext = (j + 1) % npf
            v0 = 0.04 + 0.92 * (j / npf)
            v1 = 0.04 + 0.92 * ((j + 1) / npf)
            f = bm.faces.new((rings[i][j], rings[inext][j], rings[inext][jnext], rings[i][jnext]))
            for loop, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                loop[uv_layer].uv = uv
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return make_obj_from_bmesh(name, bm, shade_smooth=True)


def join_objects(objs, name):
    objs = [o for o in objs if o is not None]
    if not objs:
        return None
    if len(objs) == 1:
        objs[0].name = name
        objs[0].data.name = name
        return objs[0]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    objs[0].name = name
    objs[0].data.name = name
    return objs[0]


def uv_smart_project(obj, angle=62.0, margin=0.015):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    if not obj.data.uv_layers:
        obj.data.uv_layers.new(name="UVMap")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


def raster(obj, res):
    """Rasterize mesh triangles into UV space: returns (pix_idx, P, Nn, UV) for covered texels."""
    me = obj.data
    me.update()
    me.calc_loop_triangles()
    nv = len(me.vertices)
    co = np.empty(nv * 3, np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)

    vn = np.empty(nv * 3, np.float32)
    me.vertices.foreach_get("normal", vn)
    vn = vn.reshape(-1, 3)

    uvd = me.uv_layers.active.data
    uv = np.empty(len(uvd) * 2, np.float32)
    uvd.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)

    nt = len(me.loop_triangles)
    lt = np.empty(nt * 3, np.int32)
    me.loop_triangles.foreach_get("loops", lt)
    lt = lt.reshape(-1, 3)

    vt = np.empty(nt * 3, np.int32)
    me.loop_triangles.foreach_get("vertices", vt)
    vt = vt.reshape(-1, 3)

    idx_l, bar_l, tri_l = [], [], []
    tuv = uv[lt] * res - 0.5
    for t in range(nt):
        a, b, c = tuv[t]
        x0 = max(int(math.floor(min(a[0], b[0], c[0]))), 0)
        y0 = max(int(math.floor(min(a[1], b[1], c[1]))), 0)
        x1 = min(int(math.ceil(max(a[0], b[0], c[0]))), res - 1)
        y1 = min(int(math.ceil(max(a[1], b[1], c[1]))), res - 1)
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        px = np.stack([xs.ravel(), ys.ravel()], 1).astype(np.float32)
        v0, v1 = b - a, c - a
        den = float(v0[0] * v1[1] - v1[0] * v0[1])
        if abs(den) < 1e-12:
            continue
        d = px - a
        w1 = (d[:, 0] * v1[1] - v1[0] * d[:, 1]) / den
        w2 = (v0[0] * d[:, 1] - d[:, 0] * v0[1]) / den
        w0 = 1.0 - w1 - w2
        e = -0.65 / max(1.0, math.sqrt(abs(den)))
        ok = (w0 >= e) & (w1 >= e) & (w2 >= e)
        if not ok.any():
            continue
        idx_l.append(px[ok, 1].astype(np.int64) * res + px[ok, 0].astype(np.int64))
        bar_l.append(np.stack([w0[ok], w1[ok], w2[ok]], 1))
        tri_l.append(np.full(int(ok.sum()), t, np.int32))

    idx = np.concatenate(idx_l)
    bar = np.clip(np.concatenate(bar_l), 0.0, 1.0)
    bar /= np.maximum(bar.sum(1, keepdims=True), 1e-6)
    tri = np.concatenate(tri_l)
    V = vt[tri]
    P = (co[V] * bar[:, :, None]).sum(1)
    Nn = (vn[V] * bar[:, :, None]).sum(1)
    Nn /= np.linalg.norm(Nn, axis=1, keepdims=True) + 1e-9
    UV = (uv[lt[tri]] * bar[:, :, None]).sum(1)
    return idx, P, Nn, UV


def dilate(img, mask, it=6):
    for _ in range(it):
        acc = np.zeros_like(img)
        cnt = np.zeros(mask.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            m = np.roll(np.roll(mask, dy, 0), dx, 1)
            acc += np.roll(np.roll(img, dy, 0), dx, 1) * m[..., None]
            cnt += m
        fill = (~mask) & (cnt > 0)
        img[fill] = acc[fill] / cnt[fill][:, None]
        mask = mask | fill
    return img


def _save_image(name, rgb, alpha, tex_dir, colorspace="sRGB"):
    res = rgb.shape[0]
    im = bpy.data.images.new(name, res, res, alpha=alpha is not None)
    im.colorspace_settings.name = colorspace
    a = alpha if alpha is not None else np.ones((res, res), np.float32)
    out_rgb = np.clip(rgb, 0.0, 1.0)
    if colorspace == "sRGB":
        # Blender expects linear values in im.pixels when saving an sRGB PNG
        out_rgb = np.where(
            out_rgb <= 0.04045,
            out_rgb / 12.92,
            ((out_rgb + 0.055) / 1.055) ** 2.4,
        ).astype(np.float32)
    px = np.concatenate([out_rgb, a[..., None]], 2).astype(np.float32)
    im.pixels.foreach_set(px.ravel())
    os.makedirs(tex_dir, exist_ok=True)
    path = os.path.join(tex_dir, name + ".png")
    im.filepath_raw = path
    im.file_format = "PNG"
    im.save()
    im.pack()
    return im


def paint_pbr(
    obj,
    name,
    res,
    tex_dir,
    color_fn,
    height_fn=None,
    normal_strength=0.02,
    rough_fn=None,
    rough=0.65,
    metal=0.0,
    alpha_fn=None,
    emit_fn=None,
    emit_strength=1.0,
    double=True,
    alpha_mode="HASHED",
):
    """Paint procedural PBR maps in UV space and assign a glTF-ready Principled BSDF material."""
    idx, P, N, UV = raster(obj, res)
    rgb = np.clip(color_fn(P, N, UV), 0.0, 1.0)
    img = np.zeros((res * res, 3), np.float32)
    img[idx] = rgb
    mask = np.zeros(res * res, dtype=bool)
    mask[idx] = True
    img = dilate(img.reshape(res, res, 3), mask.reshape(res, res), it=8)

    alpha = None
    if alpha_fn is not None:
        a = np.zeros(res * res, np.float32)
        a[idx] = np.clip(alpha_fn(P, N, UV), 0.0, 1.0)
        alpha = dilate(
            np.repeat(a.reshape(res, res, 1), 3, 2), mask.reshape(res, res), it=4
        )[..., 0]

    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = not double
    nt = mat.node_tree
    bs = nt.nodes["Principled BSDF"]
    bs.inputs["Roughness"].default_value = rough
    bs.inputs["Metallic"].default_value = metal

    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = _save_image(name + "_col", img, alpha, tex_dir, colorspace="sRGB")
    nt.links.new(tex.outputs["Color"], bs.inputs["Base Color"])
    if alpha is not None:
        nt.links.new(tex.outputs["Alpha"], bs.inputs["Alpha"])
        if hasattr(mat, "blend_method"):
            mat.blend_method = alpha_mode

    if height_fn is not None:
        h = np.zeros(res * res, np.float32)
        h[idx] = height_fn(P, N, UV)
        h = dilate(
            np.repeat(h.reshape(res, res, 1), 3, 2), mask.reshape(res, res), it=6
        )[..., 0]
        gy, gx = np.gradient(h)
        nx = -gx * res * normal_strength
        ny = -gy * res * normal_strength
        nz = np.ones_like(nx)
        ln = np.sqrt(nx * nx + ny * ny + 1.0)
        nimg = np.stack([nx / ln * 0.5 + 0.5, ny / ln * 0.5 + 0.5, nz / ln * 0.5 + 0.5], 2)
        nm = nt.nodes.new("ShaderNodeNormalMap")
        ntex = nt.nodes.new("ShaderNodeTexImage")
        ntex.image = _save_image(name + "_nrm", nimg, None, tex_dir, colorspace="Non-Color")
        nt.links.new(ntex.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bs.inputs["Normal"])

    if rough_fn is not None:
        r = np.full(res * res, rough, np.float32)
        r[idx] = np.clip(rough_fn(P, N, UV), 0.04, 0.98)
        r_img = dilate(
            np.repeat(r.reshape(res, res, 1), 3, 2), mask.reshape(res, res), it=6
        )
        rtex = nt.nodes.new("ShaderNodeTexImage")
        rtex.image = _save_image(name + "_rgh", r_img, None, tex_dir, colorspace="Non-Color")
        nt.links.new(rtex.outputs["Color"], bs.inputs["Roughness"])

    if emit_fn is not None:
        e = np.zeros((res * res, 3), np.float32)
        e[idx] = np.clip(emit_fn(P, N, UV), 0.0, 1.0)
        e = dilate(e.reshape(res, res, 3), mask.reshape(res, res), it=6)
        etex = nt.nodes.new("ShaderNodeTexImage")
        etex.image = _save_image(name + "_emi", e, None, tex_dir, colorspace="sRGB")
        nt.links.new(etex.outputs["Color"], bs.inputs["Emission Color"])
        bs.inputs["Emission Strength"].default_value = emit_strength

    obj.data.materials.clear()
    obj.data.materials.append(mat)
    return mat


def load_image_rgb(path):
    """Load an image into a (H, W, 3) float32 array in [0, 1] raw sRGB order (row 0 = bottom)."""
    im = bpy.data.images.load(str(path), check_existing=False)
    im.colorspace_settings.name = "Non-Color"
    w, h = im.size
    buf = np.empty(w * h * 4, dtype=np.float32)
    im.pixels.foreach_get(buf)
    arr = buf.reshape(h, w, 4)[:, :, :3].copy()
    bpy.data.images.remove(im)
    return arr


def sample_bilinear(arr, u, v):
    """Vectorized bilinear sampling of (H, W, C) array at normalized u, v in [0, 1] (v=0 bottom)."""
    h, w = arr.shape[:2]
    x = np.clip(u, 0.0, 1.0) * (w - 1)
    y = np.clip(v, 0.0, 1.0) * (h - 1)
    x0 = np.floor(x).astype(np.int32)
    y0 = np.floor(y).astype(np.int32)
    x1 = np.minimum(x0 + 1, w - 1)
    y1 = np.minimum(y0 + 1, h - 1)
    fx = (x - x0)[:, None]
    fy = (y - y0)[:, None]
    c00 = arr[y0, x0]
    c10 = arr[y0, x1]
    c01 = arr[y1, x0]
    c11 = arr[y1, x1]
    return (c00 * (1.0 - fx) * (1.0 - fy) + c10 * fx * (1.0 - fy) + c01 * (1.0 - fx) * fy + c11 * fx * fy).astype(np.float32)


def paint_projected_pbr(
    obj,
    name,
    res,
    tex_dir,
    proj_front_rgb,
    proj_back_rgb,
    proj_front_nrm,
    proj_back_nrm,
    proj_bounds,
    side_swatch_rgb=None,
    rough=0.64,
    metal=0.0,
    normal_blend=0.65,
    color_tint_fn=None,
    double=True,
):
    """Project 4x super-resolved front/back photo plates + DA3/DA2 normal maps onto 3D geometry."""
    fw = proj_bounds["front_width_m"]
    fh = proj_bounds["front_height_m"]
    bw = proj_bounds["back_width_m"]
    bh = proj_bounds["back_height_m"]

    idx, P, N, UV = raster(obj, res)

    u_f = np.clip((P[:, 0] + 0.5 * fw) / max(fw, 1e-4), 0.0, 1.0)
    v_f = np.clip(P[:, 2] / max(fh, 1e-4), 0.0, 1.0)
    # Mirror X for back orthographic projection (-X in back photo = +X in world)
    u_b = np.clip((-P[:, 0] + 0.5 * bw) / max(bw, 1e-4), 0.0, 1.0)
    v_b = np.clip(P[:, 2] / max(bh, 1e-4), 0.0, 1.0)

    c_front = sample_bilinear(proj_front_rgb, u_f, v_f)
    c_back = sample_bilinear(proj_back_rgb, u_b, v_b)

    w_front = smoothstep(0.08, -0.38, N[:, 1])
    w_back = smoothstep(-0.08, 0.38, N[:, 1])
    # Normalize front vs back smoothly
    tot_fb = np.maximum(w_front + w_back, 1e-4)
    wf = w_front / tot_fb
    wb = w_back / tot_fb
    # At grazing side angles (|N_y| < 0.25), blend a subtle fraction of real fabric swatch
    w_side = np.clip(1.0 - (w_front + w_back), 0.0, 1.0) * 0.55

    rgb = c_front * wf[:, None] + c_back * wb[:, None]
    if side_swatch_rgb is not None:
        su = np.mod(UV[:, 0] * 3.0, 1.0)
        sv = np.mod(UV[:, 1] * 3.0, 1.0)
        c_side = sample_bilinear(side_swatch_rgb, su, sv)
        rgb = rgb * (1.0 - w_side[:, None]) + c_side * w_side[:, None]

    if color_tint_fn is not None:
        rgb = color_tint_fn(rgb, P, N, UV)

    img = np.zeros((res * res, 3), np.float32)
    img[idx] = np.clip(rgb, 0.0, 1.0)
    mask = np.zeros(res * res, dtype=bool)
    mask[idx] = True
    img = dilate(img.reshape(res, res, 3), mask.reshape(res, res), it=8)

    # Combine DA3+DA2 tangent-space normals + fine silk weave
    n_front = sample_bilinear(proj_front_nrm, u_f, v_f) * 2.0 - 1.0
    n_back = sample_bilinear(proj_back_nrm, u_b, v_b) * 2.0 - 1.0
    n_mix = n_front * wf[:, None] + n_back * wb[:, None]
    n_mix[:, 0] *= normal_blend
    n_mix[:, 1] *= normal_blend
    # Add micro silk weave perturbation
    weave = 0.04 * np.sin(UV[:, 0] * 320.0) * np.cos(UV[:, 1] * 320.0)
    n_mix[:, 0] += weave
    n_mix[:, 1] += weave
    n_len = np.linalg.norm(n_mix, axis=1, keepdims=True) + 1e-6
    n_tan = np.clip((n_mix / n_len) * 0.5 + 0.5, 0.0, 1.0)

    nimg = np.zeros((res * res, 3), np.float32)
    nimg[idx] = n_tan
    nimg = dilate(nimg.reshape(res, res, 3), mask.reshape(res, res), it=6)

    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = not double
    nt = mat.node_tree
    bs = nt.nodes["Principled BSDF"]
    bs.inputs["Roughness"].default_value = rough
    bs.inputs["Metallic"].default_value = metal

    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = _save_image(name + "_col", img, None, tex_dir, colorspace="sRGB")
    nt.links.new(tex.outputs["Color"], bs.inputs["Base Color"])

    nm = nt.nodes.new("ShaderNodeNormalMap")
    ntex = nt.nodes.new("ShaderNodeTexImage")
    ntex.image = _save_image(name + "_nrm", nimg, None, tex_dir, colorspace="Non-Color")
    nt.links.new(ntex.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], bs.inputs["Normal"])

    obj.data.materials.clear()
    obj.data.materials.append(mat)
    return mat
