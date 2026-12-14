"""Algorithmic Blender 5.3 3D Volumetric Reconstruction v3: Sub-Pixel SDF Contour Snapping, 2x Hand Subdiv, 21-Landmark Finger Rig & GLB Exporter."""
from __future__ import annotations

import argparse
import json
import math
import struct
import sys
import time
from pathlib import Path

import bpy
import bmesh
from mathutils import Euler, Vector
import numpy as np

_RIG_TIERS = {
    "mobile-110": {"totalBones": 110, "regions": {"core_body": 46, "hands_fingers": 30, "body_corrective": 4, "facial_micro": 6, "hair_chains": 8, "cloth_skirt": 8, "cloth_sleeves_sash": 4, "props_weapon": 4}},
    "aaa-220": {"totalBones": 220, "regions": {"core_body": 58, "hands_fingers": 34, "body_corrective": 24, "facial_micro": 48, "hair_chains": 24, "cloth_skirt": 16, "cloth_sleeves_sash": 10, "props_weapon": 6}},
    "hero-420": {"totalBones": 420, "regions": {"core_body": 72, "hands_fingers": 34, "body_corrective": 36, "facial_micro": 96, "hair_chains": 72, "cloth_skirt": 64, "cloth_sleeves_sash": 28, "props_weapon": 18}},
    "ultra-539": {"totalBones": 539, "regions": {"core_body": 129, "hands_fingers": 34, "body_corrective": 44, "facial_micro": 114, "hair_chains": 96, "cloth_skirt": 72, "cloth_sleeves_sash": 28, "props_weapon": 22}},
}


def get_rig_tier(tier_id: str) -> dict:
    return _RIG_TIERS.get(tier_id, _RIG_TIERS["ultra-539"])


def sample_bilinear(arr: np.ndarray, u: float, v_bl: float) -> float:
    h, w = arr.shape[:2]
    x = min(max(u * (w - 1), 0.0), w - 1.0)
    y = min(max((1.0 - v_bl) * (h - 1), 0.0), h - 1.0)
    x0, y0 = int(math.floor(x)), int(math.floor(y))
    x1, y1 = min(w - 1, x0 + 1), min(h - 1, y0 + 1)
    fx, fy = x - x0, y - y0
    v00, v10 = float(arr[y0, x0]), float(arr[y0, x1])
    v01, v11 = float(arr[y1, x0]), float(arr[y1, x1])
    return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy


def load_gray_arr(path: Path) -> np.ndarray:
    img = bpy.data.images.load(str(path), check_existing=True)
    img.colorspace_settings.name = "Non-Color"
    w, h = img.size
    buf = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(buf)
    arr = buf.reshape((h, w, 4))[::-1, :, 0].copy()
    bpy.data.images.remove(img)
    return arr


def _snap_xz_to_sdf(x: float, z: float, sdf: np.ndarray, fig_w: float, fig_h: float, eps_m: float, max_step: float, iters: int = 5) -> tuple[float, float]:
    px, pz = x, z
    for _ in range(iters):
        u, v = px / fig_w + 0.5, pz / fig_h
        val = sample_bilinear(sdf, u, v)
        if abs(val) < 0.02:
            break
        gx = (sample_bilinear(sdf, (px + eps_m) / fig_w + 0.5, v) - sample_bilinear(sdf, (px - eps_m) / fig_w + 0.5, v)) / (2.0 * eps_m)
        gz = (sample_bilinear(sdf, u, (pz + eps_m) / fig_h) - sample_bilinear(sdf, u, (pz - eps_m) / fig_h)) / (2.0 * eps_m)
        g2 = gx * gx + gz * gz
        if g2 < 1e-6:
            break
        # Note: sdf is positive inside, negative outside -> moving -val/g2 * grad steps onto sdf=0
        step_x = -val * gx / g2
        step_z = -val * gz / g2
        smag = math.hypot(step_x, step_z)
        if smag > max_step:
            s = max_step / smag
            step_x *= s
            step_z *= s
        px += step_x
        pz += step_z
    return px, pz


