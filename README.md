# Vigil Model Engine

### V6.5.17 · Đường cổ và ve áo

- [x] Thu gọn phần cổ dưới cằm, nối chuyển động với ngực và dựng ve áo theo đường cổ chữ V.
- [x] Kiểm tra mặt cắt trên GLB, giữ màu của áo liền và điều chỉnh dây đeo ngọc theo bề mặt.
- [Cách đo và giới hạn](docs/REPORT-v6-vigil-6517.md)

![Vigil Engine · So sánh cổ áo](docs/benchmarks/v6.5.17-neck.png)

### V6.5.16 · Tai và trục đầu cổ

- [x] Mỗi tai có một lưới kín, vành và hõm tai liền nhau.
- [x] Căn trán, gốc mũi, cằm và khớp cổ theo trục thân trên ở tư thế nghỉ.
- [Cách thử và giới hạn](docs/REPORT-v6-vigil-6516.md)

![Vigil Engine · Tai và trục đầu cổ](docs/benchmarks/v6.5.16-ear.png)

### V6.5.15 · Vẽ lại da và nối liền cằm với cổ

- [x] Dựng liền mặt, hàm, gáy và cổ. Vẽ nền da cùng chân mày theo mốc khuôn mặt.
- [x] Tách HD hàng loạt cho ảnh cơ thể, đổi trước/sau và thử clip ngay trong khung 3D.
- [Báo cáo, giới hạn và cách thử](docs/REPORT-v6-vigil-6515.md)

![Vigil Engine · Số cạnh hở ở vùng mặt](docs/benchmarks/v6.5.15-head.png)

### V6.5.14 · Bản vá dáng dang tay

- [x] Kiểm tra bề ngang đầu, tay và thân dưới trước khi loại ảnh toàn thân rộng. Đo mặt cắt chéo ống tay loe và vị trí cổ tay từng bên.
- [x] Khống chế giao điểm cổ áo trên ảnh có búi tóc cao. Loại nền phẳng nối với biên ảnh trong khoảng trống giữa tay và thân khi dùng tách tự động.
- [x] Kiểm tra một cặp ảnh minh họa trước và sau, không dùng Gemma. Cùng 400.000 tam giác, chuyển từ 23 sang 459 xương và dùng được ảnh lưng. IoU đường bao chiếu thẳng ở tư thế nghỉ từ 71,9% lên 88,3% khi chuẩn hóa chiều cao 720 px và căn giữa. Phép đo riêng trên mẫu nền trắng, chưa đo độ khớp màu hay chi tiết. Còn sáng viền vai và lẫn tóc vào màu áo sau.
- [x] Giữ bản đối chiếu và dữ liệu gốc cục bộ. Chạy thử nhận diện với `node --test benchmarks/open_arms.test.mjs`.

### V6.5.14 · Bản vá tách nền đa góc

Bật **Tách nền người** trong Studio offline rồi thêm ảnh thật vào ô **Sau** hoặc **Trái**. Ảnh gốc vẫn nằm trong ô tải lên. Cuộn xuống dưới các ô để kiểm tra nền ô vuông, sửa viền hoặc tải PNG riêng cho từng góc. Đợi tách HD hoặc áp dụng viền trước khi dựng. Ảnh sau dùng để chiếu màu lên lưng, ảnh trái dùng để ước lượng độ dày. Nếu ảnh sau không hợp lệ hoặc trùng ảnh trước lật, xem cảnh báo trong nhật ký.

## V6.5.14 · Tóc ba lớp và tiếp đất khi chạy

[Checklist, số đo và giới hạn](docs/REPORT-v6-vigil-6514.md) · 51 lọn tóc dài, 6 kênh biểu cảm và mô phỏng bổ sung khi phát trong Studio.

![Vigil Engine V6.5.14](docs/benchmarks/v6.5.14-flow.png)

## V6.5.13 · Chuyển động tóc, mặt, vai và phụ kiện

[Checklist và kết quả trên GLB](docs/REPORT-v6-vigil-6513.md) · Tách chuyển động tóc dài, thêm clip nhảy, chớp mắt và điều chỉnh tay áo theo thân. Cần dựng mới để nhận đủ các kênh chuyển động.

![Giao nhau giữa tóc và trang phục](docs/benchmarks/v6.5.13-hair.png)

## V6.5.12 · Chuyển động riêng cho bốn lớp áo dài

[Phương pháp, checklist và giới hạn](docs/REPORT-v6-vigil-6512.md) · Tạo chuyển động theo vùng chân và giày đi qua, sau đó ghi vào GLB. Kiểm tra 320 tư thế của mẫu một triệu tam giác.

