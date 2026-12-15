> Ghi chép trước khi sửa. Xem [kiểm chứng RC1](REPORT-v6-vigil-65-review.md) để biết hành vi hiện tại của ảnh tự sinh và GPU.

# REPORT v6.5 — Vigil Model Engine V6.5 (Multi-GPU, Multi-View & 90° Neck Fix)

**Last Updated**: 2026-12-15 — Ghi nhận đầy đủ các phần đã triển khai, số đo CPU vs GPU thực tế trên `AMD Radeon RX 6600M` và kết quả kiểm chứng Playwright trên `http://127.0.0.1:5199/`
**Status**: 🔄 In Progress (Đã xong phần Multi-GPU runtime + Vulkan Gemma + MediaPipe GPU, sinh đa góc `/api/multiview`, chiếu texture lưng `zBack` và sửa cổ 90°; còn tiếp phần tách lớp Gemma theo từng bộ phận, bảng Chi tiết nhân vật và chấm 4 mẫu Tripo)
**Companion Specs**:
- [PLAN-v6-vigil-65.md](PLAN-v6-vigil-65.md)
- [REPORT-v6-vigil-64.md](REPORT-v6-vigil-64.md)
- [REPORT-v1-multi-sample-benchmark-qa.md](REPORT-v1-multi-sample-benchmark-qa.md)

---

## 1. Các nâng cấp V6.5 đã hoàn thiện & kiểm chứng

### A. Sửa lỗi mất cổ góc 90° & chiếu thật ảnh mặt sau (`Vigil V6.5 Offline`)
1. **Hạ cổ áo lộ cổ giải phẫu tự nhiên ([`robe.ts`](../apps/web-studio/src/offline/fitted/robe.ts), [`separates.ts`](../apps/web-studio/src/offline/fitted/separates.ts))**:
   - Khóa các vòng lưới `neck` và `jacket_stand_collar` tăng đơn điệu (`neckTop = max(0.06, chin - 0.026)` → `neckBase = max(yokeTop + 0.022, 0.190)`), tăng độ dày trục trước-sau (`rz: 0.028 → 0.042`) tránh tự xoắn lật mặt (`backface-cull`).
   - Hạ mép trên lớp áo ngoài `robe_yoke` (`yokeTop = f.chin + 0.032`), `shoulder_vest_` (`yokeTop + 0.003`) và `collar_` xuống đúng vùng xương đòn để phần cổ lộ rõ giữa cằm và cổ áo ở góc nhìn ngang `90°`.
2. **Nối ảnh `Sau` (`req.back`) vào dựng 3D ([`apiClient.ts`](../apps/web-studio/src/lib/apiClient.ts), [`library.ts`](../apps/web-studio/src/offline/library.ts), [`generate.worker.ts`](../apps/web-studio/src/offline/generate.worker.ts), [`index.ts`](../apps/web-studio/src/offline/fitted/index.ts), [`project.ts`](../apps/web-studio/src/offline/fitted/project.ts))**:
   - Giải mã `data.back` trong worker (`decodeBackRef`) lấy mặt nạ, trục đối xứng và khung bao, rồi chạy pass **Z-buffer mặt sau (`zBack`)** trong `project.ts` chiếu trực tiếp hoa văn, dải vai rêu, đai thắt lưng sau và nếp váy từ ảnh `Sau` lên các texel mặt sau chưa được mặt trước tô.
3. **Giải quyết mâu thuẫn họa tiết áo sau ([`dye.ts`](../apps/web-studio/src/offline/fitted/dye.ts))**:
   - Khi Gemma báo lặp mặt trước (`marking='repeated'`, `evidence='both'`) nhưng trả `rearFabric='solid'`, V6.5 tự kiểm chứng chéo trên dải mặt trước quan sát được (chọn `periodic-uv` nếu sai số L1 giảm `>= 6%` ở `confidence >= 0.50`) và giảm ngưỡng tối `-22` để không kéo bóng râm lên lưng.