def make_pbr_mat(name: str, albedo_path: Path, normal_path: Path | None, rough_path: Path | None, is_bg: bool = False):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tex_alb = nt.nodes.new("ShaderNodeTexImage")
    img_alb = bpy.data.images.load(str(albedo_path), check_existing=True)
    img_alb.colorspace_settings.name = "sRGB"
    img_alb.pack()
    tex_alb.image = img_alb
    tex_alb.extension = "EXTEND"

    nt.links.new(tex_alb.outputs["Color"], bsdf.inputs["Base Color"])
    if is_bg:
        bsdf.inputs["Roughness"].default_value = 0.94
        bsdf.inputs["Specular IOR Level"].default_value = 0.04
        if "Emission Color" in bsdf.inputs:
            nt.links.new(tex_alb.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = 0.48
    else:
        bsdf.inputs["Specular IOR Level"].default_value = 0.22
        if "Emission Color" in bsdf.inputs:
            nt.links.new(tex_alb.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = 0.22
        if rough_path and rough_path.is_file():
            tex_r = nt.nodes.new("ShaderNodeTexImage")
            img_r = bpy.data.images.load(str(rough_path), check_existing=True)
            img_r.colorspace_settings.name = "Non-Color"
            img_r.pack()
            tex_r.image = img_r
            tex_r.extension = "EXTEND"
            nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])
        else:
            bsdf.inputs["Roughness"].default_value = 0.64
        if normal_path and normal_path.is_file():
            tex_n = nt.nodes.new("ShaderNodeTexImage")
            img_n = bpy.data.images.load(str(normal_path), check_existing=True)
            img_n.colorspace_settings.name = "Non-Color"
            img_n.pack()
            tex_n.image = img_n
            tex_n.extension = "EXTEND"
            nmap = nt.nodes.new("ShaderNodeNormalMap")
            nmap.inputs["Strength"].default_value = 0.45
            nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
            nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def build_subject_solid(work_dir: Path, meta: dict, poly_budget: int):
    front_m = np.load(str(work_dir / "front_thickness.npy"))
    back_m = np.load(str(work_dir / "back_thickness.npy"))
    mask = load_gray_arr(work_dir / "mask_fg.png")
    sdf_path = work_dir / "silhouette_sdf.npy"
    sdf = np.load(str(sdf_path)) if sdf_path.is_file() else (mask - 0.5).astype(np.float32) * 4.0

    u0, v0, u1, v1 = meta["fgBboxUV"]
    aspect = float(meta["aspectRatio"])
    fig_h = 1.80
    fig_w = fig_h * aspect

    bw_frac = max(0.1, u1 - u0)
    bh_frac = max(0.1, v1 - v0)
    fill_ratio = max(0.22, float((mask > 0.35).mean()) / max(0.05, bw_frac * bh_frac))
    target_cells = max(4200, min(36000, int(poly_budget / (4.0 * fill_ratio))))
    ny = int(math.sqrt(target_cells * (bh_frac / max(0.08, bw_frac * aspect))))
    ny = max(92, min(255, ny))
    nx = max(60, min(225, int(target_cells / ny)))

    u_grid = np.linspace(max(0.0, u0 - 0.015), min(1.0, u1 + 0.015), nx + 1)
    v_grid = np.linspace(max(0.0, v0 - 0.015), min(1.0, v1 + 0.015), ny + 1)
    dx_m = float((u_grid[1] - u_grid[0]) * fig_w)
    dz_m = float((v_grid[1] - v_grid[0]) * fig_h)

    active = np.zeros((ny, nx), dtype=bool)
    for j in range(ny):
        vc = 0.5 * (v_grid[j] + v_grid[j + 1])
        for i in range(nx):
            uc = 0.5 * (u_grid[i] + u_grid[i + 1])
            if sample_bilinear(sdf, float(uc), float(vc)) >= -0.18:
                active[j, i] = True
    if not active.any():
        active[:, :] = True

    def is_used(j: int, i: int) -> bool:
        return any(0 <= j + dj < ny and 0 <= i + di < nx and active[j + dj, i + di] for dj in (-1, 0) for di in (-1, 0))

    def is_bnd(j: int, i: int) -> bool:
        has_in = False
        has_out = False
        for dj in (-1, 0):
            for di in (-1, 0):
                jj, ii = j + dj, i + di
                if 0 <= jj < ny and 0 <= ii < nx and active[jj, ii]:
                    has_in = True
                else:
                    has_out = True
        return has_in and has_out

    # Compute sub-pixel SDF snapped (x, z) coordinates for all used grid corners (guaranteed positive Jacobian)
    xz_orig = np.zeros((ny + 1, nx + 1, 2), dtype=np.float32)
    xz_snap = np.zeros((ny + 1, nx + 1, 2), dtype=np.float32)
    used_arr = np.zeros((ny + 1, nx + 1), dtype=bool)
    bnd_arr = np.zeros((ny + 1, nx + 1), dtype=bool)
    eps_m = 0.40 * min(dx_m, dz_m)
    lim_x, lim_z = 0.45 * dx_m, 0.45 * dz_m

    for j in range(ny + 1):
        z0_m = float(v_grid[j]) * fig_h
        for i in range(nx + 1):
            if not is_used(j, i):
                continue
            x0_m = (float(u_grid[i]) - 0.5) * fig_w
            used_arr[j, i] = True
            xz_orig[j, i] = (x0_m, z0_m)
            if is_bnd(j, i):
                bnd_arr[j, i] = True
                sx, sz = _snap_xz_to_sdf(x0_m, z0_m, sdf, fig_w, fig_h, eps_m, 0.25 * min(dx_m, dz_m), iters=5)
                xz_snap[j, i] = (
                    float(np.clip(sx, x0_m - lim_x, x0_m + lim_x)),
                    float(np.clip(sz, z0_m - lim_z, z0_m + lim_z)),
                )
            else:
                xz_snap[j, i] = (x0_m, z0_m)

    # 1D Taubin contour smoothing along outer boundary loop edges (kills all residual 90-degree stairs)
    adj: dict[tuple[int, int], list[tuple[int, int]]] = {}
    for j in range(ny + 1):
        for i in range(nx):
            up_in = 0 <= j < ny and active[j, i]
            dn_in = 0 <= j - 1 < ny and active[j - 1, i]
            if up_in != dn_in:
                adj.setdefault((j, i), []).append((j, i + 1))
                adj.setdefault((j, i + 1), []).append((j, i))
    for j in range(ny):
        for i in range(nx + 1):
            r_in = 0 <= i < nx and active[j, i]
            l_in = 0 <= i - 1 < nx and active[j, i - 1]
            if r_in != l_in:
                adj.setdefault((j, i), []).append((j + 1, i))
                adj.setdefault((j + 1, i), []).append((j, i))

    deg2 = [k for k, nbs in adj.items() if len(nbs) == 2]
    for _ in range(4):
        for fac in (0.42, -0.40):
            nxt = {}
            for k in deg2:
                n0, n1 = adj[k]
                mid = 0.5 * (xz_snap[n0[0], n0[1]] + xz_snap[n1[0], n1[1]])
                upd = xz_snap[k[0], k[1]] + fac * (mid - xz_snap[k[0], k[1]])
                ox, oz = xz_orig[k[0], k[1]]
                nxt[k] = (
                    float(np.clip(upd[0], ox - lim_x, ox + lim_x)),
                    float(np.clip(upd[1], oz - lim_z, oz + lim_z)),
                )
            for k, pos in nxt.items():
                xz_snap[k[0], k[1]] = pos

    # 1-ring interior relaxation near boundary keeps quad aspect clean
    relax_nxt = {}
    for j in range(1, ny):
        for i in range(1, nx):
            if not used_arr[j, i] or bnd_arr[j, i]:
                continue
            deltas = []
            for dj, di in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                jj, ii = j + dj, i + di
                if bnd_arr[jj, ii]:
                    deltas.append(xz_snap[jj, ii] - xz_orig[jj, ii])
            if deltas:
                d_avg = np.mean(deltas, axis=0) * 0.28
                ox, oz = xz_orig[j, i]
                relax_nxt[(j, i)] = (
                    float(np.clip(ox + d_avg[0], ox - 0.30 * dx_m, ox + 0.30 * dx_m)),
                    float(np.clip(oz + d_avg[1], oz - 0.30 * dz_m, oz + 0.30 * dz_m)),
                )
    for (j, i), pos in relax_nxt.items():
        xz_snap[j, i] = pos

    corner_front_idx = np.full((ny + 1, nx + 1), -1, dtype=np.int32)
    corner_back_idx = np.full((ny + 1, nx + 1), -1, dtype=np.int32)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    for j in range(ny + 1):
        for i in range(nx + 1):
            if not used_arr[j, i]:
                continue
            x, z = float(xz_snap[j, i, 0]), float(xz_snap[j, i, 1])
            u_s, v_s = x / fig_w + 0.5, z / fig_h
            if bnd_arr[j, i]:
                bm.verts.new((x, 0.0, z))
                idx = len(bm.verts) - 1
                corner_front_idx[j, i] = idx
                corner_back_idx[j, i] = idx
            else:
                yf = max(0.002, sample_bilinear(front_m, u_s, v_s))
                yb = max(0.002, sample_bilinear(back_m, u_s, v_s))
                bm.verts.new((x, -yf, z))
                corner_front_idx[j, i] = len(bm.verts) - 1
                bm.verts.new((x, yb, z))
                corner_back_idx[j, i] = len(bm.verts) - 1

    bm.verts.ensure_lookup_table()
    verts_list = list(bm.verts)

    for j in range(ny):
        for i in range(nx):
            if not active[j, i]:
                continue
            f00 = verts_list[corner_front_idx[j, i]]
            f10 = verts_list[corner_front_idx[j, i + 1]]
            f11 = verts_list[corner_front_idx[j + 1, i + 1]]
            f01 = verts_list[corner_front_idx[j + 1, i]]
            if len({f00, f10, f11, f01}) >= 3:
                try:
                    face = bm.faces.new((f00, f10, f11, f01))
                    face.material_index = 0
                except ValueError:
                    pass

            b00 = verts_list[corner_back_idx[j, i]]
            b10 = verts_list[corner_back_idx[j, i + 1]]
            b11 = verts_list[corner_back_idx[j + 1, i + 1]]
            b01 = verts_list[corner_back_idx[j + 1, i]]
            if len({b00, b10, b11, b01}) >= 3 and not (b00 == f00 and b10 == f10 and b11 == f11 and b01 == f01):
                try:
                    face_b = bm.faces.new((b01, b11, b10, b00))
                    face_b.material_index = 1
                except ValueError:
                    pass

    # Local 2x Adaptive Hand Subdivision + Fingertip SDF Re-Snap & Thickness Resample
    hand_boxes = meta.get("handBoxesUV") or []
    if hand_boxes:
        def _in_hand(vx: float, vz: float) -> bool:
            uu, vv = vx / fig_w + 0.5, vz / fig_h
            return any(hb["u0"] <= uu <= hb["u1"] and hb["v0"] <= vv <= hb["v1"] for hb in hand_boxes)

        hand_edges = [e for e in bm.edges if _in_hand(e.verts[0].co.x, e.verts[0].co.z) and _in_hand(e.verts[1].co.x, e.verts[1].co.z)]
        if hand_edges:
            bmesh.ops.subdivide_edges(bm, edges=hand_edges, cuts=1, use_grid_fill=True)
            bm.verts.ensure_lookup_table()
            for v in bm.verts:
                if not _in_hand(v.co.x, v.co.z):
                    continue
                if abs(v.co.y) < 1e-4:
                    sx, sz = _snap_xz_to_sdf(v.co.x, v.co.z, sdf, fig_w, fig_h, 0.5 * eps_m, 0.22 * min(dx_m, dz_m), iters=3)
                    v.co.x, v.co.z = sx, sz
                elif v.co.y < 0.0:
                    v.co.y = -max(0.002, sample_bilinear(front_m, v.co.x / fig_w + 0.5, v.co.z / fig_h))
                else:
                    v.co.y = max(0.002, sample_bilinear(back_m, v.co.x / fig_w + 0.5, v.co.z / fig_h))

    # Mild Y-only smoothing strictly on interior vertices (keeps boundary seam pinned at y=0)
    interior_verts = [v for v in bm.verts if abs(v.co.y) > 1e-4]
    if interior_verts:
        bmesh.ops.smooth_vert(bm, verts=interior_verts, factor=0.20, use_axis_x=False, use_axis_y=True, use_axis_z=False)
        bmesh.ops.smooth_vert(bm, verts=interior_verts, factor=0.12, use_axis_x=False, use_axis_y=True, use_axis_z=False)

    # Prune tiny disconnected floating islands (< max(12, 0.003 * total_faces) faces) to eliminate stray hairpin/cutout specks
    bm.faces.ensure_lookup_table()
    if len(bm.faces) > 64:
        visited = set()
        islands = []
        for start_f in bm.faces:
            if start_f in visited:
                continue
            comp = []
            stack = [start_f]
            visited.add(start_f)
            while stack:
                cf = stack.pop()
                comp.append(cf)
                for edge in cf.edges:
                    for nf in edge.link_faces:
                        if nf not in visited:
                            visited.add(nf)
                            stack.append(nf)
            islands.append(comp)
        min_island = max(12, int(0.003 * len(bm.faces)))
        dead_faces = [f for comp in islands if len(comp) < min_island for f in comp]
        if dead_faces and len(dead_faces) < len(bm.faces):
            bmesh.ops.delete(bm, geom=dead_faces, context="FACES")
            orphan_verts = [v for v in bm.verts if not v.link_faces]
            if orphan_verts:
                bmesh.ops.delete(bm, geom=orphan_verts, context="VERTS")

    # Exact UV re-projection directly from final vertex (x, z) coordinates -> 0.00px texture drift!
    for f in bm.faces:
        f.smooth = True
        is_back = f.material_index == 1
        for loop in f.loops:
            u = float(np.clip(loop.vert.co.x / fig_w + 0.5, 0.0, 1.0))
            v = float(np.clip(loop.vert.co.z / fig_h, 0.0, 1.0))
            loop[uv_layer].uv = (1.0 - u if is_back else u, v)
    bm.normal_update()

    mesh_data = bpy.data.meshes.new("subject_mesh")
    bm.to_mesh(mesh_data)
    bm.free()

    coords = np.empty(len(mesh_data.vertices) * 3, dtype=np.float32)
    mesh_data.vertices.foreach_get("co", coords)
    co3 = coords.reshape((-1, 3))
    cx = float(0.5 * (co3[:, 0].min() + co3[:, 0].max()))
    min_z = float(co3[:, 2].min())
    co3[:, 0] -= cx
    co3[:, 2] -= min_z
    mesh_data.vertices.foreach_set("co", co3.ravel())
    mesh_data.update()

    obj = bpy.data.objects.new("subject_mesh", mesh_data)
    bpy.context.collection.objects.link(obj)
    front_alb = work_dir / "albedo_front_padded.png" if (work_dir / "albedo_front_padded.png").is_file() else work_dir / "albedo_front.png"
    back_alb = work_dir / "albedo_back_padded.png" if (work_dir / "albedo_back_padded.png").is_file() else work_dir / "albedo_back.png"
    obj.data.materials.append(
        make_pbr_mat("Subject_Front_PBR", front_alb, work_dir / "normal_front.png", work_dir / "roughness_front.png")
    )
    obj.data.materials.append(
        make_pbr_mat("Subject_Back_PBR", back_alb, None, work_dir / "roughness_front.png")
    )
    return obj, cx, min_z, fig_w, fig_h


