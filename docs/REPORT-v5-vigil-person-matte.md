**Last Updated**: 2026-12-15 — V5.7, tách nền người và chọn cấu trúc trang phục

# Tách nền người trong Vigil V5.7 Offline

Trong Ảnh tham chiếu, chọn một ảnh mặt trước có một người. Giữ bật Tách nền người. Studio tự tạo ảnh PNG trên nền ô caro. Nút Tải PNG trong suốt lưu ảnh đã tách. Ảnh gốc vẫn giữ nguyên để xác thực hồ sơ và quét mặt.

- Chế độ nhẹ chạy DeepLab v3 trên CPU trong worker riêng. Studio lấy lớp person, kết hợp màu nền theo hàng và so màu hai bên viền. Lần đầu cần tải đủ PWA hoặc mở bản Windows đã đóng gói. Ảnh xuất giữ tỷ lệ, cạnh dài tối đa 2.048 px. PNG có phần trong suốt đáng kể được dùng trực tiếp.
- Tách HD · Gemma trên máy gửi ảnh gốc tới Engine API tại 127.0.0.1:8787. Cần dịch vụ Python, Gemma và birefnet_lite.onnx trong VIGIL_WEIGHTS_DIR hoặc thư mục weights bên cạnh person_matte.py. BiRefNet tách chủ thể chính. Gemma đọc trang phục. Bản EXE không chứa các trọng số này. Máy khác có thể dùng đúng ảnh gốc và nạp JSON được tạo trước bằng lệnh bên dưới. Hồ sơ có thể chứa ảnh cận mặt, không chia sẻ công khai.
- Sửa viền mở cọ Xóa nền và Khôi phục từ ảnh gốc. Có thể thay đổi cỡ cọ, phóng tới 4 lần, đổi nền, hoàn tác hoặc đặt lại. Áp dụng viền ưu tiên kết quả sửa tay kể cả khi nạp hồ sơ HD. Dùng lại viền tự động để bỏ sửa tay. Viền thủ công chỉ lưu trong phiên theo từng tệp. Tải PNG trước khi tải lại trang.
- Khung người và trang phục được đo trên ảnh đã tách. Tách hai ống khi thấy khoảng trống liên tục giữa chân, dựng tay áo rủ khi vải trải rộng bên dưới cổ tay. Giữ nút tắt tách nền để đối chiếu. Chưa hỗ trợ linh thú. Ưu tiên tư thế đứng thẳng, toàn thân và nhìn về trước.

## Tái hiện

```powershell
python services/engine-api/pipeline/analysis/gemma_details.py input.jpg gemma.json
python services/engine-api/pipeline/analysis/person_matte.py input.jpg
```

Lệnh đầu lưu hồ sơ mang theo mặt nạ nếu có model cục bộ. Lệnh sau chỉ tạo mặt nạ xám input-alpha.png cho kiểm thử. Model nhẹ tại apps/web-studio/public/face/person.tflite lấy từ [MediaPipe DeepLab v3 float32 v1](https://storage.googleapis.com/mediapipe-models/image_segmenter/deeplab_v3/float32/1/deeplab_v3.tflite), SHA-256 FF36E24D40547FE9E645E2F4E8745D1876D6E38B332D39A82F0BF0F5D1D561B3.

## Đánh giá

Mở index.html trong services/engine-api/workspace/exports/v5.7. Tám ảnh người đã xuất PNG nhẹ và HD, chưa có mặt nạ chuẩn chấm bằng tay. Bản nhẹ còn mất một phần giày ở cảnh phố và giữ ít nền ở gấu sáng. HD vẫn có thể làm mỏng tóc, đồ trang trí, ngón tay và giữ vật cầm tay. Không suy ra độ chính xác tách nền từ bảng dưới.

| Ảnh | IoU đường bao GLB V5.6 | V5.7 HD |
|---|---:|---:|
| Trường bào ban đầu | 96,43% | 96,51% |
| Thư sinh | 77,37% | 90,59% |
| Nữ áo đỏ | 77,95% | 93,61% |
| Nam áo ngắn | 71,08% | 85,78% |

So sánh trên cùng mặt nạ tự động từng ảnh. V5.7 dùng hồ sơ trang phục cũ bổ sung mặt nạ HD để cô lập thay đổi thuật toán. Đã kiểm cả API trả về hồ sơ mới cho ảnh ban đầu. Bốn model có 23 xương. Blender kiểm 43 khung đi bộ mỗi model, không thấy cạnh kéo dài hơn hai lần. Phép thử không loại trừ xuyên vải. Mặt sau, tóc và hình học nếp gấp vẫn là ước lượng.

Kiểm tra trình duyệt bằng Chrome trên Windows. Đã thử tải PNG, xóa, khôi phục, hoàn tác, áp dụng và bỏ sửa tay khi ngắt mạng. Kiểm nút HD bằng phát lại phản hồi API đã lấy tại máy. Bản GLB mẫu gốc từ UI và batch trùng cả 758 mảng dữ liệu hình học và chuyển động. Một trong 41 texture có sai biệt nhỏ khi giải mã trên hai phiên trình duyệt. Chưa kiểm thử trên điện thoại thật hay chạy trực tiếp EXE debug.

Các script trong benchmarks dùng ROOT là thư mục kết quả. Sau npm run build, phục vụ apps/web-studio/dist ở cổng 5199. Chạy lại sẽ ghi đè kết quả trong ROOT.

```
node benchmarks/person_cutout.mjs ROOT
node benchmarks/person_ui.mjs ROOT
node benchmarks/ai_batch.mjs ROOT
python benchmarks/ai_scores.py ROOT
blender -b --factory-startup --python-exit-code 1 --python benchmarks/ai_views.py -- ROOT
blender -b --factory-startup --python-exit-code 1 --python benchmarks/verify_layered_glb.py -- ROOT/original/model.glb ROOT/original/qa --geometry-only
python benchmarks/person_gallery.py ROOT
```
