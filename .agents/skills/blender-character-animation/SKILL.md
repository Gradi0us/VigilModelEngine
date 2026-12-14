---
name: blender-character-animation
description: >-
  Guides procedural biomechanical character animation in Blender 5.3 for glTF 2.0:
  zero-slide walk cycles, swordsman idle stances, lip-synced speech with tongue and
  morph targets, facial expression cycles, and phase-delayed cloth/hair secondary motion
  across 500+ bone NLA strips. Use when authoring character animations in Blender.
---

# Blender 5.3 Procedural Character Animation (Locomotion, Speech & Secondary Motion)

Use this skill to generate clean, seamless looping NLA animation clips in Blender 5.3 for export to Three.js via glTF 2.0.

## Core Animation Principles

1. **Seamless Looping & Pose Hygiene**
   - Always set `bone.rotation_mode = "QUATERNION"` on every pose bone before keyframing.
   - For a seamless `N`-frame loop at `30 FPS`, evaluate periodic functions over `phase = 2 * pi * (frame - 1) / (N - 1)` so frame `1` and frame `N` share **identical** transforms and tangents.
   - Reset all pose bones and shape key values cleanly between clips so tracks never bleed into one another.

2. **Biomechanical Walk Cycle (`Walk` / `Walk_Sword`)**
   - Drive the pelvis (`pelvis.L/R` or `root` + `spine01`) with vertical double-frequency bob (lowest at `12%/62%` down pose, highest at `37%/87%` passing pose), subtle lateral hip shift over the stance foot, and pelvic yaw/list.
   - Counter-rotate `spine02..05` and stabilize `neck01..03` + `head` so the gaze stays poised.
   - Synchronize `upperleg01`, `lowerleg01`, `foot`, and `toe*` for crisp heel-strike → flat-foot stance → push-off → knee-bend swing.
   - **Robe Anti-Clipping Rule**: Drive front & side skirt bone chains (`cloth_skirt_*`) forward and slightly outward in phase with the advancing thigh/knee (`max(0, forward_swing)`) so knees never penetrate multi-layer Hanfu panels!

3. **Speech, Facial Micro-Rig & Shape Key NLA Sync**
   - To make Blender 5.3's glTF exporter merge Armature bone tracks and Shape Key animations into the **same** glTF `AnimationClip`, create NLA tracks with the **exact same track name** on `armature.animation_data`, `body.data.shape_keys.animation_data`, and `eyelashes.data.shape_keys.animation_data`.
   - Unmute all NLA tracks (`track.mute = False`) during export, then restore rest pose afterward.

4. **Sparse Keyframing for 500+ Bones**
   - Keyframe only the bones that actually animate in a given clip (plus frame 1 rest anchor where needed) and set interpolation sensibly so 500+ bone GLBs stay compact and fast to load.

## Detailed Reference

- Read [locomotion-facial-secondary.md](./references/locomotion-facial-secondary.md) for walk phase math, secondary wave-lag formulas for hair/cloth/tassels, and Blender 5.3 ShapeKey NLA export boilerplate.
