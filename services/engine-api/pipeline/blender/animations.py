"""Build 5 seamless looping NLA animations (Locomotion, Sword Walk, Idle, Speech, Expressions) for Blender 5.3."""
import math

import bpy
from mathutils import Quaternion, Vector


def _world_axis_in_bone(arm, bname, world_axis):
    mat = arm.data.bones[bname].matrix_local.to_3x3().inverted()
    return (mat @ Vector(world_axis)).normalized()


def _q_world(arm, bname, world_axis, angle):
    if abs(angle) < 1e-6:
        return Quaternion()
    return Quaternion(_world_axis_in_bone(arm, bname, world_axis), angle)


def _set_rot(arm, bname, rotations):
    """Apply a sequence of (world_axis, angle_rad) rotations onto pose bone bname."""
    if bname not in arm.pose.bones:
        return
    q = Quaternion()
    for axis, ang in rotations:
        q = q @ _q_world(arm, bname, axis, ang)
    pb = arm.pose.bones[bname]
    pb.rotation_mode = "QUATERNION"
    pb.rotation_quaternion = q


def _reset_pose(arm, body, eyelashes):
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = Quaternion()
        pb.location = Vector((0.0, 0.0, 0.0))
    for obj in (body, eyelashes):
        if obj and obj.data and obj.data.shape_keys:
            for kb in obj.data.shape_keys.key_blocks:
                kb.value = 0.0


def _push_nla(target_id, action, track_name, frame_end):
    ad = target_id.animation_data_create()
    track = ad.nla_tracks.new()
    track.name = track_name
    strip = track.strips.new(track_name, 1, action)
    strip.action_frame_start = 1
    strip.action_frame_end = frame_end
    ad.action = None
    track.mute = True


def _apply_relaxed_fingers(arm, grip_right=False):
    for side in ("L", "R"):
        is_sword_hand = grip_right and side == "R"
        curl = (1.05, 1.15, 0.85) if is_sword_hand else (0.18, 0.24, 0.16)
        thumb_curl = (0.65, 0.60, 0.45) if is_sword_hand else (0.12, 0.15, 0.10)
        axis = (-1, 0, 0)
        for j in range(1, 4):
            _set_rot(arm, f"finger1-{j}.{side}", [((0, 0, -1 if side == "L" else 1), thumb_curl[j - 1])])
            for f_idx in range(2, 6):
                _set_rot(arm, f"finger{f_idx}-{j}.{side}", [(axis, curl[j - 1])])


def _apply_secondary_breeze(arm, u, hair_amp=0.05, cloth_amp=0.04, sword_present=True):
    """Apply smooth traveling-wave secondary motion to hair ponytail, wisps, jade, sash, and sword tassel."""
    tau = math.tau
    # 8 ponytail chains x 8 bones = 64 bones
    for i in range(1, 9):
        phase_off = i * 0.55
        for s in range(1, 9):
            frac = (s - 1) / 7.0
            ang_x = (hair_amp * (0.4 + 0.9 * frac)) * math.sin(tau * u - 0.85 * s + phase_off)
            ang_y = (hair_amp * 0.45 * (0.3 + frac)) * math.cos(tau * u - 0.70 * s + phase_off * 1.3)
            _set_rot(arm, f"hair_pony_{i:02d}_{s:02d}", [((1, 0, 0), ang_x), ((0, 1, 0), ang_y)])

    # 8 facial wisps x 4 bones = 32 bones
    for i in range(1, 9):
        phase_off = i * 0.72
        for s in range(1, 5):
            frac = (s - 1) / 3.0
            ang_x = (hair_amp * 0.55 * (0.3 + frac)) * math.sin(tau * u - 0.95 * s + phase_off)
            ang_y = (hair_amp * 0.35 * (0.3 + frac)) * math.sin(tau * u * 2.0 - 0.6 * s + phase_off)
            _set_rot(arm, f"hair_wisp_{i:02d}_{s:02d}", [((1, 0, 0), ang_x), ((0, 1, 0), ang_y)])

    # Waist sash ties & dual jade discs + tassel
    for side in ("L", "R"):
        sgn = 1.0 if side == "L" else -1.0
        for s in range(1, 5):
            ang = cloth_amp * (0.4 + 0.25 * s) * math.sin(tau * u - 0.65 * s + sgn * 0.4)
            _set_rot(arm, f"cloth_sash_tie_{side}_{s:02d}", [((1, 0, 0), ang), ((0, 1, 0), ang * 0.45)])
    for s in range(1, 9):
        ang = cloth_amp * 0.85 * (0.25 + 0.14 * s) * math.sin(tau * u - 0.55 * s + 0.3)
        _set_rot(arm, f"jade_waist_{s:02d}", [((1, 0, 0), ang), ((0, 1, 0), ang * 0.5)])

    if sword_present:
        for s in range(1, 8):
            base_hang = -0.35 if s == 1 else 0.0
            ang = base_hang + cloth_amp * 0.95 * (0.2 + 0.14 * s) * math.sin(tau * u - 0.60 * s + 0.8)
            _set_rot(arm, f"sword_tassel_{s:02d}", [((1, 0, 0), ang), ((0, 1, 0), cloth_amp * 0.45 * math.cos(tau * u - 0.5 * s))])


