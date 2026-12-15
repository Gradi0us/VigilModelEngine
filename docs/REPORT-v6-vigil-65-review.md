# Vigil Engine V6.5 RC1 · 2026-12-15

Dựng lại Learner, Man, Player và Woman bằng worker desktop rồi render Blender 5.3 ở 0°, 90°, 180°, 270°. Khóa SHA-256 ảnh đầu vào, giữ hồ sơ Gemma của V6.4, 400.000 tam giác và 53 xương. Không đo lại Gemma trực tiếp trên cả bộ. Điểm tổng dùng 35% bề mặt, 35% IoU đường bao và 30% màu. Đây là điểm tái dựng nội bộ trên bộ phát triển, không đại diện tỷ lệ chất lượng thị giác so với dịch vụ Tripo.

|Chỉ số /100|V6.4|Gemini|RC1|
|---|---:|---:|---:|
|Tổng|81,381|81,295|81,311|
|Bề mặt|80,400|80,539|80,498|
|Đường bao|85,492|85,268|85,234|
|Màu|77,729|77,542|77,682|
|Màu trước|92,686|92,826|92,846|
|Màu sau|80,013|79,378|79,764|
|Hình học lưng trên|58,118|58,588|58,580|

## Kiểm tra

- [x] Tách ảnh ước lượng khỏi ảnh thật. Gemma mô tả ảnh, thuật toán tạo bản xem trước. Player khi chiếu ảnh tự sinh cũ chỉ đạt 56,77 màu sau. Gemini một ảnh đạt 78,83 và RC1 đạt 80,38. Nạp lại bộ ảnh lỗi cho kết quả usedBackRef=false.
- [x] Kiểm tra hoa văn lặp trên hàng pixel giữ riêng. Giảm lỗi đai lộ qua áo. Ba mẫu khác không đổi điểm so với Gemini ở độ chính xác ba chữ số.
- [x] Giữ tỷ lệ đầu vào depth và thử trộn thích ứng. Trên bảy cặp bản đồ lưu sẵn, sai số trung bình V3 1,091, trộn đều 1,117, thích ứng 1,084. Giữ V3 mặc định vì lợi ích nhỏ và ba mẫu xấu đi. Chưa đo lại hai Large đồng thời trên GPU.
- [x] npm run typecheck và 13 kiểm thử Node đạt. Để chấm lại dùng python -X utf8 benchmarks/audit65.py với các thư mục render workspace/audit65/{front,fixed,multi} và exports/{v6.1/compare/posed,v6.4/stance}, sau đó node scripts/version-chart.mjs --renders. Các tệp render thô chỉ lưu cục bộ.
- [ ] Lưng Player vẫn thiếu hoa, còn sọc giữa và gấu áo lem. Cần kiểm thử riêng ảnh lưng thật, tay gập, khuôn mặt và vùng cổ nghiêng trước phát hành ổn định.

## Thứ tự thử tiếp

1. Tách mặt nạ cổ, ve, tay, thân áo và thắt lưng. Ghép mảnh hoa từ hai bên áo theo UV, ghi độ tin cậy từng vùng và khóa pixel quan sát được. Đánh giá cả áo trơn và logo đơn để phát hiện sao chép nhầm.
2. Khớp vai, khuỷu và cổ tay theo đường bao. So riêng bốn góc và tư thế gập tay trên ảnh chưa dùng tinh chỉnh.
3. Đo VRAM, thời gian và sai số khi chạy từng Large, tuần tự và đồng thời. Chỉ bật mặc định khi vượt V6.4 trên bộ độc lập và không giảm màu lưng.

![Điểm](benchmarks/v6.5-scores.png)
![Player](benchmarks/v6.5-player.png)
