# Vigil Studio V6.5.11 · Toàn bộ lưới, không khóa FPS

- [x] Xóa giới hạn 160 ms trên WebGL phần mềm và 250 ms trong lúc dựng offline. Studio vẽ theo requestAnimationFrame khi tab hiển thị. Trình duyệt vẫn điều tiết tần số.
- [x] Mặc định xem toàn bộ lưới. Nút cạnh FPS bật LOD theo khoảng cách nếu cần. LOD chỉ giảm tải lúc xem, giữ nguyên GLB.
- [x] Mức Tối đa đặt 1.000.000 tam giác cơ sở, vẫn nhập được số lớn hơn. Đổi preset giữ biên độ vải, lựa chọn LOD và các mục tiêu từng lớp. Mức mặc định vẫn là 400K.
- [x] Tách tốc độ phát và bước chỉnh timeline khỏi đồng hồ đo FPS. Tạm ngừng vẽ khi tab ẩn.
- [x] Typecheck, build, kiểm tra rig và thử trong Chrome với GLB 869.335 và 1.000.000 tam giác.

## Số đo

Chrome headless 1440 × 900, AMD Radeon RX 6600M qua ANGLE D3D11, GLB một triệu tam giác, 55 khớp, Run_Cycle. Đếm số lượt requestAnimationFrame có thao tác vẽ WebGL trong Studio.

| Chế độ | Lượt vẽ / callback | Thời gian | Lượt vẽ/s |
|---|---:|---:|---:|
| Toàn bộ lưới | 581 / 581 | 3,519 s | 165,1 |
| LOD tự động | 579 / 579 | 3,509 s | 165,0 |

Đo ngắn trên một máy, không đo số khung màn hình thực sự trình chiếu. Chưa đo đồng thời với tác vụ AI nền. Không cam kết FPS trên máy khác. Với WebGL phần mềm, lưới lớn vẫn rất chậm.

![Vòng render trước và sau](benchmarks/v6.5.11-frames.png)

Biểu đồ so sánh vòng render trên cảnh trống dùng SwiftShader để kiểm tra giới hạn cũ. Đây là bản nâng cấp hiển thị, không thay thuật toán tái dựng. Không chấm lại Tripo4.

Chạy lại bằng `node benchmarks/uncapped.mjs <file.glb>` với Studio cục bộ. Đặt biến môi trường `USE_GPU=1` để dùng GPU và `VIGIL_TEST_URL` nếu đổi địa chỉ.
