# Reference: Anatomy, Multi-Layer Garments & NumPy PBR Baking

## 1. MPFB2 Human Creation & Facial Likeness Recipe

- **Coordinate convention**: MPFB2 builds humans facing **-Y** with **+Z** up (`scale=0.1` maps MakeHuman decimeters to meters). When exported to glTF 2.0 (`+Y` up), `-Y` becomes `+Z` (facing the default Three.js camera at `+Z`).
- **Macrodetails**:
  - `gender`: `1.0` (male) / `0.0` (female)
  - `age`: `0.20–0.28` for youthful protagonist
  - `muscle`, `weight`, `height`, `proportions`: adjust silhouette before loading fine targets
  - `race`: `{"asian": 0.88, "caucasian": 0.12, "african": 0.0}` (weights sum near 1.0)
- **Verified Target Subdirectories** in `LocationService.get_mpfb_data("targets")`:
  `head`, `chin`, `cheek`, `nose`, `eyes`, `eyebrows`, `mouth`, `forehead`, `ears`, `neck`, `torso`, `arms`, `hands`, `legs`, `macrodetails`.
- **Sub-mesh Splitting Rule**:
  Split vertex groups *after* `TargetService.bake_targets(body)` and `HumanService.add_builtin_rig(body, "default")` so every sub-mesh inherits identical bone bindings and exact sculpted eye/jaw alignment:
  - `body`: `body` group (excluding eyeballs, lashes, teeth, tongue)
  - `eyes`: `helper-l-eye`, `helper-r-eye`
  - `eyelashes`: `helper-l-eyelashes-1`, `helper-l-eyelashes-2`, `helper-r-eyelashes-1`, `helper-r-eyelashes-2`
  - `mouth_interior`: `helper-upper-teeth`, `helper-lower-teeth`, `helper-tongue`

## 2. Multi-Layer Garment Construction Rules

- **Preventing Z-fighting & Clipping**:
  - Layer 1 (Inner tunic / under-robe): `+4mm` to `+8mm` offset over torso; flare skirt panels outward starting below pelvis (`r_hem = r_hip * 1.45..1.85`) so walking strides stay inside the envelope.
  - Layer 2 (Sage lapels & outer panels): `+3mm` to `+6mm` outside Layer 1, with split front/side/back panels so legs part naturally during locomotion.
  - Layer 3 (Sleeveless shoulder vest, bracers, waist sash): `+4mm` to `+10mm` outside Layer 2; wrap waist sash snugly with multi-band torus/lofted strips and attach hanging ribbon tails + jade bi-discs at hip sockets.
- **Clean Quad UVs on Lofted Meshes**:
  Assign `u = col / n_cols` across width and `v = row / n_rows` along height/length directly during `bmesh` face creation. That guarantees crisp bamboo/cloud embroidery borders along `u ≈ 0.05..0.18` and `u ≈ 0.82..0.95` with zero UV seam breakage.

## 3. NumPy UV-Space PBR Pipeline (No PIL Required)

Blender 5.3 bundles `numpy` (`2.3.4`) without Pillow. Build textures directly as `float32` `(H, W, 4)` arrays:
1. Rasterize each `loop_triangle` into pixel coordinates `(x, y)` using barycentric weights `(w0, w1, w2)` with `-0.6 / sqrt(|den|)` edge dilation guard.
2. Evaluate procedural colors, fabric weaves, embroidery patterns, skin pore normals, and micro-variation per covered texel `(P, N, UV)`.
3. Dilate `6–8` passes into gutter pixels (`dilate`) to eliminate mipmap seam bleeding in WebGL.
4. For `Principled BSDF` in Blender 5.3 glTF exporter:
   - **Base Color**: sRGB image → `Base Color`
   - **Normal Map**: `Non-Color` image → `ShaderNodeNormalMap` → `Normal`
   - **Roughness / Metallic**: scalar or `Non-Color` grayscale → `Roughness` (or packed G=Roughness, B=Metallic via `ShaderNodeSeparateColor` for strict glTF ORM).
5. Always save or pack (`im.pack()`) every generated `bpy.data.images` block before `bpy.ops.export_scene.gltf`.
