"""MPFB2 8.3-head calibration, DA3+DA2 depth-guided facial sculpt, hidden skin culling, and 2K photo-projected skin."""
import json
import math
import os
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector

from bl_ext.blender_org.mpfb.services.humanservice import HumanService
from bl_ext.blender_org.mpfb.services.locationservice import LocationService
from bl_ext.blender_org.mpfb.services.targetservice import TargetService

import mesh_utils as mu


def split_by_groups(obj, groups, name):
    ids = [obj.vertex_groups[g].index for g in groups if g in obj.vertex_groups]
    if not ids:
        return None
    new = obj.copy()
    new.data = obj.data.copy()
    new.name = name
    bpy.context.collection.objects.link(new)
    for o, keep in ((obj, False), (new, True)):
        bm = bmesh.new()
        bm.from_mesh(o.data)
        dl = bm.verts.layers.deform.active
        kill = [v for v in bm.verts if (any(v[dl].get(i, 0.0) > 0.5 for i in ids)) != keep]
        bmesh.ops.delete(bm, geom=kill, context="VERTS")
        bm.to_mesh(o.data)
        bm.free()
    return new


def remove_verts_by_groups(obj, groups):
    ids = [obj.vertex_groups[g].index for g in groups if g in obj.vertex_groups]
    if not ids:
        return
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    dl = bm.verts.layers.deform.active
    kill = [v for v in bm.verts if any(v[dl].get(i, 0.0) > 0.5 for i in ids)]
    bmesh.ops.delete(bm, geom=kill, context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()


def _vg_center(obj, group_name, fallback):
    if group_name not in obj.vertex_groups:
        return Vector(fallback)
    idx = obj.vertex_groups[group_name].index
    pts = [v.co for v in obj.data.vertices if any(g.group == idx and g.weight > 0.5 for g in v.groups)]
    if not pts:
        return Vector(fallback)
    return sum(pts, Vector()) / len(pts)


def _calibrate_83_head_proportions(body, measurements):
    """Calibrate unrigged MPFB2 body (including joint-* helpers) to exact 1.80m 8.3-head reference ratios."""
    jz = measurements.get("front", {}).get("joint_z_m", {})
    tgt_ankle = float(jz.get("left_ankle", 0.131))
    tgt_hip = float(jz.get("left_hip", 0.989))
    tgt_shoulder = float(jz.get("left_shoulder", 1.445))
    tgt_eye = float(0.5 * (jz.get("left_eye", 1.649) + jz.get("right_eye", 1.650)))
    tgt_skull_top = 1.735  # leaves ~6.5cm for high topknot crown to reach 1.80m

    body_idx = body.vertex_groups["body"].index
    body_pts = [v.co for v in body.data.vertices if any(g.group == body_idx and g.weight > 0.5 for g in v.groups)]
    raw_min_z = min(p.z for p in body_pts)
    raw_max_z = max(p.z for p in body_pts)

    raw_ankle = _vg_center(body, "joint-l-ankle", (0.15, 0.0, 0.07)).z
    raw_hip = _vg_center(body, "joint-l-upper-leg", (0.10, 0.0, 0.88)).z
    raw_shoulder = _vg_center(body, "joint-l-shoulder", (0.18, 0.0, 1.38)).z
    raw_eye = _vg_center(body, "joint-l-eye", (0.03, -0.12, 1.54)).z
    raw_neck = _vg_center(body, "joint-neck", (0.0, -0.01, 1.42)).z

    src_z = np.array([raw_min_z, raw_ankle, raw_hip, raw_shoulder, raw_eye, raw_max_z], dtype=np.float64)
    dst_z = np.array([0.0, tgt_ankle, tgt_hip, tgt_shoulder, tgt_eye, tgt_skull_top], dtype=np.float64)

    # Target nude shoulder half-width ~ 0.175m (so clothed shoulder matches 0.393m / 2 = 0.196m)
    raw_sh_x = max(0.14, abs(_vg_center(body, "joint-l-shoulder", (0.18, 0.0, 1.38)).x))
    sh_scale_x = min(1.0, 0.172 / raw_sh_x)
    # Head width target ~ 0.144m (matches 0.148m with hair wisps)
    head_scale = 0.86

    for v in body.data.vertices:
        z0 = v.co.z
        z1 = float(np.interp(z0, src_z, dst_z))
        # Taper head/neck slightly for noble 8.3-head silhouette
        if z0 > raw_neck:
            t_h = min(1.0, (z0 - raw_neck) / 0.08)
            s_xy = 1.0 * (1.0 - t_h) + head_scale * t_h
            v.co.x *= s_xy
            v.co.y = -0.02 + (v.co.y + 0.02) * s_xy
        elif z0 > raw_hip:
            # Slender torso & shoulder width
            t_t = min(1.0, (z0 - raw_hip) / max(raw_shoulder - raw_hip, 0.1))
            s_x = 1.0 - (1.0 - sh_scale_x) * (t_t ** 0.8)
            v.co.x *= s_x
        v.co.z = z1
    body.data.update()


def _depth_guided_face_sculpt(body, landmarks, analysis_dir):
    """Apply subtle masked front-face sculpting along -Y from fused DA3+DA2 face depth map."""
    dep_path = Path(analysis_dir) / "proj_face_depth.npy"
    lm_path = Path(analysis_dir) / "face_landmarks.json"
    if not dep_path.exists() or not lm_path.exists():
        return
    dep = np.load(str(dep_path)).astype(np.float32)  # (H, W), row 0 = top
    dep_flip = np.flipud(dep)  # row 0 = bottom (v=0)
    with open(lm_path, "r", encoding="utf-8") as f:
        lm = json.load(f)

    # Local high-pass relief so macro tilt never distorts head volume
    import bpy
    blur_k = 21
    # Simple separable box filter in NumPy
    pad = blur_k // 2
    padded = np.pad(dep_flip, ((pad, pad), (pad, pad)), mode="edge")
    cs = np.cumsum(padded, axis=0)
    vblur = (cs[blur_k:] - cs[:-blur_k]) / blur_k if False else dep_flip
    # Fast 1D horizontal + vertical box filter
    h_acc = np.zeros_like(dep_flip)
    for k in range(-6, 7):
        h_acc += np.roll(dep_flip, k, axis=1)
    h_acc /= 13.0
    v_acc = np.zeros_like(dep_flip)
    for k in range(-6, 7):
        v_acc += np.roll(h_acc, k, axis=0)
    v_acc /= 13.0
    relief = dep_flip - v_acc  # [-0.25 .. +0.25]

    el = landmarks["eye_l"]
    er = landmarks["eye_r"]
    mz = landmarks["mouth_z"]
    chin = landmarks["chin"]
    lm_el = lm["eye_l"]
    lm_er = lm["eye_r"]
    lm_mc = lm["mouth_center"]

    # Map 3D (x, z) -> plate (u, v)
    dx_3d = max(1e-4, el.x - er.x)
    du_lm = lm_el[0] - lm_er[0]
    eye_mid_z = 0.5 * (el.z + er.z)
    eye_mid_v = 0.5 * (lm_el[1] + lm_er[1])
    dz_3d = max(1e-4, eye_mid_z - mz)
    dv_lm = eye_mid_v - lm_mc[1]

    scale_u = du_lm / dx_3d
    scale_v = dv_lm / dz_3d
    u0 = 0.5 * (lm_el[0] + lm_er[0]) - 0.5 * (el.x + er.x) * scale_u
    v0 = eye_mid_v - eye_mid_z * scale_v

    h, w = relief.shape
    for v in body.data.vertices:
        p = v.co
        if p.z < chin.z + 0.005 or p.z > el.z + 0.055 or p.y > -0.065 or abs(p.x) > 0.072:
            continue
        # Mask out delicate eyelids & mouth slit so blink/lip seams never deform
        d_eye = min((Vector((p.x, p.z)) - Vector((el.x, el.z))).length, (Vector((p.x, p.z)) - Vector((er.x, er.z))).length)
        if d_eye < 0.017:
            continue
        if abs(p.z - mz) < 0.011 and abs(p.x) < 0.028:
            continue
        uu = float(np.clip(u0 + p.x * scale_u, 0.0, 1.0))
        vv = float(np.clip(v0 + p.z * scale_v, 0.0, 1.0))
        ix = min(w - 1, int(round(uu * (w - 1))))
        iy = min(h - 1, int(round(vv * (h - 1))))
        r_val = float(relief[iy, ix])
        # Gentle cheek/jaw/nose/brow refinement (±2.8mm max)
        falloff = max(0.0, 1.0 - (abs(p.x) / 0.072) ** 2)
        p.y -= max(-0.0028, min(0.0028, r_val * 0.014 * falloff))
    body.data.update()


def build_base_human(measurements, analysis_dir):
    """Create 8.3-head Xianxia male hero calibrated to 1:1 measurements + DA3/DA2 depth sculpt."""
    macro = TargetService.get_default_macro_info_dict()
    macro.update(
        {
            "gender": 1.0,
            "age": 0.18,
            "muscle": 0.36,
            "weight": 0.22,
            "height": 0.88,
            "proportions": 0.84,
            "race": {"asian": 0.92, "caucasian": 0.08, "african": 0.0},
        }
    )
    body = HumanService.create_human(scale=0.1, macro_detail_dict=macro)
    tdir = LocationService.get_mpfb_data("targets")

    # Chiseled stoic East Asian male facial targets matching reference portrait
    targets = {
        "head/head-oval": 0.45,
        "head/head-diamond": 0.28,
        "head/head-scale-horiz-decr": 0.30,
        "head/head-angle-in": 0.22,
        "forehead/forehead-trans-forward": 0.08,
        "chin/chin-width-decr": 0.46,
        "chin/chin-height-incr": 0.20,
        "chin/chin-prominent-incr": 0.14,
        "chin/chin-jaw-drop-decr": 0.16,
        "cheek/l-cheek-bones-incr": 0.28,
        "cheek/r-cheek-bones-incr": 0.28,
        "cheek/l-cheek-volume-decr": 0.36,
        "cheek/r-cheek-volume-decr": 0.36,
        "eyebrows/eyebrows-trans-down": 0.34,
        "eyebrows/eyebrows-angle-up": 0.20,
        "eyes/l-eye-scale-decr": 0.12,
        "eyes/r-eye-scale-decr": 0.12,
        "eyes/l-eye-height1-decr": 0.26,
        "eyes/r-eye-height1-decr": 0.26,
        "eyes/l-eye-height2-decr": 0.28,
        "eyes/r-eye-height2-decr": 0.28,
        "eyes/l-eye-height3-decr": 0.24,
        "eyes/r-eye-height3-decr": 0.24,
        "eyes/l-eye-corner2-up": 0.32,
        "eyes/r-eye-corner2-up": 0.32,
        "eyes/l-eye-eyefold-down": 0.18,
        "eyes/r-eye-eyefold-down": 0.18,
        "eyes/l-eye-push1-in": 0.16,
        "eyes/r-eye-push1-in": 0.16,
        "nose/nose-greek-incr": 0.44,
        "nose/nose-width1-decr": 0.34,
        "nose/nose-width2-decr": 0.34,
        "nose/nose-width3-decr": 0.36,
        "nose/nose-point-width-decr": 0.40,
        "nose/nose-scale-depth-incr": 0.22,
        "nose/nose-nostrils-width-decr": 0.26,
        "mouth/mouth-scale-horiz-decr": 0.16,
        "mouth/mouth-cupidsbow-incr": 0.32,
        "mouth/mouth-upperlip-height-decr": 0.14,
        "mouth/mouth-lowerlip-volume-incr": 0.10,
        "mouth/mouth-angles-down": 0.10,
        "neck/neck-scale-horiz-decr": 0.14,
        "torso/torso-vshape-incr": 0.26,
    }
    for rel, weight in targets.items():
        fpath = os.path.join(tdir, rel + ".target.gz")
        if os.path.exists(fpath):
            TargetService.load_target(body, fpath, weight=weight)
        else:
            print(f"[WARN] Missing MPFB target skipped: {fpath}")

    TargetService.bake_targets(body)
    # Calibrate 8.3-head proportions BEFORE rigging so all 163 MPFB bones fit the exact 1.80m skeleton!
    _calibrate_83_head_proportions(body, measurements)

    arm = HumanService.add_builtin_rig(body, "default")
    bone_names = {b.name for b in arm.data.bones}

    keep_groups = (
        "body",
        "helper-l-eye",
        "helper-r-eye",
        "helper-l-eyelashes-1",
        "helper-l-eyelashes-2",
        "helper-r-eyelashes-1",
        "helper-r-eyelashes-2",
        "helper-upper-teeth",
        "helper-lower-teeth",
        "helper-tongue",
    )
    keep_ids = [body.vertex_groups[g].index for g in keep_groups if g in body.vertex_groups]
    bm = bmesh.new()
    bm.from_mesh(body.data)
    dl = bm.verts.layers.deform.active
    kill = [v for v in bm.verts if not any(v[dl].get(i, 0.0) > 0.5 for i in keep_ids)]
    bmesh.ops.delete(bm, geom=kill, context="VERTS")
    bm.to_mesh(body.data)
    bm.free()

    for m in list(body.modifiers):
        if m.type == "MASK":
            body.modifiers.remove(m)

    eyes = split_by_groups(body, ("helper-l-eye", "helper-r-eye"), "eyes")
    eyelashes = split_by_groups(
        body,
        ("helper-l-eyelashes-1", "helper-l-eyelashes-2", "helper-r-eyelashes-1", "helper-r-eyelashes-2"),
        "eyelashes",
    )
    mouth_interior = split_by_groups(
        body,
        ("helper-upper-teeth", "helper-lower-teeth", "helper-tongue"),
        "mouth_interior",
    )
    remove_verts_by_groups(
        body,
        (
            "helper-l-eye",
            "helper-r-eye",
            "helper-l-eyelashes-1",
            "helper-l-eyelashes-2",
            "helper-r-eyelashes-1",
            "helper-r-eyelashes-2",
            "helper-upper-teeth",
            "helper-lower-teeth",
            "helper-tongue",
        ),
    )

    for obj in (body, eyes, eyelashes, mouth_interior):
        if obj is None:
            continue
        for g in list(obj.vertex_groups):
            if g.name not in bone_names:
                obj.vertex_groups.remove(g)
        for p in obj.data.polygons:
            p.use_smooth = True

    body.name = "body"
    body.data.name = "body"
    arm.name = "rig"
    arm.data.name = "rig"

    for sub in (eyes, eyelashes, mouth_interior):
        if sub is not None:
            mu.uv_smart_project(sub, angle=60.0, margin=0.02)

    landmarks = extract_face_landmarks(arm, body, eyes)
    _depth_guided_face_sculpt(body, landmarks, analysis_dir)
    landmarks = extract_face_landmarks(arm, body, eyes)
    return arm, body, eyes, eyelashes, mouth_interior, landmarks


def extract_face_landmarks(arm, body, eyes):
    eye_l = Vector(arm.data.bones["eye.L"].head_local)
    eye_r = Vector(arm.data.bones["eye.R"].head_local)

    l_pts = [v.co for v in eyes.data.vertices if v.co.x > 0]
    r_pts = [v.co for v in eyes.data.vertices if v.co.x < 0]
    l_center = sum(l_pts, Vector()) / max(len(l_pts), 1)
    r_center = sum(r_pts, Vector()) / max(len(r_pts), 1)
    l_front_y = min(p.y for p in l_pts) if l_pts else eye_l.y - 0.015

    face_verts = [v.co for v in body.data.vertices if v.co.z > l_center.z - 0.14 and v.co.y < -0.05]
    nose_tip = min(
        [p for p in face_verts if abs(p.x) < 0.012 and l_center.z - 0.05 < p.z < l_center.z],
        key=lambda p: p.y,
        default=Vector((0.0, l_center.y - 0.04, l_center.z - 0.032)),
    )
    chin_pt = min(
        [p for p in face_verts if abs(p.x) < 0.018 and p.y < -0.07],
        key=lambda p: p.z,
        default=Vector((0.0, -0.11, l_center.z - 0.105)),
    )
    mouth_z = 0.5 * (arm.data.bones["oris05"].tail_local.z + arm.data.bones["oris02"].tail_local.z)
    mouth_y = arm.data.bones["oris05"].tail_local.y
    # Target crown = 1.80m (skull top ~1.735 + topknot ~0.065)
    crown_z = max(v.co.z for v in body.data.vertices)
    return {
        "eye_l": l_center,
        "eye_r": r_center,
        "eye_front_y": l_front_y,
        "nose_tip": nose_tip,
        "chin": chin_pt,
        "mouth_z": mouth_z,
        "mouth_y": mouth_y,
        "crown_z": crown_z,
    }


def make_donor_and_cull_covered_body(arm, body, collar_z=1.34):
    """Duplicate body for BVH garment weight transfers, then delete covered body faces under opaque robes/sleeves/boots."""
    donor = body.copy()
    donor.data = body.data.copy()
    donor.name = "body_weight_donor"
    bpy.context.collection.objects.link(donor)

    wr_l = Vector(arm.data.bones["wrist.L"].head_local)
    wr_r = Vector(arm.data.bones["wrist.R"].head_local)
    la_l = Vector(arm.data.bones["lowerarm01.L"].head_local)
    la_r = Vector(arm.data.bones["lowerarm01.R"].head_local)
    dir_l = (wr_l - la_l).normalized()
    dir_r = (wr_r - la_r).normalized()

    def is_visible_skin(co):
        # Keep head, neck, and open V-collar chest skin
        if co.z >= collar_z:
            return True
        if co.z >= collar_z - 0.16 and abs(co.x) < 0.085 and co.y < -0.025:
            return True
        # Keep hands & wrists cleanly beyond bracer cuff
        if (co - wr_l).dot(dir_l) > -0.015 and (co - wr_l).length < 0.20:
            return True
        if (co - wr_r).dot(dir_r) > -0.015 and (co - wr_r).length < 0.20:
            return True
        return False

    bm = bmesh.new()
    bm.from_mesh(body.data)
    kill_faces = [f for f in bm.faces if not any(is_visible_skin(v.co) for v in f.verts)]
    bmesh.ops.delete(bm, geom=kill_faces, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(body.data)
    bm.free()
    body.data.update()
    print(f"CULL_BODY_OK: kept {len(body.data.vertices)} visible skin verts (donor={len(donor.data.vertices)})")
    return donor


def paint_character_faces_and_skin(body, eyes, eyelashes, mouth_interior, landmarks, analysis_dir, tex_dir):
    """Paint 2K photo-projected front portrait face blended into reference porcelain skin, plus 1K eyes/lashes/mouth."""
    el = landmarks["eye_l"]
    er = landmarks["eye_r"]
    mz = landmarks["mouth_z"]
    ntip = landmarks["nose_tip"]

    face_col_arr = mu.load_image_rgb(Path(analysis_dir) / "proj_face_frontal.png")
    face_nrm_arr = mu.load_image_rgb(Path(analysis_dir) / "proj_face_normal.png")
    with open(Path(analysis_dir) / "face_landmarks.json", "r", encoding="utf-8") as f:
        lm = json.load(f)

    skin_base = np.array(lm.get("skin_rgb_srgb", [0.80, 0.69, 0.64]), dtype=np.float32)
    lm_el = lm["eye_l"]
    lm_er = lm["eye_r"]
    lm_mc = lm["mouth_center"]

    dx_3d = max(1e-4, el.x - er.x)
    du_lm = lm_el[0] - lm_er[0]
    eye_mid_z = 0.5 * (el.z + er.z)
    eye_mid_v = 0.5 * (lm_el[1] + lm_er[1])
    dz_3d = max(1e-4, eye_mid_z - mz)
    dv_lm = eye_mid_v - lm_mc[1]
    scale_u = du_lm / dx_3d
    scale_v = dv_lm / dz_3d
    u0 = 0.5 * (lm_el[0] + lm_er[0]) - 0.5 * (el.x + er.x) * scale_u
    v0 = eye_mid_v - eye_mid_z * scale_v

    # 1. Body / Face (2048x2048) using landmark-aligned frontal photo projection
    idx, P, N, UV = mu.raster(body, 2048)
    x, y, z = P[:, 0], P[:, 1], P[:, 2]

    uu = np.clip(u0 + x * scale_u, 0.0, 1.0)
    vv = np.clip(v0 + z * scale_v, 0.0, 1.0)
    proj_rgb = mu.sample_bilinear(face_col_arr, uu, vv)
    proj_nrm = mu.sample_bilinear(face_nrm_arr, uu, vv) * 2.0 - 1.0

    # Smooth oval face projection mask: strong across face front (eyes, brows, nose, mouth, cheeks), feathered smoothly into porcelain skin on neck/ears/hands
    in_x = 1.0 - mu.smoothstep(0.050, 0.068, np.abs(x))
    in_z = mu.smoothstep(mz - 0.055, mz - 0.028, z) * (1.0 - mu.smoothstep(el.z + 0.036, el.z + 0.062, z))
    in_front = mu.smoothstep(-0.045, -0.095, y) * mu.smoothstep(0.05, -0.35, N[:, 1])
    w_proj = np.clip(in_x * in_z * in_front, 0.0, 1.0)

    # Procedural skin base for neck/hands/ears matching reference skin_base
    skin_rgb = np.tile(skin_base, (len(P), 1))
    n_skin = mu.fbm3(P, scale=35.0, octaves=3, seed=4.2)
    skin_rgb += n_skin[:, None] * np.array([0.012, 0.009, 0.008], dtype=np.float32)
    # Subtle warm flush on knuckles/neck shadow
    neck_shadow = np.exp(-((z - (mz - 0.055)) / 0.030) ** 2) * mu.smoothstep(-0.02, -0.08, y)
    skin_rgb = skin_rgb * (1.0 - 0.08 * neck_shadow[:, None]) + np.array([0.62, 0.46, 0.42]) * (0.08 * neck_shadow[:, None])

    rgb = skin_rgb * (1.0 - w_proj[:, None]) + proj_rgb * w_proj[:, None]

    # Build 2K Base Color, Normal Map, and Roughness Map
    res = 2048
    img = np.zeros((res * res, 3), np.float32)
    img[idx] = np.clip(rgb, 0.0, 1.0)
    mask = np.zeros(res * res, dtype=bool)
    mask[idx] = True
    img = mu.dilate(img.reshape(res, res, 3), mask.reshape(res, res), it=8)

    # Normal map: blend DA3+DA2 face normal + micro skin pores
    pores = 0.03 * mu.fbm3(P, scale=220.0, octaves=2, seed=7.7)
    n_vec = np.zeros((len(P), 3), dtype=np.float32)
    n_vec[:, 0] = proj_nrm[:, 0] * 0.55 * w_proj + pores
    n_vec[:, 1] = proj_nrm[:, 1] * 0.55 * w_proj + pores
    n_vec[:, 2] = 1.0
    n_vec /= np.linalg.norm(n_vec, axis=1, keepdims=True) + 1e-6
    nimg = np.zeros((res * res, 3), np.float32)
    nimg[idx] = np.clip(n_vec * 0.5 + 0.5, 0.0, 1.0)
    nimg = mu.dilate(nimg.reshape(res, res, 3), mask.reshape(res, res), it=6)

    r_vals = np.full(len(P), 0.62, dtype=np.float32)
    lip_zone = np.exp(-((x / 0.024) ** 2 + ((z - mz) / 0.009) ** 2))
    nose_zone = np.exp(-((x / 0.011) ** 2 + ((z - ntip.z) / 0.013) ** 2))
    r_vals -= 0.15 * lip_zone + 0.08 * nose_zone
    r_arr = np.full(res * res, 0.62, np.float32)
    r_arr[idx] = np.clip(r_vals, 0.36, 0.72)
    rimg = mu.dilate(np.repeat(r_arr.reshape(res, res, 1), 3, 2), mask.reshape(res, res), it=6)

    mat = bpy.data.materials.new("HeroSkin")
    mat.use_nodes = True
    mat.use_backface_culling = True
    nt = mat.node_tree
    bs = nt.nodes["Principled BSDF"]
    bs.inputs["Metallic"].default_value = 0.0

    ctex = nt.nodes.new("ShaderNodeTexImage")
    ctex.image = mu._save_image("HeroSkin_col", img, None, tex_dir, colorspace="sRGB")
    nt.links.new(ctex.outputs["Color"], bs.inputs["Base Color"])

    nm = nt.nodes.new("ShaderNodeNormalMap")
    ntex = nt.nodes.new("ShaderNodeTexImage")
    ntex.image = mu._save_image("HeroSkin_nrm", nimg, None, tex_dir, colorspace="Non-Color")
    nt.links.new(ntex.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], bs.inputs["Normal"])

    rtex = nt.nodes.new("ShaderNodeTexImage")
    rtex.image = mu._save_image("HeroSkin_rgh", rimg, None, tex_dir, colorspace="Non-Color")
    nt.links.new(rtex.outputs["Color"], bs.inputs["Roughness"])

    body.data.materials.clear()
    body.data.materials.append(mat)

    # 2. Eyes (1024x1024): deep dark espresso-amber iris matching reference portrait
    def eye_col(Pe, Ne, UVe):
        dx_l = Pe[:, 0] - el.x
        dx_r = Pe[:, 0] - er.x
        use_l = np.abs(dx_l) < np.abs(dx_r)
        dx = np.where(use_l, dx_l, dx_r)
        dy = Pe[:, 1] - np.where(use_l, el.y, er.y)
        dz = Pe[:, 2] - np.where(use_l, el.z, er.z)
        rad = np.sqrt(dx * dx + dz * dz)
        ang = np.arctan2(dz, dx)
        front = dy < -0.002

        sclera = np.array([0.93, 0.91, 0.89], dtype=np.float32)
        sclera_shade = mu.smoothstep(0.0055, 0.0130, rad)
        e_rgb = np.tile(sclera, (len(Pe), 1))
        e_rgb = e_rgb * (1.0 - 0.14 * sclera_shade[:, None]) + np.array([0.84, 0.72, 0.70]) * (0.14 * sclera_shade[:, None])

        iris_r = 0.0051
        pupil_r = 0.0020
        t_iris = np.clip((rad - pupil_r) / (iris_r - pupil_r), 0.0, 1.0)
        fibers = 0.5 + 0.5 * np.sin(ang * 38.0 + np.sin(ang * 11.0) * 1.4 + t_iris * 6.0)
        iris_c = np.array([0.22, 0.13, 0.08], np.float32) * (1.0 - t_iris[:, None]) + np.array([0.11, 0.065, 0.045], np.float32) * t_iris[:, None]
        iris_c += (fibers[:, None] - 0.5) * np.array([0.06, 0.04, 0.025], np.float32)
        limbal_w = mu.smoothstep(0.74, 0.96, t_iris)
        iris_c = iris_c * (1.0 - limbal_w[:, None]) + np.array([0.035, 0.028, 0.028], np.float32) * limbal_w[:, None]

        iris_blend = (1.0 - mu.smoothstep(iris_r - 0.00035, iris_r + 0.00025, rad)) * front.astype(np.float32)
        e_rgb = e_rgb * (1.0 - iris_blend[:, None]) + iris_c * iris_blend[:, None]
        pupil_blend = (1.0 - mu.smoothstep(pupil_r - 0.0002, pupil_r + 0.0002, rad)) * front.astype(np.float32)
        e_rgb = e_rgb * (1.0 - pupil_blend[:, None]) + np.array([0.015, 0.012, 0.012]) * pupil_blend[:, None]
        return e_rgb

    mu.paint_pbr(eyes, "HeroEyes", 1024, tex_dir, color_fn=eye_col, rough=0.06, metal=0.0, double=False)

    # 3. Eyelashes (512x512): crisp subtle upper lashes, very soft lower lash hint
    if eyelashes is not None:
        def lash_alpha(Pl, Nl, UVl):
            upper = Pl[:, 2] > (el.z + 0.0005)
            strands = np.clip(0.35 + 0.65 * (0.5 + 0.5 * np.sin(Pl[:, 0] * 3000.0)), 0.0, 1.0)
            tip_fade = mu.smoothstep(-0.140, -0.132, Pl[:, 1])
            return np.where(upper, strands * (0.42 + 0.45 * tip_fade), strands * 0.14 * tip_fade).astype(np.float32)

        mu.paint_pbr(
            eyelashes,
            "HeroEyelashes",
            512,
            tex_dir,
            color_fn=lambda Pl, Nl, UVl: np.tile(np.array([0.06, 0.05, 0.05], np.float32), (len(Pl), 1)),
            alpha_fn=lash_alpha,
            rough=0.45,
            metal=0.0,
            double=True,
            alpha_mode="BLEND",
        )

    # 4. Teeth & Tongue (512x512)
    if mouth_interior is not None:
        def mouth_col(Pm, Nm, UVm):
            is_tongue = (Pm[:, 1] > -0.115) & (np.abs(Pm[:, 0]) < 0.018) & (Pm[:, 2] < mz + 0.002)
            col = np.tile(np.array([0.92, 0.89, 0.83], dtype=np.float32), (len(Pm), 1))
            col[is_tongue] = np.array([0.72, 0.36, 0.38], dtype=np.float32)
            return col

        mu.paint_pbr(mouth_interior, "HeroMouthInterior", 512, tex_dir, color_fn=mouth_col, rough=0.28, double=True)
