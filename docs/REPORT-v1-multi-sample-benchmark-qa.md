# REPORT v1 — Vigil Model Engine v4 & Multi-Sample Benchmark QA

**Last Updated**: 2026-12-14 — Initial v4 pipeline documentation & 4/6 benchmark QA checkpoint (handoff-ready for `05`, `06`, and Playwright 3D capture)
**Status**: 🔄 In Progress (`4/6` samples completed & visually audited; `05`, `06`, and Playwright 3D verification queued for continuation)
**Companion Specs**:
- [DESIGN-v1-vigil-model-engine-deep-research.md](DESIGN-v1-vigil-model-engine-deep-research.md)
- [RESEARCH-v1-tripo-ai-architecture-and-vigil-blueprint.md](RESEARCH-v1-tripo-ai-architecture-and-vigil-blueprint.md)
- [RESEARCH-v2-matting-fingertips-contour-and-gemma-backview.md](RESEARCH-v2-matting-fingertips-contour-and-gemma-backview.md)

---

## 1. Tóm tắt kiến trúc & nâng cấp Vigil Model Engine v4

| Thành phần | Mô hình / Thuật toán | Vai trò chính | File nguồn |
|---|---|---|---|
| **3-Stage Matting** | `BiRefNet_lite` + `ViTMatte-S` + GuidedFilter + Degree-2 PolyBG | Tách nền sạch trên cả nền studio lẫn nền phức tạp (`hasRichBackground`), loại bỏ viền bóng halo | [`universal_extract.py`](../services/engine-api/pipeline/analysis/universal_extract.py) |
| **Dual-Depth 3D Volume** | Depth Anything V3 Small + DA2 Base + Multi-Span Elliptical Volume | Tái tạo độ dày 3D không bẹt, khử banding bậc thang trên quần áo & giáp | [`universal_extract.py`](../services/engine-api/pipeline/analysis/universal_extract.py) |
| **Per-Part AI Sharpening** | `SRVGG-Deblock` + `Real-PLKSR-4x` + `GFPGAN-1.4` + Local `BiRefNet+ViTMatte-HD` | Tự động audit từng vùng (mặt, hai tay, cổ/ngọc bội, đai lưng, giày/gấu váy, auto grid mờ) để khử mờ/khử nén JPEG và tái tạo biên sắc nét (`dist_to_bg <= 14.0` + `de_roi < 9.0` boundary guard) | [`part_ai_refiner.py`](../services/engine-api/pipeline/analysis/part_ai_refiner.py) |
| **Fingertip Sculpting** | MediaPipe 21-landmark Hand Landmarker + YOLO26m-pose | Tách hộp 2 bàn tay, định vị khớp ngón và dựng khối đầu ngón 3D + tăng mật độ lưới 2x vùng tay | [`universal_extract.py`](../services/engine-api/pipeline/analysis/universal_extract.py), [`build_universal_model.py`](../services/engine-api/pipeline/blender/build_universal_model.py) |
| **AI Back-View Synthesis** | Gemma 4 Vision (`gemma-Q3_K_M.gguf` qua `llama-cli --jinja`) | Phân tích trang phục/tóc/kiếm/phụ kiện từ ảnh mặt trước khi chỉ có 1 ảnh, tái tạo kết cấu mặt sau 180 độ | [`gemma_backview.py`](../services/engine-api/pipeline/analysis/gemma_backview.py) |
| **Contour & Mesh Hygiene** | Sub-pixel SDF iso-contour snapping + Taubin smoothing + BFS island pruning | Khử răng cưa bậc pixel, loại bỏ mảnh vỡ rời rạc (`min_island`) trước khi bake UV & rig tối đa `539` xương + `12`–`52` morph + 3 clips | [`build_universal_model.py`](../services/engine-api/pipeline/blender/build_universal_model.py) |

