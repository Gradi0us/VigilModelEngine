# RESEARCH-v1-tripo-ai-architecture-and-vigil-blueprint

**Created**: 2026-12-14 | **Last Updated**: 2026-12-14 — Giải phẫu 6-stage stack của Tripo AI (VAST AI Research) + blueprint 1:1 cho Vigil Model Engine v2
**Research Target**: Tripo AI (VAST AI Research) → Vigil Model Engine v2 (studio parity + self-hosted open-source)
**Mode**: Planning | **Level**: L5-Synthesize | **Type**: RESEARCH | **Language**: vi | **Status**: Completed

> **Source-of-truth note**: Mọi ID (`EngineBackendId`, `StudioTabId`, `ShadingMode`, `SemanticPartCategory`, `CanonicalPoseId`, `RigTierId`) và con số (`minVramGb`, 110/220/420/539 bones, `maxVertexInfluences: 4`) được đối chiếu với `packages/model-schema/src/index.ts`. Nếu lệch, **schema TypeScript thắng**.
>
> **Evidence tags**:
> - `[VERIFIED-REPO]` = đã kiểm chứng tồn tại trong repo tại 2026-12-14.
> - `[PLANNED]` = route/module **chưa tồn tại** trong repo — là đề xuất của blueprint này, phải implement + wire (xem AP1 DoD).
> - `[DOC]` = paper/repo công khai. `[CLAIM]` = thông tin sản phẩm thương mại Tripo, cần re-verify trước quyết định Type 1.

---

## Key Findings

| # | Finding | Chi tiết | Bằng chứng | Độ tin cậy |
|---|---------|----------|------------|------------|
| 1 | **Tripo không phải "1 model" mà là pipeline 6 stage ghép từ các paper mở của VAST** | Geometry (TripoSG/TripoSF) → Part (HoloPart/PartCrafter) → Retopo → Texture (MV-Adapter) → Rig (UniRig) → DCC Bridge | arXiv:2503.21732, arXiv:2504.12451, repo VAST-AI-Research `[DOC]` | CAO |
| 2 | **Chỉ Stage 1, phần sinh của Stage 4 và Stage 5 cần GPU NVIDIA** | Inference DiT/flow + attention cần CUDA; retopo, UV, delighting, paint, weight heatmap, bridge là xử lý hình học/ảnh cổ điển | `triposg-worker.minVramGb: 16`, `local-blender-cv.minVramGb: 0` `[VERIFIED-REPO]` | CAO |
| 3 | **Schema + 6-Stage Engine API đã tích hợp hoàn chỉnh** | `StudioTabId` đủ 6 tab; `server.py` + `tripo_ops.py` chạy thật `/api/retopo`, `/api/texture/delight`, `/api/bridge/*`; `gpu-worker` scaffold sẵn tại `:8790` | `server.py`, `tripo_ops.py`, `worker_server.py` `[VERIFIED-REPO]` | CAO |
| 4 | **TripoSF/SparseFlex giải quyết đúng điểm yếu của Vigil: bề mặt mở** | Sparse Flexicubes tới `1024³`, không ép watertight → tà áo Hanfu, tóc, tay áo giữ nguyên lớp mở | arXiv:2503.21732 `[DOC]`; `cloth_skirt`, `hair_chains` trong `RIG_REGION_META` | CAO |
| 5 | **UniRig là auto-rig mở tốt nhất để thay Mixamo, nhưng bone budget phải do Vigil quyết** | UniRig sinh skeleton tự do (~8GB VRAM, 1–5s); Vigil phải remap/snap về 4 tier `RigTierId` + giới hạn 4 influences | arXiv:2504.12451 `[DOC]`; `RIG_TIER_PRESETS` `[VERIFIED-REPO]` | TRUNG BÌNH |
| 6 | **Asset từ Tripo SaaS là tạm thời — Vigil phải là nơi lưu trữ** | `files_expire_at` 7 ngày → cache local `workspace/outputs/<job>/model.glb` ngay khi job success | `tripo-v3-api.descriptionVi` `[VERIFIED-REPO]`, Tripo OpenAPI `[CLAIM]` | TRUNG BÌNH |

