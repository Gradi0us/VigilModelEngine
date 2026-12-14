"""Silhouette-locked Hanfu robes with Blender Cloth Physics, 4x photo-projection PBR, alpha hair cards, jade, boots & sword."""
import json
import math
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector

import hair_cards as hc
import mesh_utils as mu


def _bone_pt(arm, name, tail=False):
    b = arm.data.bones[name]
    return Vector(b.tail_local if tail else b.head_local)


def _sample_body_slice(body_verts, z_center, z_tol=0.025):
    pts = [v for v in body_verts if abs(v.z - z_center) <= z_tol and abs(v.x) < 0.22]
    if not pts:
        return Vector((0.0, 0.0, z_center)), 0.13, 0.09
    xs = [abs(p.x) for p in pts]
    y_front = min(p.y for p in pts)
    y_back = max(p.y for p in pts)
    rx = float(np.percentile(xs, 96))
    cy = 0.5 * (y_front + y_back)
    ry = 0.5 * (y_back - y_front)
    return Vector((0.0, cy, z_center)), rx, ry


def _ref_half_width_at_z(measurements, z_m, use_inner=False, fallback=0.18):
    slices = measurements.get("front", {}).get("slices", [])
    if not slices:
        return fallback
    zs = np.array([s["z_m"] for s in slices], dtype=np.float32)
    ws = np.array([s["inner_w_m"] if use_inner else s["w_m"] for s in slices], dtype=np.float32)
    return float(0.5 * np.interp(z_m, zs, ws))


def _build_tube_around_bone_segment(name, p0, p1, r0, r1, rings=12, seg=24, flare_fn=None):
    axis = (p1 - p0).normalized()
    ref = Vector((0.0, -1.0, 0.0))
    if abs(axis.dot(ref)) > 0.92:
        ref = Vector((1.0, 0.0, 0.0))
    side = axis.cross(ref).normalized()
    nrm = side.cross(axis).normalized()
    rows = []
    for i in range(rings):
        t = i / max(rings - 1, 1)
        c = p0.lerp(p1, t)
        r = r0 + (r1 - r0) * t
        if flare_fn is not None:
            r = flare_fn(t, r)
        ring = []
        for j in range(seg):
            th = 2.0 * math.pi * j / seg
            fold = 1.0 + 0.028 * math.sin(th * 6.0 + t * 3.0) * (1.0 - t * 0.4)
            ring.append(c + (side * math.cos(th) + nrm * math.sin(th)) * (r * fold))
        rows.append(ring)
    return mu.loft_grid(name, rows, closed_u=True, shade_smooth=True)


def _run_cloth_simulation(cloth_objs, waist_z, ankle_z):
    """Run fast Blender Cloth Physics simulation with waist Pin + smooth leg collider, then bake."""
    scene = bpy.context.scene
    # Create smooth internal hip/leg collision proxy so cloth drapes cleanly without folding inward
    col_rows = []
    for i in range(12):
        t = i / 11.0
        cz = waist_z * (1.0 - t) + (ankle_z + 0.05) * t
        rx = 0.115 * (1.0 - 0.18 * t)
        ry = 0.088 * (1.0 - 0.16 * t)
        col_rows.append(
            [Vector((rx * math.cos(2 * math.pi * j / 20), -0.008 + ry * math.sin(2 * math.pi * j / 20), cz)) for j in range(20)]
        )
    collider = mu.loft_grid("tmp_cloth_collider", col_rows, closed_u=True, shade_smooth=True)
    col_mod = collider.modifiers.new("Collision", "COLLISION")
    collider.collision.thickness_outer = 0.012

    cloth_mods = []
    for obj in cloth_objs:
        pin_vg = obj.vertex_groups.new(name="Pin")
        for v in obj.data.vertices:
            if v.co.z >= waist_z - 0.055:
                w = min(1.0, max(0.0, (v.co.z - (waist_z - 0.055)) / 0.045))
                if w > 0.01:
                    pin_vg.add([v.index], w, "REPLACE")
        cm = obj.modifiers.new("Cloth", "CLOTH")
        s = cm.settings
        s.mass = 0.22
        s.quality = 5
        s.tension_stiffness = 15.0
        s.compression_stiffness = 15.0
        s.bending_stiffness = 0.45
        s.air_damping = 1.8
        s.vertex_group_mass = "Pin"
        cm.collision_settings.use_collision = True
        cm.collision_settings.distance_min = 0.010
        cloth_mods.append((obj, cm))

    # Step 16 frames (~0.5s sim) so gravity creates natural vertical silk pleats
    for f in range(1, 17):
        scene.frame_set(f)

    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj, cm in cloth_mods:
        eval_obj = obj.evaluated_get(depsgraph)
        baked_mesh = bpy.data.meshes.new_from_object(eval_obj, preserve_all_data_layers=True, depsgraph=depsgraph)
        old_mesh = obj.data
        baked_mesh.name = old_mesh.name
        obj.modifiers.remove(cm)
        if "Pin" in obj.vertex_groups:
            obj.vertex_groups.remove(obj.vertex_groups["Pin"])
        obj.data = baked_mesh
        bpy.data.meshes.remove(old_mesh)
        for p in obj.data.polygons:
            p.use_smooth = True

    scene.frame_set(1)
    bpy.data.objects.remove(collider, do_unlink=True)
    print(f"CLOTH_SIM_OK: baked 16 frames on {[o.name for o in cloth_objs]}")


