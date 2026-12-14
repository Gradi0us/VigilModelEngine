"""Procedural RGBA multi-strand Alpha Hair Cards + sculpted silver crown/hairpin for Blender 5.3 & Three.js."""
import math
import os
import random

import bmesh
import bpy
import numpy as np
from mathutils import Vector

import mesh_utils as mu


def _create_hair_card_material(tex_dir, name="HeroHairCards"):
    """Bake 1024x1024 RGBA multi-strand hair card atlas (4 distinct wispy strips) + longitudinal normal map."""
    res = 1024
    u = np.linspace(0.0, 1.0, res, dtype=np.float32)[None, :]  # cols (X)
    v = np.linspace(0.0, 1.0, res, dtype=np.float32)[:, None]  # rows (Y: 0=bottom/tip, 1=top/root -> v=0 root in card UV)
    # Wait: in Blender/glTF UV, row 0 = v=0 (bottom). Let's make v=0 = root, v=1 = tip!
    strip_idx = np.floor(u * 4.0).astype(np.int32).clip(0, 3)
    lu = (u * 4.0) - strip_idx  # [0..1] inside each strip

    rng = np.random.default_rng(42)
    alpha = np.zeros((res, res), dtype=np.float32)
    strand_val = np.zeros((res, res), dtype=np.float32)

    # Build sharp individual hair fibers per strip using summed Gaussian hairs
    strand_counts = [110, 85, 55, 36]
    edge_softness = [0.10, 0.16, 0.22, 0.26]
    tip_starts = [0.76, 0.58, 0.42, 0.35]

    for s_id in range(4):
        in_s = strip_idx == s_id
        lu_s = lu[:, in_s[0]]  # 1D slice (256,)
        n_strands = strand_counts[s_id]
        centers = np.linspace(0.06, 0.94, n_strands) + rng.uniform(-0.012, 0.012, n_strands)
        widths = rng.uniform(0.0055, 0.0115, n_strands)
        lengths = rng.uniform(tip_starts[s_id], 0.99, n_strands)
        waves = rng.uniform(-0.018, 0.018, n_strands)
        freqs = rng.uniform(2.5, 6.0, n_strands)
        tones = rng.uniform(0.35, 1.0, n_strands)

        strip_a = np.zeros((res, lu_s.shape[0]), dtype=np.float32)
        strip_t = np.zeros((res, lu_s.shape[0]), dtype=np.float32)

        # Broadcast over strands in small chunks for speed
        v_1d = v[:, 0]  # (1024,) 0=root -> 1=tip
        for k in range(n_strands):
            cx = centers[k] + waves[k] * np.sin(v_1d * freqs[k] + k * 0.7)
            dx = (lu_s[None, :] - cx[:, None]) / widths[k]
            prof = np.exp(-(dx * dx))
            # Taper tip smoothly to zero at lengths[k]
            tip_fade = 1.0 - mu.smoothstep(lengths[k] * 0.72, lengths[k], v_1d)[:, None]
            root_fade = mu.smoothstep(0.0, 0.03, v_1d)[:, None]
            h_a = prof * tip_fade * root_fade
            strip_a = np.maximum(strip_a, h_a)
            strip_t = np.where(h_a > strip_a * 0.7, np.maximum(strip_t, tones[k] * h_a), strip_t)

        # Soft side vignette so card edges never show a hard rectangular border
        es = edge_softness[s_id]
        side_vig = mu.smoothstep(0.0, es, lu_s) * (1.0 - mu.smoothstep(1.0 - es, 1.0, lu_s))
        strip_a = np.clip(strip_a * side_vig[None, :], 0.0, 1.0)
        alpha[:, in_s[0]] = strip_a
        strand_val[:, in_s[0]] = strip_t

    # Rich dark charcoal-espresso hair tones matching reference portrait
    dark_root = np.array([0.048, 0.042, 0.040], dtype=np.float32)
    warm_strand = np.array([0.145, 0.125, 0.118], dtype=np.float32)
    root_dark = (0.65 + 0.35 * mu.smoothstep(0.0, 0.35, v))[:, :, None]
    rgb = (dark_root * (1.0 - strand_val[..., None]) + warm_strand * strand_val[..., None]) * root_dark

    # Longitudinal normal map from strand density
    gy, gx = np.gradient(strand_val)
    nx = -gx * 16.0
    ny = -gy * 4.0
    nz = np.ones_like(nx)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    nimg = np.stack([nx / ln * 0.5 + 0.5, ny / ln * 0.5 + 0.5, nz / ln * 0.5 + 0.5], axis=2).astype(np.float32)

    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = False
    if hasattr(mat, "blend_method"):
        mat.blend_method = "CLIP"
    if hasattr(mat, "alpha_threshold"):
        mat.alpha_threshold = 0.35
    nt = mat.node_tree
    bs = nt.nodes["Principled BSDF"]
    bs.inputs["Roughness"].default_value = 0.58
    bs.inputs["Metallic"].default_value = 0.02

    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = mu._save_image(name + "_col", rgb, alpha, tex_dir, colorspace="sRGB")
    nt.links.new(tex.outputs["Color"], bs.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], bs.inputs["Alpha"])

    nm = nt.nodes.new("ShaderNodeNormalMap")
    ntex = nt.nodes.new("ShaderNodeTexImage")
    ntex.image = mu._save_image(name + "_nrm", nimg, None, tex_dir, colorspace="Non-Color")
    nt.links.new(ntex.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], bs.inputs["Normal"])
    return mat