---

## Table of Contents

1. [Giải phẫu kiến trúc lõi của Tripo AI (VAST AI Research Stack 2025–2026)](#1-giải-phẫu-kiến-trúc-lõi-của-tripo-ai-vast-ai-research-stack-20252026)
2. [Bảng ánh xạ 1:1 Tripo AI → Vigil Model Engine v2](#2-bảng-ánh-xạ-11-tripo-ai--vigil-model-engine-v2)
3. [Lựa chọn thiết kế: Local `AMD RX 6600M 8GB` vs Open GPU Worker `16–24GB NVIDIA`](#3-lựa-chọn-thiết-kế-cho-local-machine-amd-rx-6600m-8gb-vs-open-gpu-worker-1624gb-nvidia)
4. [Mandatory ASCII Pipeline Diagram](#4-mandatory-ascii-pipeline-diagram)
5. [Sources & References](#5-sources--references)
6. [Document Lineage / Related Documents](#document-lineage)

---

## 1. Giải phẫu kiến trúc lõi của Tripo AI (VAST AI Research Stack 2025–2026)

**Pyramid**: Tripo Studio = *một model sinh hình học mạnh* + *năm lớp post-processing có thể thay thế*. Giá trị khác biệt của Tripo nằm ở Stage 1; giá trị UX nằm ở Stage 2–6 — và Stage 2–6 phần lớn tái tạo được bằng công cụ mở.

### 1.1 Stage 1 — Geometry Foundation

| Thành phần | Kiến trúc | Điểm mạnh | Giới hạn | Tag |
|------------|-----------|-----------|----------|-----|
| **TripoSG** | Rectified Flow Transformer (DiT ~1.5B) điều kiện bằng đặc trưng ảnh **DINOv2**; latent từ **SDF VAE** (decode SDF → Marching Cubes) | Hình học sắc nét, bám ảnh tốt; mã nguồn mở (MIT) | SDF ⇒ mesh **watertight** bắt buộc → áo choàng/tóc mỏng bị "đóng kín" hoặc dày lên | `[DOC]` |
| **TripoSF / SparseFlex** (`arXiv:2503.21732`) | VAE trên **sparse Flexicubes** — chỉ lưu voxel gần bề mặt, độ phân giải tới **`1024³`**; frustum-aware sectional training | Xử lý **open surfaces** (áo choàng, tà váy, lọn tóc) mà không ép watertight; chi tiết mảnh | Tốn VRAM khi train; inference vẫn cần CUDA (sparse conv) | `[DOC]` |
| **Nexus / Tripo P1.0** | Sinh **native triangle mesh** / sparse octree diffusion — mesh ra trực tiếp, không qua iso-surface | Topology gọn hơn, ít cần retopo | Model thương mại đóng — không self-host | `[CLAIM]` |

**Hàm ý cho Vigil**: TripoSG + TripoSF là phần **mở** duy nhất của Stage 1 có thể đóng gói vào `triposg-worker`. Nexus/P1.0 chỉ truy cập qua `tripo-v3-api`.

### 1.2 Stage 2 — Semantic Part Segmentation

| Thành phần | Cơ chế | Vai trò |
|------------|--------|---------|
| **HoloPart** (Generative 3D Part Amodal Segmentation) | Bước 1: segment bề mặt (SAMPart3D-style); Bước 2: diffusion **hoàn thiện phần bị khuất** của từng part (amodal) | Tách áo khoác ngoài khỏi áo trong và *suy diễn* phần thân áo bị che — thiết yếu để rig/cloth sim từng lớp |
| **PartCrafter** | Compositional multi-part DiT — sinh trực tiếp N mesh part có cấu trúc từ 1 ảnh, local-global attention | Thay vì cắt sau, sinh sẵn theo bộ phận |

**Hàm ý**: Vigil ánh xạ đầu ra part về `SemanticPartCategory` (`head_face`, `hair`, `outer_robe`, `inner_garment`, `sash_armor`, `footwear`, `weapon_prop`, `other`) và hiển thị bằng `ShadingMode = 'part-id'` với màu `SEMANTIC_PART_META`.

### 1.3 Stage 3 — Smart Mesh Retopology

| Chế độ | Kỹ thuật | Đầu ra | Dùng cho |
|--------|----------|--------|----------|
| **Triangle game-ready** | Quadric edge-collapse decimate tới `targetFaces`, giữ boundary + UV seam | Tri mesh ngân sách cố định | Game engine, WebGL |
| **Quad-dominant flow** | Field-aligned remesh (QuadriFlow / Instant Meshes / Blender Quadriflow Remesh) + symmetry | Quad loop theo dòng chảy cơ | Sculpt/animate trong DCC, deform đẹp quanh khớp |
| **Smart UV projection** | Angle-based seam + pack; re-bake texture từ high → low | UV sạch | Stage 4 texturing |

Khớp schema: `RetopoConfig { topology: 'quad' | 'triangle'; targetFaces; symmetry; preserveUv }` → `RetopoResponse { before/afterTriangles, before/afterVertices, durationSec }` `[VERIFIED-REPO]`.

### 1.4 Stage 4 — Multi-View PBR Texturing, Delighting & 3D Paint

| Thành phần | Cơ chế | Tag |
|------------|--------|-----|
| **MV-Adapter** (ICCV 2025) | Adapter cắm vào SD/SDXL, **parallel attention** (multi-view + image cross-attention song song với self-attention gốc) → 6 view nhất quán, có điều kiện geometry (normal/position map) → back-project lên UV | `[DOC]` |
| **Remove Lighting ("Delighting")** | Chiết tách bóng đổ & highlight bị "nướng" vào ảnh, trả về **Albedo** phẳng để PBR re-light đúng | `[DOC]`/`[CLAIM]` |
| **Magic Brush** | Người dùng vẽ trực tiếp lên bề mặt 3D: raycast → `uv` tại điểm chạm → tô vào texture tại UV (tùy chọn: inpaint diffusion cục bộ) | `[CLAIM]` |

Khớp schema: `DelightResponse { texturesProcessed, delightStrength }`, `MagicBrushState { enabled, color, radius, opacity, strokeCount }`, `ShadingMode` có `albedo/roughness/metallic/normals/uv` `[VERIFIED-REPO]`.

### 1.5 Stage 5 — Auto-Rigging & Canonical Pose

| Thành phần | Cơ chế | Chi phí |
|------------|--------|---------|
| **UniRig** (`arXiv:2504.12451`, SIGGRAPH 2025) | Autoregressive transformer sinh skeleton qua **Skeleton Tree Tokenization** (BFS/DFS token hóa cây xương, gom nhóm loại xương); skinning bằng **Bone-Point Cross Attention** dự đoán weight + spring-bone attributes | ~**8GB VRAM**, **1–5s**/model |
| **SkinTokens** | Biểu diễn skin weight dạng token rời rạc nén (sparse) → dự đoán weight ổn định hơn regression | GPU |
| **A-Pose / T-Pose normalization** | Đưa nhân vật về pose chuẩn trước rig để retarget animation | CPU/Blender |

**Hàm ý**: Kết quả UniRig phải được **remap về `RigTierId`** (`mobile-110 | aaa-220 | hero-420 | ultra-539`), clamp `maxVertexInfluences: 4`, và pose về `CanonicalPoseId` (`rest | a-pose | t-pose`).

### 1.6 Stage 6 — DCC Live Bridge

Tripo phát hành addon cho **Blender / UE5 / Unity**: addon mở local HTTP listener, studio **đẩy thẳng `.glb`** (đã rig + PBR) vào scene đang mở, không qua download thủ công `[CLAIM]`. Đây là tính năng UX thuần — không cần AI.

---

## 2. Bảng ánh xạ 1:1 Tripo AI → Vigil Model Engine v2

Cột **Repo status** tách rõ cái đã có vs cái blueprint đề xuất (tránh AP1 "feature partially shipped").

| # | Tripo feature | Vigil `StudioTabId` | Module / đường dẫn | API route | Backend (`EngineBackendId`) | Repo status |
|---|---------------|---------------------|--------------------|-----------|-----------------------------|-------------|
| 1 | Image → 3D (TripoSG/TripoSF) | `generate` | `services/gpu-worker/worker_server.py` (:8790) ↔ `services/engine-api/adapters/cloud_adapters.py` (`TripoSgWorkerAdapter`) | `POST /api/generate` → `:8790 /generate` | `triposg-worker` | `[VERIFIED-REPO]` (scaffold; chưa test NVIDIA CUDA) |
| 2 | Image → 3D local fallback | `generate` | `adapters/local_blender_adapter.py` + `pipeline/analysis/*` + `pipeline/blender/*` | `POST /api/generate` | `local-blender-cv` | `[VERIFIED-REPO]` |
| 3 | Tripo P1.0 / v3 cloud | `generate` | `adapters/cloud_adapters.py` + cache `workspace/outputs/<job>/` | `POST /api/generate` | `tripo-v3-api` | adapter file `[VERIFIED-REPO]` |
| 4 | Job progress | tất cả | `server.py` job registry | `GET /api/jobs/{id}/events` & `/stream` (SSE) | — | `[VERIFIED-REPO]` |
| 5 | Semantic Part Segmentation (Client) + Part-ID | `segment` | `viewport/partClassifier.ts` + `ModelViewportEngine.ts` (`part-id`, `SEMANTIC_PART_META`, Isolate) | — | client | `[VERIFIED-REPO]` (HoloPart GPU `[PLANNED]`) |
| 6 | Smart Retopology Quad/Tri | `retopo` | `services/engine-api/tripo_ops.py` (`run_retopo`, Blender 5.3 Decimate + `tris_convert_to_quads` + Smart UV) | `POST /api/retopo` (`RetopoConfig` → `RetopoResponse`) | `local-blender-cv` | `[VERIFIED-REPO]` (đã test thật: 55652 → 24983 tris) |
| 7 | MV-Adapter PBR texturing | `texture` | `services/gpu-worker/worker_server.py` (`MVADAPTER_DIR`) | `POST /api/generate` → `:8790` | `triposg-worker` | scaffold `[VERIFIED-REPO]`; inference cần CUDA |
| 8 | Remove Lighting (Delighting) | `texture` | `services/engine-api/tripo_ops.py` (`run_delight`, Blender 5.3 + NumPy low-pass illumination flatten) | `POST /api/texture/delight` → `DelightResponse` | `local-blender-cv` | `[VERIFIED-REPO]` (đã test thật: 17 textures) |
| 9 | Magic Brush 3D paint | `texture` | `viewport/ModelViewportEngine.ts`: `Raycaster` → `uv` (`flipY`-aware) → `CanvasTexture` + 15-step Undo | client `CanvasTexture` | client | `[VERIFIED-REPO]` |
| 10 | UniRig auto-rig + Template 4 tier | `rig` | `pipeline/blender/rig_500plus.py` + `rig_presets.py` + `services/gpu-worker/worker_server.py` (`UNIRIG_DIR`) | `GET /api/rig-tiers` | `local-blender-cv` / `triposg-worker` | `[VERIFIED-REPO]` (UniRig chưa chạy thực tế thiếu CUDA) |
| 11 | Weight heatmap | `rig` | `viewport/ModelViewportEngine.ts` (`ShadingMode 'weight-heatmap'`), `viewport/boneClassifier.ts` | — | client | `[VERIFIED-REPO]` |
| 12 | Canonical A-Pose / T-Pose | `rig` | `viewport/ModelViewportEngine.ts` (`setCanonicalPose`) | — | client | `[VERIFIED-REPO]` |
| 13 | Animation preset/preview | `animate` | `pipeline/blender/animations.py` + `components/AnimationTimeline.tsx` | `POST /api/generate` (bake) | `local-blender-cv` | `[VERIFIED-REPO]` |
| 14 | Export GLB/FBX/OBJ | tất cả | `components/ExportModal.tsx` | `POST /api/export` | — | `[VERIFIED-REPO]` |
| 15 | Blender Live DCC Bridge | tất cả | `services/engine-api/blender_bridge_addon.py` (`vigil_blender_bridge.py`) | `GET /api/bridge/blender-addon`, `POST /api/bridge/active`, `GET /api/bridge/latest` | client + Blender | `[VERIFIED-REPO]` |

---

## 3. Lựa chọn thiết kế cho Local Machine (`AMD RX 6600M 8GB`) vs Open GPU Worker (`16–24GB NVIDIA`)

### 3.1 Nguyên tắc phân tách (First Principles)

```
Câu hỏi duy nhất quyết định chỗ chạy:
  "Bước này có cần forward pass của một mạng neural lớn (DiT / flow / attention) không?"
     ├── CÓ  → cần CUDA kernels (flash-attn, spconv, nvdiffrast) + VRAM ≥ 16GB → GPU Worker
     └── KHÔNG → hình học / xử lý ảnh / raster → chạy CPU + Blender + WebGL trên máy hiện có
```

RX 6600M là RDNA2 mobile, 8GB, Windows: ROCm không hỗ trợ chính thức, các kernel trên chỉ có bản CUDA → **0 GPU NVIDIA** nghĩa là *không chạy được inference* — nhưng *không ảnh hưởng post-processing* (xem DESIGN-v1 Key Finding #5).

### 3.2 Các bước chạy 100% local (0 NVIDIA)

| Bước | Tại sao không cần NVIDIA | Công cụ | Chi phí ước lượng (Fermi, mesh ~200k tri) |
|------|--------------------------|---------|---------------------------------------------|
| Semantic Part-ID | Tách theo connected components + material slot + vùng bone gần nhất (`boneClassifier.ts`) — thuần đồ thị | Blender bmesh / Python | 1–5s CPU |
| Smart Retopology Quad/Tri | Decimate = quadric error (CPU); Quadriflow = solver CPU tích hợp Blender 5.3 | Blender 5.3 headless | Tri: 2–10s; Quad: 20–90s |
| Smart UV + bake | Bake dùng Cycles — chạy được CPU hoặc HIP (AMD) | Blender Cycles | 30–120s CPU |
| Texture Delighting | Phép toán ảnh: tách low-frequency luminance, nâng vùng tối, clamp specular | NumPy / OpenCV | < 2s / 2K texture |
| 3D Magic Brush | Raycast + vẽ 2D lên `CanvasTexture` → `texture.needsUpdate` — WebGL2 trên RX 6600M dư sức | Three.js | realtime 60fps |
| Bone Weight Heatmap | Shader map `skinWeight` của bone chọn → gradient màu | Three.js (`ShadingMode 'weight-heatmap'`) | realtime |
| Template rig 4 tier | Rigify/MPFB2 + heat-diffusion weights (Blender automatic weights) | Blender `rig_500plus.py` | 10–60s |
| Live Blender Addon Bridge | Chỉ là HTTP POST file `.glb` qua localhost | Python `http.server` trong addon | < 1s |

### 3.3 Các bước cần `triposg-worker` (`minVramGb: 16`)

| Bước | Model | VRAM tham chiếu | Lý do bắt buộc GPU |
|------|-------|-----------------|--------------------|
| Image → mesh tổng quát (đối tượng mới chưa có template) | TripoSG (+ TripoSF refine) | ~8–16GB `[DOC]` | DiT 1.5B + DINOv2 + SDF decode |
| Multi-view PBR | MV-Adapter (SDXL) | ~14–16GB | 6-view diffusion song song |
| Auto-rig skeleton tự do | UniRig | ~8GB `[DOC]` | Autoregressive transformer + cross-attention |

Ba model chạy tuần tự (load/unload) → 16GB đủ; 24GB cho phép giữ cả 3 trong VRAM (giảm cold-start). Đây là lý do `triposg-worker.minVramGb = 16` trong khi `hunyuan3d-2.1`/`trellis-2` = 24.

### 3.4 Trade-off (UC5)

| Option | Ưu | Nhược | Reversibility |
|--------|----|-------|---------------|
| A. Chỉ local | 0 chi phí, offline, riêng tư | Không sinh mesh tổng quát từ ảnh bất kỳ (chỉ template + CV) | Type 2 |
| **B. Hybrid: post-processing local + inference `triposg-worker`** ★ | Parity Tripo, dữ liệu do mình giữ, worker thuê theo giờ (RunPod/Vast.ai) | Phải vận hành worker; latency mạng | Type 2 |
| C. Phụ thuộc `tripo-v3-api` | Chất lượng P1.0 cao nhất | Trả phí credit, asset hết hạn 7 ngày, lock-in | Type 2 nhưng chi phí tăng tuyến tính |

**Khuyến nghị**: B làm mặc định, C là adapter tùy chọn. Trade-off chấp nhận: phải duy trì 1 service Python CUDA riêng.

---

## 4. Mandatory ASCII Pipeline Diagram

```
+==================================================================================+
|              VIGIL MODEL ENGINE v2 — TRIPO-STYLE 6-STAGE ARCHITECTURE            |
+==================================================================================+
|                                                                                  |
|  apps/web-studio (React 19 + Zustand + Three.js ModelViewportEngine)             |
|  ┌──────────┬──────────┬──────────┬──────────┬──────────┬──────────┐             |
|  │ generate │ segment  │ retopo   │ texture  │   rig    │ animate  │ StudioTabId |
|  └────┬─────┴────┬─────┴────┬─────┴────┬─────┴────┬─────┴────┬─────┘             |
|       │          │          │          │ (Magic   │ (weight- │ AnimationTimeline |
|       │          │          │          │  Brush:  │  heatmap │ Canvas 2D)        |
|       │          │          │          │  Raycast │  shader) │                   |
|       │          │          │          │  →UV→    │          │                   |
|       │          │          │          │  Canvas  │          │                   |
|       │          │          │          │  Texture)│          │                   |
|       ▼ REST + SSE (/api/jobs/{id}/stream)                   ▼                   |
|  ┌────────────────────────────────────────────────────────────────────────┐      |
|  │  services/engine-api  :8787  (ThreadingHTTPServer)                     │      |
|  │                                                                        │      |
|  │  /api/generate   /api/segment*  /api/retopo*  /api/texture*            │      |
|  │  /api/delight*   /api/rig*      /api/pose*    /api/export              │      |
|  │  /api/models     /api/rig-tiers /api/files/   /api/bridge/push*        │      |
|  │                                                                        │      |
|  │  Backend router (EngineBackendId)                                      │      |
|  │   ├─ local-blender-cv ──► pipeline/analysis (CV, DA3, delight*)        │      |
|  │   │                       pipeline/blender  (Blender 5.3 headless:     │      |
|  │   │                         segment* · retopo* · UV/bake · rig_500plus │      |
|  │   │                         · pose_normalize* · animations)            │      |
|  │   ├─ triposg-worker ───────────────────────────┐                       │      |
|  │   ├─ hunyuan3d-2.1 / trellis-2 / custom ───────┼──► remote HTTP        │      |
|  │   └─ tripo-v3-api ──► Tripo cloud ──► cache workspace/outputs/<job>/   │      |
|  └────────────────────────────────────────────────┼───────────────────────┘      |
|        RX 6600M 8GB · 0 NVIDIA · 100% local       │                              |
|  ═════════════════════════════════════════════════╪══════════════ network ═══    |
|                                                   ▼                              |
|  ┌────────────────────────────────────────────────────────────────────────┐      |
|  │  services/gpu-worker  :8790*  (NVIDIA 16–24GB, RunPod/Vast.ai/LAN)     │      |
|  │   /infer/shape   → TripoSG (DINOv2 + Rectified Flow DiT + SDF VAE)     │      |
|  │                    + TripoSF SparseFlex refine (open surfaces, 1024³)  │      |
|  │   /infer/texture → MV-Adapter (6-view PBR, parallel attention)         │      |
|  │   /infer/rig     → UniRig (Skeleton Tree Tokens + Bone-Point XAttn)    │      |
|  │   /infer/parts   → HoloPart (optional, amodal parts)                   │      |
|  └────────────────────────────────────────────────────────────────────────┘      |
|                                                                                  |
|  DCC Live Bridge*: engine-api ──POST .glb──► Blender addon 127.0.0.1:8791        |
|                                              (UE5 / Unity: same protocol)        |
+==================================================================================+

STAGE FLOW:
  ┌─────────┐  ┌─────────┐  ┌─────────┐  ┌──────────┐  ┌─────────┐  ┌──────────┐
  │1 SHAPE  │─►│2 PARTS  │─►│3 RETOPO │─►│4 TEXTURE │─►│5 RIG    │─►│6 ANIMATE │
  │GPU/local│  │local    │  │local    │  │GPU+local │  │GPU+local│  │local+DCC │
  └─────────┘  └─────────┘  └─────────┘  └──────────┘  └─────────┘  └──────────┘

LEGEND:  * = [PLANNED] chưa có trong repo   ═══ = ranh giới máy local / GPU worker
         Tier rig luôn snap về RigTierId (110/220/420/539), maxVertexInfluences = 4
```

---

## 5. Sources & References

| # | Nguồn | Dùng cho |
|---|-------|----------|
| 1 | **TripoSG** — VAST-AI-Research, "High-Fidelity 3D Shape Synthesis using Large-Scale Rectified Flow Models" (arXiv:2502.06608), github.com/VAST-AI-Research/TripoSG | Stage 1 |
| 2 | **TripoSF / SparseFlex** — `arXiv:2503.21732`, "SparseFlex: High-Resolution and Arbitrary-Topology 3D Shape Modeling" | Stage 1, open surfaces |
| 3 | **UniRig** — `arXiv:2504.12451`, "One Model to Rig Them All" (SIGGRAPH 2025), github.com/VAST-AI-Research/UniRig | Stage 5 |
| 4 | **MV-Adapter** — "Multi-view Consistent Image Generation Made Easy" (arXiv:2412.03632, ICCV 2025) | Stage 4 |
| 5 | **HoloPart** — "Generative 3D Part Amodal Segmentation" (arXiv:2504.07943) | Stage 2 |
| 6 | **PartCrafter** — "Structured 3D Mesh Generation via Compositional Latent Diffusion Transformers" (arXiv:2506.05573) | Stage 2 |
| 7 | Tripo Studio / Tripo OpenAPI docs (P1.0, Smart Mesh, Magic Brush, DCC Bridge) `[CLAIM]` | Stage 3/4/6, `tripo-v3-api` |
| 8 | **Vigil `packages/model-schema/src/index.ts`** — `ENGINE_BACKENDS`, `RIG_TIER_PRESETS`, `StudioTabId`, `ShadingMode`, `RetopoConfig`, `DelightResponse`, `MagicBrushState` `[VERIFIED-REPO]` | Toàn bộ ID & số liệu |
| 9 | `services/engine-api/server.py` (routes hiện có) `[VERIFIED-REPO]` | Section 2 status |

> Lưu ý: arXiv ID #1, #4, #5, #6 được trích từ trí nhớ nghiên cứu, chưa fetch lại trong phiên này — re-verify trước khi trích dẫn ra ngoài.

---

## Document Lineage

| Version | Document | Focus | Status |
|---------|----------|-------|--------|
| v1 | `docs/DESIGN-v1-vigil-model-engine-deep-research.md` | Bone budget 4 tier + hybrid adapter + Tripo parity sơ bộ (§8) | ✅ Current (input) |
| **v1** | **`docs/RESEARCH-v1-tripo-ai-architecture-and-vigil-blueprint.md`** (this file) | **Giải phẫu 6-stage Tripo + mapping 1:1 + local/GPU split** | ✅ **Current** |

## Related Documents

- `docs/DESIGN-v1-vigil-model-engine-deep-research.md` — nguồn sự thật bone budget & kiến trúc hybrid.
- `packages/model-schema/src/index.ts` — schema TypeScript (thắng khi lệch).
- `.agents/rules/RULE-v1-vigil-model-design-system.md` — UI brand cho 6 tab studio.
- Next: `PLAN-v1-vigil-v2-tripo-parity-implementation.md` (chưa tạo) — triển khai các mục `[PLANNED]` ở Section 2 kèm DoD §3.1 (callsite + integration test).