def _build_robes_and_armor(arm, body_donor, measurements, analysis_dir, tex_dir):
    """Build silhouette-locked Hanfu robes + cloth sim + 4x photo-projected PBR."""
    body_verts = [v.co.copy() for v in body_donor.data.vertices]
    jz = measurements.get("front", {}).get("joint_z_m", {})

    waist_z = float(jz.get("left_wrist", 0.98)) + 0.145  # ~1.125m (exact sash center in ref)
    chest_z = _bone_pt(arm, "spine02").z
    neck_z = _bone_pt(arm, "neck01").z
    pelvis_z = _bone_pt(arm, "pelvis.L").z
    ankle_z = float(jz.get("left_ankle", 0.131))

    # Load 4x super-resolved front/back projection plates + DA3/DA2 normal maps + detail swatches
    ad = Path(analysis_dir)
    proj_f_rgb = mu.load_image_rgb(ad / "proj_front_inpaint.png")
    proj_b_rgb = mu.load_image_rgb(ad / "proj_back_inpaint.png")
    proj_f_nrm = mu.load_image_rgb(ad / "proj_front_normal.png")
    proj_b_nrm = mu.load_image_rgb(ad / "proj_back_normal.png")
    with open(ad / "proj_bounds.json", "r", encoding="utf-8") as f:
        proj_bounds = json.load(f)

    sw_cream = mu.load_image_rgb(ad / "swatch_cream_brocade.png")
    sw_sage = mu.load_image_rgb(ad / "swatch_sage_embroidery.png")
    sw_bracer = mu.load_image_rgb(ad / "swatch_bracer.png")

    # 1. Inner Cream Robe Torso & Crossed Collar
    slice_zs = np.linspace(pelvis_z - 0.04, neck_z + 0.015, 18)
    slices = [_sample_body_slice(body_verts, float(z)) for z in slice_zs]

    torso_rows = []
    n_seg = 36
    for idx, (ctr, rx, ry) in enumerate(slices):
        t = idx / (len(slices) - 1)
        # Keep torso silhouette slender matching inner_w_m ~ 0.257m at waist
        target_rx = _ref_half_width_at_z(measurements, float(ctr.z), use_inner=True, fallback=rx)
        rx_o = min(rx + 0.010, max(rx + 0.004, target_rx * 0.96))
        ry_o = ry + 0.010 + 0.004 * (1.0 - t)
        ring = []
        for j in range(n_seg):
            th = 2.0 * math.pi * j / n_seg
            px = ctr.x + rx_o * math.cos(th)
            py = ctr.y + ry_o * math.sin(th)
            pz = ctr.z
            if t > 0.76:
                front = max(0.0, -math.sin(th))
                pz -= 0.068 * (front ** 1.7) * ((t - 0.76) / 0.24)
            ring.append(Vector((px, py, pz)))
        torso_rows.append(ring)
    robe_torso = mu.loft_grid("robe_inner_torso", torso_rows, closed_u=True)

    # Crossed cream collar lapels
    collar_objs = []
    for side in (-1.0, 1.0):
        c_rows = []
        pts_c = mu.smooth_path(
            [
                Vector((side * 0.048, 0.020, neck_z + 0.035)),
                Vector((side * 0.060, -0.050, neck_z + 0.010)),
                Vector((side * 0.030, -0.098, neck_z - 0.065)),
                Vector((-side * 0.020, -0.106, neck_z - 0.145)),
            ],
            12,
        )
        for p in pts_c:
            c_rows.append(
                [p + Vector((side * (k / 4.0 - 0.5) * 0.020, -0.005, (k / 4.0 - 0.5) * 0.008)) for k in range(5)]
            )
        collar_objs.append(mu.loft_grid(f"collar_{side}", c_rows, solidify=0.0025))

    # 2. Inner Cream Pleated Skirt locked directly to 120-slice reference widths
    skirt_zs = np.linspace(waist_z + 0.01, ankle_z - 0.02, 26)
    _, waist_rx, waist_ry = _sample_body_slice(body_verts, waist_z)
    inner_skirt_rows = []
    for i, sz in enumerate(skirt_zs):
        t = i / (len(skirt_zs) - 1)
        ref_hw = _ref_half_width_at_z(measurements, float(sz), use_inner=(sz > 0.85), fallback=0.16)
        # Inner cream skirt sits ~10mm inside outer silhouette
        rx = max(waist_rx + 0.004, ref_hw - 0.014)
        ry = (waist_ry + 0.010) * (1.0 + 0.65 * (t ** 0.95))
        ring = []
        for j in range(44):
            th = 2.0 * math.pi * j / 44
            pleat = 1.0 + 0.022 * math.sin(th * 18.0) * (t ** 0.8)
            ring.append(Vector((rx * pleat * math.cos(th), -0.008 + ry * pleat * math.sin(th), float(sz))))
        inner_skirt_rows.append(ring)
    inner_skirt = mu.loft_grid("robe_inner_skirt", inner_skirt_rows, closed_u=True)

    # 3. Layered Sage & Winged Outer Skirt Panels (driven by exact reference widths)
    outer_skirt_parts = []
    panel_specs = [
        ("panel_front_L", -64.0, 56.0, 0.006, ankle_z - 0.01, False, 0.06),
        ("panel_front_R", -116.0, 56.0, 0.006, ankle_z - 0.01, False, -0.06),
        ("panel_side_L", -10.0, 74.0, 0.014, ankle_z + 0.05, True, 0.12),
        ("panel_side_R", -170.0, 74.0, 0.014, ankle_z + 0.05, True, -0.12),
        ("panel_back_L", 45.0, 82.0, 0.010, ankle_z - 0.02, True, 0.05),
        ("panel_back_R", 135.0, 82.0, 0.010, ankle_z - 0.02, True, -0.05),
    ]
    for pname, tc_deg, span_deg, r_off, tip_z, is_cream, slant in panel_specs:
        p_rows = []
        n_r, n_c = 22, 12
        for r in range(n_r):
            t = r / (n_r - 1)
            row = []
            for c in range(n_c):
                u = c / (n_c - 1) - 0.5
                th = math.radians(tc_deg + u * span_deg)
                end_z = tip_z + slant * u * t
                pz = (waist_z + 0.01) * (1.0 - t) + end_z * t
                ref_hw = _ref_half_width_at_z(measurements, float(pz), use_inner=(pz > 0.85), fallback=0.18)
                rx = max(waist_rx + 0.006, ref_hw - 0.004) + r_off * (0.3 + 0.7 * t)
                ry = (waist_ry + 0.014) * (1.0 + 0.68 * (t ** 0.95)) + r_off * (0.3 + 0.7 * t)
                fold = 1.0 + 0.024 * math.sin(u * 10.0 + t * 2.0) * (t ** 0.9)
                row.append(Vector((rx * fold * math.cos(th), -0.008 + ry * fold * math.sin(th), pz)))
            p_rows.append(row)
        outer_skirt_parts.append(mu.loft_grid(pname, p_rows))

    outer_skirt = mu.join_objects(outer_skirt_parts, "robe_outer_skirt_sim")

    # Run REAL Blender Cloth Physics on both skirts so gravity settles natural silk folds!
    _run_cloth_simulation([inner_skirt, outer_skirt], waist_z, ankle_z)

    robe_inner = mu.join_objects([robe_torso, *collar_objs, inner_skirt], "robe_inner")
    mu.paint_projected_pbr(
        robe_inner,
        "HeroRobeCream",
        1536,
        tex_dir,
        proj_f_rgb,
        proj_b_rgb,
        proj_f_nrm,
        proj_b_nrm,
        proj_bounds,
        side_swatch_rgb=sw_cream,
        rough=0.66,
        normal_blend=0.68,
    )

    # Sage lapels descending from neck to waist
    lapel_parts = []
    for side in (-1.0, 1.0):
        l_rows = []
        pts = mu.smooth_path(
            [
                Vector((side * 0.056, 0.014, neck_z + 0.025)),
                Vector((side * 0.078, -0.068, neck_z - 0.024)),
                Vector((side * 0.072, -0.114, chest_z + 0.075)),
                Vector((side * 0.046, -0.118, waist_z + 0.015)),
            ],
            14,
        )
        for p in pts:
            l_rows.append(
                [p + Vector((side * (k / 5.0 - 0.5) * 0.036, -0.008 - abs(k / 5.0 - 0.5) * 0.002, 0.0)) for k in range(6)]
            )
        lapel_parts.append(mu.loft_grid(f"sage_lapel_{side}", l_rows, solidify=0.002))

    robe_jade = mu.join_objects([*lapel_parts, outer_skirt], "robe_jade_layers")
    mu.paint_projected_pbr(
        robe_jade,
        "HeroRobeJade",
        2048,
        tex_dir,
        proj_f_rgb,
        proj_b_rgb,
        proj_f_nrm,
        proj_b_nrm,
        proj_bounds,
        side_swatch_rgb=sw_sage,
        rough=0.64,
        normal_blend=0.72,
    )

    # 4. Tailored Sleeveless Shoulder Vest matching exact shoulder width (0.393m)
    vest_rows = []
    vest_zs = np.linspace(chest_z - 0.02, neck_z + 0.008, 12)
    for idx, vz in enumerate(vest_zs):
        t = idx / (len(vest_zs) - 1)
        ctr, rx, ry = _sample_body_slice(body_verts, float(vz))
        ref_hw = _ref_half_width_at_z(measurements, float(vz), use_inner=False, fallback=0.19)
        rx_v = min(rx + 0.018 + 0.010 * (t ** 1.2), max(rx + 0.010, ref_hw - 0.004))
        ry_v = ry + 0.014
        row = []
        for th in np.linspace(math.radians(-42.0), math.radians(222.0), 28):
            pz = ctr.z - 0.010 * (abs(math.cos(th)) ** 2) * (t ** 2)
            row.append(Vector((ctr.x + rx_v * math.cos(th), ctr.y + ry_v * math.sin(th), pz)))
        vest_rows.append(row)
    shoulder_vest = mu.loft_grid("shoulder_vest", vest_rows, solidify=0.0025)
    mu.paint_projected_pbr(
        shoulder_vest,
        "HeroShoulderVest",
        1024,
        tex_dir,
        proj_f_rgb,
        proj_b_rgb,
        proj_f_nrm,
        proj_b_nrm,
        proj_bounds,
        side_swatch_rgb=sw_cream,
        rough=0.62,
        normal_blend=0.72,
    )

    # 5. Sleek Tailored Sleeves & Embossed Wrist Bracers
    sleeve_objs, bracer_objs = [], []
    for side in ("L", "R"):
        ua0 = _bone_pt(arm, f"upperarm01.{side}")
        el0 = _bone_pt(arm, f"lowerarm01.{side}")
        wr0 = _bone_pt(arm, f"wrist.{side}")
        mid_forearm = el0.lerp(wr0, 0.42)
        sleeve_objs.append(
            _build_tube_around_bone_segment(
                f"sleeve_{side}",
                ua0.lerp(el0, 0.02),
                mid_forearm.lerp(wr0, 0.06),
                0.056,
                0.048,
                rings=12,
                seg=24,
                flare_fn=lambda t, r: r + 0.009 * math.sin(t * math.pi),
            )
        )
        bracer_objs.append(
            _build_tube_around_bone_segment(
                f"bracer_{side}",
                mid_forearm,
                wr0.lerp(el0, 0.02),
                0.039,
                0.031,
                rings=10,
                seg=24,
                flare_fn=lambda t, r: r + 0.002 * math.sin(t * math.pi),
            )
        )
    sleeves = mu.join_objects(sleeve_objs, "sleeves")
    mu.paint_projected_pbr(
        sleeves,
        "HeroSleeves",
        1024,
        tex_dir,
        proj_f_rgb,
        proj_b_rgb,
        proj_f_nrm,
        proj_b_nrm,
        proj_bounds,
        side_swatch_rgb=sw_cream,
        rough=0.66,
        normal_blend=0.68,
    )

    bracers = mu.join_objects(bracer_objs, "bracers")
    mu.paint_projected_pbr(
        bracers,
        "HeroBracers",
        1024,
        tex_dir,
        proj_f_rgb,
        proj_b_rgb,
        proj_f_nrm,
        proj_b_nrm,
        proj_bounds,
        side_swatch_rgb=sw_bracer,
        rough=0.52,
        metal=0.05,
        normal_blend=0.78,
    )

    # 6. Waist Sash & Hanging Ribbon Ties
    sash_rows = []
    for i in range(9):
        t = i / 8.0
        sz = waist_z - 0.045 + t * 0.090
        ctr, rx, ry = _sample_body_slice(body_verts, float(sz))
        ref_hw = _ref_half_width_at_z(measurements, float(sz), use_inner=True, fallback=0.13)
        rx_s = max(rx + 0.015, ref_hw)
        ry_s = ry + 0.022
        ring = []
        for j in range(36):
            th = 2.0 * math.pi * j / 36
            wrap_ridge = 0.003 * math.sin(t * math.pi * 4.0)
            ring.append(Vector(((rx_s + wrap_ridge) * math.cos(th), ctr.y + (ry_s + wrap_ridge) * math.sin(th), sz)))
        sash_rows.append(ring)
    waist_belt = mu.loft_grid("waist_belt", sash_rows, closed_u=True)

    ribbon_objs = []
    for side in (-1.0, 1.0):
        r_pts = mu.smooth_path(
            [
                Vector((side * 0.125, -0.020, waist_z + 0.040)),
                Vector((side * 0.065, -0.108, waist_z + 0.020)),
                Vector((0.0, -0.118, waist_z)),
                Vector((-side * 0.072, -0.105, waist_z - 0.022)),
            ],
            12,
        )
        ribbon_objs.append(
            mu.loft_grid(f"waist_wrap_{side}", [[p + Vector((0.0, -0.007, (k / 4.0 - 0.5) * 0.020)) for k in range(5)] for p in r_pts], solidify=0.0025)
        )
    tie_pts = mu.smooth_path(
        [
            Vector((0.055, -0.120, waist_z - 0.01)),
            Vector((0.068, -0.142, waist_z - 0.13)),
            Vector((0.078, -0.158, waist_z - 0.26)),
            Vector((0.085, -0.172, waist_z - 0.38)),
        ],
        12,
    )
    ribbon_objs.append(
        mu.loft_grid("waist_tie", [[p + Vector(((k / 4.0 - 0.5) * 0.020, 0.0, 0.0)) for k in range(5)] for p in tie_pts], solidify=0.002)
    )
    waist_sash = mu.join_objects([waist_belt, *ribbon_objs], "waist_sash")
    mu.paint_projected_pbr(
        waist_sash,
        "HeroWaistSash",
        1024,
        tex_dir,
        proj_f_rgb,
        proj_b_rgb,
        proj_f_nrm,
        proj_b_nrm,
        proj_bounds,
        side_swatch_rgb=sw_sage,
        rough=0.58,
        normal_blend=0.72,
    )

    # 7. Jade Ornaments (Chest Pendant + Dual Waist Bi-Discs + Green Tassel)
    jade_objs = []
    neck_disc = mu.create_bi_disc(
        "jade_neck_disc",
        center=(0.0, -0.132, chest_z + 0.165),
        outer_r=0.020,
        inner_r=0.0055,
        thickness=0.006,
        tilt=(0.14, 0.0, 0.0),
    )
    jade_objs.append(neck_disc)

    cord_pts = mu.smooth_path(
        [
            Vector((-0.044, 0.010, neck_z + 0.022)),
            Vector((-0.042, -0.076, neck_z - 0.018)),
            Vector((0.0, -0.134, chest_z + 0.184)),
            Vector((0.042, -0.076, neck_z - 0.018)),
            Vector((0.044, 0.010, neck_z + 0.022)),
        ],
        20,
    )
    cord, _ = mu.hair_lock_mesh("neck_cord", cord_pts, [0.0028] * 21, thick=0.9, seg=8)
    jade_objs.append(cord)

    jade_d1 = mu.create_bi_disc(
        "jade_waist_top",
        center=(0.082, -0.142, waist_z - 0.075),
        outer_r=0.022,
        inner_r=0.007,
        thickness=0.007,
        tilt=(0.10, 0.0, -0.22),
    )
    jade_d2 = mu.create_bi_disc(
        "jade_waist_bot",
        center=(0.088, -0.155, waist_z - 0.140),
        outer_r=0.024,
        inner_r=0.008,
        thickness=0.007,
        tilt=(0.10, 0.0, -0.22),
    )
    jade_objs.extend([jade_d1, jade_d2])

    tassel_rows = []
    for i in range(10):
        t = i / 9.0
        z = waist_z - 0.168 - t * 0.21
        r = 0.0055 + 0.011 * (t ** 0.7)
        tassel_rows.append(
            [Vector((0.090 + r * math.cos(2 * math.pi * j / 16), -0.162 - t * 0.018 + r * math.sin(2 * math.pi * j / 16), z)) for j in range(16)]
        )
    jade_objs.append(mu.loft_grid("waist_tassel", tassel_rows, closed_u=True))

    jade_ornaments = mu.join_objects(jade_objs, "jade_ornaments")
    mu.paint_pbr(
        jade_ornaments,
        "HeroJade",
        1024,
        tex_dir,
        color_fn=lambda P, N, UV: np.where(
            (P[:, 2] < waist_z - 0.165)[:, None],
            np.array([0.36, 0.49, 0.39], np.float32) + 0.04 * np.sin(UV[:, 0] * 120.0)[:, None],
            np.where(
                (P[:, 2] > chest_z + 0.195)[:, None],
                np.array([0.16, 0.20, 0.17], np.float32),
                np.array([0.55, 0.75, 0.59], np.float32) + mu.fbm3(P, 42.0, 3, 6.2)[:, None] * np.array([0.05, 0.06, 0.04], np.float32),
            ),
        ),
        rough=0.22,
        metal=0.04,
        double=True,
    )

    # 8. Sleek Embroidered Ancient Boots (narrow silhouette matching reference)
    boot_objs = []
    for side in ("L", "R"):
        ank = _bone_pt(arm, f"foot.{side}")
        cx = ank.x
        half_w = 0.048
        fwd_len = 0.168
        bwd_len = 0.056
        b_rows = []
        for i in range(16):
            t = i / 15.0
            z = 0.25 * (1.0 - t) + 0.0 * t
            rx = half_w - 0.004 * math.sin(t * math.pi * 0.7)
            ry_f = 0.050 + (fwd_len - 0.050) * (t ** 0.78)
            ry_b = 0.052 + (bwd_len - 0.052) * (t ** 0.85)
            ring = []
            for j in range(28):
                th = 2.0 * math.pi * j / 28
                ry = ry_f if math.sin(th) < 0 else ry_b
                z_up = 0.012 * max(0.0, -math.sin(th)) * (t ** 3)
                ring.append(Vector((cx + rx * math.cos(th), ank.y + ry * math.sin(th), z + z_up)))
            b_rows.append(ring)
        boot_objs.append(mu.loft_grid(f"boot_{side}", b_rows, closed_u=True))
    boots = mu.join_objects(boot_objs, "boots")
    mu.paint_projected_pbr(
        boots,
        "HeroBoots",
        512,
        tex_dir,
        proj_f_rgb,
        proj_b_rgb,
        proj_f_nrm,
        proj_b_nrm,
        proj_bounds,
        side_swatch_rgb=sw_cream,
        rough=0.62,
        normal_blend=0.65,
    )

    return {
        "robe_inner": robe_inner,
        "robe_jade_layers": robe_jade,
        "shoulder_vest": shoulder_vest,
        "sleeves": sleeves,
        "bracers": bracers,
        "waist_sash": waist_sash,
        "jade_ornaments": jade_ornaments,
        "boots": boots,
        "waist_z": waist_z,
        "ankle_z": ankle_z,
    }


