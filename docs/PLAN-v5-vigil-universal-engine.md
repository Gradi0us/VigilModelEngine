**Last Updated**: 2026-12-15 — V5.6, đối chiếu đường bao, chân tóc và màu vải

# Vigil V5 Offline

## V5.6 — Đo theo mặt cắt ảnh

Mở `services/engine-api/workspace/exports/v5.6/index.html` để xem ảnh gốc, V5.5, V5.6 và ảnh chồng. Chọn Vigil V5.6 Offline trong Studio, nạp source.jpg, bật Giữ nét khuôn mặt và V5.6 · Gemma Vision rồi nạp gemma-details.json của ảnh đó. JSON chứa ảnh cận mặt phục hồi. Giữ riêng tư như ảnh đầu vào. Tệp Xianxia-V56.glb được tạo từ Chrome khi đã ngắt mạng, dùng lại hồ sơ Gemma/GFPGAN của V5.5.

`offline/fitted/contours.ts` đo giao điểm cạnh tam giác với từng hàng ảnh, lấy khoảng nền giữa tay và thân để chỉnh mép trong lẫn ngoài, làm trơn theo chiều cao và giới hạn độ dịch. Vùng tà dùng cùng biến dạng cho các lớp, giảm hiệu chỉnh khi người dùng đổi độ xòe. `measure.ts` dò chuyển tiếp sáng ở nhiều cột trên trán. `head.ts` nâng cùng lúc đường tóc, trán và đường nối sau đầu. Tăng thành phần tự phát sáng trên vật liệu vải và mặt để giảm phần bóng bị tính hai lần. Màu dưới ánh sáng khác có thể thay đổi.

| Phép đo trên mẫu 01 | V5.5 | V5.6 |
|---|---:|---:|
| IoU đường bao toàn thân | 0,9391 | 0,9643 |
| Sai số mép ngoài trung bình (px) | 2,01 | 1,20 |
| Sai số mép tà (px) | 2,72 | 1,20 |
| Sai số RGB trung bình trên vùng trùng (0–255) | 28,59 | 17,52 |
| Sai số RGB vùng mặt (0–255) | 31,89 | 24,05 |

`benchmarks/reference_color.py` dùng ảnh gốc, mặt nạ, đường dẫn color.json và hai ảnh aligned.png trong v5.5 và v5.6. Chỉ tính 76.333 pixel chung của mẫu, cùng camera và đèn. Sau khi đo, chạy `python benchmarks/check_reference.py services/engine-api/workspace/exports/v5.6`. Các chỉ số không đo nhận dạng danh tính. Lưới có 59.496 tam giác, 23 xương, 2 clip. Blender kiểm 43 khung đi bộ và 140 khoảng cách dương giữa hai lớp ở tư thế nghỉ. Chưa kiểm chứng mẫu khác, thiết bị di động thật hay EXE chạy trực tiếp. Tóc mai, bàn tay, hoa văn nhỏ, giày và vùng khuất vẫn còn sai khác.

## V5.5 — Đối chiếu bản dựng với ảnh gốc

Mở `services/engine-api/workspace/exports/v5.5/index.html` trên máy thử. Thư mục xuất nằm ngoài Git. Giữ nguyên cấu trúc thư mục khi chuyển máy. Chọn **Vigil V5.5 Offline**, nạp `source.jpg`, bật **Giữ nét khuôn mặt** và **V5.5 · Gemma Vision**, chọn `gemma-details.json` rồi tạo mô hình. Với ảnh khác cần tạo lại JSON theo hướng dẫn bên dưới. JSON có thể chứa ảnh cận mặt đã phục hồi, cần bảo quản cùng mức riêng tư như ảnh gốc. Tắt Gemma vẫn có thể dựng từ các mốc mặt trong trình duyệt.

- V5.2 thay đầu và áo cố định bằng lưới đo theo ảnh. Worker dùng nhánh `offline/fitted` khi quét được mặt và vùng người cao trên 120 px, rộng dưới 66% chiều cao. Trường hợp khác dùng bộ dựng dự phòng.
- V5.3 khôi phục phần vải sáng dễ lẫn với nền, tính độ sâu nhìn từ phía trước để lấy màu từ ảnh cho từng mảnh UV rồi trải màu sang vùng khuất. Bóng và nếp nhỏ từ ảnh vẫn có thể xuất hiện trong vật liệu.
- V5.4 dựng tóc theo đường trán. Gemma 4 E2B nhận diện kiểu trang phục và phụ kiện. Nếu có trọng số cục bộ, GFPGAN 1.4 bổ sung chi tiết sau khi căn chỉnh mắt, mũi và miệng. Quét 478 mốc trên ảnh đầu vào trước khi trộn chi tiết. Không dùng ảnh phục hồi để đổi hình học. Ưu tiên ảnh cận do người dùng cung cấp.
- V5.5 đo đường bao tay áo, sửa bàn tay và giày, bám ve áo và dây theo bề mặt thân, thu phần vải phía dưới đai. Áo lót, vạt chéo, hai lớp tà, viền và trang sức có lưới riêng. Tư thế, độ dày, nếp sau lưng và phần bị che được suy đoán. Kiểu áo hiện tối ưu cho một nhân vật đứng thẳng mặc trường bào.

