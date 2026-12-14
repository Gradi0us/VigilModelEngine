"""Extend MPFB2 default 163-bone rig to 539 functional deform bones, transfer/blend weights, and build ARKit shape keys."""
import json
import math
import os

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

import mesh_utils as mu


def _add_bone(eb, name, head, tail, parent_name, connected=False, category="extra", registry=None):
    if name in eb:
        return eb[name]
    h = Vector(head)
    t = Vector(tail)
    if (t - h).length < 0.006:
        t = h + Vector((0.0, -0.008, 0.002))
    b = eb.new(name)
    b.head = h
    b.tail = t
    if parent_name and parent_name in eb:
        b.parent = eb[parent_name]
        b.use_connect = connected
    b.use_deform = True
    if registry is not None:
        registry[name] = {"parent": parent_name, "category": category, "head": [round(x, 4) for x in h]}
    return b


def _normalize_top4(obj, bone_names_set):
    """Prune vertex weights to top 4 valid bones and normalize to 1.0 (required for glTF JOINTS_0)."""
    vg_names = {g.index: g.name for g in obj.vertex_groups}
    for v in obj.data.vertices:
        pairs = []
        for g in v.groups:
            nm = vg_names.get(g.group)
            if nm in bone_names_set and g.weight > 1e-5:
                pairs.append((g.group, g.weight))
        # Remove all existing memberships for this vertex
        for g in list(v.groups):
            obj.vertex_groups[g.group].remove([v.index])
        if not pairs:
            continue
        pairs.sort(key=lambda x: -x[1])
        top = pairs[:4]
        tot = sum(w for _, w in top)
        if tot <= 1e-6:
            continue
        for gidx, w in top:
            obj.vertex_groups[gidx].add([v.index], w / tot, "REPLACE")


def _blend_local_gaussian_bones(obj, arm, bone_specs, max_micro_share=0.44):
    """Absorb a capped Gaussian weight share into newly added facial/corrective bones without breaking MPFB skinning."""
    vg_map = {g.name: g.index for g in obj.vertex_groups}
    for bname, _, _ in bone_specs:
        if bname not in vg_map:
            g = obj.vertex_groups.new(name=bname)
            vg_map[bname] = g.index

    verts = obj.data.vertices
    nv = len(verts)
    co = np.empty(nv * 3, np.float32)
    verts.foreach_get("co", co)
    co = co.reshape(-1, 3)

    current = [{g.group: g.weight for g in v.groups} for v in verts]
    affinities = [{} for _ in range(nv)]

    for bname, center, radius in bone_specs:
        c = np.array([center.x, center.y, center.z], dtype=np.float32)
        d2 = np.sum((co - c) ** 2, axis=1)
        hit = np.where(d2 < (radius * radius))[0]
        if len(hit) == 0:
            continue
        sigma2 = 2.0 * ((0.45 * radius) ** 2)
        gidx = vg_map[bname]
        ws = np.exp(-d2[hit] / sigma2)
        for vi, w in zip(hit.tolist(), ws.tolist()):
            if w > 0.02:
                affinities[vi][gidx] = w

    for vi, aff in enumerate(affinities):
        if not aff:
            continue
        tot_aff = sum(aff.values())
        share = min(max_micro_share, 0.16 + 0.28 * min(1.0, tot_aff))
        base = current[vi]
        if not base:
            continue
        scaled = {g: w * (1.0 - share) for g, w in base.items()}
        for gidx, aw in aff.items():
            scaled[gidx] = scaled.get(gidx, 0.0) + share * (aw / tot_aff)
        top = sorted(scaled.items(), key=lambda kv: -kv[1])[:4]
        tot = sum(w for _, w in top)
        for g in list(verts[vi].groups):
            obj.vertex_groups[g.group].remove([vi])
        for gidx, w in top:
            if w > 1e-5:
                obj.vertex_groups[gidx].add([vi], w / tot, "REPLACE")


def _bind_armature(obj, arm):
    for m in list(obj.modifiers):
        if m.type == "ARMATURE":
            obj.modifiers.remove(m)
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm
    obj.parent = arm


def _transfer_weights_nearest(src_obj, dst_obj, arm, smooth_passes=2):
    """Transfer bone weights from body mesh onto torso/collar/vest garments via BVH nearest surface."""
    for g in list(dst_obj.vertex_groups):
        dst_obj.vertex_groups.remove(g)
    src_vg_names = {g.index: g.name for g in src_obj.vertex_groups}
    dst_vg_map = {}

    bvh = BVHTree.FromObject(src_obj, bpy.context.evaluated_depsgraph_get())
    src_verts = src_obj.data.vertices
    src_polys = src_obj.data.polygons

    weights = []
    for v in dst_obj.data.vertices:
        loc, _, face_idx, _ = bvh.find_nearest(v.co)
        wmap = {}
        if face_idx is not None:
            poly = src_polys[face_idx]
            # Inverse-distance interpolation across face vertices
            dists = []
            for svi in poly.vertices:
                d = (src_verts[svi].co - loc).length
                dists.append((svi, 1.0 / max(d, 1e-4)))
            dtot = sum(inv for _, inv in dists)
            for svi, inv in dists:
                frac = inv / dtot
                for g in src_verts[svi].groups:
                    bname = src_vg_names.get(g.group)
                    if bname:
                        wmap[bname] = wmap.get(bname, 0.0) + g.weight * frac
        weights.append(wmap)

    # Smooth across garment edges
    adj = [set() for _ in dst_obj.data.vertices]
    for e in dst_obj.data.edges:
        adj[e.vertices[0]].add(e.vertices[1])
        adj[e.vertices[1]].add(e.vertices[0])

    for _ in range(smooth_passes):
        nxt = []
        for wi, nbs in zip(weights, adj):
            if not nbs:
                nxt.append(wi)
                continue
            merged = {k: 0.65 * val for k, val in wi.items()}
            inv_n = 0.35 / len(nbs)
            for nb in nbs:
                for k, val in weights[nb].items():
                    merged[k] = merged.get(k, 0.0) + val * inv_n
            nxt.append(merged)
        weights = nxt

    for vi, wmap in enumerate(weights):
        top = sorted(wmap.items(), key=lambda kv: -kv[1])[:4]
        tot = sum(w for _, w in top)
        if tot <= 1e-6:
            continue
        for bname, w in top:
            if bname not in dst_vg_map:
                dst_vg_map[bname] = dst_obj.vertex_groups.new(name=bname)
            dst_vg_map[bname].add([vi], w / tot, "REPLACE")

    _bind_armature(dst_obj, arm)