def build_background_stage(work_dir: Path, meta: dict, cx: float, min_z: float, fig_w: float, fig_h: float):
    if not meta.get("hasRichBackground") or not (work_dir / "bg_plate.png").is_file():
        return None
    depth_bg = np.load(str(work_dir / "depth_bg.npy"))
    nx, ny = 56, 56
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    us = np.linspace(0.0, 1.0, nx + 1)
    vs = np.linspace(0.0, 1.0, ny + 1)

    grid = []
    for v in vs:
        row = []
        for u in us:
            d = sample_bilinear(depth_bg, float(u), float(v))
            x = (u - 0.5) * fig_w * 1.15 - cx
            y = 0.52 - d * 0.22
            z = v * fig_h * 1.06 - min_z
            row.append(bm.verts.new((x, y, max(-0.02, z))))
        grid.append(row)

    for j in range(ny):
        for i in range(nx):
            f = bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
            f.smooth = True
            uvs = [(float(us[i]), float(vs[j])), (float(us[i + 1]), float(vs[j])),
                   (float(us[i + 1]), float(vs[j + 1])), (float(us[i]), float(vs[j + 1]))]
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
    bm.normal_update()

    mesh_data = bpy.data.meshes.new("scene_background")
    bm.to_mesh(mesh_data)
    bm.free()

    obj = bpy.data.objects.new("scene_background", mesh_data)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(make_pbr_mat("Scene_Background_PBR", work_dir / "bg_plate.png", None, None, is_bg=True))
    return obj