def _build_sword(arm, tex_dir):
    wr_r = _bone_pt(arm, "wrist.R")
    palm_r = _bone_pt(arm, "metacarpal3.R", tail=True)
    grip_center = wr_r.lerp(palm_r, 0.72) + Vector((0.008, -0.014, -0.016))
    dir_blade = Vector((-0.18, -0.22, -0.96)).normalized()
    side_v = dir_blade.cross(Vector((0.0, 1.0, 0.0))).normalized()
    flat_v = side_v.cross(dir_blade).normalized()

    def build_blade_section(pts_profile):
        rows = []
        for s_t, w, th in pts_profile:
            c = grip_center + dir_blade * s_t
            rows.append([c + side_v * w, c + flat_v * th, c - side_v * w, c - flat_v * th])
        return mu.loft_grid("sword_blade_part", rows, closed_u=True, shade_smooth=False)

    blade = build_blade_section([(0.08, 0.018, 0.005), (0.28, 0.017, 0.0046), (0.58, 0.014, 0.004), (0.84, 0.010, 0.003), (0.96, 0.001, 0.0008)])
    hilt_rows = [
        [
            grip_center + dir_blade * (-0.095 + (i / 9.0) * 0.160)
            + (side_v * math.cos(2 * math.pi * j / 12) + flat_v * math.sin(2 * math.pi * j / 12)) * (0.011 + 0.001 * math.sin(i * 2.0))
            for j in range(12)
        ]
        for i in range(10)
    ]
    hilt = mu.loft_grid("sword_hilt", hilt_rows, closed_u=True)
    guard_rows = [
        [
            grip_center + dir_blade * (0.065 + (i / 6.0) * 0.026)
            + side_v * ((0.042 * math.sin(i / 6.0 * math.pi) + 0.016) * math.cos(2 * math.pi * j / 16))
            + flat_v * ((0.011 * math.sin(i / 6.0 * math.pi) + 0.006) * math.sin(2 * math.pi * j / 16))
            for j in range(16)
        ]
        for i in range(7)
    ]
    guard = mu.loft_grid("sword_guard", guard_rows, closed_u=True)
    pommel_rows = [
        [
            grip_center + dir_blade * (-0.112 + (i / 5.0) * 0.022)
            + (side_v * math.cos(2 * math.pi * j / 12) + flat_v * math.sin(2 * math.pi * j / 12)) * (0.014 * math.sin(i / 5.0 * math.pi) + 0.006)
            for j in range(12)
        ]
        for i in range(6)
    ]
    pommel = mu.loft_grid("sword_pommel", pommel_rows, closed_u=True)

    sword_mesh = mu.join_objects([blade, hilt, guard, pommel], "sword_mesh")
    mu.uv_smart_project(sword_mesh, angle=55.0, margin=0.02)

    def sword_col(P, N, UV):
        rel = P - np.array([grip_center.x, grip_center.y, grip_center.z], np.float32)
        d = rel @ np.array([dir_blade.x, dir_blade.y, dir_blade.z], np.float32)
        dist_center = np.linalg.norm(rel - d[:, None] * np.array([dir_blade.x, dir_blade.y, dir_blade.z], np.float32), axis=1)
        col = np.tile(np.array([0.74, 0.78, 0.79], np.float32), (len(P), 1))
        col[(d > -0.092) & (d < 0.064)] = np.array([0.28, 0.36, 0.30], np.float32)
        col[(d >= 0.09) & (d < 0.90) & (dist_center < 0.006)] = np.array([0.48, 0.72, 0.56], np.float32)
        return col

    mu.paint_pbr(sword_mesh, "HeroSword", 1024, tex_dir, color_fn=sword_col, rough=0.22, metal=0.72, double=True)

    pommel_end = grip_center + dir_blade * (-0.114)
    t_rows = [
        [pommel_end + Vector(((0.0038 + 0.0068 * ((i / 9.0) ** 0.75)) * math.cos(2 * math.pi * j / 12), (0.0038 + 0.0068 * ((i / 9.0) ** 0.75)) * math.sin(2 * math.pi * j / 12), -(i / 9.0) * 0.16)) for j in range(12)]
        for i in range(10)
    ]
    sword_tassel = mu.loft_grid("sword_tassel", t_rows, closed_u=True)
    mu.paint_pbr(sword_tassel, "HeroSwordTassel", 256, tex_dir, color_fn=lambda P, N, UV: np.tile(np.array([0.38, 0.53, 0.41], np.float32), (len(P), 1)), rough=0.62, double=True)

    return {"sword_mesh": sword_mesh, "sword_tassel": sword_tassel, "grip_center": grip_center, "dir_blade": dir_blade, "pommel_end": pommel_end}


def build_all_outfit_and_hair(arm, body_donor, landmarks, measurements, analysis_dir, tex_dir):
    hair_info = hc.build_alpha_hair_cards(arm, body_donor, landmarks, measurements, tex_dir)
    robe_info = _build_robes_and_armor(arm, body_donor, measurements, analysis_dir, tex_dir)
    sword_info = _build_sword(arm, tex_dir)
    return {**hair_info, **robe_info, **sword_info}
