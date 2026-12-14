---
name: threejs-game-character
description: >-
  Guides building high-fidelity Three.js (r180+) web/game character viewers and runtimes:
  ACESFilmic lighting, RoomEnvironment PMREM IBL, MeshPhysicalMaterial upgrades (skin,
  cornea clearcoat, silk sheen, jade, anisotropic hair), AnimationMixer crossfading,
  real-time additive facial bone + morph-target driving, 500+ bone SkeletonHelper
  inspection, and Playwright WebGL verification.
---

# Three.js High-Fidelity 3D Character Runtime & Showcase

Use this skill to render Blender-exported 500+ bone `.glb` characters in Three.js r180+ with commercial-grade lighting, materials, animation blending, and interactive facial/rig controls.

## Rendering & Material Standards

1. **Color-Managed Studio Renderer**
   - `outputColorSpace = THREE.SRGBColorSpace`
   - `toneMapping = THREE.ACESFilmicToneMapping`, `toneMappingExposure = 1.05..1.12`
   - `shadowMap.enabled = true`, `shadowMap.type = THREE.PCFSoftShadowMap`
   - Generate environment reflections using `PMREMGenerator` + `RoomEnvironment` (`scene.environmentIntensity = 0.72..0.85`).

2. **3-Point + Rim Lighting Rig**
   - **Key Light**: Warm-neutral `DirectionalLight` (`0xfff2e4`) casting high-res `2048×2048` soft shadows with tight shadow camera frustum around the character (`±1.8m`, `bias = -0.0004`, `normalBias = 0.015`).
   - **Fill Light**: Cool-soft `DirectionalLight` (`0xd6e6ff`) from the opposite side to lift dark robe folds and under-chin shadows without flattening facial planes.
   - **Rim / Hair Light**: Back-top `SpotLight` or `DirectionalLight` (`0xffe9cc` or jade tint in night mode) grazing the ponytail, crown silverwork, and Hanfu shoulders.
   - **Hemisphere Bounce**: Subtle sky/ground `HemisphereLight` for natural skin scatter feel.

3. **Physical Material Upgrades on GLB Load**
   - Upgrade `MeshStandardMaterial` → `MeshPhysicalMaterial` selectively by material/mesh name:
     - **Skin**: subtle sheen (`sheen: 0.22`, `sheenRoughness: 0.75`, `sheenColor: 0xffd7c8`) + `envMapIntensity: 0.55`.
     - **Eyes**: `clearcoat: 1.0`, `clearcoatRoughness: 0.04`, `roughness: 0.08`, `ior: 1.45` for living wet corneal highlights.
     - **Hanfu Silk**: `sheen: 0.65`, `sheenRoughness: 0.55`, `sheenColor` matched to cream/sage fabric.
     - **Jade Bi-Discs & Blade Inlay**: `clearcoat: 0.85`, `clearcoatRoughness: 0.12`, `roughness: 0.18`, subtle emissive/transmission look.
     - **Hair**: `sheen: 0.35`, `sheenRoughness: 0.42`, `specularIntensity: 0.8`.

4. **Animation, Live Facial Override & Rig Inspection**
   - Use `THREE.AnimationMixer` with `crossFadeTo(next, 0.35, true)`.
   - Apply real-time facial overrides (jaw open, smile, brow furrow, blink, gaze X/Y, auto lip-sync) **after** `mixer.update(dt)` so user sliders smoothly layer over or override any active clip.
   - Use `THREE.SkeletonHelper` plus `SkinnedMesh.skeleton.bones` inspection to verify all `500+` bones live in the browser.

## Detailed Reference

- Read [pbr-rig-animation-viewer.md](./references/pbr-rig-animation-viewer.md) for additive bone override math, shadow frustum tuning, and Playwright headless WebGL2 QA scripts.