### Tối ưu hiệu năng & bảo vệ vừa cập nhật (Pre-Benchmark v4)
- `run_plksr_4x(..., max_in_edge=224)` trong [`part_ai_refiner.py`](../services/engine-api/pipeline/analysis/part_ai_refiner.py) giảm tải tiling ONNX CPU khoảng 4x khi crop lớn.
- `run_local_birefnet_vitmatte(...)` giới hạn cạnh dài `<= 768px` và khóa an toàn biên (`dist_to_bg <= 14.0`, `de_roi < 9.0`) tránh cắt nhầm chi tiết nội bộ (như vạt áo/kiếm).
- `refine_parts_with_ai(..., is_humanoid=...)` tự bỏ qua `GFPGAN-1.4` với vật thể/tượng phi nhân dạng (`isHumanoid=False`).
- `build_subject_solid()` trong [`build_universal_model.py`](../services/engine-api/pipeline/blender/build_universal_model.py) quét BFS xóa đảo lưới li ti trôi nổi trước khi gắn xương `ultra-539`.

---

## 2. Bộ Benchmark 6 mẫu đa dạng (`benchmarks/samples/manifest.json`)

| ID | Mô tả & Trường hợp kiểm thử | Humanoid (Kỳ vọng) | Rich BG (Kỳ vọng) | Tệp ảnh mẫu |
|---|---|---|---|---|
| `01_xianxia_studio_front` | Nam kiếm khách tu tiên nền studio | `true` | `false` | [`01_xianxia_studio_front.jpg`](../benchmarks/samples/01_xianxia_studio_front.jpg) |
| `02_female_mage_open_hands` | Nữ pháp sư cổ trang, 2 tay xòe rõ 10 ngón | `true` | `false` | [`02_female_mage_open_hands.png`](../benchmarks/samples/02_female_mage_open_hands.png) |
| `03_cyberpunk_rich_scene` | Nhân vật cyberpunk giữa hẻm đèn neon phức tạp | `true` | `true` | [`03_cyberpunk_rich_scene.png`](../benchmarks/samples/03_cyberpunk_rich_scene.png) |
| `04_anime_swordswoman_prop` | Nữ kiếm sĩ anime cầm katana mảnh bên hông | `true` | `false` | [`04_anime_swordswoman_prop.png`](../benchmarks/samples/04_anime_swordswoman_prop.png) |
| `05_lowres_blurry_knight` | Hiệp sĩ ảnh low-res `360x640` Gaussian blur + JPEG q45 (stress test AI khử mờ) | `true` | `false` | [`05_lowres_blurry_knight.jpg`](../benchmarks/samples/05_lowres_blurry_knight.jpg) |
| `06_nonhuman_jade_guardian` | Tượng rồng hộ vệ bằng ngọc phi nhân dạng | `false` | `false` | [`06_nonhuman_jade_guardian.png`](../benchmarks/samples/06_nonhuman_jade_guardian.png) |

---

## 3. Kết quả đo thực tế (4/6 mẫu đã chạy xong)

Dữ liệu trích trực tiếp từ output Engine API (`http://127.0.0.1:8787`) cho 4 job hoàn tất đầu tiên:

