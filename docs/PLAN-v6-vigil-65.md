# Vigil Engine V6.5 · Phân tích nhân vật, tái dựng mặt sau và hai model Large trên mọi GPU

15/12/2026 · [Báo cáo triển khai & đo V6.5](REPORT-v6-vigil-65.md) · [Kết quả V6.4](REPORT-v6-vigil-64.md). Chỉ tập trung desktop offline (hỗ trợ **mọi GPU** theo kiến trúc đa nền tảng của Vigil WebEdit, kiểm thử cục bộ trên AMD Radeon RX 6600M). Các ngưỡng dưới đây là đề xuất để nghiệm thu.

## Bài học cần áp dụng

1. V3 Mono Large đạt sai số 1,091% chiều cao trên bảy ảnh. Trung bình V2 Large và V3 Mono Large đạt 1,117%. Cần đo độ tin cậy từng vùng trước khi ghép. [Bài đo đầu vào](REPORT-v6-vigil-depth64.md).
2. Điểm tổng tăng khi dịch mắt cá theo chiều sâu. Điểm tay và lưng giảm dù thao tác này chỉ tác động chân. Chuẩn hóa hộp bao cả người có thể dịch gốc đo. Giữ phép đo cũ và bổ sung phép đo theo hệ tọa độ thân cố định để phân biệt sai lệch căn chỉnh với lỗi thật.
3. Tách riêng ba tiêu chí của tay gồm hình dáng tĩnh, thể tích khi gập và vị trí đầu ngón. Hai tiêu chí cuối cần clip có chuẩn giải phẫu. Thể tích tốt vẫn có thể đi kèm xuyên ngón.

## P0 · Nhận diện từng chi tiết trước khi dựng

Mục tiêu là trả lời ba câu cho từng vùng ngay khi tạo nhân vật. Đây là bộ phận gì? Nó thuộc lớp nào và che khuất gì? Vigil lấy chi tiết từ đâu? Chạy tự động trên desktop offline, một ảnh đầu vào. Không bắt người dùng duyệt từng bước.

### Ca kiểm tra Player từ V6.4

[Ảnh trước và sau cùng góc](benchmarks/v6.4-player.png) · [Kết quả V6.4](REPORT-v6-vigil-64.md). Các dữ kiện sau lấy từ hồ sơ của lượt đo stance/player, chưa phải kết quả V6.5.

| Vùng | V6.4 đã quan sát hoặc suy ra | Yêu cầu V6.5 |
|---|---|---|
| Thân áo | Gemma trả `motif=floral`, `marking=repeated`, `evidence=both`, nhưng `rearFabric=solid`. Tương quan UV 0,537, chu kỳ 66 texel. Điều kiện trong `dye.ts` loại nhánh lặp và chuyển sang `robust-dye`. | Kiểm tra cụm hoa từng mảnh vải, phân biệt áo ngoài xanh với áo trong sáng. Báo mâu thuẫn và lý do chọn phương án. Không dùng chu kỳ này làm hằng số. |
| Vai, cổ, tay áo | Mẫu tham chiếu có cổ bẻ, vai và cánh tay có hoa. Mặt sau V6.4 mất hoa và tối lệch giữa hai bên. | Xác định đường ráp, mép cổ, nẹp và tay áo trái/phải. Giữ độ lớn hoa theo bề rộng mảnh vải. Không sao chép bóng tối từ ảnh lên lưng. |
| Eo và gấu | Khóa thắt lưng lộ giữa hai vạt trước. V6.4 dựng đai phủ ngang lưng, chia thân áo và gấu. | Nếu áo ngoài mở phía trước và dài qua eo, dựng đai ôm quần bên dưới. Chỉ cho đai nằm ngoài nếu có bằng chứng như đai buộc áo choàng. Giữ gấu liên tục khi xoay. |
| Tóc và gáy | V6.4 kéo tóc dài xuống gáy, che phần cổ áo. | Kiểm tra đường tóc quanh tai, thái dương, cổ và vai. Phân biệt tóc với bóng cổ áo. Đánh dấu độ dài phía sau là ước lượng nếu thiếu chứng cứ. |
| Quần và giày | Ống quần phía sau có vệt dọc và vùng màu bẩn. | Tách hai ống, thắt lưng, gấu và giày. Dựng khối mông, gối sau và bắp chân theo tư thế. Không suy ra túi, logo hoặc đường kẻ từ nếp sáng tối đơn lẻ. |