def _add_cambered_card(bm, uv_layer, pts, widths, normal_dir, strip_idx=1, camber=0.22):
    """Add a 3-column curved cambered quad ribbon (cross-section V-arch) into bmesh."""
    path = mu.smooth_path(pts, max(8, 3 * (len(pts) - 1)))
    n = len(path)
    w_arr = np.interp(np.linspace(0, 1, n), np.linspace(0, 1, len(widths)), widths)
    u0 = strip_idx * 0.25 + 0.008
    u1 = (strip_idx + 1) * 0.25 - 0.008
    um = 0.5 * (u0 + u1)

    grid = []
    for i, p in enumerate(path):
        tang = (path[min(i + 1, n - 1)] - path[max(i - 1, 0)]).normalized()
        side = tang.cross(normal_dir)
        if side.length < 1e-4:
            side = tang.cross(Vector((1.0, 0.0, 0.0)))
        side.normalize()
        nrm = side.cross(tang).normalized()
        hw = float(w_arr[i]) * 0.5
        # 3 vertices across width: left, raised center crest (camber), right
        v_l = bm.verts.new(p - side * hw - nrm * (hw * camber))
        v_m = bm.verts.new(p + nrm * (hw * camber))
        v_r = bm.verts.new(p + side * hw - nrm * (hw * camber))
        grid.append((v_l, v_m, v_r))

    for i in range(n - 1):
        v0 = i / max(n - 1, 1)
        v1 = (i + 1) / max(n - 1, 1)
        for col, (ua, ub) in enumerate(((u0, um), (um, u1))):
            f = bm.faces.new((grid[i][col], grid[i][col + 1], grid[i + 1][col + 1], grid[i + 1][col]))
            for loop, uv in zip(f.loops, ((ua, v0), (ub, v0), (ub, v1), (ua, v1))):
                loop[uv_layer].uv = uv