### Cách kiểm tra

Dùng `npm run build` và phục vụ `apps/web-studio/dist` tại cổng 5199. Chạy `node benchmarks/offline_studio.mjs` với biến `VIGIL_GEMMA` trỏ tới hồ sơ ảnh và `VIGIL_GLB` trỏ tới đường dẫn xuất. Bỏ biến đầu để thử không dùng Gemma. Đặt `VIGIL_MOBILE=1` để thử khung 390 × 844 trên Chrome. Dùng Blender nền với `benchmarks/verify_layered_glb.py -- model.glb qa` và `benchmarks/portrait_views.py -- model.glb output`. Dùng `benchmarks/compare_costume.py -- old.glb Xianxia-V55.glb output` rồi sao chép `benchmarks/reference_review.html` thành `output/index.html` cùng ảnh gốc `source.jpg`. Khung so ảnh chỉ dùng cho mẫu 01.

`benchmarks/reference_match.py` đo hình chiếu trực diện ở tư thế nghỉ với mặt nạ tự động từ cùng ảnh. IoU đo phần giao chia phần hợp. Sai số mép lấy trung bình khoảng cách mép trái và phải trên các hàng cả hai hình đều có nhân vật. Đây là kiểm tra hồi quy trên một ảnh, chưa đánh giá danh tính, hình khối phía sau hoặc các kiểu trang phục khác.

| Bản | IoU toàn thân | IoU vùng đầu | Sai số mép trung bình (px) |
|---|---:|---:|---:|
| Xianxia-V5.1-Plus | 0.7984 | 0.7315 | 11.08 |
| Xianxia-V52 | 0.8155 | 0.8048 | 9.33 |
| Xianxia-V53 | 0.9433 | 0.8475 | 2.59 |
| Xianxia-V54 | 0.9473 | 0.9164 | 2.29 |
| Xianxia-V55 | 0.9391 | 0.9107 | 2.01 |

V5.4 có IoU cao hơn V5.5. V5.5 giảm sai số mép ngoài, sửa chân xuyên tà và đai sau. Trên ảnh 251 × 756 px, vùng mặt chỉ 35 × 43 px. Chân tóc, đầu ngón tay, đường viền cổ nhìn ngang và nếp tà chưa trùng khớp. Mẫu GLB có 58.344 tam giác, 105 lưới, 23 xương và hai clip Idle_Breathing, Walk_Cycle. Blender 5.3.1 kiểm tra 43 khung, tỷ lệ chiều dài cạnh tối đa 1,2553 lần. 153 tia cắt cả hai lớp ở tư thế nghỉ cho khoảng cách dương. Phép đo chưa loại trừ xuyên vải ở góc khác hoặc khi chuyển động.

## Lịch sử V5.1+ — Gemma Vision

Trong Vigil V5.5 Offline, nạp ảnh toàn thân, bật **V5.5 · Gemma Vision** rồi tạo mô hình. Có hai cách cung cấp mô tả trang phục.

- Với Engine API trên cùng máy, chạy `python services/engine-api/server.py`. Ảnh gửi tới `127.0.0.1:8787/api/gemma/details` khi bật tùy chọn. Cần Python, OpenCV, NumPy, llama-mtmd-cli, Gemma 4 E2B IT Q3 hoặc Q4 và mmproj Q8. Các đường dẫn theo `VIGIL_GEMMA_DIR` và `VIGIL_WEIGHTS_DIR` trong gemma_backview.py. EXE không kèm các trọng số Gemma.
- Để dựng trên thiết bị khác, dùng `python services/engine-api/pipeline/analysis/gemma_details.py input.jpg gemma-details.json` trên máy có Gemma. Chọn JSON trong giao diện cùng đúng file ảnh gốc. Studio so sánh SHA-256 trước khi sử dụng. Nhánh này không cần kết nối API hoặc cài Gemma trên thiết bị xem.

