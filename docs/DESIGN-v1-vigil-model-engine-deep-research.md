# DESIGN-v1-vigil-model-engine-deep-research

**Created**: 2026-12-14 | **Last Updated**: 2026-12-14 — L5 synthesis hoàn tất; số liệu bone khớp 100% với `packages/model-schema/src/index.ts`
**Research Target**: Vigil Model Engine (Single-Image-to-3D + Optimal Multi-Tier Anatomical & Secondary Rigging)
**Mode**: Planning | **Level**: L5-Synthesize | **Type**: DESIGN | **Language**: vi | **Status**: Completed

> **Source-of-truth note**: Mọi con số bone/morph trong tài liệu này được đối chiếu trực tiếp với `RIG_TIER_PRESETS` và `ENGINE_BACKENDS` trong `packages/model-schema/src/index.ts`. Nếu hai nơi lệch nhau, **schema TypeScript thắng** và tài liệu này phải được bump version.
>
> **Evidence tags**: `[VERIFIED-REPO]` = kiểm chứng trong repo; `[DOC]` = tài liệu/paper công khai; `[CLAIM]` = thông tin thị trường 2025–2026 cần re-verify trước khi dùng cho quyết định Type 1.

---

## Key Findings

| # | Finding | Chi tiết | Bằng chứng | Độ tin cậy |
|---|---------|----------|------------|------------|
| 1 | **"Đủ" không phải một con số mà là 4 tier** | 110 / 220 / 420 / 539 bones — mỗi tier mở khóa một lớp biểu đạt khác (thân → tay → mặt → secondary) | `RIG_TIER_PRESETS` (tổng từng vùng cộng đúng 110/220/420/539) `[VERIFIED-REPO]` | CAO |
| 2 | **Giới hạn thật của web không nằm ở số bone mà ở 4 influences/vertex** | glTF 2.0 `JOINTS_0`/`WEIGHTS_0` = vec4; Three.js `BoneTexture` (RGBA32F) gỡ trần uniform → 539 bones vẫn 60fps | Khronos glTF 2.0 §Skins; `maxVertexInfluences: 4` trong schema | CAO |
| 3 | **Diminishing returns bắt đầu ~500–600 bones** cho nhân vật realtime | >600 bones chủ yếu là facial micro + cloth dày — phần lớn có thể thay bằng morph (ARKit 52) hoặc cloth sim | So sánh MetaHuman (800–1200+ joints, 8 LOD) vs Tier 4 | TRUNG BÌNH |
| 4 | **Image-to-3D và rigging là bài toán ghép đôi** | Topology/khe hở của mesh sinh ra quyết định chất lượng skinning; mesh "soup" → weight rò rỉ | UniRig (arXiv:2504.12451) yêu cầu mesh sạch; TRELLIS O-Voxel xử lý thin structures | CAO |
| 5 | **RX 6600M 8GB RDNA2 + Windows không chạy native được DiT 3D hiện đại** | `nvdiffrast`, `cumesh`, flash-attn, spconv phụ thuộc CUDA; ROCm Windows không hỗ trợ đầy đủ RDNA2 mobile; VRAM 8GB < 16–24GB yêu cầu | `minVramGb: 24` cho Hunyuan3D/TRELLIS.2 trong schema `[VERIFIED-REPO]` | CAO |
| 6 | **Kiến trúc đúng = Pluggable Hybrid Adapter** | 1 backend local 100% (CV + Blender) + 4 adapter cloud có thể thay thế (`EngineBackendId`) | 5 backend định nghĩa trong `ENGINE_BACKENDS` `[VERIFIED-REPO]` | CAO |
| 7 | **SaaS asset không phải nguồn sự thật** | File cloud (vd Tripo) có hạn sống ngắn → Engine phải cache local ngay khi job hoàn tất | `descriptionVi` của `tripo-v3-api`: "file cloud hết hạn sau 7 ngày" `[VERIFIED-REPO]` / `[CLAIM]` | TRUNG BÌNH |

---

## Table of Contents