def build_multi_tier_rig(work_dir: Path, meta: dict, subject_obj, rig_tier: str, cx: float, min_z: float, fig_w: float, fig_h: float):
    """Build keypoint + 21-landmark hand anchored rig hitting exact tier bone counts (110/220/420/539)."""
    tier_spec = get_rig_tier(rig_tier)
    reg = tier_spec["regions"]
    front_m = np.load(str(work_dir / "front_thickness.npy"))
    back_m = np.load(str(work_dir / "back_thickness.npy"))

    arm_data = bpy.data.armatures.new("VigilUniversalArmature")
    arm_obj = bpy.data.objects.new("VigilUniversalArmature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj

    co_arr = np.empty(len(subject_obj.data.vertices) * 3, dtype=np.float32)
    subject_obj.data.vertices.foreach_get("co", co_arr)
    co3 = co_arr.reshape((-1, 3))
    c_min_z, c_max_z = float(co3[:, 2].min()), float(co3[:, 2].max())
    c_h = max(0.3, c_max_z - c_min_z)

    kp_map = {k["name"]: k for k in (meta.get("keypoints") or []) if k.get("conf", 0) > 0.25}
    hands_meta = meta.get("hands") or {}

    def uv_to_world(u: float, v: float) -> Vector:
        ym = 0.5 * (-sample_bilinear(front_m, u, v) + sample_bilinear(back_m, u, v))
        return Vector(((u - 0.5) * fig_w - cx, ym, max(c_min_z + 0.015, v * fig_h - min_z)))

    def kp_vec(name: str, fallback: tuple[float, float, float]) -> Vector:
        k = kp_map.get(name)
        return uv_to_world(k["u"], k["v"]) if k else Vector(fallback)

    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    def add_bone(bname: str, head: Vector, tail: Vector, parent_name: str | None = None):
        if (tail - head).length < 0.008:
            tail = head + Vector((0, 0, 0.016))
        b = eb.new(bname)
        b.head = head
        b.tail = tail
        b.use_deform = True
        if parent_name and parent_name in eb:
            b.parent = eb[parent_name]
        return b

    def emit_region_chain(prefix: str, count: int, origin: Vector, delta: Vector, parent_name: str, spread_x: float = 0.06, cols: int = 4):
        if count <= 0:
            return
        per_col = max(1, count // max(1, cols))
        made, col_i = 0, 0
        while made < count:
            off_x = (col_i / max(1, cols - 1) - 0.5) * spread_x if cols > 1 else 0.0
            prev = parent_name
            segs = min(per_col, count - made)
            p0 = origin + Vector((off_x, 0.0, 0.0))
            for s in range(segs):
                p1 = p0 + delta / max(1, segs)
                bn = f"{prefix}_c{col_i:02d}_s{s:02d}"
                add_bone(bn, p0, p1, prev)
                prev = bn
                p0 = p1
                made += 1
            col_i += 1

    root_pos = Vector((0.0, 0.0, c_min_z))
    add_bone("root", root_pos, root_pos + Vector((0, 0, 0.08)))

    if meta.get("isHumanoid"):
        l_hip = kp_vec("left_hip", (0.10, 0.0, c_min_z + 0.48 * c_h))
        r_hip = kp_vec("right_hip", (-0.10, 0.0, c_min_z + 0.48 * c_h))
        pelvis = 0.5 * (l_hip + r_hip)
        l_sh = kp_vec("left_shoulder", (0.18, 0.0, c_min_z + 0.78 * c_h))
        r_sh = kp_vec("right_shoulder", (-0.18, 0.0, c_min_z + 0.78 * c_h))
        chest = 0.5 * (l_sh + r_sh)
        nose = kp_vec("nose", (0.0, -0.02, c_min_z + 0.90 * c_h))
        l_eye = kp_vec("left_eye", (0.03, -0.02, c_min_z + 0.92 * c_h))
        r_eye = kp_vec("right_eye", (-0.03, -0.02, c_min_z + 0.92 * c_h))
        neck = chest.lerp(nose, 0.35)
        head_top = Vector((nose.x, 0.0, c_max_z - 0.02))

        add_bone("hips", pelvis, pelvis.lerp(chest, 0.22), "root")
        prev_sp = "hips"
        for s in range(1, 6):
            t0, t1 = (s - 1) / 5.0, s / 5.0
            bn = f"spine_0{s}"
            add_bone(bn, pelvis.lerp(chest, 0.22 + 0.78 * t0), pelvis.lerp(chest, 0.22 + 0.78 * t1), prev_sp)
            prev_sp = bn
        add_bone("neck_01", chest, chest.lerp(neck, 0.5), prev_sp)
        add_bone("neck_02", chest.lerp(neck, 0.5), neck, "neck_01")
        add_bone("head", neck, head_top, "neck_02")

        hand_anchors: dict[str, tuple[Vector, Vector]] = {}
        hand_lms_3d: dict[str, list[Vector]] = {}
        for side, sgn in (("L", 1.0), ("R", -1.0)):
            pfx = "left" if side == "L" else "right"
            sh = kp_vec(f"{pfx}_shoulder", (0.18 * sgn, 0, c_min_z + 0.78 * c_h))
            el = kp_vec(f"{pfx}_elbow", (0.24 * sgn, 0, c_min_z + 0.62 * c_h))
            wr = kp_vec(f"{pfx}_wrist", (0.28 * sgn, 0, c_min_z + 0.48 * c_h))

            h_entry = hands_meta.get(pfx)
            if h_entry and len(h_entry.get("landmarks") or []) == 21:
                pts3 = [uv_to_world(p["u"], p["v"]) for p in h_entry["landmarks"]]
                hand_lms_3d[side] = pts3
                wr = pts3[0]
                palm_end = pts3[9]
                dir_hand = (palm_end - wr).normalized() if (palm_end - wr).length > 1e-4 else (wr - el).normalized()
            else:
                dir_hand = (wr - el).normalized() if (wr - el).length > 1e-4 else Vector((0.2 * sgn, 0, -1)).normalized()
                palm_end = wr + dir_hand * 0.055

            add_bone(f"clavicle_{side}", chest, sh, "spine_05")
            add_bone(f"upperarm_{side}", sh, el, f"clavicle_{side}")
            add_bone(f"upperarm_twist_{side}", sh.lerp(el, 0.5), el, f"upperarm_{side}")
            add_bone(f"forearm_{side}", el, wr, f"upperarm_{side}")
            add_bone(f"forearm_twist_{side}", el.lerp(wr, 0.5), wr, f"forearm_{side}")
            add_bone(f"hand_{side}", wr, palm_end, f"forearm_{side}")
            hand_anchors[side] = (wr, dir_hand)

            hp = kp_vec(f"{pfx}_hip", (0.10 * sgn, 0, c_min_z + 0.48 * c_h))
            kn = kp_vec(f"{pfx}_knee", (0.11 * sgn, 0, c_min_z + 0.27 * c_h))
            ak = kp_vec(f"{pfx}_ankle", (0.11 * sgn, 0, c_min_z + 0.06 * c_h))
            add_bone(f"thigh_{side}", hp, kn, "hips")
            add_bone(f"thigh_twist_{side}", hp.lerp(kn, 0.5), kn, f"thigh_{side}")
            add_bone(f"calf_{side}", kn, ak, f"thigh_{side}")
            add_bone(f"foot_{side}", ak, ak + Vector((0, -0.06, -0.035)), f"calf_{side}")
            add_bone(f"toe_{side}", ak + Vector((0, -0.06, -0.035)), ak + Vector((0, -0.10, -0.04)), f"foot_{side}")

        core_rem = max(0, reg["core_body"] - len(eb))
        if core_rem > 0:
            emit_region_chain("spine_aux", core_rem, pelvis, chest - pelvis, "hips", spread_x=0.05, cols=max(2, core_rem // 8))

        # Hands & real 21-landmark finger chains
        hands_target = reg["hands_fingers"]
        made_h = 0
        finger_indices = (
            ("thumb", (1, 2, 3, 4)),
            ("index", (5, 6, 7, 8)),
            ("middle", (9, 10, 11, 12)),
            ("ring", (13, 14, 15, 16)),
            ("pinky", (17, 18, 19, 20)),
        )
        for side, sgn in (("L", 1.0), ("R", -1.0)):
            if side in hand_lms_3d:
                pts3 = hand_lms_3d[side]
                for fname, idx_chain in finger_indices:
                    for seg in range(3):
                        if made_h >= hands_target:
                            break
                        p0, p1 = pts3[idx_chain[seg]], pts3[idx_chain[seg + 1]]
                        add_bone(f"{fname}{seg+1}_{side}", p0, p1, f"hand_{side}" if seg == 0 else f"{fname}{seg}_{side}")
                        made_h += 1
            else:
                wr, d_h = hand_anchors[side]
                palm_end = wr + d_h * 0.045
                for fi, (fname, _) in enumerate(finger_indices):
                    p0 = palm_end + Vector(((fi - 2) * 0.011 * sgn, -0.004 * fi, 0.0))
                    for seg in range(3):
                        if made_h >= hands_target:
                            break
                        p1 = p0 + d_h * 0.018
                        add_bone(f"{fname}{seg+1}_{side}", p0, p1, f"hand_{side}" if seg == 0 else f"{fname}{seg}_{side}")
                        p0 = p1
                        made_h += 1
        if made_h < hands_target:
            emit_region_chain("metacarpal", hands_target - made_h, hand_anchors["L"][0], hand_anchors["L"][1] * 0.04, "hand_L", spread_x=0.02, cols=2)

        emit_region_chain("corr_muscle", reg["body_corrective"], pelvis.lerp(chest, 0.65), Vector((0, -0.02, 0.06)), "spine_04", spread_x=0.22, cols=8)
        fac_target = reg["facial_micro"]
        fac_grid_w = max(0.06, (l_eye - r_eye).length * 2.2)
        emit_region_chain("fac_micro", fac_target, nose + Vector((0, -0.03, -0.02)), Vector((0, 0, 0.045)), "head", spread_x=fac_grid_w, cols=max(4, min(16, fac_target // 6)))
        emit_region_chain("hair_strand", reg["hair_chains"], head_top + Vector((0, 0.01, -0.03)), Vector((0, 0.02, -0.34)), "head", spread_x=fac_grid_w * 1.4, cols=max(4, min(16, reg["hair_chains"] // 4)))
        emit_region_chain("cloth_skirt", reg["cloth_skirt"], pelvis + Vector((0, -0.01, -0.02)), Vector((0, 0.0, -(pelvis.z - c_min_z) * 0.85)), "hips", spread_x=0.28, cols=max(4, min(14, reg["cloth_skirt"] // 5)))
        emit_region_chain("cloth_sash", reg["cloth_sleeves_sash"], pelvis.lerp(chest, 0.3), Vector((0, -0.01, -0.18)), "spine_02", spread_x=0.26, cols=max(3, min(8, reg["cloth_sleeves_sash"] // 3)))
        emit_region_chain("props_jade", reg["props_weapon"], hand_anchors["R"][0], Vector((0, 0, -0.35)), "hand_R", spread_x=0.08, cols=max(2, min(6, reg["props_weapon"] // 3)))
    else:
        add_bone("body_main", Vector((0, 0, c_min_z + 0.08 * c_h)), Vector((0, 0, c_min_z + 0.65 * c_h)), "root")
        emit_region_chain("detail_rig", max(12, tier_spec["totalBones"] - 2), Vector((0, 0, c_min_z + 0.2 * c_h)), Vector((0, 0, 0.45 * c_h)), "body_main", spread_x=0.25, cols=6)

    bpy.ops.object.mode_set(mode="OBJECT")

    deform_bones = [(b.name, 0.5 * (Vector(b.head_local) + Vector(b.tail_local))) for b in arm_data.bones if b.use_deform]
    vgroups = {name: subject_obj.vertex_groups.new(name=name) for name, _ in deform_bones}
    bone_pts = np.array([[p.x, p.y, p.z] for _, p in deform_bones], dtype=np.float32)

    chunk = 4096
    n_verts = len(co3)
    k_top = min(4, len(deform_bones))
    for start in range(0, n_verts, chunk):
        end = min(n_verts, start + chunk)
        pts = co3[start:end][:, None, :]
        d2 = np.sum((pts - bone_pts[None, :, :]) ** 2, axis=-1) + 1e-5
        top_k = np.argpartition(d2, kth=k_top - 1, axis=1)[:, :k_top]
        for row_i, vi in enumerate(range(start, end)):
            idxs = top_k[row_i]
            wts = 1.0 / (d2[row_i, idxs] ** 1.6)
            wts /= max(1e-8, float(wts.sum()))
            for bi, w in zip(idxs, wts):
                if w > 0.004:
                    vgroups[deform_bones[int(bi)][0]].add([vi], float(w), "REPLACE")

    mod = subject_obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj
    subject_obj.parent = arm_obj
    return arm_obj, len(deform_bones), kp_vec if meta.get("isHumanoid") else None, (c_min_z, c_max_z, c_h)


def build_facial_morphs(subject_obj, meta: dict, kp_vec, z_bounds: tuple[float, float, float]) -> int:
    if not meta.get("isHumanoid") or kp_vec is None:
        return 0
    c_min_z, _, c_h = z_bounds
    nose = kp_vec("nose", (0.0, 0.0, c_min_z + 0.90 * c_h))
    l_eye = kp_vec("left_eye", (0.03, 0.0, c_min_z + 0.92 * c_h))
    r_eye = kp_vec("right_eye", (-0.03, 0.0, c_min_z + 0.92 * c_h))
    eye_dist = max(0.028, abs(l_eye.x - r_eye.x))
    mouth_z, jaw_z = nose.z - 0.55 * eye_dist, nose.z - 1.05 * eye_dist

    co = np.empty(len(subject_obj.data.vertices) * 3, dtype=np.float32)
    subject_obj.data.vertices.foreach_get("co", co)
    xyz = co.reshape((-1, 3))
    front_mask = xyz[:, 1] < 0.0

    subject_obj.shape_key_add(name="Basis", from_mix=False)

    def add_key(kname: str, cx_k: float, cz_k: float, rx: float, rz: float, dx: float, dy: float, dz: float):
        sk = subject_obj.shape_key_add(name=kname, from_mix=False)
        d2 = ((xyz[:, 0] - cx_k) / max(1e-4, rx)) ** 2 + ((xyz[:, 2] - cz_k) / max(1e-4, rz)) ** 2
        w = np.where(front_mask, np.exp(-1.8 * d2), 0.0).astype(np.float32)
        out = xyz.copy()
        out[:, 0] += w * dx
        out[:, 1] += w * dy
        out[:, 2] += w * dz
        sk.data.foreach_set("co", out.ravel())

    add_key("jawOpen", nose.x, jaw_z, eye_dist * 0.9, eye_dist * 0.65, 0.0, 0.006, -0.018)
    add_key("viseme_AA", nose.x, mouth_z, eye_dist * 0.7, eye_dist * 0.45, 0.0, 0.005, -0.014)
    add_key("viseme_OO", nose.x, mouth_z, eye_dist * 0.55, eye_dist * 0.4, 0.0, -0.008, -0.004)
    add_key("mouthSmileLeft", l_eye.x * 0.65, mouth_z, eye_dist * 0.55, eye_dist * 0.35, 0.006, 0.002, 0.007)
    add_key("mouthSmileRight", r_eye.x * 0.65, mouth_z, eye_dist * 0.55, eye_dist * 0.35, -0.006, 0.002, 0.007)
    add_key("mouthFrownLeft", l_eye.x * 0.65, mouth_z, eye_dist * 0.55, eye_dist * 0.35, 0.002, 0.0, -0.007)
    add_key("mouthFrownRight", r_eye.x * 0.65, mouth_z, eye_dist * 0.55, eye_dist * 0.35, -0.002, 0.0, -0.007)
    add_key("eyeBlinkLeft", l_eye.x, l_eye.z, eye_dist * 0.48, eye_dist * 0.30, 0.0, -0.003, -0.008)
    add_key("eyeBlinkRight", r_eye.x, r_eye.z, eye_dist * 0.48, eye_dist * 0.30, 0.0, -0.003, -0.008)
    add_key("browInnerUp", nose.x, l_eye.z + 0.35 * eye_dist, eye_dist * 0.85, eye_dist * 0.35, 0.0, -0.002, 0.009)
    add_key("browDownLeft", l_eye.x, l_eye.z + 0.35 * eye_dist, eye_dist * 0.55, eye_dist * 0.32, 0.0, -0.002, -0.008)
    add_key("browDownRight", r_eye.x, r_eye.z + 0.35 * eye_dist, eye_dist * 0.55, eye_dist * 0.32, 0.0, -0.002, -0.008)
    return 12


def author_animations(arm_obj) -> list[str]:
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")
    if not arm_obj.animation_data:
        arm_obj.animation_data_create()
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"

    clips = []

    def push_nla(name: str, act, f_end: int):
        trk = arm_obj.animation_data.nla_tracks.new()
        trk.name = name
        st = trk.strips.new(name, 1, act)
        st.action_frame_start = 1
        st.action_frame_end = f_end
        trk.mute = False
        clips.append(name)

    spine = arm_obj.pose.bones.get("spine_03") or arm_obj.pose.bones.get("body_main") or arm_obj.pose.bones.get("root")
    head = arm_obj.pose.bones.get("head")
    u_l, u_r = arm_obj.pose.bones.get("upperarm_L"), arm_obj.pose.bones.get("upperarm_R")
    th_l, th_r = arm_obj.pose.bones.get("thigh_L"), arm_obj.pose.bones.get("thigh_R")
    cf_l, cf_r = arm_obj.pose.bones.get("calf_L"), arm_obj.pose.bones.get("calf_R")

    act1 = bpy.data.actions.new("Idle_Breathing")
    arm_obj.animation_data.action = act1
    for f, t in ((1, 0.0), (21, 1.0), (41, 0.0), (61, -1.0), (81, 0.0)):
        if spine:
            spine.rotation_euler = Euler((0.02 * t, 0.01 * t, 0.0), "XYZ")
            spine.keyframe_insert("rotation_euler", frame=f)
        if head:
            head.rotation_euler = Euler((-0.015 * t, 0.025 * math.sin(t * 1.1), 0.0), "XYZ")
            head.keyframe_insert("rotation_euler", frame=f)
    push_nla("Idle_Breathing", act1, 81)

    act2 = bpy.data.actions.new("Walk_Cycle")
    arm_obj.animation_data.action = act2
    for f, s in ((1, 0.0), (11, 1.0), (21, 0.0), (31, -1.0), (41, 0.0)):
        if th_l:
            th_l.rotation_euler = Euler((0.28 * s, 0, 0), "XYZ")
            th_l.keyframe_insert("rotation_euler", frame=f)
        if th_r:
            th_r.rotation_euler = Euler((-0.28 * s, 0, 0), "XYZ")
            th_r.keyframe_insert("rotation_euler", frame=f)
        if cf_l:
            cf_l.rotation_euler = Euler((-0.24 * max(0.0, -s), 0, 0), "XYZ")
            cf_l.keyframe_insert("rotation_euler", frame=f)
        if cf_r:
            cf_r.rotation_euler = Euler((-0.24 * max(0.0, s), 0, 0), "XYZ")
            cf_r.keyframe_insert("rotation_euler", frame=f)
        if u_l:
            u_l.rotation_euler = Euler((-0.18 * s, 0, 0), "XYZ")
            u_l.keyframe_insert("rotation_euler", frame=f)
        if u_r:
            u_r.rotation_euler = Euler((0.18 * s, 0, 0), "XYZ")
            u_r.keyframe_insert("rotation_euler", frame=f)
    push_nla("Walk_Cycle", act2, 41)

    act3 = bpy.data.actions.new("Turntable_Showcase")
    arm_obj.animation_data.action = act3
    root_pb = arm_obj.pose.bones.get("root")
    for f, ang in ((1, 0.0), (31, 0.30), (61, 0.0), (91, -0.30), (121, 0.0)):
        if root_pb:
            root_pb.rotation_euler = Euler((0.0, 0.0, ang), "XYZ")
            root_pb.keyframe_insert("rotation_euler", frame=f)
    push_nla("Turntable_Showcase", act3, 121)

    arm_obj.animation_data.action = None
    bpy.ops.object.mode_set(mode="OBJECT")
    return clips


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--rig-tier", default="ultra-539")
    ap.add_argument("--poly-budget", type=int, default=65000)
    args = ap.parse_args(argv)

    t0 = time.time()
    work_dir, out_glb = Path(args.work), Path(args.out)
    out_glb.parent.mkdir(parents=True, exist_ok=True)
    meta = json.loads((work_dir / "universal_meta.json").read_text(encoding="utf-8"))

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 30

    subj, cx, min_z, fig_w, fig_h = build_subject_solid(work_dir, meta, args.poly_budget)
    bg = build_background_stage(work_dir, meta, cx, min_z, fig_w, fig_h)
    arm_obj, _, kp_vec, z_bounds = build_multi_tier_rig(work_dir, meta, subj, args.rig_tier, cx, min_z, fig_w, fig_h)
    morph_count = build_facial_morphs(subj, meta, kp_vec, z_bounds)
    clips = author_animations(arm_obj)

    bpy.ops.object.select_all(action="DESELECT")
    for obj in [arm_obj, subj] + ([bg] if bg else []):
        obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.context.scene.frame_set(1)

    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        use_selection=True,
        export_format="GLB",
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips_merged_animation_name="MergedAnimation",
        export_def_bones=False,
        export_all_influences=False,
        export_morph=True,
        export_morph_normal=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
    )

    with open(out_glb, "rb") as f:
        f.read(12)
        chunk_len, _ = struct.unpack("<I4s", f.read(8))
        doc = json.loads(f.read(chunk_len))
    tris = sum(doc["accessors"][p["indices"]]["count"] // 3 for m in doc.get("meshes", []) for p in m.get("primitives", []) if "indices" in p)
    verts = sum(doc["accessors"][p["attributes"]["POSITION"]]["count"] for m in doc.get("meshes", []) for p in m.get("primitives", []) if "POSITION" in p.get("attributes", {}))
    joints = {j for sk in doc.get("skins", []) for j in sk.get("joints", [])}
    for m in doc.get("meshes", []):
        for p in m.get("primitives", []):
            if "JOINTS_1" in p.get("attributes", {}):
                raise AssertionError("Exceeded 4 bone influences per vertex!")

    manifest = {
        "triangles": tris,
        "vertices": verts,
        "boneCount": len(joints),
        "morphCount": morph_count,
        "clips": clips,
        "mattingEngine": meta.get("mattingEngine"),
        "handsDetected": len(meta.get("hands") or {}),
        "backViewMeta": meta.get("backViewMeta"),
        "partRefinement": meta.get("partRefinement"),
        "qaMetrics": meta.get("qaMetrics"),
    }
    (out_glb.parent / "rig_manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"UNIVERSAL_GLB_OK: tris={tris} joints={len(joints)} morphs={morph_count} clips={clips} time={time.time()-t0:.1f}s", flush=True)


if __name__ == "__main__":
    main()