### B. Cơ chế sinh đa góc trước khi dựng 3D & kết nối Studio `:5199 → :8787`
- **API `POST /api/multiview` ([`multiview_regen.py`](../services/engine-api/pipeline/analysis/multiview_regen.py), [`server.py`](../services/engine-api/server.py))**:
  - Sinh ảnh **Sau 180°** bằng `Gemma 4 Vision` (`analyze_front_with_gemma4` + `YOLO26m-pose` + `synthesize_back_view_from_gemma`) và **Trái 90°** bằng tổng hợp dải mép ngoài (hỗ trợ mở rộng `Zero123++` khi đặt weights trong `weights/zero123plus`).
- **Kết nối & Cache trên Studio ([`apiClient.ts`](../apps/web-studio/src/lib/apiClient.ts), [`offlineBuild.ts`](../apps/web-studio/offlineBuild.ts), [`LeftAssetPanel.tsx`](../apps/web-studio/src/components/LeftAssetPanel.tsx))**:
  - Tự định tuyến `/api/*` sang `http://127.0.0.1:8787` khi mở qua bản static `:5199` (chuyển từ `● Chỉ cục bộ` sang `● Engine API` xanh).
  - Thêm `self.skipWaiting()` vào `sw.js` để nạp bản build mới ngay khi tải lại trang.
  - Thêm nút **"Sinh góc Sau & Trái (AI V6.5)"** tự điền kết quả vào 2 ô tham chiếu `Sau` và `Trái`.

### C. Chuyển sang Multi-GPU kiểu Vigil WebEdit
- **Module [`gpu_runtime.py`](../services/engine-api/pipeline/analysis/gpu_runtime.py)**:
  - Dò ưu tiên `CUDAExecutionProvider → ROCMExecutionProvider → CoreMLExecutionProvider → DmlExecutionProvider → OpenVINOExecutionProvider → CPUExecutionProvider`.
  - Liệt kê DXGI adapter qua `ctypes`, bỏ qua `Microsoft Basic Render Driver` và các adapter ảo (`MuMu`, `Virtual`, `Parsec`), chọn đúng GPU vật lý `deviceId=0` (`AMD Radeon RX 6600M`, `8144 MB` VRAM).
  - Bắt buộc `ORT_SEQUENTIAL`, tắt `enable_mem_pattern` cho DirectML, đọc cache [`runtime_choice.json`](../services/engine-api/workspace/gpu_cache/runtime_choice.json) và khóa guard CPU cho `vitmatte_s` trên DirectML Windows để tránh crash native.
- **Vulkan GPU cho Gemma 4 Vision ([`local_vision.py`](../services/engine-api/pipeline/analysis/local_vision.py), [`gemma_details.py`](../services/engine-api/pipeline/analysis/gemma_details.py), [`gemma_backview.py`](../services/engine-api/pipeline/analysis/gemma_backview.py))**: bật `-ngl 99` (cả LLM + `mmproj`) kèm `GGML_VK_FORCE_MAX_ALLOCATION_SIZE=268435456` (256 MB cap) và auto-retry `-ngl 0` khi lỗi.
- **ONNX GPU & Browser MediaPipe GPU**: gắn `gpu_runtime` vào `person_matte.py`, `universal_extract.py`, `part_ai_refiner.py`, `vigil_model.py`, `desktop_depth.py`; bật `delegate: 'GPU'` (fallback `'CPU'`) trong `public/face/{person,hands,scan}.js`.

---

## 2. Số đo thực tế trên `AMD Radeon RX 6600M` (8 GB VRAM, Windows 11)