def _skin_chain_by_bounds(obj, arm, chains, root_blend_bone=None, root_blend_z=None, extra_bones=None):
    """Skin a garment or hair mesh to multi-segment bone chains using distance-to-bone segments."""
    for g in list(obj.vertex_groups):
        obj.vertex_groups.remove(g)
    all_bones = list(chains) + list(extra_bones or [])
    segs = {
        b: (Vector(arm.data.bones[b].head_local), Vector(arm.data.bones[b].tail_local))
        for b in all_bones
        if b in arm.data.bones
    }
    vg = {b: obj.vertex_groups.new(name=b) for b in segs}
    if root_blend_bone and root_blend_bone not in vg:
        vg[root_blend_bone] = obj.vertex_groups.new(name=root_blend_bone)

    for v in obj.data.vertices:
        p = v.co
        ws = {}
        for b, (a, c) in segs.items():
            ab = c - a
            t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-8)))
            d = (p - (a + ab * t)).length
            ws[b] = 1.0 / ((d + 0.008) ** 4.2)
        best = sorted(ws.items(), key=lambda kv: -kv[1])[:4]
        tot = sum(w for _, w in best)
        final = {b: w / tot for b, w in best}
        if root_blend_bone and root_blend_z is not None:
            # Anchor top vertices cleanly to torso/waist bone
            k = max(0.0, min(1.0, (p.z - (root_blend_z - 0.06)) / 0.07))
            if k > 0.02:
                final = {b: w * (1.0 - k) for b, w in final.items()}
                final[root_blend_bone] = final.get(root_blend_bone, 0.0) + k
                top = sorted(final.items(), key=lambda kv: -kv[1])[:4]
                t2 = sum(w for _, w in top)
                final = {b: w / t2 for b, w in top}
        for b, w in final.items():
            if w > 1e-4:
                vg[b].add([v.index], w, "REPLACE")
    _bind_armature(obj, arm)


def _skin_skirt_and_torso(obj, arm, body, skirt_chains, waist_z):
    """Transfer body weights on upper torso/lapels (z >= waist_z) and bind skirt chains below waist_z."""
    _transfer_weights_nearest(body, obj, arm, smooth_passes=2)
    vg_map = {g.name: g.index for g in obj.vertex_groups}
    for b in skirt_chains:
        if b not in vg_map:
            vg_map[b] = obj.vertex_groups.new(name=b).index

    segs = {
        b: (Vector(arm.data.bones[b].head_local), Vector(arm.data.bones[b].tail_local))
        for b in skirt_chains
    }
    spine_idx = vg_map.get("spine05") or vg_map.get("pelvis.L")

    for v in obj.data.vertices:
        if v.co.z >= waist_z + 0.03:
            continue  # Keep transferred body/chest weights above waist
        p = v.co
        # Smooth blend between transferred body weight at waist and skirt chain below waist
        t_skirt = max(0.0, min(1.0, ((waist_z + 0.03) - p.z) / 0.14))
        ws = {}
        for b, (a, c) in segs.items():
            ab = c - a
            t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-8)))
            d = (p - (a + ab * t)).length
            ws[b] = 1.0 / ((d + 0.010) ** 4.0)
        best_s = sorted(ws.items(), key=lambda kv: -kv[1])[:4]
        tot_s = sum(w for _, w in best_s)
        skirt_w = {vg_map[b]: w / tot_s for b, w in best_s}

        if t_skirt < 0.99:
            old_w = {g.group: g.weight for g in v.groups}
            merged = {g: w * (1.0 - t_skirt) for g, w in old_w.items()}
            for g, w in skirt_w.items():
                merged[g] = merged.get(g, 0.0) + w * t_skirt
        else:
            merged = skirt_w

        top = sorted(merged.items(), key=lambda kv: -kv[1])[:4]
        tot = sum(w for _, w in top)
        for g in list(v.groups):
            obj.vertex_groups[g.group].remove([v.index])
        if tot > 1e-6:
            for g, w in top:
                obj.vertex_groups[g].add([v.index], w / tot, "REPLACE")
        elif spine_idx is not None:
            obj.vertex_groups[spine_idx].add([v.index], 1.0, "REPLACE")


def _skin_rigid(obj, arm, bone_name):
    for g in list(obj.vertex_groups):
        obj.vertex_groups.remove(g)
    g = obj.vertex_groups.new(name=bone_name)
    g.add([v.index for v in obj.data.vertices], 1.0, "REPLACE")
    _bind_armature(obj, arm)