def _create_sculpted_crown(pony_root, hairpin_span_m, tex_dir):
    """Build ornate carved silver openwork crown + long spear-tip silver hairpin matching reference span."""
    objs = []
    # Matte hair bun inside crown
    bun_rows = []
    for i in range(8):
        t = i / 7.0
        z = pony_root.z - 0.015 + t * 0.056
        r = 0.024 * math.sin(0.25 + t * 2.5) + 0.010
        y = pony_root.y - 0.004 * t
        bun_rows.append(
            [Vector((r * math.cos(2 * math.pi * j / 20), y + r * math.sin(2 * math.pi * j / 20), z)) for j in range(20)]
        )
    bun = mu.loft_grid("hair_topknot_bun", bun_rows, closed_u=True)

    # Silver crown collar with carved filigree & front lotus crest
    crown_rows = []
    for i in range(9):
        t = i / 8.0
        z = pony_root.z - 0.010 + t * 0.038
        r = 0.028 + 0.003 * math.sin(t * math.pi)
        y = pony_root.y
        ring = []
        for j in range(28):
            th = 2.0 * math.pi * j / 28
            front_boost = max(0.0, -math.sin(th)) ** 2
            zz = z + 0.010 * front_boost * t
            emboss = 1.0 + 0.07 * math.cos(th * 14.0) * math.sin(t * math.pi)
            ring.append(Vector((r * emboss * math.cos(th), y + r * emboss * math.sin(th), zz)))
        crown_rows.append(ring)
    crown = mu.loft_grid("silver_crown", crown_rows, closed_u=True, solidify=0.002)
    objs.append(crown)

    # Horizontal silver hairpin matching exact reference span
    half_span = max(0.085, min(0.125, hairpin_span_m * 0.5))
    pin_z = pony_root.z + 0.011
    pin_y = pony_root.y
    pin_rows = []
    for x in np.linspace(-half_span, half_span, 28):
        u = abs(x) / half_span
        if u > 0.84:
            r = 0.0042 * (1.0 - (u - 0.84) / 0.16) + 0.0007
        elif u > 0.68:
            r = 0.0038 + 0.0012 * math.sin((u - 0.68) * 20.0)
        else:
            r = 0.0022
        pin_rows.append(
            [Vector((float(x), pin_y + r * math.cos(2 * math.pi * j / 12), pin_z + r * math.sin(2 * math.pi * j / 12))) for j in range(12)]
        )
    hairpin = mu.loft_grid("silver_hairpin", pin_rows, closed_u=True)
    objs.append(hairpin)

    silver_obj = mu.join_objects(objs, "hair_crown")
    mu.paint_pbr(
        silver_obj,
        "HeroSilverCrown",
        512,
        tex_dir,
        color_fn=lambda P, N, UV: np.tile(np.array([0.78, 0.80, 0.82], np.float32), (len(P), 1))
        * (0.85 + 0.15 * np.sin(UV[:, 0] * 48.0)[:, None]),
        height_fn=lambda P, N, UV: 0.003 * np.sin(UV[:, 0] * 60.0) * np.sin(UV[:, 1] * 24.0),
        normal_strength=0.03,
        rough=0.28,
        metal=0.88,
        double=True,
    )
    return bun, silver_obj