![Kiểm tra giao nhau giữa các lớp](docs/benchmarks/v6.5.12-cloth.png)

## V6.5.11 · Xem toàn bộ lưới, không khóa FPS

[Đo tốc độ xem và checklist](docs/REPORT-v6-vigil-6511.md) · Thêm mức 1 triệu tam giác, giữ riêng biên độ chuyển động và chế độ xem. Nút cạnh FPS đổi giữa toàn bộ lưới và LOD tự động.

![Kiểm tra vòng render](docs/benchmarks/v6.5.11-frames.png)

## V6.5.10 · Tam giác từng lớp vải và thử chuyển động

[Checklist và số đo](docs/REPORT-v6-vigil-6510.md) · Chỉnh độc lập 9 nhóm vải trong Vigil Offline. Mở dòng thời gian để thử đi, chạy, leo trèo và ngồi xổm. Tripo4 giữ ở 81,26/100 tại 400K tam giác.

![Điểm V6.5.10](docs/benchmarks/v6.5.10-scores.png)

## V6.5.9 · Bảo vệ màu và tách tay áo

[Checklist và kết quả](docs/REPORT-v6-vigil-659.md). Tripo4 đạt 81,26/100. Màu chính diện tăng 1,45 điểm, màu phía sau giảm 0,47 điểm. Đã tách cẳng tay và dải quấn trên võ phục vàng, bổ sung tà sau ước lượng.

![Điểm V6.5.9](docs/benchmarks/v6.5.9-scores.png)

## V6.5.8 · Kiểm tra tám góc và phục hồi lưng áo

[Checklist, phép đo và giới hạn](docs/REPORT-v6-vigil-658.md). Bản thử nghiệm giảm lem màu trên Hắc bào và thêm vân vải vào lưng áo. Tripo4 giảm từ 81,27 xuống 81,19/100 do giảm độ khớp màu chính diện.

![Điểm V6.5.8](docs/benchmarks/v6.5.8-scores.png)

## V6.5.7 · Kiểm tra suy đoán trang phục

[Checklist và kết quả](docs/REPORT-v6-vigil-657.md). Vigil đối chiếu dự đoán của Gemma trên ảnh gốc và ảnh lật với đường bao và màu cẳng tay. Hắc bào đã có tay ngắn và tay dài riêng. Tripo4 giữ 81,27/100, độ khớp đường bao Costume4 giảm 0,05 điểm phần trăm.

![Điểm V6.5.7](docs/benchmarks/v6.5.7-scores.png)

## V6.5.6 · Thử nghiệm phân lớp trang phục

[Đo khoảng hở và kiểm tra giới hạn](docs/REPORT-v6-vigil-656.md). Trên ba mẫu áo dài, khoảng hở trung vị giữa tà ngoài và lớp lót đạt 17–18 mm. Tripo4 giữ 81,27/100 vì các mẫu áo ngắn không kích hoạt lớp tà mới.

![Điểm V6.5.6](docs/benchmarks/v6.5.6-scores.png)

## V6.5.5 · Thử nghiệm góc nghiêng

[Đánh giá và giới hạn](docs/REPORT-v6-vigil-655.md) · [Quy trình Costume4](docs/GUIDE-v1-vigil-costume4.md)

Đã tách đường cằm khỏi cổ ở cả bốn mẫu trang phục. Tripo4 đạt 81,27/100. Bề mặt cải thiện nhưng màu lưng giảm.

![Góc nghiêng](docs/benchmarks/v6.5.5-profile.png)
![Điểm qua các phiên bản](docs/benchmarks/v6.5.5-scores.png)

## Vigil Engine · V6.5 RC2

[Kiểm chứng 6.5.1–6.5.4](docs/REPORT-v6-vigil-65-rc2.md) · 81,337/100 trên bốn nhân vật. Bản thử nghiệm desktop. Để bật vá UV cục bộ, chạy `python scripts/install_lama.py` một lần trước khi mở API. Cần Python 3.11+, NumPy và ONNX Runtime.

![Vigil RC2](docs/benchmarks/v6.5-R2-scores.png)
![Player RC2](docs/benchmarks/v6.5-R2-player.png)

## Vigil Engine · V6.5 RC1

[Đánh giá sau sửa](docs/REPORT-v6-vigil-65-review.md) · [Kế hoạch](docs/PLAN-v6-vigil-65.md)

81,31/100 trên bốn mẫu phát triển. Giữ V6.4 làm mốc ổn định. Ảnh lưng do thuật toán ước lượng chỉ dùng để xem trước.

![So sánh Vigil](docs/benchmarks/v6.5-scores.png)
![Player](docs/benchmarks/v6.5-player.png)