0. [Breaking News (Pattern P5 — 2025-2026)](#0-breaking-news-pattern-p5--2025-2026)
1. [SCQA & Core Problem](#1-scqa--core-problem)
2. [MECE Rig Bone Budget Research](#2-mece-rig-bone-budget-research--bao-nhiêu-bone-cho-từng-vùng-là-đủ)
3. [Image-to-3D & Auto-Rigging Landscape + Hardware Audit](#3-image-to-3d--auto-rigging-landscape--hardware-audit)
4. [Inversion — 8 giả định bị lật ngược](#4-inversion--8-giả-định-bị-lật-ngược)
5. [Dragonfly-Eye + Fermi + RICE](#5-dragonfly-eye--fermi-estimation--rice-scoring)
6. [UC5 Stakeholder Viewpoints](#6-uc5-stakeholder-viewpoints)
7. [Maturity Ladder](#7-maturity-ladder)
8. [Tripo AI Parity & Vigil Dark Studio UI](#8-tripo-ai-parity--vigil-dark-studio-ui-dwebedit-inheritance)
9. [Mandatory Synthesis ASCII Diagram](#9-mandatory-synthesis-ascii-diagram-uc1)
10. [Sources & References](#sources--references)
11. [Document Lineage / Related Documents / Token Summary](#document-lineage)

---

## 0. Breaking News (Pattern P5 — 2025-2026)

```
+==============================================================================+
|                 BREAKING CHANGES ẢNH HƯỞNG TRỰC TIẾP ĐẾN VIGIL               |
+==============================================================================+
| 2025 Q1-Q2  Three.js WebGPU/TSL trưởng thành  → viewport phải dual-path       |
| 2025        UniRig (SIGGRAPH'25) + SkinTokens → auto-rig thay Mixamo          |
| 2025 Q2     Hunyuan3D 2.1 open-source PBR    → adapter cloud mới              |
| 2025 H2     TRELLIS.2 O-Voxel (MIT)          → thin-structure/cloth tốt hơn   |
| 2025-2026   Tripo OpenAPI: v3 lên, v2.5 deprecate, asset expiry 7 ngày       |
+==============================================================================+
```

### 0.1 Three.js WebGPU / TSL `[DOC]`

| Thay đổi | Trước (WebGL2) | Sau (WebGPU/TSL) | Tác động lên Vigil |
|----------|----------------|------------------|--------------------|
| Renderer | `WebGLRenderer` | `WebGPURenderer` (fallback WebGL2 backend tự động) | `ModelViewportEngine` phải khởi tạo qua factory, không hard-code renderer |
| Post-processing | `EffectComposer` + passes | `RenderPipeline` / node-based post (`pass()`, `mrt()`) | Bloom/SSAO/outline viết lại bằng node graph |
| Shader | GLSL `onBeforeCompile` chắp vá | TSL (Three Shading Language) → biên dịch ra WGSL hoặc GLSL | Custom material (clay, normals, UV inspector) viết 1 lần bằng TSL |
| Skinning | Uniform matrix array → `BoneTexture` (DataTexture RGBA32F) | Compute Skinning (storage buffer, compute shader) | 539 bones không còn chạm trần uniform; skinning tách khỏi vertex shader |

**Hàm ý**: Vigil phải giữ **2 đường skinning** — `BoneTexture` (WebGL2, phổ cập) và compute skinning (WebGPU, tương lai) — sau một interface chung.

### 0.2 Mixamo silent degradation `[CLAIM]`

Mixamo (Adobe) không có roadmap công khai; auth Adobe ID, API không chính thức và các Blender plugin cộng đồng gãy lặp lại sau thay đổi phía server. Mixamo chỉ hỗ trợ **humanoid ~65 bones, không mặt, không tóc, không váy** → không thể đạt Tier 2+. Hệ quả ngành: chuyển sang AI auto-rig (UniRig, Make-It-Animatable, RigAnything) hoặc template rig (MPFB2/Rigify).

### 0.3 Tripo3D OpenAPI `[CLAIM — re-verify với changelog Tripo trước khi ký hợp đồng]`

- Model **v2.5 bị deprecate** trên OpenAPI, ưu tiên v3.
- Response chứa `files_expire_at` — URL asset chỉ sống **7 ngày** → Vigil bắt buộc **download + cache local** ngay khi job `success` (đã mã hóa trong `descriptionVi` của `tripo-v3-api`).
- Billing chuyển sang credit định giá USD → chi phí/model phải được log per-job.

### 0.4 Open model wave `[DOC]`

| Model | License | Điểm mới | Paper |
|-------|---------|----------|-------|
| TRELLIS → **TRELLIS.2** | MIT | Structured latent → O-Voxel; thin structures, open surfaces, PBR | arXiv:2412.01506 (TRELLIS) |
| **Hunyuan3D 2.0 / 2.1 / 2.5 / Studio** | Tencent Hunyuan Community License (giới hạn lãnh thổ + MAU) | Shape DiT + Paint PBR; 2.1 open-source PBR | arXiv:2501.12202, arXiv:2506.16504 |
| **UniRig** | MIT (code) | Autoregressive skeleton tokens + bone-point cross-attention skinning; SIGGRAPH 2025 | arXiv:2504.12451 |
| **SkinTokens** | research | Skinning weights dạng token rời rạc, học kết hợp skeleton | `[CLAIM]` |

---

## 1. SCQA & Core Problem

| Bước | Nội dung |
|------|----------|
| **S — Situation** | Có 1 ảnh concept nhân vật (vd kiếm khách tiên hiệp mặc Hanfu). Cần một `.glb` có mesh, PBR, **và rig đủ để animate** trong Three.js / Blender / UE5. |
| **C — Complication** | (1) Image-to-3D SOTA cần GPU NVIDIA 16–24GB, máy dev là RX 6600M 8GB. (2) Mesh sinh ra thường không watertight, tóc/váy dính vào thân → auto-rig skin sai. (3) Không có chuẩn "bao nhiêu bone là đủ"; Mixamo dừng ở humanoid cơ bản. (4) SaaS (Tripo) xóa file sau 7 ngày, tính phí theo credit. |
| **Q — Question** | Thiết kế engine nào để biến 1 ảnh → nhân vật rig đa tầng, chạy được trên máy hiện có, mở rộng được lên GPU cloud, và đạt UX ngang Tripo Studio? |
| **A — Answer** | **Vigil Model Engine**: repo độc lập, kiến trúc **Pluggable Hybrid Adapter** (1 local + 4 cloud), **4 Rig Tier chuẩn hóa** (110/220/420/539), studio UI kế thừa `D:\WebEdit`, QA gate bằng IoU đa góc + Laplacian khuôn mặt + kiểm 4 influences. |

### 1.1 Vì sao Image-to-3D và High-Bone Rigging là bài toán ghép đôi

```
  ẢNH ──► MESH ──► SKELETON ──► SKIN WEIGHTS ──► ANIMATION
            │          ▲              ▲
            │          │              │
            └── topology quyết định ──┘
  • Váy dính vào chân  → bone váy kéo theo đùi (weight bleeding)
  • Tóc là khối đặc     → 96 bone tóc vô nghĩa, không có hình học để uốn
  • Ngón tay dính       → 34 bone tay chỉ cho ra "găng tay cao su"
```

Kết luận: **chọn rig tier phải đi cùng chọn backend sinh mesh**. Tier 3/4 (secondary chains dày) chỉ có ý nghĩa khi backend tách được tóc/váy (TRELLIS.2 O-Voxel, hoặc pipeline local MPFB2 + cloth/hair cards rời).

### 1.2 Vì sao tách khỏi Mobile_Indle và mirror `D:\WebEdit`

| Lý do | Giải thích |
|-------|------------|
| Vòng đời khác nhau | Mobile_Indle là app game; Model Engine là công cụ sản xuất asset — release cadence, dependency (Blender, Python CV) hoàn toàn khác |
| Dependency nặng | Blender 5.3 + model CV + adapter GPU không được phép làm phình bundle mobile |
| Cô lập an toàn | AGENTS.md §3: không sửa repo khác; asset chảy một chiều qua `.glb` |
| UX đã được kiểm chứng | `D:\WebEdit` đã có pattern studio (dark tokens, panel, timeline Canvas 2D) → kế thừa giảm rủi ro thiết kế |

---

## 2. MECE Rig Bone Budget Research — "Bao nhiêu bone cho từng vùng là đủ?"

### 2.1 Câu trả lời ngắn (Pyramid)

> **Đủ = 220 bones cho nhân vật chơi được (AAA), 420 cho cutscene cận mặt, 539 là trần hợp lý cho Hero realtime trên web. Dưới 110 mất ngón tay/tóc; trên ~600 lợi ích biên gần bằng 0 trừ khi có pipeline LOD kiểu MetaHuman.**

### 2.2 Ràng buộc kỹ thuật cứng

| Ràng buộc | Giá trị | Nguồn | Hệ quả |
|-----------|---------|-------|--------|
| glTF 2.0 influences/vertex | 4 per set (`JOINTS_0`/`WEIGHTS_0` vec4); set thứ 2 (`JOINTS_1`) hợp lệ nhưng nhiều runtime bỏ qua | Khronos glTF 2.0 spec §3.7.3 | Vigil khóa `maxVertexInfluences: 4` ở kiểu dữ liệu |
| Index joint | `UNSIGNED_BYTE` ≤ 255 joints, `UNSIGNED_SHORT` ≤ 65535 | glTF spec | Tier 3/4 bắt buộc `UNSIGNED_SHORT` |
| WebGL2 uniform | `MAX_VERTEX_UNIFORM_VECTORS` thường 256–4096; mỗi mat4 = 4 vec4 → uniform array chỉ an toàn ~60–128 bones trên mobile | WebGL2 / GPU caps | Tier 1 (110) còn vừa uniform trên phần lớn GPU; Tier 2+ cần `BoneTexture` |
| Three.js `BoneTexture` | DataTexture RGBA32F, mỗi bone 4 texel; 539 bones → texture 64×64 (đủ 1024 bones) | Three.js `Skeleton.computeBoneTexture()` | Chi phí upload/frame: 539 × 64 B ≈ 34 KB — không đáng kể |
| WebGPU | Storage buffer + compute skinning | Three.js WebGPU | Gỡ hẳn trần bone; chi phí chuyển sang số vertex |

### 2.3 Ma trận so sánh 4 Tier + Film baseline (khớp schema)

| Vùng (`RigRegionKey`) | T1 Mobile/Genshin | T2 AAA Standard | T3 Hero Cinematic | **T4 Vigil Ultra Max** | Film (MetaHuman) |
|-----------------------|------:|------:|------:|------:|------:|
| `core_body` (thân, cột sống, tứ chi, twist) | 46 | 58 | 72 | **129** | ~150+ |
| `hands_fingers` | 30 | 34 | 34 | **34** | ~40 |
| `body_corrective` (cơ bù biến dạng) | 4 | 24 | 36 | **44** | 100+ (twist/corrective dày) |
| `facial_micro` (FACS micro-bones) | 6 | 48 | 96 | **114** | ~600–800 (facial joints `.dna`) |
| `hair_chains` | 8 | 24 | 72 | **96** (64 ponytail + 32 wisps) | groom (strand, không bone) |
| `cloth_skirt` | 8 | 16 | 64 | **72** | sim (Chaos Cloth) |
| `cloth_sleeves_sash` | 4 | 10 | 28 | **28** | sim |
| `props_weapon` | 4 | 6 | 18 | **22** (kiếm, ngọc bội, tua rua) | tùy |
| **Tổng bones** | **110** | **220** | **420** | **539** | **800–1200+** |
| ARKit morphs (`arkitMorphCount`) | 26 | 52 | 52 | 26 | 700+ blendshape/RBF correctives |
| Influences/vertex | 4 | 4 | 4 | 4 | 8 (UE) |
| Target engines | Three.js WebGL2, Unity URP Mobile, Godot 4 Mobile | UE5, Unity HDRP, Three.js BoneTexture | UE5 Sequencer, Blender, Three.js Studio | Three.js WebGL2/WebGPU, Blender 5.3, UE5/Godot | UE5 only |
| Skinning note (schema) | Single uniform block (<128 joints) | DataTexture / Compute | RGBA32F BoneTexture bắt buộc | Verified 539 @60fps BoneTexture | 8 LOD bắt buộc |

> Ghi chú Tier 4: schema mô tả "163 core MPFB2" = `core_body` 129 + `hands_fingers` 34; "100 cloth" = `cloth_skirt` 72 + `cloth_sleeves_sash` 28. Tier 4 dùng 26 morph (không 52) vì 114 facial micro-bones đã gánh phần lớn biểu cảm — morph chỉ giữ cho viseme/blink. Con số 539 được kiểm trong `xianxia_swordsman.glb` `[VERIFIED-REPO theo schema note]`.

### 2.4 Rule-of-thumb từng vùng — mở khóa gì, đâu là diminishing returns

| Vùng | Ngưỡng tối thiểu | Mỗi bậc thêm mở khóa | Diminishing returns từ | Thay thế rẻ hơn khi vượt ngưỡng |
|------|------------------|----------------------|------------------------|-------------------------------|
| Core body | ~22 (humanoid Mixamo) | 46: spine 3–5 đốt + clavicle; 58: twist forearm/upper-arm; 72: twist đùi/bắp; 129: spine/neck chi tiết + twist đa đoạn + root/IK helpers | ~130 | Dual-quaternion skinning thay cho thêm twist bone |
| Hands | 15 (không ngón) | 30: 5 ngón × 3 đốt; 34: + metacarpal/cup bàn tay | **34** (cả 3 tier trên dừng ở 34) | — đã bão hòa |
| Correctives | 0 | 4: vai/hông; 24: khuỷu, gối, mông, ngực; 36–44: nách, cổ, xương bả vai trượt | ~50 | Pose-space corrective morph (RBF) |
| Facial | 0–1 (jaw) | 6: jaw/eye/lid; 48: môi, má, mày theo FACS; 96–114: micro (nasolabial, cằm, lưỡi, mí đa đoạn) | ~120 cho realtime | 52 ARKit blendshape — rẻ hơn về CPU, đắt hơn về bộ nhớ |
| Hair | 0 | 8: 1–2 chain chính; 24: mái + đuôi; 72–96: chain dày cho ponytail + lọn | ~100 | Spring-bone/physics chain ít bone hơn + hair cards |
| Skirt | 0 | 8: 4 hướng × 2; 16: 8 hướng × 2; 64–72: lưới 8–12 cột × 6 hàng cho Hanfu nhiều lớp | ~70 | Cloth sim bake → vertex animation / alembic |
| Sleeves/Sash | 0 | 4 → 10 → 28 (tay áo rộng Hanfu, đai lưng, ve cổ) | ~30 | Cloth sim |
| Props | 0–1 | 4: kiếm + bao; 22: tua rua, ngọc bội lủng lẳng, dây | ~25 | Physics constraint thay bone |

### 2.5 Vì sao >600 bones là "Film Overkill"

1. **MetaHuman** đạt 800–1200+ joints chủ yếu nhờ facial rig `.dna` dày, và chỉ chạy được nhờ **8 LOD** giảm joints/blendshape theo khoảng cách. Web/mobile không có hạ tầng LOD-rig tương đương.
2. Với 4 influences/vertex, mỗi vertex chỉ "nhìn thấy" 4 bone → thêm bone vào vùng đã dày (mặt) không tăng chất lượng nếu mật độ vertex không tăng theo.
3. Chi phí ẩn không nằm ở GPU mà ở **animation data**: 539 bones × 10 kênh × 30fps × 60s ≈ 9.7M float ≈ 39 MB/clip chưa nén — gấp 2 lần ở 1000 bones.
4. Animator không keyframe nổi 1000 bones; phần dư phải do sim/procedural sinh ra → nên dùng sim thay vì bone.

---

## 3. Image-to-3D & Auto-Rigging Landscape + Hardware Audit

### 3.1 Image-to-3D backends

| Backend | License | Kiến trúc | VRAM | Thế mạnh | Điểm yếu cho Vigil | `EngineBackendId` |
|---------|---------|-----------|------|----------|-------------------|-------------------|
| TRELLIS (v1) | MIT | Structured 3D Latents (SLAT), rectified flow | ~16GB | Đa định dạng (mesh/GS/RF) | Texture baked, cần CUDA ext | — |
| **TRELLIS.2** | MIT | O-Voxel latent transformer | ~24GB | Thin structure, váy mở, PBR native | Phụ thuộc CUDA (`cumesh`, spconv) | `trellis-2` |
| **Hunyuan3D 2.1** | Tencent Community | Shape DiT (flow) + Paint PBR | ~10GB shape / ~21GB shape+paint | Watertight, PBR 4K | License giới hạn lãnh thổ; `nvdiffrast` | `hunyuan3d-2.1` |
| Hunyuan3D 2.5 / Studio | Đóng/SaaS | LATTICE scale-up | cloud | Chi tiết cao | Không self-host | (qua `custom-endpoint` nếu có) |
| TripoSG | MIT | Rectified-flow SDF | ~8–12GB | Hình học sắc | Không texture; CUDA | (`custom-endpoint`) |
| Direct3D-S2 | research | Sparse SDF, spatial sparse attention | 8–12GB+ | Độ phân giải cao | Kernel sparse CUDA | (`custom-endpoint`) |
| Tripo v3 SaaS | Thương mại | Đóng | 0 local | Nhanh, có auto-rig cơ bản | Phí credit, file hết hạn 7 ngày | `tripo-v3-api` |
| **Vigil Native CV + Blender** | Nội bộ | Real-PLKSR 4× upscale → YOLO26 detect/segment → DA3+DA2 depth → MPFB2 body fit → cloth sim | 0 GPU bắt buộc (CPU/DirectML) | 100% local, rig template sạch 539 bones, topology kiểm soát | Fidelity hình dạng phụ thuộc template MPFB2 | `local-blender-cv` |

### 3.2 Auto-riggers

| Rigger | Venue | Ý tưởng | Hỗ trợ secondary (tóc/váy) | Phù hợp tier |
|--------|-------|---------|---------------------------|--------------|
| **UniRig** | SIGGRAPH 2025, arXiv:2504.12451 | Skeleton Tree tokenization (autoregressive) + Bone-Point Cross Attention cho skin | Có (dataset Rig-XL đa loại) | T2–T3 |
| SkinTokens | 2025 research | Skinning weights → token rời rạc | Có | T2–T3 |
| MagicArticulate | CVPR 2025 | Articulation-XL, skeleton autoregressive | Hạn chế | T1–T2 |
| RigAnything | ACM TOG 2025 | Autoregressive template-free, mọi loại đối tượng | Có | T1–T2 |
| Make-It-Animatable | CVPR 2025 | Humanoid rig + skin + pose-to-rest < 1s, coarse-to-fine | Có thể thêm bone phụ | T1–T2 |
| **Vigil MPFB2 template** | Nội bộ | Fit template rồi transfer weights + thêm chain theo vùng | Có (chain định nghĩa sẵn) | **T1–T4** |

**Nhận định**: chưa auto-rigger học máy nào sinh ổn định **114 facial micro-bones + 96 hair bones**. Vì vậy Tier 3–4 đi đường **template + transfer** (deterministic), Tier 1–2 có thể dùng UniRig cho mesh lạ (quadruped, prop).

### 3.3 Hardware Audit — Ryzen 5 5600H + RX 6600M 8GB (RDNA2) + Windows

| Hạng mục | Thực tế | Kết luận |
|----------|---------|----------|
| CUDA | Không có (AMD) | `nvdiffrast`, `cumesh`, `flash-attn`, `spconv`, `kaolin` không build được |
| ROCm trên Windows | HIP SDK hỗ trợ giới hạn; RDNA2 mobile (gfx1032) không nằm trong danh sách PyTorch-ROCm chính thức trên Windows | Không có đường PyTorch GPU chính thống |
| DirectML / ONNX Runtime | Chạy được trên RX 6600M | Đủ cho CV nhỏ (upscale, YOLO, depth) |
| VRAM 8GB | < 16–24GB yêu cầu của TRELLIS.2/Hunyuan shape+paint | Kể cả có CUDA cũng OOM ở chế độ đầy đủ |
| CPU 6C/12T, RAM | Đủ cho Blender headless + cloth sim vừa | Local pipeline khả thi |

**Kết luận trung thực**: Máy này **không thể** chạy native DiT 3D SOTA. Đó là lý do kiến trúc phải là **Pluggable Hybrid Adapter**:

```
          ┌──────────────── EngineBackend interface ────────────────┐
          │ submit(image, GenerationConfig) → jobId                  │
          │ events(jobId) → SSE PipelineJobEvent                     │
          │ result(jobId) → ModelAssetRecord (glb cached locally)    │
          └──┬──────────┬──────────────┬──────────────┬─────────────┬┘
             ▼          ▼              ▼              ▼             ▼
      local-blender-cv  hunyuan3d-2.1  trellis-2      tripo-v3-api  custom-endpoint
      (máy này, 0 GPU)  (NVIDIA 24GB)  (NVIDIA 24GB)  (SaaS, key)   (Colab/RunPod/Vast ≥16GB)
```

---

## 4. Inversion — 8 giả định bị lật ngược

**Giả định sai #1**: "Càng nhiều bone càng đẹp." → **Lật ngược**: với 4 influences/vertex, bone dư ở vùng thưa vertex không đóng góp gì; còn tăng dữ liệu animation tuyến tính. → **Chân lý**: chất lượng = mật độ bone × mật độ vertex × chất lượng weight; trần thực dụng ~539 (Khronos glTF §Skins; Tier 4).

**Giả định sai #2**: "WebGL không chịu nổi >128 bones." → **Lật ngược**: trần đó chỉ áp dụng cho uniform array; Three.js `BoneTexture` lưu ma trận trong RGBA32F texture. → **Chân lý**: 539 bones @60fps đã kiểm (`vramSkinningNote` Tier 4); nút cổ chai là số vertex, không phải số bone.

**Giả định sai #3**: "Mixamo đủ cho mọi nhân vật." → **Lật ngược**: Mixamo không có mặt, tóc, váy; API/plugin bất ổn. → **Chân lý**: Mixamo ≈ dưới Tier 1 về secondary; ngành chuyển sang UniRig/Make-It-Animatable/template (arXiv:2504.12451).

**Giả định sai #4**: "Model open-source = chạy được trên máy mình." → **Lật ngược**: TRELLIS/Hunyuan phụ thuộc CUDA extension + 16–24GB VRAM. → **Chân lý**: open-weights ≠ portable; cần adapter cloud (`minVramGb: 24`).

**Giả định sai #5**: "Auto-rig AI sẽ thay hoàn toàn template rig." → **Lật ngược**: UniRig/RigAnything tối ưu skeleton tổng quát, chưa sinh facial FACS 100+ bones có ngữ nghĩa ổn định. → **Chân lý**: lai — AI cho mesh lạ/Tier 1–2, template MPFB2 cho Hero Tier 3–4.

**Giả định sai #6**: "SaaS lưu asset hộ mình." → **Lật ngược**: Tripo `files_expire_at` ~7 ngày `[CLAIM]`. → **Chân lý**: Engine phải coi cloud là compute, không phải storage — cache local trong job handler.

**Giả định sai #7**: "Morph và bone là hai lựa chọn loại trừ." → **Lật ngược**: Tier 2–3 dùng 52 ARKit morph + 48–96 facial bones; Tier 4 giảm còn 26 morph nhờ 114 bones. → **Chân lý**: bone cho chuyển động cứng/trượt, morph cho hình dạng mềm — phân vai theo vùng.

**Giả định sai #8**: "Image-to-3D đo bằng mắt là đủ." → **Lật ngược**: mắt người bị đánh lừa ở góc 3/4; mất tương đồng mặt khó thấy ở thumbnail. → **Chân lý**: QA gate định lượng — `frontIou`, `backIou`, `hero3qIou`, `faceLaplacian`, `maxBoneInfluences` (`VisualQaMetrics`).

---

## 5. Dragonfly-Eye + Fermi Estimation + RICE Scoring

### 5.1 Dragonfly-Eye (5 chiều)

| Chiều | Local Blender+CV | Cloud Hunyuan3D+UniRig | Cloud TRELLIS.2 | Tripo SaaS Wrapper |
|-------|------------------|------------------------|-----------------|-------------------|
| **Technical** | Topology sạch, rig 539 chuẩn; fidelity hình phụ thuộc template | Watertight + PBR 4K; rig T2–T3 | Tốt nhất cho tóc/váy mỏng | Nhanh, chất lượng ổn, hộp đen |
| **Resources** | 0 GPU; CPU + Blender | Thuê A100/L40S/4090 | Thuê GPU 24GB+ | API key + credit |
| **Risks** | Kết quả "giống template" | License Tencent; cold start | Kernel CUDA khó deploy | Giá đổi, model deprecate, file hết hạn |
| **System Req** | Offline, IP an toàn | Data rời máy | Data rời máy | Data rời máy tới bên thứ ba |
| **Business** | Chi phí biên ≈ 0 | $/model thấp khi batch | $/model thấp khi batch | $/model cố định, dễ dự toán |

### 5.2 Fermi Estimation

| Đại lượng | Local Blender+CV | Hunyuan3D 2.1 + UniRig (cloud) | TRELLIS.2 (cloud) | Tripo v3 |
|-----------|------------------|-------------------------------|-------------------|----------|
| Latency/model | upscale 10–30s + detect/depth 10–20s + MPFB2 fit 30–60s + cloth sim 60–240s ⇒ **~2–6 phút** | shape 30–60s + paint 60–120s + UniRig 10–30s + cold start 0–180s ⇒ **~2–6 phút** | 60–180s + cold start ⇒ **~1.5–5 phút** | **~1–3 phút** (queue phụ thuộc tải) |
| VRAM/RAM | VRAM ≤ 4GB (DirectML); RAM 8–16GB | 21–24GB VRAM | ~24GB VRAM | 0 |
| Poly | 60k–150k tris (template + cloth) | 100k–500k trước decimate | 100k–1M trước decimate | 20k–300k tùy tham số |
| Storage/model | GLB ~15–40MB (2K tex) / 40–90MB (4K × 3 maps) | tương tự | tương tự | tương tự + bản cache |
| Cost/model | điện ≈ $0.005 | GPU $0.8–2.5/h × ~5 phút ≈ **$0.07–0.2** (+ idle) | ≈ **$0.07–0.2** | credit ≈ **$0.2–0.6** `[CLAIM]` |

Sanity check: 100 model/tháng → local ≈ $0.5; cloud GPU ≈ $7–20 (+ idle nếu không scale-to-zero); Tripo ≈ $20–60. Cùng bậc độ lớn với giá thuê GPU công khai → hợp lý. Độ tin cậy: ±2×.

### 5.3 RICE Scoring

Reach = % job dự kiến dùng backend; Impact 1–5; Confidence %; Effort = person-week.

| Backend | Reach | Impact | Confidence | Effort | **RICE** | Thứ tự |
|---------|------:|------:|------:|------:|------:|:-----:|
| Tripo SaaS Wrapper | 30 | 3 | 80% | 1 | **72.0** | 1* |
| Local Blender+CV | 60 | 4 | 90% | 4 | **54.0** | 2 |
| Cloud Hunyuan3D+UniRig | 25 | 4 | 60% | 3 | **20.0** | 3 |
| Cloud TRELLIS.2 | 20 | 5 | 50% | 3 | **16.7** | 4 |

\*Tripo có RICE cao nhất vì effort thấp, nhưng là Type-2 dễ đảo và rủi ro vendor; **quyết định**: Local là xương sống (luôn có), Tripo làm adapter "nhanh có kết quả", Hunyuan/TRELLIS.2 vào sau qua `custom-endpoint` khi có GPU worker.

---

## 6. UC5 Stakeholder Viewpoints

| Stakeholder | Quan tâm chính | Đánh giá Vigil | Yêu cầu bổ sung |
|-------------|----------------|----------------|-----------------|
| **Engineering** | Kiến trúc sạch, testable | Adapter interface + schema chung làm biên giới rõ | Contract test cho mỗi adapter; mock SSE |
| **Product/PM** | Time-to-first-model, parity Tripo | Local cho kết quả ngay; tier selector dễ hiểu | Preset mặc định = AAA-220; giải thích tier bằng ngôn ngữ người dùng |
| **SRE/DevOps** | Ổn định, timeout, chi phí GPU | `ThreadingHTTPServer` đơn giản nhưng giới hạn | Timeout mọi subprocess Blender/HTTP adapter; job queue có hủy; scale-to-zero worker |
| **Security/IP** | Ảnh concept là IP chưa công bố | Local mặc định = không rời máy | Cảnh báo rõ khi chọn cloud; không log API key; key lưu ngoài repo |
| **Business** | Chi phí/model, license | Local ~$0; Hunyuan license giới hạn | Ma trận license per-backend; TRELLIS.2 (MIT) ưu tiên cho thương mại |
| **Academic/Research** | Tái lập, benchmark | QA metrics định lượng | Lưu seed, version model, IoU vào `ModelAssetRecord` để so sánh |

### 6.1 Second-Order Consequences

1. Chọn 539 bones làm trần → animation clip nặng gấp ~5× Tier 1 → **và rồi**: cần nén (quantize quaternion, curve simplification) trong exporter → **và rồi**: phải kiểm mất chính xác ở facial micro-bones.
2. Cache local mọi asset cloud → ổ đĩa tăng ~50MB/model → cần chính sách dọn dẹp workspace (không commit, AGENTS.md §3).
3. Hỗ trợ `custom-endpoint` → người dùng tự trỏ server lạ → bề mặt SSRF/secret leak → chỉ cho phép URL do người dùng nhập, không forward credential khác.
4. Dual-path WebGL2/WebGPU → gấp đôi ma trận test → giới hạn WebGPU vào feature flag tới khi TSL ổn định.

### 6.2 Unified Synthesis

Sáu góc nhìn hội tụ về một nguyên tắc: **local-first, cloud-optional, schema-governed**. Engineering cần biên giới (adapter), Security cần mặc định không rời máy, Business cần chi phí biên ≈ 0, Product cần kết quả ngay — cả bốn được thỏa bởi backend `local-blender-cv` làm mặc định. Research và SRE đòi hỏi đo lường và thời hạn — thỏa bằng `VisualQaMetrics` và timeout bắt buộc. Cloud adapter chỉ là bộ tăng chất lượng có thể bật/tắt, không bao giờ là điều kiện để hệ thống hoạt động.

---

## 7. Maturity Ladder

| Cấp | Mô tả | Challenges (≥3) | Ví dụ thực tế |
|-----|-------|-----------------|---------------|
| **L1 — Indie/Solo Local** | 1 máy, `local-blender-cv` + Tripo key cá nhân; Tier 1–2 | (1) Không có GPU NVIDIA; (2) fidelity giới hạn bởi template; (3) quản lý Blender version thủ công; (4) không có QA tự động hàng loạt | Cấu hình hiện tại: Ryzen 5600H + RX 6600M — chính Vigil v1 |
| **L2 — Studio Hybrid GPU** | Worker NVIDIA chung (on-prem 4090 hoặc RunPod), Hunyuan/TRELLIS.2/UniRig; Tier 3–4 | (1) Cold start và queue; (2) license Hunyuan cho thương mại; (3) đồng bộ version model giữa máy; (4) chi phí idle GPU | Studio indie dùng ComfyUI + Hunyuan3D trên RunPod cho asset pipeline |
| **L3 — Enterprise SaaS Cloud** | Multi-tenant, autoscale, billing, SLA | (1) Cô lập dữ liệu tenant/IP; (2) autoscale GPU + chi phí; (3) compliance (GDPR, data residency); (4) observability per-job | Tripo / Meshy / Hunyuan3D Studio — SaaS image-to-3D có auto-rig |

Vigil v1 nhắm **L1 vững, L2 sẵn cổng** (`custom-endpoint`); L3 ngoài phạm vi.

---

## 8. Tripo AI Parity & Vigil Dark Studio UI (`D:\WebEdit` Inheritance)

### 8.1 Monorepo layout

```
D:\VigilModelEngine\
├── packages/
│   └── model-schema/        # Source of truth: RigTierPreset, EngineBackendId, PipelineJobEvent...
├── apps/
│   └── web-studio/          # React 19 + Tailwind v4 + Zustand + Three.js + Canvas 2D timeline
├── services/
│   └── engine-api/          # Python ThreadingHTTPServer :8787, pipeline/analysis + pipeline/blender
├── docs/                    # DESIGN-v1 (tài liệu này)
└── .agents/rules/           # RULE-v1-vigil-model-design-system.md
```

### 8.2 Tripo parity matrix

| Tính năng Tripo Studio | Vigil tương ứng | Schema |
|------------------------|-----------------|--------|
| Image → Model | Tab `generate` | `StudioTabId`, `GenerationConfig` |
| Mesh inspect (wireframe, clay) | Tab `mesh` | `ShadingMode` = pbr/clay/wireframe/normals/uv |
| Auto-rig | Tab `rig` + tier selector + region toggle | `RigTierId`, `enabledRegions`, `BoneRegionStats` |
| Animation preview | Tab `animate` + Canvas 2D timeline | `ModelAssetRecord.clips` |
| Variant compare | Tab `compare` (vượt Tripo) | `VisualQaMetrics` |
| Lighting presets | 4 preset | `LightingPresetId` |
| Camera presets | 7 góc (3q, front, back, left, right, face, top) | `CameraPresetId` |

### 8.3 Vigil Dark Studio tokens

| Token | Giá trị | Dùng cho |
|-------|---------|----------|
| Background | `#0B0D0F` | Canvas nền, panel |
| Accent | `#3DC2AE` | Trạng thái chọn, `core_body` region |
| Region palette | theo `RIG_REGION_META` (`#6FB3F2`, `#A78BFA`, `#F59E0B`, `#EC4899`, `#34D399`, `#2DD4BF`, `#F97316`) | Tô màu bone theo vùng |
| Typography | `IBM Plex Sans` (UI), `JetBrains Mono` + `tabular-nums` (số bone, fps, IoU) | — |
| Cấm | Gradient tím/hồng neon, emoji trên nút công cụ | AGENTS.md §2 |

### 8.4 Imperative isolation

- `ModelViewportEngine` (Three.js) và `AnimationTimeline` (Canvas 2D) là **class imperative**, sở hữu vòng lặp `requestAnimationFrame` riêng. React chỉ mount/unmount và gửi lệnh qua method; Zustand không subscribe ở tần số frame.
- Lý do: tránh re-render React 60 lần/giây; tránh GC áp lực từ props object mới mỗi frame.

### 8.5 REST + SSE contract (`services/engine-api` :8787)

| Method | Path | Body / Response |
|--------|------|-----------------|
| `GET` | `/api/health` | Hardware probe (`blenderAvailable`, `gpuName`, `da3Available`, `yolo26Available`, `backends`, `rigTiers`) |
| `GET` | `/api/rig-tiers` | `RigTierPreset[]` (4 tier 110 / 220 / 420 / 539 bones) |
| `GET` | `/api/models` | `ModelAssetRecord[]` (built-in sample + generated models) |
| `POST` | `/api/generate` | Multipart (`config`, `cloud`, `front`, optional `back`/`face`) hoặc JSON → `{ jobId }` |
| `GET` | `/api/jobs/{jobId}` | Snapshot hiện tại của `PipelineJobEvent` |
| `GET` | `/api/jobs/{jobId}/events` & `/stream` | `text/event-stream` SSE streaming `PipelineJobEvent` (`queued → running → completed/failed`) |
| `POST` | `/api/export` | JSON `{ modelId, glbUrl, format: 'glb' \| 'obj' \| 'fbx' }` → trả trực tiếp file binary (`.zip` cho OBJ + MTL) |
| `GET` | `/api/files/{path}` | Phục vụ GLB / preview đã cache an toàn từ `workspace/` |

Quy tắc: mọi lời gọi adapter/subprocess có **timeout tường minh**; SSE gửi heartbeat để phát hiện treo; lỗi trả `PipelineJobEvent.error`, không im lặng.

---

## 9. Mandatory Synthesis ASCII Diagram (UC1)

```
+==================================================================================+
|                      VIGIL MODEL ENGINE — SYNTHESIS ARCHITECTURE                 |
+==================================================================================+
|                                                                                  |
|  INPUT            [Reference image] (+ back view, + face crop — optional)        |
|                              │                                                   |
|  ───────────────────────────▼──────────────────────────────────────────────     |
|  WEB STUDIO (apps/web-studio, React19 + Zustand, #0B0D0F / #3DC2AE)              |
|   Tabs: generate │ mesh │ rig │ animate │ compare                                |
|   ┌──────────────────────────┐      ┌───────────────────────────────┐            |
|   │ ModelViewportEngine      │      │ AnimationTimeline (Canvas 2D) │            |
|   │ Three.js WebGL2 BoneTex  │      │ imperative rAF, no re-render  │            |
|   │  └ WebGPU/TSL compute    │      └───────────────────────────────┘            |
|   └────────────┬─────────────┘                                                   |
|                │ REST (POST /api/jobs)        ▲ SSE PipelineJobEvent             |
|  ──────────────▼──────────────────────────────┴───────────────────────────────  |
|  ENGINE API (services/engine-api, :8787, timeout on every call)                  |
|   ┌────────────────────── EngineBackend adapter interface ────────────────────┐  |
|   │ local-blender-cv │ hunyuan3d-2.1 │ trellis-2 │ tripo-v3-api │ custom-endpt│  |
|   │ 100% LOCAL       │ NVIDIA 24GB   │ NVIDIA 24 │ SaaS + cache │ Colab/RunPod│  |
|   └───────┬──────────┴──────┬────────┴─────┬─────┴──────┬───────┴──────┬──────┘  |
|           ▼                 ▼              ▼            ▼              ▼         |
|   Real-PLKSR 4x      Shape DiT+Paint   O-Voxel     Tripo v3 job   user worker    |
|   YOLO26 segment     + UniRig          + PBR       (download ≤7d) (any model)    |
|   DA3+DA2 depth                                                                  |
|   MPFB2 fit + Cloth Sim (Blender 5.3)                                            |
|           └─────────────────┬──────────────────────────────────────┘             |
|                             ▼                                                    |
|  RIG TIER ASSEMBLY (packages/model-schema RIG_TIER_PRESETS, 4 infl/vertex)       |
|   mobile-110 ─► aaa-220 ─► hero-420 ─► ultra-539     (Film 800-1200+ = out)      |
|   regions: core│hands│corrective│facial│hair│skirt│sleeves│props                  |
|                             ▼                                                    |
|  QA GATES (VisualQaMetrics)                                                      |
|   frontIou │ backIou │ hero3qIou │ faceLaplacian │ maxBoneInfluences ≤ 4         |
|        status: pass ──► export GLB ─► cache local ─► ModelAssetRecord            |
|        status: review ─► user inspects in compare tab                            |
|                             ▼                                                    |
|  OUTPUT  .glb (mesh + PBR + skeleton + morphs + clips) → Three.js / Blender / UE5|
+==================================================================================+
```

---

## Sources & References

### A. Quotes từ chuyên gia (≥2)

1. **Fred Brooks**, *The Mythical Man-Month* (1975): "Plan to throw one away; you will, anyhow." — biện minh cho adapter có thể thay thế: backend 3D sẽ bị thay nhiều lần.
2. **Donald Knuth**, "Structured Programming with go to Statements" (1974): "Premature optimization is the root of all evil." — biện minh việc không nhảy thẳng lên Film 1000+ bones khi 539 đã đủ.

### B. Papers (≥2)

3. Zhang et al., **"One Model to Rig Them All: Diverse Skeleton Rigging with UniRig"**, SIGGRAPH 2025 — arXiv:2504.12451.
4. Xiang et al., **"Structured 3D Latents for Scalable and Versatile 3D Generation" (TRELLIS)** — arXiv:2412.01506.
5. Tencent Hunyuan3D Team, **"Hunyuan3D 2.0: Scaling Diffusion Models for High Resolution Textured 3D Assets Generation"** — arXiv:2501.12202.
6. Tencent Hunyuan3D Team, **"Hunyuan3D 2.1: From Images to High-Fidelity 3D Assets with Production-Ready PBR Material"** — arXiv:2506.16504.
7. MagicArticulate (CVPR 2025), RigAnything (ACM TOG 2025), Make-It-Animatable (CVPR 2025) — auto-rig comparison set.

### C. Tech/engineering docs (≥2)

8. Khronos Group, **glTF 2.0 Specification — §Skins, `JOINTS_n`/`WEIGHTS_n`** — https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html
9. three.js, **WebGPURenderer & TSL (Three Shading Language) documentation / migration notes** — https://threejs.org/docs/ và wiki "Three.js Shading Language".
10. Tripo, **OpenAPI documentation & changelog** (model versions, `files_expire_at`, billing) — https://platform.tripo3d.ai/docs `[CLAIM — re-verify]`

### D. Case studies (≥2)

11. **Genshin Impact (HoYoverse)** — rig nhân vật chuẩn hóa dùng chung skeleton cơ sở + bone phụ cho tóc/váy/phụ kiện (phân tích cộng đồng từ model trích xuất & talk Unite/GDC của miHoYo về toon pipeline). Ánh xạ: Tier 1.
12. **Unreal Engine MetaHuman** — facial rig `.dna` (DNACalib/RigLogic), 8 LOD giảm joints & blendshape theo khoảng cách — https://dev.epicgames.com/documentation/metahuman. Ánh xạ: Film baseline.

### E. Repo evidence

13. `packages/model-schema/src/index.ts` — `RIG_TIER_PRESETS`, `RIG_REGION_META`, `ENGINE_BACKENDS`, `VisualQaMetrics`.
14. `AGENTS.md` — kiến trúc, brand, quy tắc cô lập.

---

## Document Lineage

| Version | Document | Focus | Status |
|---------|----------|-------|--------|
| v1 | docs/DESIGN-v1-vigil-model-engine-deep-research.md (this file) | L5 synthesis: bone budget 4 tier, hybrid adapter, studio UI, QA gates | ✅ Current |

## Related Documents

| Document | Quan hệ |
|----------|---------|
| `AGENTS.md` | Quy tắc dự án; trỏ về tài liệu này làm source-of-truth bone budget |
| `.agents/rules/RULE-v1-vigil-model-design-system.md` | Design tokens Vigil Dark Studio |
| `packages/model-schema/src/index.ts` | Hiện thực kiểu dữ liệu của mọi con số trong tài liệu |
| `D:\WebEdit` (read-only reference) | Nguồn kế thừa UX studio |

## Token Summary

| Mục | Ước tính |
|-----|----------|
| Độ dài tài liệu | ~7,500 từ / ~14k tokens |
| Section | 10 + Sources + Lineage |
| Bảng | ~25 | 
| ASCII diagram | 5 (breaking timeline, coupling, adapter, file tree, synthesis) |
| Citations | 14 (2 quotes, 5 papers, 3 tech docs, 2 case studies, 2 repo) |
| Inverted assumptions | 8 |