| Sample ID | Status | Tris / Verts | Bones / Morphs | Humanoid | Rich BG | Hands Detected | Parts Regenerated | Avg Sharpness Gain | Back Generator & Hair Spec |
|---|---|---|---|---|---|---|---|---|---|
| `01_xianxia_studio_front` | ✅ `completed` | `58,158` / `30,282` | `539` / `12` | `true` | `false` | `2` | `7` (`159.99s`) | `+267.9%` | `gemma-4-e2b-it-vision` (`long_loose->mid_back`) |
| `02_female_mage_open_hands` | ✅ `completed` | `60,378` / `31,794` | `539` / `12` | `true` | `false` | `2` | `7` (`222.41s`) | `+24.3%` | `gemma-4-e2b-it-vision` (`high_ponytail->neck`) |
| `03_cyberpunk_rich_scene` | ✅ `completed` | `65,920` / `34,537` | `420` / `12` | `true` | `true` | `2` | `8` (`253.04s`) | `+35.9%` | `gemma-4-e2b-it-vision` (`short->neck`) |
| `04_anime_swordswoman_prop` | ✅ `completed` | `55,928` / `29,546` | `420` / `12` | `true` | `false` | `2` | `6` (`212.73s`) | `+21.1%` | `gemma-4-e2b-it-vision` (`long_loose->mid_back`) |
| `05_lowres_blurry_knight` | ⏳ Pending | — | — | — | — | — | — | — | Bỏ qua chờ để kịp đẩy Git theo yêu cầu handoff |
| `06_nonhuman_jade_guardian` | ⏳ Pending | — | — | — | — | — | — | — | Cần kiểm tra đặc biệt `isHumanoid=false` & skip `GFPGAN` |

### Nhận xét trực quan từ bảng Audit (`[INPUT | MATTE | AI BACK | NORMALS]`)
- `01_xianxia_studio_front`: Tách nền studio cực sạch, trâm cài tóc giữ nguyên khối không gãy rụng, normal map tái tạo rõ nếp áo dài & ngọc bội; 7 vùng làm nét tăng `+267.9%`.
- `02_female_mage_open_hands`: Cả 10 ngón tay ở tư thế xòe đều được tách biên chính xác trong matte & hiện rõ đốt ngón trên normal map; mũ phượng hoàng giữ sắc nét không mất sừng/tua rua.
- `03_cyberpunk_rich_scene`: Hệ thống nhận diện đúng `hasRichBackground=true` và tách gọn nhân vật khỏi nền hẻm neon nhiều chi tiết; normal map giữ rõ nếp áo da & túi quần hộp. (Ghi chú tinh chỉnh thêm: vùng ót tóc ngắn `short->neck` ở `AI BACK` hơi mịn mượt so với sợi tóc phía trước).
- `04_anime_swordswoman_prop`: Lưỡi katana mảnh không bị BiRefNet ăn mất; phản chiếu AI Back đặt đúng hướng kiếm ở mặt sau và giữ tóc bạc phủ vai sạch sẽ.

---

## 4. Hướng dẫn cho Agent tiếp theo hoàn tất phần Benchmark còn lại

1. Khởi động Engine API và Web Studio (nếu chưa chạy):
   ```powershell
   # Terminal 1
   python services/engine-api/server.py
   # Terminal 2
   npm run dev
   ```
2. Chạy tiếp 2 mẫu còn lại (`05`, `06`) hoặc chạy full cả 6 mẫu kèm tự động chụp Three.js Playwright 3D (`_3d.png`, `master_contact_sheet.png`, `benchmark_results.json`):
   ```powershell
   # Chạy tiếp 05 & 06 (nhanh hơn)
   python benchmarks/run_benchmark.py --only 05_lowres_blurry_knight 06_nonhuman_jade_guardian

   # Hoặc chạy lại trọn bộ 6 mẫu + xuất Playwright 3D contact sheet
   python benchmarks/run_benchmark.py
   ```
3. Kiểm tra các điểm mấu chốt khi review `05` & `06`:
   - `05_lowres_blurry_knight`: Xác minh độ sắc nét khuôn mặt & hoa văn giáp sau `SRVGG-Deblock + Real-PLKSR-4x + GFPGAN-1.4`.
   - `06_nonhuman_jade_guardian`: Xác minh `isHumanoid == false`, `GFPGAN-1.4` được bỏ qua và `yolo26m-pose` không gắn nhầm rig người hay tóc giả lên tượng đá.
   - Đảm bảo `glErrors == []` trong `screenshots/benchmark_v4/benchmark_results.json` sau khi chạy [`capture_benchmark_3d.mjs`](../benchmarks/capture_benchmark_3d.mjs).
