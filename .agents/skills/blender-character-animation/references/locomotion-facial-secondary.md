# Reference: Locomotion Phases, Speech & NLA Export in Blender 5.3

## 1. Walk Cycle Phase Table (36 frames @ 30fps → frames 1..37, 1.2s)

| Phase `u` | Event | Pelvis Y/Z | Stance Leg | Swing Leg | Thorax Yaw |
|---|---|---|---|---|---|
| `0.00` | Right Heel Contact | Mid-low | R extended forward | L pushing off behind | Twisted Left |
| `0.13` | Right Down / Absorb | Lowest | R knee bends `~14°` | L lifting toe | Peak Left |
| `0.25` | Right Passing | Mid-high | R vertical under hip | L knee flexed `~52°` swinging fwd | Neutral |
| `0.38` | High / Pre-Strike | Highest | R ankle plantarflexing | L extending forward | Twisting Right |
| `0.50` | Left Heel Contact | Mid-low | L extended forward | R pushing off behind | Twisted Right |
| `0.63..0.88` | Mirror Half-Cycle | Mirror | Mirror | Mirror | Mirror |

- **Arm Swing**: Opposite phase to legs (`L` arm forward when `R` leg forward), forearm lagging by `~0.10` cycle (`~36°` phase offset). In `Walk_Sword`, keep the right arm damped (`~30%` swing amplitude) and tilted cleanly back-outward so the scabbard/blade stays clear of the right skirt panels.

## 2. Phase-Delayed Secondary Motion (Hair, Skirt, Tassels)

For any chain `b_0, b_1, ..., b_{k-1}` (e.g., 8 ponytail bones or 6 skirt segments):
- Compute segment index `s = i / max(1, k - 1)`.
- Drive pitch/roll with damped traveling wave:
  `angle(i, u) = (amp_base + amp_tip * s) * sin(2 * pi * m * u - lag * s + chain_offset)`
  where `m` is an integer harmonic (`1` or `2` for exact loop closure!) and `lag ≈ 0.8..1.6` radians creates natural whip/silk follow-through.

## 3. Synchronized Armature + Shape Key NLA Export (Blender 5.3)

```python
def push_nla_track(target_id, action, track_name):
    ad = target_id.animation_data_create()
    track = ad.nla_tracks.new()
    track.name = track_name
    strip = track.strips.new(track_name, 1, action)
    strip.action_frame_start = 1
    strip.action_frame_end = action.frame_range[1]
    ad.action = None
    track.mute = True
```
Call `push_nla_track(arm, arm_action, clip_name)` AND `push_nla_track(body.data.shape_keys, sk_action, clip_name)` (plus `eyelashes.data.shape_keys` when blinks occur) with identical `clip_name`. Before `bpy.ops.export_scene.gltf(..., export_animation_mode="NLA_TRACKS", export_morph=True, export_morph_animation=True)`, unmute all NLA tracks across the armature and all shape key datablocks.