Gemma phân loại toàn thân, đầu, ngực và eo. Ưu tiên kết quả cận cảnh khi xung đột. Các vùng được cắt theo ước lượng tỷ lệ người đứng thẳng. Bộ dựng TS tạo lưới và vật liệu theo các thuộc tính đã chọn. Nếu quét lỗi, tác vụ báo lỗi. Tắt tùy chọn để dựng bằng thuật toán và mốc mặt. JSON phân loại không phải bản đồ độ sâu hay hoa văn gốc. Chi tiết ở vùng khuất, mặt đá, hình hoa và độ rủ vẫn là ước lượng.

Ảnh thử `01_xianxia_studio_front.jpg` được phân tích cục bộ bằng Q3_K_M. Lượt CLI mất 29,67 giây và lượt API mất 27,31 giây trên máy thử, trùng 10 trường. Đầu ra gồm búi tóc, trang sức trên đầu, dây chuyền dạng giọt, tay phồng, cổ tay quấn, đai thắt nút, phụ kiện bên phải ảnh, tà trơn, hoa dệt và viền xanh xám. Đặt `VIGIL_GEMMA` tới JSON khi chạy `benchmarks/offline_studio.mjs`. Dùng `blender -b --factory-startup --python-exit-code 1 --python benchmarks/compare_costume.py -- before.glb after.glb output` để so sánh.

## V5.1 — Quét chân dung

Bật **Giữ nét khuôn mặt** trong Vigil V5 Offline. Ảnh toàn thân là đủ. Ô **Mặt** tùy chọn ưu tiên ảnh cận cùng nhân vật. Nếu quét ảnh cận thất bại, engine thử lại trên ảnh chính. Nếu cả hai thất bại, engine ghi cảnh báo và dùng lưới dự phòng. Chỉ dùng một người trong ảnh, ưu tiên chính diện. Ảnh có tóc phủ mặt, ánh sáng gắt hoặc góc nghiêng sẽ đưa cả vùng che và bóng vào texture.