def _apply_blink(body, eyelashes, u, blink_center=0.52, half_width=0.045):
    dist = abs(u - blink_center)
    val = max(0.0, 1.0 - (dist / half_width) ** 2) if dist < half_width else 0.0
    for obj in (body, eyelashes):
        if obj and obj.data.shape_keys:
            for nm in ("eyeBlinkLeft", "eyeBlinkRight"):
                if nm in obj.data.shape_keys.key_blocks:
                    obj.data.shape_keys.key_blocks[nm].value = val


def _build_walk_clip(arm, body, eyelashes, clip_name, sword_mode=False):
    """36-frame seamless walk cycle (frames 1..37 @ 30fps, 1.2s)."""
    n_frames = 37
    step_frames = list(range(1, n_frames, 3)) + [n_frames]
    arm_ad = arm.animation_data_create()
    body_ad = body.data.shape_keys.animation_data_create()
    lash_ad = eyelashes.data.shape_keys.animation_data_create() if eyelashes else None

    for f in step_frames:
        u = (f - 1) / (n_frames - 1)  # 0.0 -> 1.0
        ph = math.tau * u
        _reset_pose(arm, body, eyelashes)

        # Pelvis vertical bob (2x freq), lateral sway, and yaw
        bob = -0.022 * (0.5 - 0.5 * math.cos(2.0 * ph))
        sway_x = 0.018 * math.sin(ph)
        arm.pose.bones["root"].location = Vector((sway_x, 0.0, bob))
        arm.pose.bones["root"].keyframe_insert(data_path="location", frame=f)

        pelvis_yaw = 0.085 * math.sin(ph)
        pelvis_roll = 0.035 * math.cos(ph)
        _set_rot(arm, "pelvis.L", [((0, 0, 1), pelvis_yaw), ((0, 1, 0), pelvis_roll)])
        _set_rot(arm, "pelvis.R", [((0, 0, 1), pelvis_yaw), ((0, 1, 0), pelvis_roll)])

        # Counter-rotated upright xianxia torso & stabilized head
        breath = math.sin(ph)
        _set_rot(arm, "spine05", [((0, 0, 1), -pelvis_yaw * 0.35), ((1, 0, 0), 0.03)])
        _set_rot(arm, "spine03", [((0, 0, 1), -pelvis_yaw * 0.45), ((1, 0, 0), 0.015 * breath)])
        _set_rot(arm, "spine01", [((0, 0, 1), -pelvis_yaw * 0.40)])
        _set_rot(arm, "neck02", [((0, 0, 1), pelvis_yaw * 0.35)])
        _set_rot(arm, "head", [((0, 0, 1), pelvis_yaw * 0.25), ((1, 0, 0), -0.025 + 0.015 * math.cos(2.0 * ph))])

        # Legs: stride pitch + knee flexion + ankle heel-toe roll
        for side, p_off in (("L", 0.0), ("R", math.pi)):
            lp = ph + p_off
            # Thigh swings forward (-X) when sin(lp) > 0
            hip_swing = 0.34 * math.sin(lp) + 0.04 * math.sin(2.0 * lp)
            # Knee flexes backward (+X) mainly during swing phase
            swing_mask = max(0.0, math.cos(lp - 0.4))
            stance_cushion = max(0.0, -math.sin(lp + 0.6)) * 0.14
            knee_bend = 0.62 * (swing_mask ** 1.3) + stance_cushion + 0.05
            # Foot dorsiflexion (-X) on heel contact, plantarflexion (+X) on push-off
            ankle_pitch = -0.18 * math.sin(lp) + 0.14 * max(0.0, -math.cos(lp))
            _set_rot(arm, f"upperleg01.{side}", [((-1, 0, 0), hip_swing)])
            _set_rot(arm, f"lowerleg01.{side}", [((1, 0, 0), knee_bend)])
            _set_rot(arm, f"foot.{side}", [((1, 0, 0), ankle_pitch)])
            _set_rot(arm, f"toe3-1.{side}", [((-1, 0, 0), max(0.0, -math.sin(lp)) * 0.28)])

        # Arms: drop from A-pose (+0.43 rad) + opposing walk swing
        # Left arm (free, naturally adducted close to waist)
        arm_swing_l = -0.22 * math.sin(ph)
        elbow_l = 0.18 + 0.10 * max(0.0, -math.sin(ph))
        _set_rot(arm, "upperarm01.L", [((0, 1, 0), 0.58), ((-1, 0, 0), arm_swing_l)])
        _set_rot(arm, "lowerarm01.L", [((-1, 0, 0), elbow_l)])

        # Right arm (holds sword in Walk_Sword, free in Walk)
        if sword_mode:
            arm_swing_r = 0.07 * math.sin(ph)
            _set_rot(arm, "upperarm01.R", [((0, -1, 0), 0.50), ((-1, 0, 0), arm_swing_r), ((0, 0, -1), 0.10)])
            _set_rot(arm, "lowerarm01.R", [((-1, 0, 0), 0.22 + 0.05 * math.sin(ph))])
            _set_rot(arm, "wrist.R", [((1, 0, 0), 0.14)])
        else:
            arm_swing_r = 0.22 * math.sin(ph)
            elbow_r = 0.18 + 0.10 * max(0.0, math.sin(ph))
            _set_rot(arm, "upperarm01.R", [((0, -1, 0), 0.58), ((-1, 0, 0), arm_swing_r)])
            _set_rot(arm, "lowerarm01.R", [((-1, 0, 0), elbow_r)])

        _apply_relaxed_fingers(arm, grip_right=sword_mode)

        # Skirt anti-clipping & dynamic stride flow across all 12 skirt chains
        left_fwd = max(0.0, math.sin(ph))
        right_fwd = max(0.0, -math.sin(ph))
        for i in range(1, 13):
            th = 2.0 * math.pi * (i - 1) / 12.0 - math.pi * 0.5
            front_w = max(0.0, -math.sin(th))
            back_w = max(0.0, math.sin(th))
            side_l = max(0.0, math.cos(th))
            side_r = max(0.0, -math.cos(th))
            push_fwd = front_w * (0.56 * (left_fwd * (0.45 + 0.55 * side_l) + right_fwd * (0.45 + 0.55 * side_r)))
            push_back = back_w * (0.34 * (max(0.0, -math.sin(ph)) * side_l + max(0.0, math.sin(ph)) * side_r))
            for s in range(1, 7):
                frac = s / 6.0
                kick = (push_fwd - push_back) * (0.82 if s <= 3 else 0.50)
                wave = 0.045 * frac * math.sin(ph - 0.55 * s + i * 0.4)
                _set_rot(
                    arm,
                    f"cloth_skirt_{i:02d}_{s:02d}",
                    [((1, 0, 0), -kick + wave), ((0, 1, 0), 0.05 * (side_l - side_r) * (left_fwd + right_fwd))],
                )

        # Breathing ribs & hair/tassel lag
        _set_rot(arm, "cor_rib_L_01", [((0, 0, 1), 0.03 * math.sin(2.0 * ph))])
        _set_rot(arm, "cor_rib_R_01", [((0, 0, -1), 0.03 * math.sin(2.0 * ph))])
        _apply_secondary_breeze(arm, u, hair_amp=0.075, cloth_amp=0.065, sword_present=sword_mode)
        _apply_blink(body, eyelashes, u, blink_center=0.68, half_width=0.06)

        for pb in arm.pose.bones:
            if pb.rotation_quaternion != Quaternion() or f in (1, n_frames):
                pb.keyframe_insert(data_path="rotation_quaternion", frame=f, group=pb.name)
        for obj in (body, eyelashes):
            if obj and obj.data.shape_keys:
                for kb in obj.data.shape_keys.key_blocks:
                    if kb.name in ("eyeBlinkLeft", "eyeBlinkRight"):
                        kb.keyframe_insert(data_path="value", frame=f)

    _push_nla(arm, arm_ad.action, clip_name, n_frames)
    _push_nla(body.data.shape_keys, body_ad.action, clip_name, n_frames)
    if lash_ad and lash_ad.action:
        _push_nla(eyelashes.data.shape_keys, lash_ad.action, clip_name, n_frames)


