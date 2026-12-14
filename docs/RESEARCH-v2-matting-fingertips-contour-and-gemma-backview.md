# RESEARCH-v2-matting-fingertips-contour-and-gemma-backview

**Created**: 2026-12-14 | **Last Updated**: 2026-12-14 — Nghiên cứu sâu 4 trụ cột thuật toán & mô hình cho Vigil Model Engine v3: Alpha Matting 3 tầng, Iso-Contour Boundary Snapping, Tái tạo đầu ngón tay 3D, và Gemma 4 Vision Auto Back-View
**Research Target**: Khắc phục triệt để 4 lỗi chất lượng từ v2 (`10cd511fd9c74f2f`): sót khe tay-eo, rìa cắt bậc thang vuông (`staircase cutout`), ngón tay dẹt thiếu tách khối, và mặt sau nhân vật chỉ lật ngang ảnh trước.
**Mode**: Execution / Architecture Spec | **Type**: RESEARCH | **Language**: vi | **Status**: Active

---

## Key Findings

| # | Trụ cột | Nguyên nhân gốc ở v2 | Giải pháp v3 |
|---|---------|----------------------|--------------|
| 1 | **Tách nền 3 tầng (`Matting v3`)** | `YOLO26m-seg` xuất mask thô `160x160`, còn mẫu LAB viền ảnh 1 ngưỡng đơn bị sai khi studio có gradient sáng tối -> lấp khe cánh tay phải và sứt rìa tay áo. | `BiRefNet_lite ONNX (1024x1024)` -> Auto-Trimap -> `ViTMatte-S ONNX` -> Guided Filter -> Khớp đa thức nền 2D `BG(x,y)` + Khử lem màu viền (`Color Unmixing`) + Giãn màu foreground 14px (`albedo_*_padded.png`). |
| 2 | **Xóa rìa cắt vuông (`Iso-Contour Snapping`)** | `build_universal_model.py` dùng lưới ô chữ nhật `active[j, i]` cứng theo trục X/Z -> mọi đường chéo/cong bị bậc thang 90°. | Lưu `silhouette_sdf.npy` sub-pixel (`alpha = 0.5`), chiếu đỉnh biên bằng 5 bước Newton-Raphson dọc `grad(sdf)` về `sdf = 0`, 1-ring interior relaxation, 4 vòng Taubin 1D trên chuỗi đỉnh biên, và tái chiếu UV trực tiếp từ `(x, z)` cuối. |
| 3 | **Ngón tay & đầu ngón tay 3D (`Hand Sculpt + 2x Subdiv`)** | `YOLO26m-pose` chỉ có điểm cổ tay (`wrist`), và ô lưới toàn thân (~8px) to hơn khe giữa các ngón (`3-6px`). | Crop 2x vùng cổ tay/bàn tay -> `MediaPipe HandLandmarker` (21 điểm/tay + fallback đường bao CV) -> khía rãnh kẽ ngón trên alpha độ phân giải cao -> nặn capsule trụ + chỏm cầu đầu ngón vào `front_m/back_m` -> `bmesh.ops.subdivide_edges` 2x cục bộ vùng bàn tay -> gắn 30 xương ngón vào khớp thật. |
| 4 | **Tái tạo mặt sau từ 1 ảnh bằng `Gemma 4`** | Gemma 3/4 là **VLM** (trả JSON mô tả, không trực tiếp xuất pixel RGB); v2 chỉ lật ngang rồi tô oval tóc ở đầu, giữ nguyên dây chuyền, nơ thắt lưng và ngọc bội mặt trước. | Dùng local `Gemma-4-E2B-It` + `mmproj-gemma-4-E2B-it-Q8_0.gguf` qua `llama-mtmd-cli.exe` (CPU, ~18.5 tok/s) phân tích ảnh trước -> sinh `back_view_spec.json` -> bộ tổng hợp thuật toán đa vùng xóa cổ V/dây chuyền/nút thắt lưng/ngọc bội trước, phủ suối tóc đuôi ngựa sau lưng + đổ bóng mềm + khép đai lưng sau liên tục. |

---

## Table of Contents

