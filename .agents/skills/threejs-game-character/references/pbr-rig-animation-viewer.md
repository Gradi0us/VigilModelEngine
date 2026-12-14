# Reference: Three.js PBR Tuning, Facial Override & WebGL QA

## 1. Layering Live Facial Controls Over `AnimationMixer`

In `requestAnimationFrame`:
1. Call `mixer.update(dt)` first (which writes animated tracks onto `bone.quaternion` and `mesh.morphTargetInfluences`).
2. If Live Facial Override or Auto Lip-Sync is enabled (or slider values are non-zero), apply additive delta quaternions to specific bones (`jaw`, `eye.L`, `eye.R`, `fac_brow_*`, `fac_lip_*`) by multiplying `bone.quaternion.multiply(deltaQuat)` and setting/clamping `mesh.morphTargetInfluences[idx]`.
3. Never overwrite `bone.quaternion` with a fresh Euler without multiplying the rest/base pose unless you captured `restQuaternion` at load time! Capturing `restQuatMap.set(bone.name, bone.quaternion.clone())` immediately after `GLTFLoader.load` guarantees exact, drift-free facial bone offsets.

## 2. Shadow & WebGL2 Checklist for 500+ Bone Characters

- Traverse all loaded meshes and set `obj.castShadow = true; obj.receiveShadow = true; obj.frustumCulled = false` (prevents skinned meshes from popping out when animations move limbs outside rest-pose bounding boxes).
- Enable `renderer.shadowMap.autoUpdate = true` and tune `directionalLight.shadow.normalBias = 0.015` to eliminate shadow acne on layered robes.
- Verify WebGL2 skinning in headless Chromium (SwiftShader or GPU) via Playwright:
  - Check `console` and `pageerror` listeners have zero errors.
  - Query `renderer.info.render.triangles` and `skeleton.bones.length >= 500`.
  - Capture hero 3/4, front, back, close-up portrait, mid-walk stride, and skeleton overlay screenshots, then visually inspect every PNG.