def _build_idle_stance(arm, body, eyelashes):
    """90-frame poised swordsman stance matching reference 3/4 pose (frames 1..91, 3.0s)."""
    n_frames = 91
    step_frames = list(range(1, n_frames, 5)) + [n_frames]
    arm_ad = arm.animation_data_create()
    body_ad = body.data.shape_keys.animation_data_create()
    lash_ad = eyelashes.data.shape_keys.animation_data_create() if eyelashes else None

    for f in step_frames:
        u = (f - 1) / (n_frames - 1)
        ph = math.tau * u
        breath = math.sin(ph)
        _reset_pose(arm, body, eyelashes)

        arm.pose.bones["root"].location = Vector((0.005 * math.sin(ph * 0.5), 0.0, -0.004 + 0.003 * breath))
        arm.pose.bones["root"].keyframe_insert(data_path="location", frame=f)

        # Slight heroic contrapposto stance
        _set_rot(arm, "spine05", [((0, 0, 1), 0.04)])
        _set_rot(arm, "spine03", [((0, 0, 1), -0.04), ((1, 0, 0), 0.018 * breath)])
        _set_rot(arm, "spine01", [((1, 0, 0), -0.015 * breath)])
        _set_rot(arm, "head", [((0, 0, 1), -0.04 + 0.025 * math.sin(ph)), ((1, 0, 0), -0.012 * breath)])
        # Gently close jaw at rest so teeth never peek out in neutral stance
        _set_rot(arm, "jaw", [((-1, 0, 0), 0.032)])

        # Relaxed shoulders & arms adducted gracefully near hips matching reference front/back stance
        _set_rot(arm, "upperarm01.L", [((0, 1, 0), 0.58 + 0.014 * breath), ((-1, 0, 0), 0.03)])
        _set_rot(arm, "lowerarm01.L", [((-1, 0, 0), 0.14)])
        _set_rot(arm, "upperarm01.R", [((0, -1, 0), 0.50 + 0.014 * breath), ((-1, 0, 0), 0.06), ((0, 0, -1), 0.10)])
        _set_rot(arm, "lowerarm01.R", [((-1, 0, 0), 0.18)])
        _set_rot(arm, "wrist.R", [((1, 0, 0), 0.14)])
        _apply_relaxed_fingers(arm, grip_right=True)

        # Gentle breeze through skirt panels
        for i in range(1, 13):
            for s in range(1, 7):
                ang = 0.032 * (s / 6.0) * math.sin(ph - 0.5 * s + i * 0.65)
                _set_rot(arm, f"cloth_skirt_{i:02d}_{s:02d}", [((1, 0, 0), ang), ((0, 1, 0), ang * 0.5)])

        # Subtle living eye gaze + natural blink
        gaze_x = 0.06 * math.sin(ph)
        _set_rot(arm, "eye.L", [((0, 0, 1), gaze_x)])
        _set_rot(arm, "eye.R", [((0, 0, 1), gaze_x)])
        _apply_secondary_breeze(arm, u, hair_amp=0.055, cloth_amp=0.045, sword_present=True)
        _apply_blink(body, eyelashes, u, blink_center=0.45, half_width=0.032)

        for pb in arm.pose.bones:
            if pb.rotation_quaternion != Quaternion() or f in (1, n_frames):
                pb.keyframe_insert(data_path="rotation_quaternion", frame=f, group=pb.name)
        for obj in (body, eyelashes):
            if obj and obj.data.shape_keys:
                for kb in obj.data.shape_keys.key_blocks:
                    if kb.name in ("eyeBlinkLeft", "eyeBlinkRight"):
                        kb.keyframe_insert(data_path="value", frame=f)

    _push_nla(arm, arm_ad.action, "Idle_Stance", n_frames)
    _push_nla(body.data.shape_keys, body_ad.action, "Idle_Stance", n_frames)
    if lash_ad and lash_ad.action:
        _push_nla(eyelashes.data.shape_keys, lash_ad.action, "Idle_Stance", n_frames)