1. [Tách nền 3 tầng: Neural + Polynomial Background + Guided Alpha](#1-tách-nền-3-tầng-neural--polynomial-background--guided-alpha)
2. [Khử triệt để chi tiết cắt vuông bằng Sub-Pixel SDF Iso-Contour Snapping](#2-khử-triệt-để-chi-tiết-cắt-vuông-bằng-sub-pixel-sdf-iso-contour-snapping)
3. [Tái tạo bàn tay & đầu ngón tay 3D độ phân giải cao](#3-tái-tạo-bàn-tay--đầu-ngón-tay-3d-độ-phân-giải-cao)
4. [Tự động tái tạo mặt sau từ 1 ảnh bằng Gemma 4 Vision](#4-tự-động-tái-tạo-mặt-sau-từ-1-ảnh-bằng-gemma-4-vision)
5. [Kiến trúc luồng dữ liệu v3 (ASCII)](#5-kiến-trúc-luồng-dữ-liệu-v3-ascii)

---

## 1. Tách nền 3 tầng: Neural + Polynomial Background + Guided Alpha

### 1.1 Vì sao tách nền cũ ở v2 bị sót khe tay và sứt rìa?
1. `YOLO26m-seg` suy luận trên mask prototype `160x160`, khi phóng lên `1536px` một khe trống rộng `8–12px` giữa khuỷu tay và áo choàng bị làm mờ vượt ngưỡng `0.45`.
2. Mẫu nền LAB ở v2 chỉ lấy `median` toàn ảnh ở viền trên/trái/phải. Với nền studio có vùng sáng ở giữa lưng và vùng tối ở rìa dưới, ngưỡng `delta_e < carve_thresh` hoặc không cắt được vùng bóng đổ khe tay, hoặc cắt phạm vào nếp áo màu kem sáng.

### 1.2 Pipeline 3 tầng trong Vigil v3 (`refine_mask_v3`)
1. **Tầng 1 — BiRefNet_lite ONNX (`1024x1024`, MIT)**:
   - Chuẩn hóa ImageNet (`mean=[0.485, 0.456, 0.406]`, `std=[0.229, 0.224, 0.225]`).
   - Cho ra xác suất thô toàn cục `biref_alpha` tách tốt tóc mai, trâm cài, và khe hở giữa tay-thân, giữa hai ống chân.
2. **Tầng 2 — Auto-Trimap + ViTMatte-S ONNX (`vitmatte_s.onnx`) + Guided Filter**:
   - Từ `biref_alpha`, co vùng chắc chắn foreground (`alpha > 0.90`, erode 5px -> `1.0`) và vùng chắc chắn background (`alpha < 0.08`, erode 5px -> `0.0`), phần dải biên còn lại gán `0.5`.
   - `ViTMatte-S` nhận tensor `[1, 4, H, W]` (RGB chuẩn hóa `(x/255 - 0.5)/0.5` + kênh Trimap, pad bội số `32`) tính alpha mịn từng sợi tóc và kẽ ngón tay.
   - Chạy thêm **Guided Filter** lấy ảnh xám `1536px` gốc làm ảnh dẫn đường (`radius=4, eps=1e-4`) để biên alpha bám chính xác từng pixel gốc sau khi nội suy từ kích thước suy luận.
3. **Tầng 3 — Khớp mặt nền đa thức 2D `BG(x,y)` + Color Unmixing + Giãn màu viền 14px**:
   - Khớp đa thức bậc 2 theo tọa độ chuẩn hóa `(x, y, x^2, xy, y^2, 1)` trên tập pixel `alpha < 0.05` cho cả 3 kênh CIE-LAB -> mô hình hóa chính xác ánh sáng studio loang gradient!
   - Đo độ lệch dư `bg_resid` để phân biệt `studio gradient uniform` với `nền cảnh 3D phức tạp`.
   - Với nền đồng nhất: rà lại các vùng khép kín nhỏ nằm cạnh khe hở có `delta_e_poly` thấp & `grad` thấp để mở sạch khe tay/khe chân bị dính sót.
   - **Color Unmixing & Edge Dilation**: Pixel rìa (`0.12 < alpha < 0.96`) được tách bỏ thành phần màu nền theo công thức `F = (I - (1 - a) * BG(x,y)) / max(a, 0.12)`, rồi giãn màu nội thất (`alpha >= 0.85`) ra ngoài `14px` thành `albedo_front_padded.png` & `albedo_back_padded.png` -> triệt tiêu 100% viền màu be khi Three.js nội suy bilinear trên mép UV.

---

## 2. Khử triệt để chi tiết cắt vuông bằng Sub-Pixel SDF Iso-Contour Snapping

Ở v2, lưới tạo khối chỉ bật/tắt ô chữ nhật `active[j, i]` rồi dựng đỉnh tại chính xác tâm lưới `u_grid[i], v_grid[j]`. Hệ quả: đường biên 3D là chuỗi đoạn ngang-dọc tạo răng cưa vuông góc ở mũi giày, gấu váy, ngón tay và trâm cài.

Vigil v3 tính trường khoảng cách có dấu sub-pixel (`silhouette_sdf.npy`):
- `sdf = dist_in - dist_out + (alpha - 0.5)` (đo bằng pixel, `sdf = 0` tại đúng đường đồng mức `alpha = 0.5`).
- Tại mọi đỉnh biên `(j, i)` (đỉnh dùng chung giữa ít nhất 1 ô active và 1 ô inactive):
  1. Thực hiện **5 bước Newton-Raphson** dọc `grad(sdf)`:
     $$\mathbf{p}_{k+1} = \mathbf{p}_k - \text{clamp}\left(\frac{\text{sdf}(\mathbf{p}_k)}{\|\nabla \text{sdf}(\mathbf{p}_k)\|^2 + \epsilon} \nabla \text{sdf}(\mathbf{p}_k),\ \Delta_{\max}\right)$$
     với giới hạn dịch chuyển tổng `±0.78 * cell_step` theo X và Z để đảm bảo không đảo chiều mặt quad.
  2. **1-Ring Interior Relaxation**: các đỉnh bên trong nằm sát ngay lớp biên được nới nhẹ `0.28x` theo độ lệch các đỉnh biên lân cận để giữ tỉ lệ quad đều đẹp.
  3. **1D Taubin Curve Smoothing (`lambda = +0.42`, `mu = -0.40`, 4 vòng)** dọc theo các cạnh biên thực sự (`1 ô active, 1 ô inactive`) giúp xóa nốt vết gãy góc 90° mà không làm co rút tiết diện tay/trâm cài.
  4. **Tái chiếu UV toàn bộ sau bước dịch đỉnh**: mọi vòng lặp UV được gán lại trực tiếp theo tọa độ `(x, z)` thực của đỉnh vừa snap (`u = x/fig_w + 0.5, v = z/fig_h`), đảm bảo hình ảnh trên mặt mesh không trượt dù chỉ 0.1 pixel.

---

## 3. Tái tạo bàn tay & đầu ngón tay 3D độ phân giải cao

1. **Crop 2x & MediaPipe HandLandmarker (`21 landmarks/bàn tay`)**:
   - Từ `left_wrist`, `right_wrist`, `left_elbow`, `right_elbow` của YOLO26m-pose, cắt ROI hình vuông kích thước `~0.11 * H` dịch nhẹ về hướng bàn tay, phóng 2x bằng `Lanczos4`.
   - Chạy `MediaPipe HandLandmarker` trên cả ảnh crop gốc và ảnh tăng tương phản CLAHE. Nếu model không bắt được bàn tay góc nghiêng/stylized, fallback thuật toán CV phân tích đường biên + trục sống khoảng cách (`distanceTransform` ridge) vẫn sinh đủ 21 điểm khớp theo giải phẫu để không bao giờ gãy rig.
2. **Bảo toàn khe kẽ ngón & Nặn khối Capsule 3D**:
   - Dọc theo đường trung tuyến giữa các cặp ngón kề nhau (`thumb-index`, `index-middle`, `middle-ring`, `ring-pinky`), giữ nguyên alpha mịn từ ViTMatte-S (cấm morphology closing xóa khe) và khía nhẹ những kẽ sát màu nền.
   - Trên từng đốt xương (`CMC->MCP->PIP->DIP->TIP`), tính khoảng cách 2D tới đoạn thẳng đốt ngón và cộng khối trụ thuôn dần về đầu chỏm cầu ở đốt `TIP` (`r ~ 8mm -> 5.8mm`), ghi vào `front_thickness.npy`, `back_thickness.npy`, và cập nhật `normal_front.png`.
3. **Subdivide 2x cục bộ & Gắn 30 xương ngón thật trong Blender**:
   - Chỉ chọn các cạnh nằm trong `handBoxesUV` để chạy `bmesh.ops.subdivide_edges(cuts=1, use_grid_fill=True)` -> mật độ lưới tại bàn tay tăng **4 lần** mà không lãng phí đa giác cho nền vải.
   - Đỉnh biên mới tạo ra được snap lại lên `silhouette_sdf = 0`; đỉnh trong được lấy lại độ dày từ `front_m/back_m`.
   - Toàn bộ 30 xương ngón (`thumb1..3` .. `pinky1..3`) trong Armature đặt đúng vào tọa độ 3D của 21 landmark thay vì tỏa nan quạt giả định.

---

## 4. Tự động tái tạo mặt sau từ 1 ảnh bằng Gemma 4 Vision

### 4.1 Thực tế kỹ thuật về Gemma trong sinh ảnh
- Các model Gemma cục bộ (`Gemma 3` / `Gemma 4 E2B-IT`) là **Vision-Language Model (VLM)** — đọc ảnh + sinh chuỗi mô tả/JSON có cấu trúc, **không** trực tiếp xuất ảnh RGB pixel.
- Các mô hình khuếch tán ảnh gắn với họ Gemma (như **SANA** hoặc **Lumina-Image 2.0**) sử dụng *Gemma-2-2B làm text encoder*, nhưng phần sinh pixel lại là DiT/diffusion backbone cần CUDA 8–24GB VRAM. Máy local hiện tại dùng **AMD Radeon RX 6600M 8GB** (không có CUDA, PyTorch CPU).
- Do đó kiến trúc tối ưu cho bản chạy local 100% là **Gemma 4 Vision-Guided Multi-Zone Back Synthesizer**:
  1. `llama-mtmd-cli.exe` tải `gemma-Q3_K_M.gguf` (`Gemma-4-E2B-It`) + `mmproj-gemma-4-E2B-it-Q8_0.gguf` (CPU `18.47 tok/s`), nhận ảnh mặt trước (`<=512px`) và xuất JSON `back_view_spec.json` gồm: kiểu tóc (`high_ponytail`, `long_loose`, ...), độ dài tóc tới đâu (`upper_back`, `mid_back`, `waist`, `hips`), bề rộng dải tóc, có trâm cài hay không, có hở cổ chữ V / dây chuyền trước ngực hay không, có nút thắt đai lưng trước hay ngọc bội rủ bên trái/phải hay không, cùng prompt mô tả phục vụ GPU worker (`SANA`/`MV-Adapter`) nếu có CUDA.
  2. Dựa trên `back_view_spec.json` + tọa độ khớp xương lật ngang (`1 - u`):
     - **Vùng đầu & cổ**: thay toàn bộ khuôn mặt lật bằng kết cấu sợi tóc đa tầng (mẫu từ đỉnh đầu) + giữ nguyên trâm cài.
     - **Vùng cổ V & mặt dây chuyền trước ngực**: nhân bản các dải vải sạch từ hai bên bả vai ép vào giữa theo từng dải có bảo toàn vân gấm, xóa sạch phần da cổ và dây chuyền ngọc.
     - **Suối tóc sau lưng**: vẽ giải phẫu dải tóc đuôi ngựa/tóc xõa dài tới đúng `hair_length_to`, tách ngọn tỉa sợi tự nhiên kèm vệt bóng đổ mềm `~18%` lên lưng áo.
     - **Vùng đai lưng & ngọc bội/tua rua mặt trước**: chép nối hai đầu đai bên hông phủ qua nút thắt phía trước để tạo đai lưng sau liền mạch; tại vùng váy bên (`tassel_side`), dò vùng vật trang trí mặt trước và vá lại bằng dải vải lụa đối xứng sạch ở phía đối diện để mặt sau giữ nguyên chất liệu thổ cẩm chuẩn 1:1.

---

## 5. Kiến trúc luồng dữ liệu v3 (ASCII)

```
+==============================================================================+
|                    VIGIL MODEL ENGINE v3 — PIPELINE FLOW                     |
+==============================================================================+

  reference.jpg ──► [1. Real-PLKSR 4x SR] (tới 1536px sắc nét)
                          │
        ┌─────────────────┼──────────────────────┬──────────────────────┐
        ▼                 ▼                      ▼                      ▼
[2. Matting v3]    [3. Dual-Depth]        [4. Pose + Hands]      [5. Gemma 4 VLM]
 BiRefNet_lite      DA3 (anti-band)        YOLO26m-pose           llama-mtmd-cli
  + ViTMatte-S      + DA2 Base             + MediaPipe Hands      + Gemma-4-E2B-It
  + Poly BG(x,y)    + Multi-Span             (21 lm x 2 hands)    -> back_view_spec
  + Unmix/Dilate      Elliptical                 │                      │
        │                 │                      ▼                      ▼
        │                 └──────────► [Micro-Gap + Capsule]   [Multi-Zone Back
        │                               Sculpting on Fingers    Texture Synth]
        ▼                                        │                      │
  silhouette_sdf.npy                             ▼                      ▼
  albedo_front_padded.png ◄───────────► [6. Blender 5.3 Builder] ◄── albedo_back_padded.png
                                         - 5x Newton SDF Contour Snap
                                         - 1D Taubin Boundary Smooth
                                         - 2x Local Hand Subdivide
                                         - UV Re-Projection + 539 Bones
                                         - GLB Export (<=4 inf/vert)
```