def _skin_sword(sword_mesh, arm):
    for g in list(sword_mesh.vertex_groups):
        sword_mesh.vertex_groups.remove(g)
    g_root = sword_mesh.vertex_groups.new(name="sword_root")
    g_blade = sword_mesh.vertex_groups.new(name="sword_blade")
    root_h = Vector(arm.data.bones["sword_root"].head_local)
    blade_h = Vector(arm.data.bones["sword_blade"].head_local)
    blade_dir = (Vector(arm.data.bones["sword_blade"].tail_local) - blade_h).normalized()
    for v in sword_mesh.data.vertices:
        proj = (v.co - blade_h).dot(blade_dir)
        if proj > 0.02:
            g_blade.add([v.index], 1.0, "REPLACE")
        else:
            g_root.add([v.index], 1.0, "REPLACE")
    _bind_armature(sword_mesh, arm)


def build_500plus_rig(arm, body, body_donor, eyes, eyelashes, mouth_interior, outfit, landmarks, manifest_path):
    """Expand MPFB2 163-bone rig to 539 functional deform bones and bind all meshes."""
    el = landmarks["eye_l"]
    er = landmarks["eye_r"]
    mz = landmarks["mouth_z"]
    my = landmarks["mouth_y"]
    ntip = landmarks["nose_tip"]
    chin = landmarks["chin"]
    waist_z = outfit["waist_z"]
    ankle_z = outfit["ankle_z"]

    # Ensure all existing 163 MPFB bones are marked deform
    registry = {}
    for b in arm.data.bones:
        b.use_deform = True
        registry[b.name] = {
            "parent": b.parent.name if b.parent else None,
            "category": "mpfb_core",
            "head": [round(x, 4) for x in b.head_local],
        }

    # Enter Edit Mode to construct 376 additional anatomical, facial, hair, cloth, and weapon bones
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm.data.edit_bones

    fac_weight_specs = []
    cor_weight_specs = []

    def add_fac(name, head, tail, parent, radius):
        _add_bone(eb, name, head, tail, parent, False, "facial_micro", registry)
        fac_weight_specs.append((name, Vector(head), radius))

    def add_cor(name, head, tail, parent, radius):
        _add_bone(eb, name, head, tail, parent, False, "body_corrective", registry)
        cor_weight_specs.append((name, Vector(head), radius))

    # --- A. 114 FACS / Speech Facial Micro-Bones ---
    # 20 Lip ring bones (10 upper -> head, 10 lower -> jaw)
    for i in range(10):
        u = -0.022 + 0.044 * (i / 9.0)
        z_up = mz + 0.0048 * math.cos(u / 0.024 * 1.4)
        z_lo = mz - 0.0056 * math.cos(u / 0.024 * 1.4)
        y_l = my + 0.012 * ((u / 0.024) ** 2)
        add_fac(f"fac_lip_up_{i+1:02d}", (u, y_l, z_up), (u, y_l - 0.010, z_up + 0.003), "head", 0.009)
        add_fac(f"fac_lip_lo_{i+1:02d}", (u, y_l, z_lo), (u, y_l - 0.010, z_lo - 0.003), "jaw", 0.009)

    for s_name, sx in (("L", 1.0), ("R", -1.0)):
        add_fac(f"fac_lip_corner_{s_name}", (sx * 0.025, my + 0.011, mz), (sx * 0.030, my + 0.003, mz + 0.002), "head", 0.011)
        add_fac(f"fac_philtrum_{s_name}", (sx * 0.005, my + 0.002, mz + 0.011), (sx * 0.005, my - 0.008, mz + 0.013), "head", 0.010)
        # 24 Eyelid micro-bones (6 upper + 6 lower per eye)
        ec = el if sx > 0 else er
        for j in range(6):
            t = (j / 5.0) - 0.5  # -0.5 .. +0.5
            px = ec.x + t * 0.024
            py = ec.y - 0.014 + 0.004 * (t * t * 4.0)
            pz_u = ec.z + 0.0055 - 0.004 * (t * t * 4.0)
            pz_l = ec.z - 0.0048 + 0.003 * (t * t * 4.0)
            add_fac(f"fac_lid_up_{s_name}_{j+1:02d}", (px, py, pz_u), (px, py - 0.008, pz_u + 0.002), "head", 0.0075)
            add_fac(f"fac_lid_lo_{s_name}_{j+1:02d}", (px, py, pz_l), (px, py - 0.008, pz_l - 0.002), "head", 0.0075)
        add_fac(f"fac_canthus_in_{s_name}", (ec.x - sx * 0.014, ec.y - 0.010, ec.z - 0.001), (ec.x - sx * 0.014, ec.y - 0.018, ec.z), "head", 0.008)
        add_fac(f"fac_canthus_out_{s_name}", (ec.x + sx * 0.015, ec.y - 0.009, ec.z + 0.001), (ec.x + sx * 0.015, ec.y - 0.017, ec.z + 0.002), "head", 0.008)

        # 12 Eyebrow micro-bones (6 per side)
        for j in range(6):
            bx = sx * (0.011 + j * 0.0062)
            bz = ec.z + 0.0185 + j * 0.0010
            by = ec.y - 0.015 + j * 0.0022
            add_fac(f"fac_brow_{s_name}_{j+1:02d}", (bx, by, bz), (bx, by - 0.009, bz + 0.003), "head", 0.011)

        # 10 Cheek + 4 Nasolabial + 4 Squint/Sneer + 6 Ear
        for j in range(5):
            cx = sx * (0.022 + j * 0.0085)
            cz = ec.z - 0.024 - (j % 2) * 0.014
            cy = ec.y - 0.008 + j * 0.004
            add_fac(f"fac_cheek_{s_name}_{j+1:02d}", (cx, cy, cz), (cx, cy - 0.010, cz), "head", 0.016)
        add_fac(f"fac_nasolabial_{s_name}_01", (sx * 0.018, my + 0.003, mz + 0.018), (sx * 0.020, my - 0.007, mz + 0.020), "head", 0.012)
        add_fac(f"fac_nasolabial_{s_name}_02", (sx * 0.024, my + 0.008, mz + 0.008), (sx * 0.026, my - 0.002, mz + 0.010), "head", 0.012)
        add_fac(f"fac_squint_{s_name}", (ec.x + sx * 0.008, ec.y - 0.012, ec.z - 0.011), (ec.x + sx * 0.008, ec.y - 0.020, ec.z - 0.009), "head", 0.012)
        add_fac(f"fac_sneer_{s_name}", (sx * 0.013, ntip.y + 0.010, ntip.z - 0.002), (sx * 0.013, ntip.y, ntip.z + 0.004), "head", 0.011)
        for j in range(3):
            ez = ec.z - 0.015 + j * 0.018
            add_fac(f"fac_ear_{s_name}_{j+1:02d}", (sx * 0.072, ec.y + 0.068, ez), (sx * 0.084, ec.y + 0.070, ez), "head", 0.016)

    # Chin, glabella, forehead, nose, throat
    for j in range(4):
        cx = -0.015 + j * 0.010
        add_fac(f"fac_chin_{j+1:02d}", (cx, chin.y + 0.002, chin.z + 0.006), (cx, chin.y - 0.009, chin.z + 0.003), "jaw", 0.013)
    add_fac("fac_glabella_01", (0.0, el.y - 0.017, el.z + 0.017), (0.0, el.y - 0.027, el.z + 0.017), "head", 0.011)
    add_fac("fac_glabella_02", (0.0, el.y - 0.016, el.z + 0.026), (0.0, el.y - 0.026, el.z + 0.026), "head", 0.012)
    for j in range(10):
        fx = -0.036 + 0.072 * (j / 9.0)
        fz = el.z + 0.036 + (j % 2) * 0.014
        fy = el.y - 0.010 + abs(fx) * 0.25
        add_fac(f"fac_forehead_{j+1:02d}", (fx, fy, fz), (fx, fy - 0.010, fz + 0.003), "head", 0.016)
    add_fac("fac_nose_bridge_01", (0.0, ntip.y + 0.012, ntip.z + 0.022), (0.0, ntip.y + 0.002, ntip.z + 0.022), "head", 0.011)
    add_fac("fac_nose_bridge_02", (0.0, ntip.y + 0.006, ntip.z + 0.011), (0.0, ntip.y - 0.004, ntip.z + 0.011), "head", 0.010)
    add_fac("fac_nose_tip", (0.0, ntip.y + 0.002, ntip.z), (0.0, ntip.y - 0.010, ntip.z), "head", 0.010)
    add_fac("fac_nostril_L", (0.009, ntip.y + 0.008, ntip.z - 0.004), (0.012, ntip.y, ntip.z - 0.004), "head", 0.009)
    add_fac("fac_nostril_R", (-0.009, ntip.y + 0.008, ntip.z - 0.004), (-0.012, ntip.y, ntip.z - 0.004), "head", 0.009)
    add_fac("fac_septum", (0.0, ntip.y + 0.007, ntip.z - 0.006), (0.0, ntip.y - 0.003, ntip.z - 0.006), "head", 0.009)
    n1_z = float(eb["neck01"].head.z)
    n2_z = float(eb["neck02"].head.z)
    sp1_z = float(eb["spine01"].head.z)
    sp2_z = float(eb["spine02"].head.z)
    sp3_z = float(eb["spine03"].head.z)
    sp4_z = float(eb["spine04"].head.z)
    pel_z = float(eb["pelvis.L"].head.z)

    add_fac("fac_throat_01", (0.0, -0.048, n2_z), (0.0, -0.064, n2_z), "neck02", 0.022)
    add_fac("fac_throat_02", (0.0, -0.046, n1_z), (0.0, -0.064, n1_z), "neck01", 0.024)
    add_fac("fac_scm_L", (0.022, -0.028, n2_z), (0.015, -0.044, n1_z), "neck02", 0.022)
    add_fac("fac_scm_R", (-0.022, -0.028, n2_z), (-0.015, -0.044, n1_z), "neck02", 0.022)

    # --- B. 44 Body Corrective & Breathing Bones ---
    for s_name, sx in (("L", 1.0), ("R", -1.0)):
        ua = Vector(eb[f"upperarm01.{s_name}"].head)
        la = Vector(eb[f"lowerarm01.{s_name}"].head)
        wr = Vector(eb[f"wrist.{s_name}"].head)
        ul = Vector(eb[f"upperleg01.{s_name}"].head)
        ll = Vector(eb[f"lowerleg01.{s_name}"].head)
        ft = Vector(eb[f"foot.{s_name}"].head)
        sh = Vector(eb[f"shoulder01.{s_name}"].head)
        cl = Vector(eb[f"clavicle.{s_name}"].head)

        add_cor(f"cor_delt_f_{s_name}", ua + Vector((0, -0.022, 0.015)), ua + Vector((0, -0.042, 0.015)), f"upperarm01.{s_name}", 0.055)
        add_cor(f"cor_delt_m_{s_name}", ua + Vector((sx * 0.022, 0, 0.015)), ua + Vector((sx * 0.045, 0, 0.015)), f"upperarm01.{s_name}", 0.055)
        add_cor(f"cor_delt_r_{s_name}", ua + Vector((0, 0.022, 0.015)), ua + Vector((0, 0.042, 0.015)), f"upperarm01.{s_name}", 0.055)
        add_cor(f"cor_scapula_{s_name}", sh + Vector((0, 0.055, -0.02)), sh + Vector((0, 0.075, -0.02)), f"shoulder01.{s_name}", 0.075)
        add_cor(f"cor_pec_in_{s_name}", (sx * 0.042, -0.082, sp1_z + 0.05), (sx * 0.042, -0.102, sp1_z + 0.05), "spine01", 0.065)
        add_cor(f"cor_pec_out_{s_name}", (sx * 0.095, -0.072, sp1_z + 0.04), (sx * 0.105, -0.092, sp1_z + 0.04), "spine01", 0.065)
        add_cor(f"cor_rib_{s_name}_01", (sx * 0.105, -0.028, sp2_z + 0.09), (sx * 0.135, -0.028, sp2_z + 0.09), "spine02", 0.075)
        add_cor(f"cor_rib_{s_name}_02", (sx * 0.102, 0.032, sp2_z + 0.06), (sx * 0.132, 0.042, sp2_z + 0.06), "spine02", 0.075)
        add_cor(f"cor_ab_up_{s_name}", (sx * 0.040, -0.078, sp3_z + 0.06), (sx * 0.040, -0.098, sp3_z + 0.06), "spine03", 0.065)
        add_cor(f"cor_ab_lo_{s_name}", (sx * 0.038, -0.078, sp4_z + 0.03), (sx * 0.038, -0.098, sp4_z + 0.03), "spine04", 0.065)
        add_cor(f"cor_oblique_{s_name}", (sx * 0.108, -0.015, sp4_z + 0.04), (sx * 0.132, -0.015, sp4_z + 0.04), "spine04", 0.075)
        add_cor(f"cor_glute_{s_name}", (sx * 0.072, 0.074, pel_z - 0.01), (sx * 0.072, 0.098, pel_z - 0.01), f"pelvis.{s_name}", 0.085)
        add_cor(f"cor_hip_{s_name}", ul + Vector((sx * 0.045, 0, -0.02)), ul + Vector((sx * 0.075, 0, -0.02)), f"upperleg01.{s_name}", 0.080)
        add_cor(f"cor_patella_{s_name}", ll + Vector((0, -0.035, 0)), ll + Vector((0, -0.058, 0)), f"lowerleg01.{s_name}", 0.060)
        add_cor(f"cor_calf_{s_name}", ll.lerp(ft, 0.35) + Vector((0, 0.038, 0)), ll.lerp(ft, 0.35) + Vector((0, 0.062, 0)), f"lowerleg01.{s_name}", 0.070)
        add_cor(f"cor_bicep_{s_name}", ua.lerp(la, 0.5) + Vector((0, -0.025, 0)), ua.lerp(la, 0.5) + Vector((0, -0.048, 0)), f"upperarm01.{s_name}", 0.055)
        add_cor(f"cor_tricep_{s_name}", ua.lerp(la, 0.48) + Vector((0, 0.028, 0)), ua.lerp(la, 0.48) + Vector((0, 0.052, 0)), f"upperarm01.{s_name}", 0.055)
        add_cor(f"cor_forearm_twist_{s_name}", la.lerp(wr, 0.65), la.lerp(wr, 0.82), f"lowerarm02.{s_name}", 0.045)
        add_cor(f"cor_wrist_{s_name}", wr + Vector((0, 0, 0.010)), wr + Vector((0, -0.015, 0.010)), f"lowerarm02.{s_name}", 0.035)
        add_cor(f"cor_palm_arch_{s_name}", wr + Vector((sx * 0.012, -0.032, -0.025)), wr + Vector((sx * 0.018, -0.050, -0.035)), f"wrist.{s_name}", 0.035)
        add_cor(f"cor_knuckle_spread_{s_name}", wr + Vector((sx * 0.015, -0.045, -0.045)), wr + Vector((sx * 0.020, -0.065, -0.055)), f"wrist.{s_name}", 0.035)
        add_cor(f"cor_clav_collar_{s_name}", cl.lerp(sh, 0.45) + Vector((0, -0.018, 0.012)), cl.lerp(sh, 0.45) + Vector((0, -0.032, 0.022)), f"clavicle.{s_name}", 0.050)

    # --- C. 96 Hair Dynamics Chains (64 ponytail + 32 wisps) ---
    pony_bones = []
    for i, pts in enumerate(outfit["pony_paths"]):
        spath = mu.smooth_path(pts, 8)
        par = "head"
        for seg_idx in range(8):
            bname = f"hair_pony_{i+1:02d}_{seg_idx+1:02d}"
            _add_bone(eb, bname, spath[seg_idx], spath[seg_idx + 1], par, seg_idx > 0, "hair_ponytail", registry)
            pony_bones.append(bname)
            par = bname

    wisp_bones = []
    for i, pts in enumerate(outfit["wisp_paths"]):
        spath = mu.smooth_path(pts, 4)
        par = "head"
        for seg_idx in range(4):
            bname = f"hair_wisp_{i+1:02d}_{seg_idx+1:02d}"
            _add_bone(eb, bname, spath[seg_idx], spath[seg_idx + 1], par, seg_idx > 0, "hair_wisps", registry)
            wisp_bones.append(bname)
            par = bname

    # --- D. 112 Cloth / Sash / Jade / Lapel Chains ---
    skirt_bones = []
    for i in range(12):
        th = 2.0 * math.pi * i / 12.0 - math.pi * 0.5  # start at front center (-Y)
        par = "spine05"
        for seg_idx in range(6):
            t0 = seg_idx / 6.0
            t1 = (seg_idx + 1) / 6.0
            z0 = (waist_z + 0.01) * (1.0 - t0) + ankle_z * t0
            z1 = (waist_z + 0.01) * (1.0 - t1) + ankle_z * t1
            r0 = 0.130 + 0.115 * (t0 ** 0.95)
            r1 = 0.130 + 0.115 * (t1 ** 0.95)
            h = (r0 * math.cos(th), -0.008 + r0 * math.sin(th), z0)
            t = (r1 * math.cos(th), -0.008 + r1 * math.sin(th), z1)
            bname = f"cloth_skirt_{i+1:02d}_{seg_idx+1:02d}"
            _add_bone(eb, bname, h, t, par, seg_idx > 0, "cloth_skirt", registry)
            skirt_bones.append(bname)
            par = bname

    sleeve_bones = []
    for s_name in ("L", "R"):
        ua = Vector(eb[f"upperarm01.{s_name}"].head)
        la = Vector(eb[f"lowerarm01.{s_name}"].head)
        wr = Vector(eb[f"wrist.{s_name}"].head)
        mid_f = la.lerp(wr, 0.42)
        for kind, off_y, pbone in (("front", -0.055, f"upperarm02.{s_name}"), ("back", 0.055, f"upperarm02.{s_name}")):
            par = pbone
            for seg_idx in range(4):
                t0 = seg_idx / 4.0
                t1 = (seg_idx + 1) / 4.0
                p0 = ua.lerp(mid_f, t0) + Vector((0, off_y * (0.6 + 0.4 * math.sin(t0 * math.pi)), -0.015 * t0))
                p1 = ua.lerp(mid_f, t1) + Vector((0, off_y * (0.6 + 0.4 * math.sin(t1 * math.pi)), -0.015 * t1))
                bname = f"cloth_sleeve_{s_name}_{kind}_{seg_idx+1:02d}"
                _add_bone(eb, bname, p0, p1, par, seg_idx > 0, "cloth_sleeve", registry)
                sleeve_bones.append(bname)
                par = bname

    sash_bones = []
    for s_name, sx in (("L", 0.085), ("R", -0.065)):
        par = "spine05"
        for seg_idx in range(4):
            z0 = waist_z - seg_idx * 0.09
            z1 = z0 - 0.09
            bname = f"cloth_sash_tie_{s_name}_{seg_idx+1:02d}"
            _add_bone(eb, bname, (sx, -0.140, z0), (sx * 1.05, -0.145, z1), par, seg_idx > 0, "cloth_sash", registry)
            sash_bones.append(bname)
            par = bname

    jade_waist_bones = []
    par = "spine05"
    for seg_idx in range(8):
        z0 = waist_z - 0.045 - seg_idx * 0.045
        z1 = z0 - 0.045
        bname = f"jade_waist_{seg_idx+1:02d}"
        _add_bone(eb, bname, (0.084, -0.145, z0), (0.088, -0.150, z1), par, seg_idx > 0, "jade_ornament", registry)
        jade_waist_bones.append(bname)
        par = bname

    jade_neck_bones = []
    par = "spine01"
    for seg_idx in range(4):
        z0 = (sp1_z + 0.09) - seg_idx * 0.025
        z1 = z0 - 0.025
        bname = f"jade_neck_{seg_idx+1:02d}"
        _add_bone(eb, bname, (0.0, -0.116 - seg_idx * 0.003, z0), (0.0, -0.120 - seg_idx * 0.003, z1), par, seg_idx > 0, "jade_ornament", registry)
        jade_neck_bones.append(bname)
        par = bname

    lapel_bones = []
    for s_name, sx in (("L", 0.068), ("R", -0.068)):
        par = "spine02"
        for seg_idx in range(2):
            z0 = (sp2_z + 0.16) - seg_idx * 0.11
            z1 = z0 - 0.11
            bname = f"cloth_lapel_{s_name}_{seg_idx+1:02d}"
            _add_bone(eb, bname, (sx, -0.115, z0), (sx * 0.85, -0.120, z1), par, seg_idx > 0, "cloth_lapel", registry)
            lapel_bones.append(bname)
            par = bname

    # --- E. 10 Weapon & Sword Tassel Bones ---
    grip_c = outfit["grip_center"]
    dir_b = outfit["dir_blade"]
    pommel_e = outfit["pommel_end"]
    _add_bone(eb, "weapon_grip_R", grip_c - dir_b * 0.03, grip_c + dir_b * 0.04, "wrist.R", False, "weapon", registry)
    _add_bone(eb, "sword_root", grip_c - dir_b * 0.11, grip_c + dir_b * 0.08, "weapon_grip_R", False, "weapon", registry)
    _add_bone(eb, "sword_blade", grip_c + dir_b * 0.08, grip_c + dir_b * 0.96, "sword_root", True, "weapon", registry)
    par = "sword_root"
    sword_tassel_bones = []
    for seg_idx in range(7):
        z0 = pommel_e.z - seg_idx * 0.032
        z1 = z0 - 0.032
        bname = f"sword_tassel_{seg_idx+1:02d}"
        _add_bone(eb, bname, (pommel_e.x, pommel_e.y, z0), (pommel_e.x, pommel_e.y, z1), par, seg_idx > 0, "weapon_tassel", registry)
        sword_tassel_bones.append(bname)
        par = bname

    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"

    all_bone_names = {b.name for b in arm.data.bones}

    # --- Skinning & Weight Blending ---
    # 1. Body receives Gaussian micro-bone & corrective bone blending + top-4 normalization
    _blend_local_gaussian_bones(body, arm, fac_weight_specs, max_micro_share=0.42)
    _blend_local_gaussian_bones(body, arm, cor_weight_specs, max_micro_share=0.26)
    _normalize_top4(body, all_bone_names)

    for sub in (eyes, eyelashes, mouth_interior):
        if sub is not None:
            _normalize_top4(sub, all_bone_names)
            _bind_armature(sub, arm)
    _bind_armature(body, arm)

    # 2. Hair meshes
    _skin_rigid(outfit["hair_cap"], arm, "head")
    _skin_rigid(outfit["hair_crown"], arm, "head")
    _skin_chain_by_bounds(outfit["hair_ponytail"], arm, pony_bones, root_blend_bone="head", root_blend_z=el.z + 0.05)
    _skin_chain_by_bounds(outfit["hair_wisps"], arm, wisp_bones, root_blend_bone="head", root_blend_z=el.z + 0.04)

    # 3. Robes, Vest, Sleeves, Bracers, Sash, Jade, Boots, Sword (transfer weights from full body_donor!)
    _skin_skirt_and_torso(outfit["robe_inner"], arm, body_donor, skirt_bones, waist_z)
    _skin_skirt_and_torso(outfit["robe_jade_layers"], arm, body_donor, skirt_bones + lapel_bones, waist_z)
    _transfer_weights_nearest(body_donor, outfit["shoulder_vest"], arm, smooth_passes=3)
    _transfer_weights_nearest(body_donor, outfit["sleeves"], arm, smooth_passes=2)
    _transfer_weights_nearest(body_donor, outfit["bracers"], arm, smooth_passes=2)
    _skin_chain_by_bounds(
        outfit["waist_sash"],
        arm,
        sash_bones,
        root_blend_bone="spine05",
        root_blend_z=waist_z - 0.01,
        extra_bones=["spine04"],
    )
    _skin_chain_by_bounds(
        outfit["jade_ornaments"],
        arm,
        jade_waist_bones + jade_neck_bones,
        root_blend_bone="spine05",
        root_blend_z=None,
        extra_bones=["spine01", "neck01"],
    )
    _transfer_weights_nearest(body_donor, outfit["boots"], arm, smooth_passes=2)
    _skin_sword(outfit["sword_mesh"], arm)
    _skin_chain_by_bounds(outfit["sword_tassel"], arm, sword_tassel_bones, root_blend_bone="sword_root", root_blend_z=None)

    # --- Build 26 ARKit / FACS Shape Keys on body + Blink/Squint/Wide on eyelashes ---
    sk_names = _build_arkit_shape_keys(arm, body, eyelashes, landmarks)

    # Write rig_manifest.json
    cat_counts = {}
    for info in registry.values():
        c = info["category"]
        cat_counts[c] = cat_counts.get(c, 0) + 1
    manifest = {
        "totalBones": len(arm.data.bones),
        "categoryCounts": cat_counts,
        "shapeKeys": sk_names,
        "bones": [{"name": k, **v} for k, v in registry.items()],
    }
    os.makedirs(os.path.dirname(manifest_path), exist_ok=True)
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"RIG_OK: {len(arm.data.bones)} deform bones, categories={cat_counts}, shapeKeys={len(sk_names)}")
    return manifest