def _build_speech_clip(arm, body, eyelashes):
    """120-frame expressive dialogue animation (frames 1..121, 4.0s) combining jaw/tongue/lip bones + ARKit visemes."""
    n_frames = 121
    step_frames = list(range(1, n_frames, 3)) + [n_frames]
    arm_ad = arm.animation_data_create()
    body_ad = body.data.shape_keys.animation_data_create()
    lash_ad = eyelashes.data.shape_keys.animation_data_create() if eyelashes else None

    viseme_keys = [
        "jawOpen",
        "viseme_AA",
        "viseme_EE",
        "viseme_OO",
        "mouthFunnel",
        "mouthWide",
        "mouthSmileLeft",
        "mouthSmileRight",
        "browInnerUp",
        "eyeBlinkLeft",
        "eyeBlinkRight",
    ]

    for f in step_frames:
        u = (f - 1) / (n_frames - 1)
        ph = math.tau * u
        _reset_pose(arm, body, eyelashes)

        # Relaxed stance + oratorical gestures
        _set_rot(arm, "upperarm01.L", [((0, 1, 0), 0.56), ((-1, 0, 0), 0.12 + 0.08 * math.sin(ph * 2.0))])
        _set_rot(arm, "lowerarm01.L", [((-1, 0, 0), 0.42 + 0.18 * math.sin(ph * 2.0 + 0.5))])
        _set_rot(arm, "upperarm01.R", [((0, -1, 0), 0.50), ((-1, 0, 0), 0.08)])
        _set_rot(arm, "lowerarm01.R", [((-1, 0, 0), 0.20)])
        _apply_relaxed_fingers(arm, grip_right=True)

        # Syllable cadence envelope (6 syllables per loop, clean rest at u=0 and u=1)
        speech_env = math.sin(math.pi * u) ** 0.55
        syl = max(0.0, math.sin(ph * 6.0) * 0.5 + 0.5) * speech_env
        alt_vowel = math.sin(ph * 3.0)
        jaw_ang = 0.22 * syl

        # Drive real jaw + tongue + lip micro-bones
        _set_rot(arm, "jaw", [((1, 0, 0), jaw_ang)])
        _set_rot(arm, "tongue01", [((1, 0, 0), 0.18 * syl), ((0, 0, 1), 0.06 * math.sin(ph * 4.0))])
        _set_rot(arm, "tongue02", [((1, 0, 0), -0.12 * syl)])
        for idx in range(1, 11):
            _set_rot(arm, f"fac_lip_up_{idx:02d}", [((-1, 0, 0), 0.08 * syl)])
            _set_rot(arm, f"fac_lip_lo_{idx:02d}", [((1, 0, 0), 0.10 * syl)])

        # Expressive head nods & brow emphasis
        _set_rot(arm, "head", [((1, 0, 0), 0.06 * math.sin(ph * 2.0) * speech_env), ((0, 0, 1), 0.08 * math.sin(ph))])
        _set_rot(arm, "neck02", [((0, 0, 1), 0.04 * math.sin(ph))])
        for side in ("L", "R"):
            for j in range(1, 7):
                _set_rot(arm, f"fac_brow_{side}_{j:02d}", [((-1, 0, 0), 0.10 * max(0.0, math.sin(ph * 3.0)) * speech_env)])

        # Drive synchronized ARKit shape keys
        kb = body.data.shape_keys.key_blocks
        kb["jawOpen"].value = 0.65 * syl
        kb["viseme_AA"].value = 0.55 * syl * max(0.0, alt_vowel)
        kb["viseme_EE"].value = 0.55 * syl * max(0.0, -alt_vowel)
        kb["viseme_OO"].value = 0.50 * syl * max(0.0, math.cos(ph * 4.0))
        kb["mouthFunnel"].value = 0.35 * syl * max(0.0, math.cos(ph * 4.0))
        kb["mouthWide"].value = 0.30 * syl * max(0.0, -alt_vowel)
        kb["mouthSmileLeft"].value = 0.22 * speech_env
        kb["mouthSmileRight"].value = 0.22 * speech_env
        kb["browInnerUp"].value = 0.45 * max(0.0, math.sin(ph * 3.0)) * speech_env

        _apply_blink(body, eyelashes, u, blink_center=0.35, half_width=0.028)
        _apply_secondary_breeze(arm, u, hair_amp=0.035, cloth_amp=0.025, sword_present=True)

        for pb in arm.pose.bones:
            if pb.rotation_quaternion != Quaternion() or f in (1, n_frames):
                pb.keyframe_insert(data_path="rotation_quaternion", frame=f, group=pb.name)
        for obj in (body, eyelashes):
            if obj and obj.data.shape_keys:
                for kname in viseme_keys:
                    if kname in obj.data.shape_keys.key_blocks:
                        obj.data.shape_keys.key_blocks[kname].keyframe_insert(data_path="value", frame=f)

    _push_nla(arm, arm_ad.action, "Speech_Monologue", n_frames)
    _push_nla(body.data.shape_keys, body_ad.action, "Speech_Monologue", n_frames)
    if lash_ad and lash_ad.action:
        _push_nla(eyelashes.data.shape_keys, lash_ad.action, "Speech_Monologue", n_frames)