### Luồng phân tích và dựng

- [ ] **Tách lớp trước khi hỏi Gemma.** Trong `vigil_model.py` và `gemma_details.py`, thay vùng cắt cố định ở giữa khung bằng vùng theo mặt nạ người và mốc vai, khuỷu, hông. Quét toàn thân để biết ngữ cảnh, rồi quét riêng đầu, tóc, kính, cổ, da, tay, từng vạt áo, tay áo, đai, quần và giày. Giữ tỉ lệ ảnh cắt và tọa độ để chiếu ngược. Kiểm tra lại khi áo sáng trùng màu nền hoặc tay che thân.
- [ ] **Ghi bằng chứng.** Mỗi bộ phận có ID, loại, bên cơ thể, lớp cha, quan hệ nằm trên/dưới, mặt nạ, vùng ảnh nguồn, màu nền, chất liệu, hình dạng, chi tiết và độ tin cậy. Gắn nhãn riêng cho hình học và màu gồm quan sát, nội suy, suy đoán hoặc chưa rõ. Nếu hai lớp có thứ tự mâu thuẫn, kiểm tra lại đường biên che khuất trước khi tạo mesh.
- [ ] **Tách hình học với vật liệu.** Trong `wardrobe.ts`, `separates.ts` và `layers.ts`, dựng mesh cho cổ bẻ, nẹp, nút, gấu, lớp áo trong và áo ngoài khi có chứng cứ. Dùng albedo cho hoa in, normal và roughness cho sợi, đường chỉ và nếp nhỏ. Mặt trước nhìn rõ được khóa. Không vẽ lại nút đã dựng bằng mesh lên texture lớp dưới.
- [ ] **Tìm họa tiết.** Trong `dye.ts` và `project.ts`, gom mảnh cùng chất liệu, loại viền, da, chữ, logo, nẹp, khóa và vùng bị che. Tách màu vải khỏi độ sáng, tìm cụm tương tự ở nhiều kích thước và hướng. Ghép các mảnh hoa bị cắt khi có phần khớp. Cho phép hoa rải không tuần hoàn. Hai bông hoa giống nhau chưa xác định được tọa độ hoa sau lưng.
- [ ] **Giải quyết bất đồng.** Nếu Gemma phân loại vải trơn nhưng nhận ra họa tiết lặp, quét lại từng mảnh với ảnh rộng hơn. So chất lượng phục hồi trên phần trước chủ động che đi. Chỉ chọn hoa khi có bằng chứng độc lập từ ảnh và phép thử che vùng tốt hơn màu trơn. Với một biểu tượng đơn hoặc độ tin cậy thấp, giữ nền vải, ghi lý do bỏ qua. Không hạ chung ngưỡng tương quan cho mọi áo.
- [ ] **Tái dựng mặt khuất.** Ước lượng độ dày từ mặt cắt thân, đường bao và loại trang phục. Tạo UV cho lưng, hông và tay áo, ưu tiên nối qua mép cùng tấm vải. So ba phương án gồm màu nền, ghép mảnh cùng vải và tái tạo hoa văn theo phân bố quan sát. Chỉ thử thêm model inpainting offline khi ba cách trên thiếu chi tiết, giới hạn vào mặt nạ khuất và ghi seed. Không lật nguyên ảnh trước, nhân đôi khuôn mặt, chữ, khuy, túi hay khóa đai. Gemma hướng dẫn cấu trúc và kiểm tra, bộ dựng vật liệu tạo pixel.
- [ ] **Kiểm nhiều góc.** Render 0°, 45°, 90°, 135°, 180°, 225°, 270°, 315° và cận vai, gáy, gấu, quần. Kiểm riêng hình học đất sét, albedo và PBR. Nếu có lỗi cục bộ, chỉ dựng lại vùng lỗi tối đa hai lần, giữ ứng viên tốt nhất và trả về phương án nền khi chưa đủ bằng chứng. V2/V3 chỉ cung cấp độ sâu vùng thấy được. Không dùng mặt sau tham chiếu làm đầu vào cho bước dựng hoặc chọn ứng viên.