| Thành phần / Model | CPU | GPU (`DirectML` / `Vulkan`) | Tỉ lệ tốc độ | Sai lệch MAE vs CPU | Định tuyến tự động | Tệp kết quả |
|---|---:|---:|---:|---:|---|---|
| **`GFPGAN 1.4`** (`gfpgan_1.4.onnx`) | `1260.5 ms` | **`52.4 ms`** | **24.04x** | `0.000%` | `DmlExecutionProvider` | Verified live |
| **`SRVGG-Deblock 1x FP16`** | `3804.5 ms` | **`186.8 ms`** | **20.37x** | `0.000%` | `DmlExecutionProvider` | Verified live |
| **`Real-PLKSR 4x FP16`** | `2759.4 ms` | **`148.4 ms`** | **18.59x** | `0.002%` | `DmlExecutionProvider` | [`runtime_choice.json`](../services/engine-api/workspace/gpu_cache/runtime_choice.json) |
| **`Gemma 4 Vision`** (`gemma-Q3_K_M.gguf`) | `~28–35.6s` | **`23.81s`** | **~1.5x** | JSON match | Vulkan `-ngl 99` (`POST /api/multiview`: `32.89s`, `warnings=[]`) | Verified live |
| **`DA V2 Large` FP32 ONNX** | `3660.94 ms` | **`3612.41 ms`** | `1.01x` | `0.0019%` | `DmlExecutionProvider` | [`gpu_trial_results.json`](../services/engine-api/workspace/exports/v6.5/gpu_trial_results.json) |
| **`DA3 Mono Large` FP32 ONNX** | **`3413.63 ms`** | `3602.79 ms` | `0.95x` | `0.033%` | Tự giữ `CPU` (`gpu_slower_than_cpu`) | [`gpu_trial_results.json`](../services/engine-api/workspace/exports/v6.5/gpu_trial_results.json) |
| **`BiRefNet_lite`** (`birefnet_lite.onnx`) | **`6811.9 ms`** | `28603.6 ms` | `0.24x` | `0.000%` | Tự giữ `CPU` trên DML | [`runtime_choice.json`](../services/engine-api/workspace/gpu_cache/runtime_choice.json) |
| **`ViTMatte-S`** (`vitmatte_s.onnx`) | **`571.0 ms`** | crash DML native | — | — | Guard giữ `CPU` trên Windows DML | [`runtime_choice.json`](../services/engine-api/workspace/gpu_cache/runtime_choice.json) |

---

## 3. Kiểm thử & Xác minh thực tế

| Bài kiểm | Kết quả | Chi tiết |
|---|---|---|
| Python compile (`py_compile`) | ✅ Pass | Toàn bộ `gpu_runtime.py`, `desktop_depth.py`, `multiview_regen.py`, `local_vision.py`, `gemma_details.py`, `gemma_backview.py`, `person_matte.py`, `universal_extract.py`, `part_ai_refiner.py`, `vigil_model.py`, `server.py` |
| Unit tests (`node apps/web-studio/src/offline/analysis/analysis.test.mjs`) | ✅ `4/4` pass | `fail 0`, `131.7 ms` |
| Production build (`npm run build`) | ✅ Pass (`6.48s`) | `@vigil/model-schema` + `tsc --noEmit` + `vite build` → `apps/web-studio/dist/` |
| Health API (`GET http://127.0.0.1:8787/api/health`) | ✅ `200 OK` | `gpuName: "AMD Radeon RX 6600M (DmlExecutionProvider + Vulkan Gemma)"` |
| Playwright E2E trên `http://127.0.0.1:5199/` ([`verify_v65_5199.mjs`](../benchmarks/verify_v65_5199.mjs)) | ✅ Pass (`0` lỗi WebGL) | Kết nối `● Engine API`, `Sinh góc Sau & Trái` tự điền 2 slot (`v6.5-hybrid+gemma-4-e2b-it-vision`), tạo model `400,000 tris` / `53 bones`; ảnh `L 90°` ([`v65_verify_studio_side.png`](../screenshots/v65_verify_studio_side.png)) lộ cổ nối liền tự nhiên và ảnh `Back 180°` ([`v65_verify_studio_back.png`](../screenshots/v65_verify_studio_back.png)) chiếu rõ chi tiết áo sau |

---

## 4. Phần V6.5 còn lại để làm tiếp
- Tách vùng cắt động theo khớp cơ thể (`vigil_model.py`, `gemma_details.py`) và bảng **Chi tiết nhân vật** tương tác cạnh viewport trên Studio.
- Tách hình học cổ bẻ, nẹp, nút, áo trong/ngoài và thử ghép thích ứng theo vùng cho `V2 Large + V3 Mono Large` (FP16 depth + đánh giá lại 4 mẫu Tripo & 12 mẫu Blender).
- Thêm tùy chọn chọn chế độ GPU (`auto` / `cpu` / `gpu-single` / `gpu-dual`) trên UI Settings và chạy stress test VRAM 20 lượt liên tiếp.