def _build_expressions_clip(arm, body, eyelashes):
    """150-frame expression showcase (frames 1..151, 5.0s): Stoic -> Smile -> Stern Glare -> Surprise -> Stoic."""
    n_frames = 151
    step_frames = list(range(1, n_frames, 4)) + [n_frames]
    arm_ad = arm.animation_data_create()
    body_ad = body.data.shape_keys.animation_data_create()
    lash_ad = eyelashes.data.shape_keys.animation_data_create() if eyelashes else None

    expr_keys = [
        "mouthSmileLeft",
        "mouthSmileRight",
        "mouthFrownLeft",
        "mouthFrownRight",
        "browInnerUp",
        "browDownLeft",
        "browDownRight",
        "browOuterUpLeft",
        "browOuterUpRight",
        "eyeSquintLeft",
        "eyeSquintRight",
        "eyeWideLeft",
        "eyeWideRight",
        "noseSneerLeft",
        "noseSneerRight",
        "jawOpen",
        "eyeBlinkLeft",
        "eyeBlinkRight",
    ]

    def bell(u, c, w):
        return max(0.0, math.exp(-(((u - c) / w) ** 2)))

    for f in step_frames:
        u = (f - 1) / (n_frames - 1)
        ph = math.tau * u
        _reset_pose(arm, body, eyelashes)

        _set_rot(arm, "upperarm01.L", [((0, 1, 0), 0.58)])
        _set_rot(arm, "lowerarm01.L", [((-1, 0, 0), 0.14)])
        _set_rot(arm, "upperarm01.R", [((0, -1, 0), 0.50), ((0, 0, -1), 0.10)])
        _set_rot(arm, "lowerarm01.R", [((-1, 0, 0), 0.18)])
        _apply_relaxed_fingers(arm, grip_right=True)

        w_smile = bell(u, 0.25, 0.11)
        w_glare = bell(u, 0.55, 0.11)
        w_surp = bell(u, 0.80, 0.09)

        # Head & gaze modulation
        _set_rot(arm, "head", [((0, 0, 1), 0.10 * math.sin(ph)), ((1, 0, 0), -0.05 * w_glare + 0.05 * w_surp)])
        _set_rot(arm, "eye.L", [((0, 0, 1), 0.12 * math.sin(ph))])
        _set_rot(arm, "eye.R", [((0, 0, 1), 0.12 * math.sin(ph))])
        _set_rot(arm, "jaw", [((1, 0, 0), 0.10 * w_surp)])

        # Micro-bones for brow & cheeks
        for side, sx in (("L", 1.0), ("R", -1.0)):
            for j in range(1, 7):
                brow_p = -0.16 * w_surp + 0.18 * w_glare
                _set_rot(arm, f"fac_brow_{side}_{j:02d}", [((1, 0, 0), brow_p)])
            _set_rot(arm, f"fac_lip_corner_{side}", [((1, 0, 0), -0.15 * w_smile + 0.12 * w_glare)])

        kb = body.data.shape_keys.key_blocks
        kb["mouthSmileLeft"].value = 0.85 * w_smile
        kb["mouthSmileRight"].value = 0.85 * w_smile
        kb["eyeSquintLeft"].value = 0.35 * w_smile + 0.60 * w_glare
        kb["eyeSquintRight"].value = 0.35 * w_smile + 0.60 * w_glare
        kb["browDownLeft"].value = 0.90 * w_glare
        kb["browDownRight"].value = 0.90 * w_glare
        kb["noseSneerLeft"].value = 0.45 * w_glare
        kb["noseSneerRight"].value = 0.45 * w_glare
        kb["mouthFrownLeft"].value = 0.35 * w_glare
        kb["mouthFrownRight"].value = 0.35 * w_glare
        kb["browInnerUp"].value = 0.85 * w_surp
        kb["browOuterUpLeft"].value = 0.80 * w_surp
        kb["browOuterUpRight"].value = 0.80 * w_surp
        kb["eyeWideLeft"].value = 0.75 * w_surp
        kb["eyeWideRight"].value = 0.75 * w_surp
        kb["jawOpen"].value = 0.28 * w_surp

        _apply_blink(body, eyelashes, u, blink_center=0.40, half_width=0.025)
        _apply_secondary_breeze(arm, u, hair_amp=0.04, cloth_amp=0.03, sword_present=True)

        for pb in arm.pose.bones:
            if pb.rotation_quaternion != Quaternion() or f in (1, n_frames):
                pb.keyframe_insert(data_path="rotation_quaternion", frame=f, group=pb.name)
        for obj in (body, eyelashes):
            if obj and obj.data.shape_keys:
                for kname in expr_keys:
                    if kname in obj.data.shape_keys.key_blocks:
                        obj.data.shape_keys.key_blocks[kname].keyframe_insert(data_path="value", frame=f)

    _push_nla(arm, arm_ad.action, "Expressions_Cycle", n_frames)
    _push_nla(body.data.shape_keys, body_ad.action, "Expressions_Cycle", n_frames)
    if lash_ad and lash_ad.action:
        _push_nla(eyelashes.data.shape_keys, lash_ad.action, "Expressions_Cycle", n_frames)


def build_all_animations(arm, body, eyelashes):
    bpy.context.scene.render.fps = 30
    _build_walk_clip(arm, body, eyelashes, "Walk", sword_mode=False)
    _build_walk_clip(arm, body, eyelashes, "Walk_Sword", sword_mode=True)
    _build_idle_stance(arm, body, eyelashes)
    _build_speech_clip(arm, body, eyelashes)
    _build_expressions_clip(arm, body, eyelashes)
    _reset_pose(arm, body, eyelashes)
    bpy.context.scene.frame_set(1)