def _build_arkit_shape_keys(arm, body, eyelashes, landmarks):
    """Create 26 anatomical ARKit/FACS morph targets on body and matching eyelid morphs on eyelashes."""
    el = landmarks["eye_l"]
    er = landmarks["eye_r"]
    mz = landmarks["mouth_z"]
    my = landmarks["mouth_y"]
    ntip = landmarks["nose_tip"]
    jaw_pivot = Vector(arm.data.bones["jaw"].head_local)

    body_basis = body.shape_key_add(name="Basis", from_mix=False)
    lash_basis = eyelashes.shape_key_add(name="Basis", from_mix=False) if eyelashes else None

    b_verts = body.data.vertices
    l_verts = eyelashes.data.vertices if eyelashes else []

    def add_body_sk(name, fn):
        sk = body.shape_key_add(name=name, from_mix=False)
        for v in b_verts:
            delta = fn(v.co)
            if delta is not None and delta.length_squared > 1e-10:
                sk.data[v.index].co = v.co + delta
        return sk

    def add_eye_sk(name, fn):
        add_body_sk(name, fn)
        if eyelashes:
            sk_l = eyelashes.shape_key_add(name=name, from_mix=False)
            for v in l_verts:
                delta = fn(v.co)
                if delta is not None and delta.length_squared > 1e-10:
                    sk_l.data[v.index].co = v.co + delta

    jaw_min_z = float(landmarks["chin"].z - 0.045)
    def rot_jaw(p, angle_rad):
        if p.z > mz + 0.002 or p.y > -0.04 or p.z < jaw_min_z:
            return None
        w_z = max(0.0, min(1.0, (mz + 0.002 - p.z) / 0.020))
        w_y = max(0.0, min(1.0, (-0.04 - p.y) / 0.065))
        w_b = max(0.0, min(1.0, (p.z - jaw_min_z) / 0.045))
        w = w_z * w_y * w_b
        if w <= 0.01:
            return None
        rot = Matrix.Rotation(angle_rad * w, 3, "X")
        np_co = jaw_pivot + rot @ (p - jaw_pivot)
        return np_co - p

    def gauss(p, c, rx, ry, rz):
        dx = (p.x - c[0]) / rx
        dy = (p.y - c[1]) / ry
        dz = (p.z - c[2]) / rz
        d2 = dx * dx + dy * dy + dz * dz
        return math.exp(-d2) if d2 < 4.5 else 0.0

    # 1. Jaw & Speech Visemes
    add_body_sk("jawOpen", lambda p: rot_jaw(p, -0.26))
    add_body_sk(
        "viseme_AA",
        lambda p: (rot_jaw(p, -0.22) or Vector())
        + Vector((0.0, -0.002, 0.0025)) * gauss(p, (0.0, my, mz + 0.005), 0.022, 0.018, 0.008),
    )

    def funnel_fn(p, rad_scale=1.0):
        g = gauss(p, (0.0, my, mz), 0.028, 0.022, 0.016)
        if g <= 0.01:
            return None
        push_fwd = -0.007 * rad_scale * g
        pinch_x = -p.x * 0.24 * rad_scale * g
        open_z = (0.0035 if p.z >= mz else -0.0045) * g
        return Vector((pinch_x, push_fwd, open_z))

    add_body_sk("mouthFunnel", lambda p: funnel_fn(p, 1.0))
    add_body_sk("viseme_OO", lambda p: funnel_fn(p, 1.15))
    add_body_sk("mouthPucker", lambda p: funnel_fn(p, 0.90))

    def wide_fn(p, open_amt=0.0):
        g = gauss(p, (0.0, my, mz), 0.032, 0.024, 0.016)
        if g <= 0.01:
            return None
        dx = (0.0065 if p.x > 0 else -0.0065) * min(1.0, abs(p.x) / 0.014) * g
        dz = open_amt * (0.003 if p.z >= mz else -0.004) * g
        return Vector((dx, 0.003 * g, dz))

    add_body_sk("mouthWide", lambda p: wide_fn(p, 0.0))
    add_body_sk("viseme_EE", lambda p: wide_fn(p, 1.0))
    add_body_sk(
        "mouthPress",
        lambda p: Vector((0.0, 0.002, (mz - p.z) * 0.45))
        * gauss(p, (0.0, my, mz), 0.026, 0.018, 0.010),
    )

    # 2. Smile & Frown L/R
    for s_name, sx in (("Left", 1.0), ("Right", -1.0)):
        add_body_sk(
            f"mouthSmile{s_name}",
            lambda p, sx=sx: Vector((sx * 0.0055, 0.005, 0.006))
            * gauss(p, (sx * 0.024, my + 0.010, mz), 0.020, 0.020, 0.018),
        )
        add_body_sk(
            f"mouthFrown{s_name}",
            lambda p, sx=sx: Vector((0.0, 0.002, -0.0055))
            * gauss(p, (sx * 0.024, my + 0.010, mz), 0.018, 0.018, 0.016),
        )

    # 3. Eyelids (Blink, Squint, Wide) mirrored to eyelashes
    for s_name, ec in (("Left", el), ("Right", er)):
        def blink_fn(p, ec=ec):
            if p.y > ec.y - 0.001:
                return None
            gx = math.exp(-(((p.x - ec.x) / 0.015) ** 2))
            if gx < 0.05 or abs(p.z - ec.z) > 0.014:
                return None
            if p.z > ec.z - 0.0008:
                gz = math.exp(-(((p.z - (ec.z + 0.0045)) / 0.0055) ** 2))
                return Vector((0.0, -0.0012 * gx * gz, -0.0072 * gx * gz))
            gz = math.exp(-(((p.z - (ec.z - 0.0042)) / 0.0045) ** 2))
            return Vector((0.0, -0.0005 * gx * gz, 0.0016 * gx * gz))

        add_eye_sk(f"eyeBlink{s_name}", blink_fn)
        add_eye_sk(
            f"eyeSquint{s_name}",
            lambda p, ec=ec: Vector((0.0, -0.0008, 0.0032))
            * gauss(p, (ec.x, ec.y - 0.014, ec.z - 0.006), 0.016, 0.014, 0.009),
        )
        add_eye_sk(
            f"eyeWide{s_name}",
            lambda p, ec=ec: Vector((0.0, 0.001, 0.0038))
            * gauss(p, (ec.x, ec.y - 0.014, ec.z + 0.0055), 0.015, 0.012, 0.007),
        )

    # 4. Brows, Cheeks & Nose Sneer
    add_body_sk(
        "browInnerUp",
        lambda p: Vector((0.0, -0.001, 0.0055))
        * (
            gauss(p, (0.013, el.y - 0.015, el.z + 0.019), 0.014, 0.014, 0.012)
            + gauss(p, (-0.013, er.y - 0.015, er.z + 0.019), 0.014, 0.014, 0.012)
        ),
    )
    for s_name, ec, sx in (("Left", el, 1.0), ("Right", er, -1.0)):
        add_body_sk(
            f"browDown{s_name}",
            lambda p, ec=ec, sx=sx: Vector((-sx * 0.002, -0.0015, -0.0052))
            * gauss(p, (ec.x - sx * 0.005, ec.y - 0.016, ec.z + 0.019), 0.022, 0.016, 0.014),
        )
        add_body_sk(
            f"browOuterUp{s_name}",
            lambda p, ec=ec, sx=sx: Vector((0.0, 0.0, 0.0052))
            * gauss(p, (ec.x + sx * 0.014, ec.y - 0.011, ec.z + 0.022), 0.016, 0.015, 0.013),
        )
        add_body_sk(
            f"noseSneer{s_name}",
            lambda p, sx=sx: Vector((0.0, -0.0015, 0.0042))
            * gauss(p, (sx * 0.013, ntip.y + 0.010, ntip.z + 0.003), 0.012, 0.012, 0.012),
        )

    add_body_sk(
        "cheekPuff",
        lambda p: Vector((0.006 if p.x > 0 else -0.006, -0.006, 0.0))
        * (
            gauss(p, (0.036, my + 0.022, mz + 0.008), 0.020, 0.022, 0.022)
            + gauss(p, (-0.036, my + 0.022, mz + 0.008), 0.020, 0.022, 0.022)
        ),
    )

    return [kb.name for kb in body.data.shape_keys.key_blocks if kb.name != "Basis"]
