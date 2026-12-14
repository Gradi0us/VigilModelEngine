---
name: blender-rigging-500bones
description: >-
  Guides construction of 500+ functional, glTF-compatible deform rigs in Blender 5.3
  extending MPFB2's 163-bone default skeleton with FACS facial micro-bones, corrective
  musculature, multi-chain hair/cloth dynamics, ARKit morph targets, and 4-influence skinning.
  Use when rigging high-detail 3D game characters for Blender and Three.js.
---

# Blender 5.3 High-Density Character Rigging (500+ Bones & FACS)

Use this skill to scale an anatomical MPFB2 skeleton from 163 bones to **500+ real, skinned, export-safe deform bones** plus ARKit/FACS Shape Keys for Three.js WebGL2.

## Bone Architecture (Target 520–560 Bones)

1. **Base Anatomical Core (163 bones — MPFB2 `default`)**
   - `root`, `pelvis.L/R`, `spine01..05`, `neck01..03`, `head`, `jaw`, `eye.L/R`, `tongue00..07`, clavicles, arms, forearm/upperarm twists, 30 finger bones, legs, 28 toe bones, and 40 base facial muscle bones (`oculi*`, `orbicularis*`, `levator*`, `oris*`, `risorius*`, `temporalis*`).
2. **FACS / Speech Facial Micro-Rig (~114 bones, prefix `fac_`)**
   - Full lip ring (20 segments + corners + philtrum + mentalis/chin), upper/lower eyelid arcs (24 + canthus), brow inner/mid/outer/glabella/forehead rows (24), cheek/nasolabial/nose/nostrils/ear/throat micro-bones.
3. **Body Corrective & Breathing Bones (~44 bones, prefix `cor_`)**
   - Deltoids (anterior/lateral/posterior L/R), scapulae, pectorals, rib expansion L/R, abs/obliques, glutes, hip/patella/calf correctives, biceps/triceps, wrist/palm arch correctives.
4. **Hair, Multi-Layer Cloth, Jade & Weapon Chains (~218 bones)**
   - Hair ponytail chains (`hair_pony_01..08_01..08` = 64) + front/side wisps (`hair_wisp_01..08_01..04` = 32).
   - Flowing Hanfu skirt panels (`cloth_skirt_01..12_01..06` = 72), sleeves (16), sash/jade bi-disc chains (16), chest pendant (4), lapels (4).
   - Weapon socket & sword tassel (`weapon_grip_R`, `sword_root`, `sword_blade`, `sword_tassel_01..07` = 10).

## Critical Skinning & glTF Export Rules

- Set `bone.use_deform = True` on every bone and export with `export_def_bones=False` so no deform or socket bone is stripped.
- **4-Influence Budget**: WebGL2 `SkinnedMesh` without `JOINTS_1` requires `<= 4` influences per vertex summing to `1.0` (`export_all_influences=False`). After blending `fac_*` and `cor_*` Gaussian weights onto `body`, always prune to top-4 and normalize!
- **Dual Facial Rig (Bones + ARKit Shape Keys)**: Author 24+ localized vertex morph targets (`jawOpen`, `mouthSmileLeft/Right`, `mouthFunnel`, `eyeBlinkLeft/Right`, `browInnerUp`, `viseme_AA/EE/OO`, etc.) on `body` and matching blinks on `eyelashes`.
- **Manifest Export**: Write `rig_manifest.json` containing total bone count, category counts, parent links, and shape key list for the Three.js inspector.

## Detailed Reference

- Read [rig-architecture-500plus.md](./references/rig-architecture-500plus.md) for exact bone naming conventions, Gaussian weight-blending math, nearest-surface weight transfer for clothing, and WebGL2 `boneTexture` constraints.