### Studio · Xem rõ từng bước khi Generate

- [ ] Truyền sự kiện thực từ Engine API trong lúc phân tích, sau đó từ `generate.worker.ts` qua `library.ts`. Hiển thị tên công đoạn, bộ phận, model đang chạy, CPU/GPU thực tế và thời gian. Phân biệt chạy mới, dùng lại hồ sơ, bỏ qua hoặc dùng phương án dự phòng. Không dùng bộ đếm giả khi API đang chờ.
- [ ] Bảng **Chi tiết nhân vật** đặt cạnh khung xem. Chọn một dòng để tô vùng tương ứng trên ảnh trước và mesh, xem ảnh cắt, độ tin cậy, lớp trước/sau, hành động đã chọn và lý do. Bật tắt từng lớp để kiểm áo trong, áo ngoài, đai và quần. Có chế độ chỉ hiện vùng suy đoán, dùng cả màu và nhãn chữ.
- [ ] Ví dụ dòng mô phỏng cho Player sau khi kiểm chứng thành công — **Áo ngoài › Lưng · Hoa sáng trên nền xanh · Mẫu từ hai vạt trước · Vị trí hoa ước lượng**. Nếu không đạt — **Áo ngoài › Lưng · Giữ nền trơn · Chưa xác nhận họa tiết lặp**. Hiển thị song song ảnh gốc, vùng đã tách, mặt trước dựng lại và mặt sau. Cho phép sửa nhãn hoặc khóa vùng rồi chạy lại riêng phần đó.
- [ ] Lưu tóm tắt nguồn và ID bộ phận trong GLB extras, nhật ký chi tiết và mặt nạ trong tệp cục bộ theo job. Không nhúng ảnh gốc, đường dẫn máy hay ảnh cắt cá nhân vào GLB theo mặc định. Mở lại model vẫn xem được phần nào là suy đoán.

### Checklist nghiệm thu phần lưng

- [ ] Khóa tập thử trước khi chạy. Có áo hoa, áo trơn, sọc, một logo, áo khoác mở, áo choàng có đai ngoài, tóc ngắn và tóc dài. Tách các nhân vật dùng để chỉnh thuật toán khỏi nhóm kiểm tra mới. Trộn ảnh nhân vật lệch tâm và ảnh có vật che. Không rẽ nhánh theo tên Player hoặc tên tệp.
- [ ] Giữ nguyên 100% texel quan sát đã khóa trong bước tái tạo. Không nhân bản logo đơn, chữ, khóa hay mặt lên lưng ở bộ kiểm âm. Kiểm thứ tự lớp, gấu và đai khi đứng và đi. Khi tắt AI hoặc thiếu model, Studio vẫn ghi rõ vùng bỏ qua.
- [ ] Đo riêng mặt nạ áo sau về họa tiết đúng loại, mật độ, kích thước, hướng và độ lệch màu tại đường nối. Với hoa rải, đánh giá phân bố và chấm mù thay vì đòi đúng tọa độ không quan sát được. Báo riêng lỗi nhận diện, lỗi dựng và lỗi trình bày dữ liệu.
- [ ] Giữ phép đo V6.4. Player có màu phía sau 80,78/100 và IoU sau 89,18/100 dù thiếu hoa. Vì vậy phải kèm ảnh cận và kiểm đúng họa tiết. Mục tiêu đề xuất cho bốn mẫu Tripo là tăng màu sau từ 80,01 lên ≥82,01, giữ màu trước ≥92,69, đồng thời đạt các mục tiêu P1. Công bố từng phương án bật/tắt và cả trường hợp giảm.
- [ ] Báo cáo GitHub có cặp trước/sau, cận vai–lưng–gấu–quần cùng góc, lớp suy đoán và bảng điểm. Chỉ dùng ảnh được phép công bố.

## P0 · Sinh đa góc tham chiếu trước khi dựng 3D & Sửa giải phẫu cổ 90°

Gemma 4 E2B là **Vision-to-Text** (chỉ trích xuất JSON cấu trúc và kiểm tra nhất quán, không có bộ giải mã sinh pixel ảnh). Vì vậy V6.5 chia rõ **hai lớp** để xử lý triệt để ca mất cổ và thiếu mặt khuất như ảnh kiểm tra:

- [x] **Sửa giải phẫu cổ–cằm–cổ áo ở góc 90° (`robe.ts`, `separates.ts`).** Đã chốt các vòng cổ `neck` đơn điệu chặt (`neckTop = max(0.06, chin - 0.026)` → `neckBase = max(yokeTop + 0.022, 0.190)`), hạ mép trên `robe_yoke` (`chin + 0.032`), `shoulder_vest_` (`yokeTop + 0.003`) và `collar_` xuống vùng xương đòn để cổ lộ rõ và nối trơn từ cằm xuống cổ áo ở góc 90° (đã kiểm chứng ảnh chụp `v65_verify_studio_side.png`).
- [x] **Giai đoạn sinh trước đa góc khuất (`POST /api/multiview`, `multiview_regen.py` + `project.ts`).** Khi đầu vào chỉ có 1 ảnh mặt trước, sinh sẵn ảnh góc **Sau 180° (`back`)** (`v6.5-hybrid+gemma-4-e2b-it-vision`, `0` warnings) và **Trái 90° (`left`)**, đồng thời nối `req.back` qua `apiClient.ts` → `library.ts` → `generate.worker.ts` → `project.ts` (`zBack` Z-buffer pass) để chiếu thật chi tiết lưng lên lưới 3D (`v65_verify_studio_back.png`).
  - Dùng model Multi-View Diffusion cục bộ (**Zero123++** / `diffusers` qua đa GPU nếu đã cài weights) khi có sẵn.
  - Khi chưa có weights Diffusion, tự động chạy bộ **V6.5 Hybrid Multi-View Offline** (`Gemma 4 Vision` + `BiRefNet` + hồ sơ sườn 90°).
- [x] **Kết nối Studio tĩnh (`:5199`) ↔ Engine API (`:8787`) & nút sinh đa góc 1 chạm.** Đã chuyển hướng `apiClient.ts` về `http://127.0.0.1:8787` khi chạy trên cổng preview tĩnh (`● Engine API` xanh), thêm `self.skipWaiting()` vào `sw.js` (`offlineBuild.ts`), và thêm nút **Sinh góc Sau & Trái (AI V6.5)** trong `LeftAssetPanel.tsx` tự điền vào 2 ô `Sau` / `Trái`.

## P0 · Chạy V2 Large và V3 Mono Large trên mọi GPU (kiểu Vigil WebEdit)

Áp dụng kiến trúc đa GPU không khóa hãng giống **Vigil WebEdit** (`D:\WebEdit\docs\SPEC-v1-webedit-gpu-ai-client-blueprint.md`, `.agents/rules/RULE-v1-webedit-gpu-vram-performance.md`, `apps/desktop/src-tauri/src/engine.rs`): một bộ mã nguồn tự nhận diện phần cứng tốt nhất trên từng máy (NVIDIA, AMD, Intel Arc/iGPU, Apple Silicon, Qualcomm Adreno) và tự hạ cấp mượt khi thiếu GPU/VRAM.

