"""Rig tier presets mirrored from packages/model-schema/src/index.ts (RIG_TIER_PRESETS)."""
from __future__ import annotations

RIG_REGION_KEYS = [
    "core_body", "hands_fingers", "body_corrective", "facial_micro",
    "hair_chains", "cloth_skirt", "cloth_sleeves_sash", "props_weapon",
]

RIG_TIER_PRESETS = [
    {
        "id": "mobile-110", "nameEn": "Mobile / Genshin (110)", "nameVi": "Mobile / Genshin (110 xương)",
        "totalBones": 110, "maxVertexInfluences": 4, "arkitMorphCount": 26,
        "targetEngines": ["Three.js WebGL2", "Unity URP Mobile", "Godot 4 Mobile"],
        "vramSkinningNote": "Single uniform block (< 128 joints) — 60fps on mobile GPUs",
        "recommendedForVi": "Game mobile đông nhân vật, crowd rendering hoặc WebGL yếu.",
        "recommendedForEn": "Mobile games, multi-character crowds, and lightweight WebGL scenes.",
        "regions": {"core_body": 46, "hands_fingers": 30, "body_corrective": 4, "facial_micro": 6,
                    "hair_chains": 8, "cloth_skirt": 8, "cloth_sleeves_sash": 4, "props_weapon": 4},
    },
    {
        "id": "aaa-220", "nameEn": "AAA Standard (220)", "nameVi": "Chuẩn AAA Game (220 xương)",
        "totalBones": 220, "maxVertexInfluences": 4, "arkitMorphCount": 52,
        "targetEngines": ["UE5", "Unity HDRP", "Three.js BoneTexture"],
        "vramSkinningNote": "Uses DataTexture bone matrices in WebGL2 / Compute Skinning in WebGPU",
        "recommendedForVi": "Nhân vật chính game PC/Console cân bằng giữa cơ bắp, tay chi tiết và cloth.",
        "recommendedForEn": "Main playable PC/Console characters balancing articulation and draw budget.",
        "regions": {"core_body": 58, "hands_fingers": 34, "body_corrective": 24, "facial_micro": 48,
                    "hair_chains": 24, "cloth_skirt": 16, "cloth_sleeves_sash": 10, "props_weapon": 6},
    },
    {
        "id": "hero-420", "nameEn": "Hero Cinematic (420)", "nameVi": "Hero Cao Cấp (420 xương)",
        "totalBones": 420, "maxVertexInfluences": 4, "arkitMorphCount": 52,
        "targetEngines": ["UE5 Sequencer", "Blender", "Three.js Studio"],
        "vramSkinningNote": "RGBA32F BoneTexture required; 4-weight sparse skinning verified",
        "recommendedForVi": "Cutscene cận cảnh khuôn mặt + tà áo Hanfu nhiều lớp và tóc mượt.",
        "recommendedForEn": "Close-up cutscenes requiring dense facial FACS, Hanfu cloth, and flowing hair.",
        "regions": {"core_body": 72, "hands_fingers": 34, "body_corrective": 36, "facial_micro": 96,
                    "hair_chains": 72, "cloth_skirt": 64, "cloth_sleeves_sash": 28, "props_weapon": 18},
    },
    {
        "id": "ultra-539", "nameEn": "Vigil Ultra Max (539)", "nameVi": "Vigil Ultra Max (539 xương)",
        "totalBones": 539, "maxVertexInfluences": 4, "arkitMorphCount": 26,
        "targetEngines": ["Three.js WebGL2/WebGPU", "Blender 5.3", "UE5 / Godot"],
        "vramSkinningNote": "Verified 539 functional deform bones at 60fps in Three.js BoneTexture",
        "recommendedForVi": "Mức tối đa cân bằng cho nhân vật Hero 1:1 (163 core MPFB2 + 114 facial + 44 cơ + 96 tóc + 100 vải + 22 vũ khí/ngọc).",
        "recommendedForEn": "Verified maximum functional Hero rig (163 core + 114 facial + 44 corrective + 96 hair + 100 cloth + 22 props).",
        "regions": {"core_body": 129, "hands_fingers": 34, "body_corrective": 44, "facial_micro": 114,
                    "hair_chains": 96, "cloth_skirt": 72, "cloth_sleeves_sash": 28, "props_weapon": 22},
    },
]

RIG_TIERS_BY_ID = {p["id"]: p for p in RIG_TIER_PRESETS}


def get_rig_tier(tier_id: str) -> dict:
    return RIG_TIERS_BY_ID.get(tier_id, RIG_TIERS_BY_ID["ultra-539"])


for _p in RIG_TIER_PRESETS:  # integrity guard: regions must sum to totalBones
    assert sum(_p["regions"].values()) == _p["totalBones"], _p["id"]