## Vigil Engine · V6.4 thử nghiệm

[Đánh giá V6.4](docs/REPORT-v6-vigil-64.md) · [Số đo](docs/benchmarks/v6.4-runs.json) · [Kế hoạch V6.5 trên GPU](docs/PLAN-v6-vigil-65.md)

**81,38/100** trên bốn nhân vật Tripo, tăng 1,45 điểm. Áo ngắn tay và thể tích lúc gập ngón cải thiện. Vùng tay và lưng còn giảm điểm hình học. Bản desktop chạy DA3 Mono Large trên CPU.

![Vigil Engine V6.0 đến V6.4](docs/benchmarks/v6.4-scores.png)

![Player trước và sau qua năm phiên bản](docs/benchmarks/v6.4-player.png)

Player từ [iamlukethedev và cộng sự](https://github.com/iamlukethedev/gta-vi-caliber/blob/main/docs/ASSETS.md), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Đã chỉnh tư thế, render và tái dựng.

[V6.4 · Thử nghiệm độ sâu desktop](docs/REPORT-v6-vigil-depth64.md) · DA3 Mono Large giảm 22% sai số độ sâu đầu vào trên 7 mẫu. Điểm GLB Player tăng 0,02.

![Vigil Engine · Độ sâu](docs/benchmarks/depth64.png)

[Thử nghiệm Vigil Model · Desktop HQ](docs/GUIDE-v1-vigil-model.md) · Dựng offline, ưu tiên chất lượng desktop.

## Vigil Engine · V6.3 thử nghiệm

[Đánh giá từng bước](docs/REPORT-v6-vigil-63.md) · [Kế hoạch V6.4](docs/PLAN-v6-vigil-64.md) · [Số liệu](docs/benchmarks/v6.3-runs.json)

**79,93/100** trên bốn nhân vật Tripo dùng phát triển, tăng 4,75 điểm. Trên 12 mẫu Blender có màu, điểm giảm 0,44. V6.2 vẫn là mốc ổn định. Ưu tiên tiếp theo là màu áo ngắn tay, thể tích ngón khi gập và hình khối mặt.

![Vigil Engine V6.0 đến V6.3](docs/benchmarks/v6.3-scores.png)

![Player từ Tripo và bốn phiên bản Vigil Engine](docs/benchmarks/v6.3-player.png)

Player từ [iamlukethedev và cộng sự](https://github.com/iamlukethedev/gta-vi-caliber/blob/main/docs/ASSETS.md), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Đã chỉnh tư thế, render và tái dựng.

## Vigil Engine · V6.2

[Đánh giá V6.2 và kế hoạch V6.3](docs/PLAN-v6-vigil-63.md) · [Kết quả từng bước](docs/REPORT-v6-vigil-62.md) · [Phương pháp](docs/REPORT-v6-vigil-tripo.md)

![Vigil Engine — điểm tái dựng V6.0 đến V6.2](docs/benchmarks/v6.2-scores.png)

V6.2 đạt **75,18/100** trên bốn GLB Tripo dùng để phát triển. Điểm tăng 1,75 so với V6.1. Bộ thử đo khả năng tái dựng từ một ảnh chính diện. Chưa có điểm thẩm mỹ độc lập.

![Tripo và ba phiên bản Vigil Engine, cùng góc trước và sau](docs/benchmarks/v6.2-player.png)

Player từ [iamlukethedev và cộng sự](https://github.com/iamlukethedev/gta-vi-caliber/blob/main/docs/ASSETS.md), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Đã chỉnh tư thế, render và tái dựng. Lưng áo vẫn thiếu họa tiết.

Dùng Node 20+, chạy `npm ci` và `npm run dev`. Để tạo lại biểu đồ từ [dữ liệu đo](docs/benchmarks/tripo4.json), chạy `node scripts/version-chart.mjs` với Chrome cài sẵn. Tùy chọn `--renders` cần kho ảnh Blender cục bộ V6.0–V6.2. Để tạo module đo độ giãn tùy chọn, cài Rust với target wasm32-unknown-unknown và chạy `node scripts/build-mesh-quality.mjs`.

### Tài liệu các bản trước

[V5.7 · Tách nền người và trang phục](docs/REPORT-v5-vigil-person-matte.md)

[V5.6 Offline Alpha — cách chạy, dữ liệu Blender, kết quả và giới hạn](docs/PLAN-v5-vigil-universal-engine.md)

Standalone Single-Image-to-3D Character & Prop Engine with researched multi-tier anatomical rigging (110 / 220 / 420 / 539 bones), 12–52 ARKit/FACS morph targets, Three.js PBR studio viewport, and pluggable Local CV+Blender / Cloud GPU (Hunyuan3D 2.1, TRELLIS.2, Tripo v3 API) adapters.

## Key Capabilities (v4 Pipeline)
- **3-Stage Precision Matting**: `BiRefNet_lite` + `ViTMatte-S` + Guided Filter + Degree-2 Polynomial background illumination model (`rich_bg` aware).
- **Dual-Depth 3D Reconstruction & Contour Hygiene**: Depth Anything V3 Small + DA2 Base fusion, multi-span elliptical volume thickness, sub-pixel SDF iso-contour snapping, Taubin smoothing, and BFS floating-island pruning.
- **Automatic Per-Part AI Regeneration**: Audits facial features, hands, ornaments, boots, and blurry edge regions, selectively applying `SRVGG-Deblock`, `Real-PLKSR-4x`, `GFPGAN-1.4`, and local `BiRefNet+ViTMatte-HD` with interior boundary guards.
- **21-Landmark 3D Fingertip Sculpting & Auto-Rigging**: MediaPipe Hand Landmarker + YOLO26m-pose driving high-density fingertip geometry and multi-tier Blender rigs (`ultra-539` down to `mobile-110`).
- **Gemma 4 Vision Back-View Synthesis**: Infers 180° back clothing, hairstyle length, cape/prop placement from a single front image via local `gemma-Q3_K_M.gguf`.

## Quick Start

```powershell
# 1. Install Node workspaces (once)
cd D:\VigilModelEngine
npm install

# 2. Start Local Python Engine API (port 8787)
python services/engine-api/server.py

# 3. Start Web Studio (port 5190) in another terminal
npm run dev
```

> **Note on Model Weights**: Large local AI weights (`*.onnx`, `*.gguf`, `*.task`, `*.pth`, `*.pt`) under `services/engine-api/pipeline/analysis/weights/` are excluded from Git tracking.

## Multi-Sample Benchmark Suite

```powershell
# Run all 6 diverse samples + Playwright Chrome 3D Studio verification
python benchmarks/run_benchmark.py

# Run specific samples (e.g., pending 05 & 06)
python benchmarks/run_benchmark.py --only 05_lowres_blurry_knight 06_nonhuman_jade_guardian
```

See [docs/REPORT-v1-multi-sample-benchmark-qa.md](docs/REPORT-v1-multi-sample-benchmark-qa.md) for current 4/6 benchmark metrics and handoff checklist.

## Architecture & Docs
- `packages/model-schema`: Shared TypeScript contracts, 4 researched rig tier presets, backend definitions, and telemetry schemas.
- `apps/web-studio`: React 19 + Tailwind CSS v4 + Three.js PBR Viewport + Canvas 2D Timeline (`#0B0D0F` / `#3DC2AE` Vigil Dark Studio design).
- `services/engine-api`: Zero-external-framework `ThreadingHTTPServer` + SSE job streaming + Blender 5.3 / Real-PLKSR / YOLO26 / DA3+DA2 / Gemma 4 Vision pipeline + cloud adapters.
- `benchmarks`: 6-sample manifest + automated CV audit & Playwright WebGL verification harness.
- [docs/DESIGN-v1-vigil-model-engine-deep-research.md](docs/DESIGN-v1-vigil-model-engine-deep-research.md): L5 Deep Research specification covering optimal bone budgets and Image-to-3D + Rigging architecture.
- [docs/PLAN-v6-vigil-65.md](docs/PLAN-v6-vigil-65.md): V6.5 technical roadmap (rear garment recovery, multi-view pre-generation, 90° neck anatomy, and cross-vendor multi-GPU architecture).
- [docs/REPORT-v6-vigil-65.md](docs/REPORT-v6-vigil-65.md): V6.5 implementation report, live RX 6600M Vulkan + DirectML GPU benchmarks, and `:5199` Playwright verification.
- [docs/RESEARCH-v1-tripo-ai-architecture-and-vigil-blueprint.md](docs/RESEARCH-v1-tripo-ai-architecture-and-vigil-blueprint.md): Tripo AI architecture study & Vigil blueprint.
- [docs/RESEARCH-v2-matting-fingertips-contour-and-gemma-backview.md](docs/RESEARCH-v2-matting-fingertips-contour-and-gemma-backview.md): Deep dive on 3-stage matting, 21-landmark fingertips, SDF iso-contouring, and Gemma 4 back-view synthesis.
- [docs/REPORT-v1-multi-sample-benchmark-qa.md](docs/REPORT-v1-multi-sample-benchmark-qa.md): Multi-sample benchmark report & agent continuation handoff.