def build_alpha_hair_cards(arm, body, landmarks, measurements, tex_dir):
    """Build matte recessed under-scalp + ~320 multi-strand RGBA alpha hair cards + silver crown."""
    head_pos = Vector(arm.data.bones["head"].head_local)
    crown_z = landmarks["crown_z"]
    el = landmarks["eye_l"]
    skull_cy = head_pos.y + 0.008
    pony_root = Vector((0.0, head_pos.y + 0.052, crown_z - 0.012))

    head_verts = [v.co for v in body.data.vertices if v.co.z > el.z - 0.055]
    hairpin_span = measurements.get("back", {}).get("key_widths_m", {}).get("hairpin_top", 0.19)

    hair_mat = _create_hair_card_material(tex_dir, "HeroHairCards")

    # 1. Tight matte under-scalp (hidden beneath layered cards, prevents skin peeking through strand gaps)
    cap_rows = []
    n_rings, n_seg = 16, 40
    for i in range(n_rings):
        t = i / (n_rings - 1)
        z = (el.z - 0.048) + t * (crown_z + 0.015 - (el.z - 0.048))
        ring = []
        for j in range(n_seg):
            th = 2.0 * math.pi * j / n_seg
            front_fac = max(0.0, -math.sin(th))
            side_fac = abs(math.cos(th))
            z_local = z
            if front_fac > 0.15 and t < 0.58:
                lift = (0.58 - t) * 0.095 * (front_fac ** 0.90)
                center_dip = 0.006 * math.exp(-((math.cos(th) * 4.5) ** 2))
                z_local = max(z_local + lift, el.z + 0.040 + 0.010 * (1.0 - side_fac) - center_dip)
            elif side_fac > 0.65 and t < 0.30:
                z_local -= 0.014 * (1.0 - t / 0.30)

            dx_dir, dy_dir = math.cos(th), math.sin(th)
            max_r = 0.062
            for hv in head_verts:
                if abs(hv.z - z_local) < 0.016:
                    dx, dy = hv.x, hv.y - skull_cy
                    proj = dx * dx_dir + dy * dy_dir
                    perp = abs(-dx * dy_dir + dy * dx_dir)
                    if proj > 0.0 and perp < 0.020 and proj > max_r:
                        max_r = proj
            r_surf = (max_r + 0.003) if t <= 0.86 else ((max_r + 0.003) * (1.0 - 0.6 * (t - 0.86) / 0.14) + 0.024 * ((t - 0.86) / 0.14))
            px = r_surf * dx_dir
            py = skull_cy + r_surf * dy_dir
            if t > 0.72:
                k = (t - 0.72) / 0.28
                px *= (1.0 - 0.35 * k)
                py = py * (1.0 - 0.45 * k) + pony_root.y * (0.45 * k)
            ring.append(Vector((px, py, z_local)))
        cap_rows.append(ring)

    under_scalp = mu.loft_grid("under_scalp", cap_rows, closed_u=True, shade_smooth=True)
    mu.paint_pbr(
        under_scalp,
        "HeroHairUnderScalp",
        256,
        tex_dir,
        color_fn=lambda P, N, UV: np.tile(np.array([0.052, 0.046, 0.044], np.float32), (len(P), 1)),
        rough=0.94,
        metal=0.0,
        double=False,
    )

    # 2. ~100 Cambered Alpha Hair Cards sweeping across hairline, crown, temples, and nape -> hair_cap
    bm_cap = bmesh.new()
    uv_cap = bm_cap.loops.layers.uv.new("UVMap")

    def skull_pt(th, z_val, r_pad=0.009):
        dx_dir, dy_dir = math.cos(th), math.sin(th)
        max_r = 0.062
        for hv in head_verts:
            if abs(hv.z - z_val) < 0.016:
                dx, dy = hv.x, hv.y - skull_cy
                proj = dx * dx_dir + dy * dy_dir
                perp = abs(-dx * dy_dir + dy * dx_dir)
                if proj > 0.0 and perp < 0.020 and proj > max_r:
                    max_r = proj
        return Vector(((max_r + r_pad) * dx_dir, skull_cy + (max_r + r_pad) * dy_dir, z_val))

    # 2 layers of radial sweep cards from hairline/temples/nape up to topknot
    for layer_idx, (n_cards, r_pad, card_w, strip_i) in enumerate(((48, 0.007, 0.024, 0), (48, 0.012, 0.020, 1))):
        for k in range(n_cards):
            th = 2.0 * math.pi * (k + 0.35 * layer_idx) / n_cards
            front_fac = max(0.0, -math.sin(th))
            side_fac = abs(math.cos(th))
            z_start = el.z + 0.036 + 0.010 * (1.0 - side_fac) if front_fac > 0.15 else (el.z - 0.042)
            p0 = skull_pt(th, z_start, r_pad)
            p1 = skull_pt(th, z_start * 0.65 + (crown_z - 0.02) * 0.35, r_pad + 0.002)
            p2 = skull_pt(th, z_start * 0.25 + (crown_z - 0.005) * 0.75, r_pad + 0.003).lerp(pony_root, 0.35)
            p3 = pony_root + Vector((0.014 * math.cos(th), 0.014 * math.sin(th), 0.008))
            nrm = Vector((math.cos(th), math.sin(th), 0.35)).normalized()
            _add_cambered_card(bm_cap, uv_cap, [p0, p1, p2, p3], [card_w, card_w * 0.9, card_w * 0.65, 0.008], nrm, strip_idx=strip_i, camber=0.18)

    cap_cards = mu.make_obj_from_bmesh("hair_cap_cards", bm_cap, mat=hair_mat, shade_smooth=True)
    bun, crown_obj = _create_sculpted_crown(pony_root, hairpin_span, tex_dir)
    bun.data.materials.clear()
    bun.data.materials.append(under_scalp.data.materials[0])
    hair_cap = mu.join_objects([under_scalp, cap_cards, bun], "hair_cap")

    # 3. ~168 Layered Alpha Hair Cards for High Ponytail (8 clusters matching hair_pony_01..08)
    pony_configs = [
        (-0.016, 0.008, 0.028, -0.036, 0.068, 0.86),
        (-0.008, 0.012, 0.030, -0.018, 0.078, 0.80),
        (0.000, 0.014, 0.032, 0.000, 0.084, 0.76),
        (0.008, 0.012, 0.030, 0.018, 0.078, 0.81),
        (0.016, 0.008, 0.028, 0.038, 0.066, 0.87),
        (-0.012, 0.002, 0.024, -0.052, 0.056, 0.94),
        (0.012, 0.002, 0.024, 0.052, 0.056, 0.93),
        (0.000, 0.004, 0.026, 0.004, 0.070, 0.89),
    ]
    bm_pony = bmesh.new()
    uv_pony = bm_pony.loops.layers.uv.new("UVMap")
    pony_paths = []
    rng = random.Random(101)
    for idx, (dxr, dyr, wb, sx, sy, tip_z) in enumerate(pony_configs):
        p0 = pony_root + Vector((dxr * 0.5, dyr * 0.5, 0.016))
        p1 = pony_root + Vector((dxr * 1.1, dyr + 0.038, -0.055))
        p2 = Vector((sx * 0.45, pony_root.y + sy * 0.82, 1.38))
        p3 = Vector((sx * 0.72, pony_root.y + sy * 0.96, 1.15))
        p4 = Vector((sx * 0.92, pony_root.y + sy * 1.05, (1.15 + tip_z) * 0.5))
        p5 = Vector((sx * 1.05, pony_root.y + sy * 1.12, tip_z))
        base_pts = [p0, p1, p2, p3, p4, p5]
        pony_paths.append(base_pts)

        # Spawn 21 layered staggered hair cards per chain (inner dense + outer wispy flyaways)
        for sub in range(21):
            jitter_x = rng.uniform(-0.010, 0.010)
            jitter_y = rng.uniform(-0.008, 0.012)
            jitter_z = rng.uniform(-0.03, 0.02)
            pts_sub = [
                pt + Vector((jitter_x * (k / 5.0), jitter_y * (0.4 + 0.6 * k / 5.0), jitter_z * (k / 5.0)))
                for k, pt in enumerate(base_pts)
            ]
            strip_id = 1 if sub < 13 else 3
            cw = wb * rng.uniform(0.85, 1.25)
            _add_cambered_card(
                bm_pony,
                uv_pony,
                pts_sub,
                [cw * 0.75, cw, cw * 1.1, cw * 0.95, cw * 0.65, cw * 0.35],
                Vector((0.0, 1.0, 0.15)).normalized(),
                strip_idx=strip_id,
                camber=0.22,
            )

    hair_ponytail = mu.make_obj_from_bmesh("hair_ponytail", bm_pony, mat=hair_mat, shade_smooth=True)

    # 4. ~48 Wispy Forehead Bangs & Face-Framing Strands (8 clusters for hair_wisp_01..08)
    wisp_specs = [
        # Left & right temple swept locks
        [Vector((-0.022, skull_cy - 0.088, el.z + 0.048)), Vector((-0.048, skull_cy - 0.094, el.z + 0.025)), Vector((-0.062, skull_cy - 0.078, el.z - 0.010)), Vector((-0.066, skull_cy - 0.056, el.z - 0.055))],
        [Vector((0.022, skull_cy - 0.088, el.z + 0.048)), Vector((0.048, skull_cy - 0.094, el.z + 0.025)), Vector((0.062, skull_cy - 0.078, el.z - 0.010)), Vector((0.066, skull_cy - 0.056, el.z - 0.055))],
        # Delicate forehead parted bangs dipping gently near brow
        [Vector((-0.008, skull_cy - 0.092, el.z + 0.046)), Vector((-0.026, skull_cy - 0.098, el.z + 0.026)), Vector((-0.042, skull_cy - 0.094, el.z + 0.004)), Vector((-0.054, skull_cy - 0.082, el.z - 0.022))],
        [Vector((0.008, skull_cy - 0.092, el.z + 0.046)), Vector((0.026, skull_cy - 0.098, el.z + 0.026)), Vector((0.042, skull_cy - 0.094, el.z + 0.004)), Vector((0.054, skull_cy - 0.082, el.z - 0.022))],
        # Long airy cheek/jawline strands matching portrait
        [Vector((-0.055, skull_cy - 0.052, el.z + 0.024)), Vector((-0.068, skull_cy - 0.054, el.z - 0.022)), Vector((-0.072, skull_cy - 0.058, el.z - 0.082)), Vector((-0.068, skull_cy - 0.064, el.z - 0.145))],
        [Vector((0.055, skull_cy - 0.052, el.z + 0.024)), Vector((0.068, skull_cy - 0.054, el.z - 0.022)), Vector((0.072, skull_cy - 0.058, el.z - 0.082)), Vector((0.068, skull_cy - 0.064, el.z - 0.145))],
        # Soft side-back neck wisps
        [Vector((-0.058, skull_cy + 0.010, el.z + 0.010)), Vector((-0.074, skull_cy + 0.016, el.z - 0.055)), Vector((-0.082, skull_cy + 0.022, el.z - 0.125)), Vector((-0.086, skull_cy + 0.028, el.z - 0.195))],
        [Vector((0.058, skull_cy + 0.010, el.z + 0.010)), Vector((0.074, skull_cy + 0.016, el.z - 0.055)), Vector((0.082, skull_cy + 0.022, el.z - 0.125)), Vector((0.086, skull_cy + 0.028, el.z - 0.195))],
    ]
    bm_wisp = bmesh.new()
    uv_wisp = bm_wisp.loops.layers.uv.new("UVMap")
    for idx, pts in enumerate(wisp_specs):
        nrm = Vector((0.0, -1.0, 0.2)).normalized() if idx < 4 else Vector((-1.0 if idx % 2 == 0 else 1.0, -0.4, 0.0)).normalized()
        for sub in range(6):
            j_off = Vector((rng.uniform(-0.004, 0.004), rng.uniform(-0.004, 0.004), rng.uniform(-0.008, 0.006)))
            pts_sub = [p + j_off * (k / 3.0) for k, p in enumerate(pts)]
            cw = 0.020 if idx < 4 else 0.016
            _add_cambered_card(
                bm_wisp,
                uv_wisp,
                pts_sub,
                [cw, cw * 0.9, cw * 0.75, cw * 0.45],
                nrm,
                strip_idx=2 if sub < 4 else 3,
                camber=0.16,
            )
    hair_wisps = mu.make_obj_from_bmesh("hair_wisps", bm_wisp, mat=hair_mat, shade_smooth=True)

    return {
        "hair_cap": hair_cap,
        "hair_ponytail": hair_ponytail,
        "hair_wisps": hair_wisps,
        "hair_crown": crown_obj,
        "pony_paths": pony_paths,
        "wisp_paths": wisp_specs,
        "pony_root": pony_root,
    }