- [x] **Chuỗi auto-probe backend theo ưu tiên toàn cầu (Zero Vendor Lock-in).** Đã cài đặt trong `gpu_runtime.py` (`CUDA → ROCm → CoreML → DmlExecutionProvider → OpenVINO → CPU`), bật `delegate: 'GPU'` + fallback `'CPU'` cho MediaPipe trình duyệt (`person.js`, `hands.js`, `scan.js`), và chuyển `Gemma 4 Vision` (`local_vision.py`, `gemma_details.py`, `gemma_backview.py`) sang **Vulkan** (`-ngl 99`, bỏ `--no-mmproj-offload`) với `GGML_VK_FORCE_MAX_ALLOCATION_SIZE=268435456` (đạt `23.81s` trên RX 6600M).
- [x] **Lọc adapter ảo & chọn đúng GPU vật lý.** Đã dùng DXGI `EnumAdapters1` qua `ctypes` bỏ qua `Microsoft Basic Render Driver` và các adapter ảo (`MuMu`, `Parsec`, `Remote`), chọn đúng `deviceId=0` (`AMD Radeon RX 6600M`, `8144 MB` VRAM) — xem [REPORT-v6-vigil-65.md](REPORT-v6-vigil-65.md).
- [x] **Đóng băng revision & xuất ONNX chuẩn hóa FP32.** Đã tạo `.venv-gpu/`, giữ bản CPU (`desktop_depth.py`), xuất `DA3MONO-LARGE` (`1274.89 MB`) và `DA V2 Large` (`1275.13 MB`) từ revision đóng băng sang ONNX FP32 opset 17 và nối `gpu_runtime` vào `desktop_depth.py`. (Thử FP16 depth còn giữ bước sau.)
- [x] **Tự benchmark lần đầu & cache cấu hình tối ưu (`runtime_choice.json`).** Đã đo & lưu định tuyến tự động: `GFPGAN 1.4` (`24.04x`), `SRVGG-Deblock 1x FP16` (`20.37x`), `Real-PLKSR 4x FP16` (`18.59x`), `DA V2 Large` (`1.01x`, MAE `0.0019%`) chạy GPU DirectML; `BiRefNet_lite` (`0.24x` trên DML: `28.6s` vs `6.8s` CPU) và `DA3 Mono Large` (`0.95x`, MAE `0.033%`) tự giữ CPU; `vitmatte_s` có guard chống crash native trên DirectML Windows.
- [ ] **Quản lý vòng đời VRAM & chạy tuần tự nhiều model.** Với DirectML đã đặt `ORT_SEQUENTIAL` và tắt `enable_mem_pattern`; còn lại chạy benchmark 20 lượt liên tiếp và đo tổng thời gian ảnh → GLB đầy đủ có Gemma.
- [ ] **Tùy chọn chế độ & bản quyền rõ ràng.** Cho phép chọn `auto`, `cpu`, `gpu-single` (`V3 Mono Large` mặc định), hoặc `gpu-dual` trên cùng GPU trên UI cài đặt; giữ tách biệt tùy chọn nghiên cứu cho V2 Large ([CC BY-NC 4.0](https://huggingface.co/depth-anything/Depth-Anything-V2-Large-hf)).

## P1 · Ghép theo vùng, kiểm trên GLB

- [ ] Căn chỉnh hai bản đồ trong mặt nạ, đo nhất quán khi lật ngang, biên che khuất và ổn định đa tỉ lệ. Đánh trọng số riêng cho mặt, ngón, tay áo, lưng và chân. Loại điểm cận biên không tin cậy. Mặt khuất luôn đánh dấu suy đoán.
- [ ] So bốn cấu hình V3 đơn, V2 đơn, ghép 50/50, ghép thích ứng. Chốt trước danh sách nhân vật mới có nguồn khác bộ Blender cũ. Chỉ đổi mặc định khi giảm sai số trên tập mới và tăng chất lượng GLB. Giữ V3 đơn làm phương án dự phòng.
- [ ] Ổn định độ sâu trên toàn thân trước khi tinh chỉnh nếp vải. Kiểm vị trí cổ tay so với khuỷu, độ dày lưng, xuyên lớp vai/cổ/nách và vị trí chân khi đi. Xử lý lỗi tay áo màu 06, biến thể 04 và Learner bằng điều kiện hình học chung.
- [ ] Fit từng ngón theo khớp, đo xuyên đốt và sai số đầu ngón so với tư thế chuẩn, giữ thể tích ≥98% và độ giãn <1,92. Đo riêng mặt dưới 64 px và mặt rõ, thử khép mí và mở môi, chấm mù năm góc đất sét và PBR.
- [ ] Mục tiêu kiểm tra lại trên cùng bộ Tripo gồm tay ≥66,43, lưng ≥67,23, màu ≥78,12 và điểm tổng vượt 81,38. Trên 12 mẫu màu giữ nhóm ngắn tay ≥86,61 và màu ≥78,57. Công bố từng ca giảm, đặc biệt sai khác trên 1 điểm.

## P2 · Phát hành

- [ ] Tách kết quả CPU/GPU, ghi cấu hình và mã băm. Cập nhật biểu đồ, ảnh cùng góc, checklist, báo cáo, GitHub Release và kiểm tra lại tệp tải về. Không đưa ảnh cá nhân, trọng số hoặc workspace lên GitHub. Mục tiêu dài hạn trên 90/100 còn cần kiểm chứng trên nhiều ảnh thật độc lập.
