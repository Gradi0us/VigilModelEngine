"""Master Blender 5.3 builder for the 1:1 Reference-Guided 539-bone Xianxia Swordsman & GLB export."""
import json
import os
import struct
import sys
import time
from pathlib import Path

import bpy

HERE = Path(__file__).resolve().parent
SHOWCASE_DIR = HERE.parent
ANALYSIS_DIR = SHOWCASE_DIR / "analysis"
MODELS_DIR = SHOWCASE_DIR / "public" / "models"
TEX_DIR = HERE / "textures_cache"
BLEND_OUT = HERE / "xianxia_swordsman.blend"
GLB_OUT = MODELS_DIR / "xianxia_swordsman.glb"
MANIFEST_OUT = MODELS_DIR / "rig_manifest.json"

sys.path.insert(0, str(HERE))

import face_sculpt_and_textures as fst
import outfit_and_hair as oah
import rig_500plus as r500
import animations as anim


def verify_glb(glb_path, expected_clips):
    with open(glb_path, "rb") as f:
        magic, version, total_len = struct.unpack("<4sII", f.read(12))
        chunk_len, chunk_type = struct.unpack("<I4s", f.read(8))
        assert (magic, version, chunk_type) == (b"glTF", 2, b"JSON"), f"Invalid GLB header: {(magic, version, chunk_type)}"
        doc = json.loads(f.read(chunk_len))

    joints = set()
    for skin in doc.get("skins", []):
        joints.update(skin.get("joints", []))
    clips = sorted({a["name"] for a in doc.get("animations", [])})
    total_tris = 0
    morph_meshes = []
    for mesh in doc.get("meshes", []):
        for prim in mesh.get("primitives", []):
            attrs = prim.get("attributes", {})
            if "JOINTS_1" in attrs:
                raise AssertionError(f"Mesh {mesh.get('name')} exceeded 4 bone influences (has JOINTS_1)")
            if "indices" in prim:
                total_tris += doc["accessors"][prim["indices"]]["count"] // 3
            if prim.get("targets"):
                morph_meshes.append((mesh.get("name"), len(prim["targets"])))

    assert len(joints) >= 500, f"Expected >= 500 joints in GLB, got {len(joints)}"
    missing = set(expected_clips) - set(clips)
    assert not missing, f"Missing expected animations in GLB: {missing}"
    assert morph_meshes, "Expected morph targets on character body mesh"

    size_mb = os.path.getsize(glb_path) / (1024.0 * 1024.0)
    print(
        f"GLB_OK: {len(joints)} joints | {total_tris} tris | {size_mb:.2f} MB | "
        f"clips={clips} | morphs={morph_meshes}"
    )


def main():
    t0 = time.time()
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    TEX_DIR.mkdir(parents=True, exist_ok=True)

    with open(ANALYSIS_DIR / "reference_measurements.json", "r", encoding="utf-8") as f:
        measurements = json.load(f)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 30

    print("[1/5] Sculpting 8.3-head MPFB2 East Asian male + DA3/DA2 depth refinement...", flush=True)
    arm, body, eyes, eyelashes, mouth_interior, landmarks = fst.build_base_human(measurements, str(ANALYSIS_DIR))
    body_donor = fst.make_donor_and_cull_covered_body(arm, body, collar_z=1.34)

    print("[2/5] Painting 2K photo-projected face/skin, eyes, eyelashes & mouth PBR...", flush=True)
    fst.paint_character_faces_and_skin(body, eyes, eyelashes, mouth_interior, landmarks, str(ANALYSIS_DIR), str(TEX_DIR))

    print("[3/5] Building alpha hair cards, cloth-simulated Hanfu & 4x photo-projected PBR...", flush=True)
    outfit = oah.build_all_outfit_and_hair(arm, body_donor, landmarks, measurements, str(ANALYSIS_DIR), str(TEX_DIR))

    print("[4/5] Building 539-bone rig, skinning all meshes & authoring 26 ARKit shape keys...", flush=True)
    r500.build_500plus_rig(arm, body, body_donor, eyes, eyelashes, mouth_interior, outfit, landmarks, str(MANIFEST_OUT))

    # Remove temporary full-body weight donor before export
    bpy.data.objects.remove(body_donor, do_unlink=True)

    print("[5/5] Authoring 5 looping NLA animations (Walk, Walk_Sword, Idle_Stance, Speech, Expressions)...", flush=True)
    anim.build_all_animations(arm, body, eyelashes)

    export_objs = [arm] + [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for obj in export_objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = arm

    nla_targets = [arm]
    for obj in (body, eyelashes):
        if obj and obj.data.shape_keys and obj.data.shape_keys.animation_data:
            nla_targets.append(obj.data.shape_keys)
    for tgt in nla_targets:
        if tgt.animation_data:
            for trk in tgt.animation_data.nla_tracks:
                trk.mute = False

    bpy.context.scene.frame_set(1)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_OUT))

    bpy.ops.export_scene.gltf(
        filepath=str(GLB_OUT),
        use_selection=True,
        export_format="GLB",
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips_merged_animation_name="MergedAnimation",
        export_def_bones=False,
        export_all_influences=False,
        export_morph=True,
        export_morph_normal=True,
        export_morph_animation=True,
        export_image_format="AUTO",
        export_materials="EXPORT",
    )

    for tgt in nla_targets:
        if tgt.animation_data:
            for trk in tgt.animation_data.nla_tracks:
                trk.mute = True

    verify_glb(
        str(GLB_OUT),
        ["Walk", "Walk_Sword", "Idle_Stance", "Speech_Monologue", "Expressions_Cycle"],
    )
    print(f"DONE in {time.time() - t0:.1f}s -> {GLB_OUT}")


if __name__ == "__main__":
    main()