- Worker đọc lại ảnh gốc tại vùng đầu, thử nhiều kích cỡ và chạy [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker/web_js) tại máy. [Model float16/1](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task) có SHA-256 `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff`. Vite chép runtime từ phiên bản npm có trong lockfile.
- Lưới mặt dùng 468 mốc cơ sở, các mốc mống mắt hỗ trợ định vị. Lọc độ sâu, chiếu màu bằng UV, nối đường hàm ra sau đầu, dựng tóc theo đường trán. Mặt chụp chếch dùng cặp đối xứng tính từ [MediaPipe canonical face model](https://github.com/google-ai-edge/mediapipe/blob/master/mediapipe/modules/face_geometry/data/canonical_face_model.obj). Xem `head_face.extras.scan` trong GLB để biết nguồn, kích thước và cờ `mirrored`. Các số này mô tả đầu vào, không đo độ giống.
- Ảnh chính Xianxia có 35 × 43 px trên mặt. Chrome offline ở 390 × 844 xuất 39.638 tam giác, 23 xương và hai clip. Bài kiểm thử bắt buộc có 478 mốc và không còn mắt, mũi mẫu. Đặt `VIGIL_FACE` trỏ tới ảnh cận để kiểm tra thêm. Dùng `blender -b --factory-startup --python-exit-code 1 --python benchmarks/portrait_views.py -- sample.glb output` để xem cận 0°, 45° và 90°.
- Bản thử chưa khôi phục được chi tiết dưới một pixel, góc khuất được suy đoán. Tóc vẫn theo kiểu búi mặc định. Rig chưa hỗ trợ biểu cảm. Số đo dưới đây của V5 Alpha là mốc trước thay đổi.

## Dùng thử

Chọn Vigil V5 Offline, nạp một ảnh toàn thân nhìn thẳng, nền đơn giản, tay tách khỏi thân. Trên màn hình hẹp dùng Ảnh nguồn → Công cụ → Mô hình. Điều chỉnh chiều sâu thân, độ xòe gấu, khe giữa các lớp và độ mở vạt. Xuất GLB để giữ rig và clip. OBJ chỉ dùng cho hình tĩnh. Thư viện IndexedDB lưu cả ảnh gốc và model theo từng origin, nên xuất GLB trước khi xóa dữ liệu trình duyệt.

Bản web production cần HTTPS hoặc localhost khi cài lần đầu. Sau khi service worker lưu ứng dụng, người dùng có thể tải lại và dựng offline. Cần WebGL 2, Worker, OffscreenCanvas, IndexedDB và bộ nhớ đủ để giải mã ảnh. Bản Windows thử nghiệm dùng Tauri và WebView2. Các backend V4 vẫn có yêu cầu riêng về Python, Blender hoặc dịch vụ từ xa.

## Dữ liệu và cách dựng

- Worker trong `apps/web-studio/src/offline` tách nền, lấy thành phần liên thông, đo tiết diện và bảng màu. Mô hình hồi quy nhỏ hiệu chỉnh bề rộng vai, eo, hông và gấu. Độ tin cậy đo mức gần tập mẫu, không phải xác suất đúng.
- Kỹ thuật từ `.agents/skills` được chuyển thành quy tắc hình học, khoảng hở vải, xương phụ, giới hạn ảnh hưởng xương và bài kiểm tra chuyển động. `python benchmarks/training_profiles.py` dùng NumPy tạo lại profile từ 1.200 mẫu hình học tổng hợp và đánh giá 240 mẫu thuộc kiểu áo giữ riêng. Không suy diễn sai số này thành độ chính xác trên người thật.
- `blender -b --factory-startup --python-exit-code 1 --python benchmarks/blender_training_views.py -- asset.glb output` tạo EXR nhiều lớp và manifest theo SHA-256 cho từng tài sản có quyền sử dụng. Giữ các góc cùng nhân vật trong một tập. Đã thử xuất hai góc. Profile hiện tại chưa học từ EXR.
- Three.js dựng lưới trong Worker. Tà áo có bề dày và mép khép, tách khỏi váy lót. Mặt lấy màu từ ảnh, vải lấy biến thiên độ sáng. Các vùng khuất dùng mẫu ước lượng. Rust/WASM hiện chỉ phục vụ phép đo giãn cạnh.

## Kiểm tra lại

Từ gốc repo, chạy `npm ci`, `npm run build`, `npm run typecheck`. Dùng Chrome và Node hỗ trợ strip-types.

~~~sh
node --experimental-strip-types --test apps/web-studio/src/offline/analysis/analysis.test.mjs
node scripts/verify-offline-shell.mjs
python -m http.server 5199 --bind 127.0.0.1 --directory apps/web-studio/dist
~~~

Trong terminal khác, chạy `node benchmarks/offline_studio.mjs`. Đặt biến môi trường `VIGIL_MOBILE=1` để thử viewport 390×844. Đường dẫn GLB in cuối test. Thay sample.glb bằng đường dẫn đó.

~~~sh
blender -b --factory-startup --python-exit-code 1 --python benchmarks/verify_layered_glb.py -- sample.glb output
cargo build --manifest-path apps/native/src-tauri/Cargo.toml --locked --features tauri/custom-protocol
~~~

## Kết quả và giới hạn

Ảnh `01_xianxia_studio_front.jpg` cho 31.758 tam giác, 64 mesh, 23 xương, Idle_Breathing và Walk_Cycle. Blender 5.3.1 đo thân sâu 186, 214, 216 mm tại cao độ 1.075, 1.24, 1.34 m. 30/32 tia cắt cả váy lót và vạt ngoài ở tư thế nghỉ, khoảng hở 4,51–31,55 mm. Cạnh giãn tối đa 1,418 lần trong 43 frame đi bộ, 0 cạnh vượt 2 lần. Phép đo không chứng minh mọi tư thế đều không xuyên vải. V4 dùng rig và clip khác nên không thể so trực tiếp theo tỷ lệ cải thiện.

1. Ưu tiên căn mắt và miệng bằng mốc khuôn mặt, cải thiện bàn tay, chân tóc, nếp gấp và hoa văn. Mẫu hiện tại luôn dựng kiểu áo dài, chưa tự chọn trang phục theo ảnh.
2. Kiểm tra giao cắt theo từng khung hình, bổ sung va chạm và chuyển động vải. Giữ rig 23 xương làm cấu hình nhẹ. Các tier 110–539 và morph V4 chưa có trên Worker.
3. Thu thập mẫu đa dạng có giấy phép, tách theo nhân vật, đo sai số chiều sâu, silhouette nhiều góc và độ giống khuôn mặt trên tập giữ riêng. So sánh mù cùng ảnh đầu vào với Tripo khi có kết quả đối chứng hợp lệ. Xem [nghiên cứu Tripo](RESEARCH-v1-tripo-ai-architecture-and-vigil-blueprint.md).
4. Đo RAM, thời gian tạo, khả năng khôi phục sau thiếu bộ nhớ và FPS trên các máy thật. Còn thiếu xác nhận Android, iOS, Linux và macOS cùng bản cài có ký số.
