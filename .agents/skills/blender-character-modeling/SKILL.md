---
name: blender-character-modeling
description: >-
  Guides high-detail 3D game character modeling in Blender 5.3 with MPFB2,
  anatomical facial morph-target sculpting, multi-layered Hanfu/garment lofting,
  layered hair cards, and vectorized NumPy 2K PBR texture painting for glTF 2.0.
  Use when building realistic or stylized 3D characters in Blender via Python.
---

# Blender 5.3 Character Modeling (MPFB2 + Procedural Garments + PBR)

Use this skill to construct production-ready, game-optimized 3D characters in headless Blender 5.3 (`blender --background --python`) without manual GUI sculpting.

## Core Pipeline

1. **Anatomical Base via MPFB2 (`bl_ext.blender_org.mpfb`)**
   - Create the base body using `HumanService.create_human(scale=0.1, macro_detail_dict=...)` (produces 19,158 verts / 18,486 faces in standard meter scale ~1.7–1.8m, facing `-Y`, `+Z` up).
   - Sculpt facial likeness and body silhouette using verified `.target.gz` morph targets from `LocationService.get_mpfb_data("targets")` before baking (`TargetService.bake_targets(body)`). Always verify each `.target.gz` path exists before loading.
   - Keep `body`, `helper-l-eye` / `helper-r-eye`, `helper-l-eyelashes-*` / `helper-r-eyelashes-*`, `helper-upper-teeth`, `helper-lower-teeth`, and `helper-tongue`; split eyes, eyelashes, and mouth interior into separate skinned meshes so each receives dedicated PBR materials (cornea clearcoat, alpha-cutout/soft lashes, wet teeth/tongue).

2. **Landmark-Driven Multi-Layer Garments & Accessories**
   - Query world-space bone heads/tails from the bound armature (`arm.matrix_world @ bone.head_local`) so collars, shoulders, bracers, waist sashes, skirts, and boots hug the exact sculpted body with controlled clearance (`8–25mm`) and zero rest-pose clipping.
   - Build multi-panel robes and skirts via Catmull-Rom curve interpolation (`smooth_path`) and quad lofting (`loft_grid`) with clean grid `(u, v)` coordinates so embroidery borders and cloth weaves follow garment flow without UV distortion.

3. **Layered Hair, Crown & Weapons**
   - Combine a dense sculpted scalp cap (covering the hairline cleanly) with tapered lens-section hair locks (`lock_rows`) for bangs, loose side wisps, and multi-layered ponytail strands, plus rigid sculpted ornaments (silver crown, hairpin, jade pendants, longsword + tassel).

4. **Vectorized NumPy PBR Texture Baking**
   - Rasterize mesh triangles directly into UV space (`raster(obj, res)`) to compute world-space `(P, N, UV)` per covered texel, paint multi-layer procedural Albedo, Height → Sobel/Gradient Normal Map (`Non-Color`), Roughness/Metallic maps, and Alpha, dilate UV seams (`dilate`), and pack PNGs via `im.pack()` before glTF export.

## Detailed Reference & Validation

- Read [anatomy-garments-pbr.md](./references/anatomy-garments-pbr.md) for verified MPFB2 target categories, skin/eye/fabric shader recipes, and UV rasterization pitfalls.
- Verify mesh quality after export: check vertex/triangle counts, confirm `Non-Color` on all Normal/Roughness maps, and verify all UV islands are inside `[0, 1]` with zero un-packed external image links.
