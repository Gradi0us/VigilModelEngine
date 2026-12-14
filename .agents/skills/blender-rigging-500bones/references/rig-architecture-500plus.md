# Reference: 500+ Bone Rig Architecture & glTF Weight Rules

## 1. Non-Destructive Facial Micro-Bone Weight Blending

MPFB2 `default` already provides smooth weights across `head`, `jaw`, `oris*`, `oculi*`, `levator*`, `risorius*`. Adding 114 `fac_*` bones directly without blending would either steal 100% weight (causing rigid creases) or receive 0% weight (making bones dead).

Use **capped local Gaussian absorption**:
1. Build a vertex lookup for `body` vertices inside the head bounding region (`z > neck_top_z`).
2. For each `fac_*` bone `b` with anchor point `p_b` and influence radius `r_b`:
   - Compute `g(v) = exp(-||v.co - p_b||^2 / (2 * (0.45 * r_b)^2))` for vertices within `r_b`.
   - Cap total micro-bone share per vertex at `max_micro_share = 0.45` (keeping at least `55%` on the primary anatomical bone so large jaw/head turns stay rock-solid).
   - Scale existing vertex weights by `(1 - s_total)` and assign `s_total * (g_b / sum_g)` to each contributing `fac_*` bone.
3. Run 1 pass of edge-neighbor Laplacian smoothing (`0.72 * self + 0.28 * avg_neighbors`) only on newly added groups if needed, then clamp to **top 4** non-zero weights and divide by their sum.

## 2. Garment & Hair Weighting Strategy

- **Upper Tunic, Collar, Shoulder Vest**: Transfer weights from the sculpted `body` mesh via `BVHTree.FromObject` nearest-point lookup (`find_nearest`) onto garment vertices, then smooth 2 passes across garment edges and re-clamp to top 4. This makes shoulders, clavicles, and chest breathe identically to the underlying body without poking through.
- **Skirt Panels & Sleeves**: Blend waist/cuff root vertices (`t < 0.15`) cleanly to `pelvis`/`spine01` (or `lowerarm02`/`wrist`), and interpolate mid-to-hem vertices (`0.15 <= t <= 1.0`) across the corresponding `cloth_skirt_XX_01..06` or `cloth_sleeve_*` chain using smoothstep falloff.
- **Hair & Tassel Chains**: Anchor `hair_cap` and `hair_crown` 100% to `head`. Weight each ponytail/wisp ribbon vertex along normalized arc-length `t` between consecutive chain bones `01..08` with smooth quadratic overlap so curves bend organically without kinks.

## 3. WebGL2 / Three.js 500+ Bone Notes

- Three.js `Skeleton` uses a `RGBAFormat` float `boneTexture` whenever `bones.length > ~60` (far above vertex uniform limits), so **500–600 bones render natively in a single draw call per mesh** in WebGL2!
- Keep `JOINTS_0` / `WEIGHTS_0` to 4 influences (`export_all_influences=False`) so vertex shader skinning stays fast on both desktop and mobile GPUs.
- Ensure every bone name is unique, ASCII, and free of spaces (use `snake_case` or MPFB's `.L`/`.R` dot notation).
