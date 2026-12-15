# Vigil Engine V6.5 RC2 · 2026-12-15

Bốn phần 6.5.1–6.5.4 được kiểm chứng chung trong một bản thử nghiệm. Điểm là thước đo tái dựng nội bộ trên bốn mẫu phát triển. Chưa đủ bằng chứng để thay V6.4 hoặc suy ra phần trăm chất lượng của dịch vụ Tripo.

| Mẫu | RC1 | RC2 |
|---|---:|---:|
| Player | 80,363 | 80,238 |
| Learner | 83,412 | 83,419 |
| Man | 81,470 | 81,651 |
| Woman | 79,998 | 80,040 |
| Trung bình | 81,311 | 81,337 |

| Chỉ số | RC1 | RC2 |
|---|---:|---:|
| Bề mặt 35% | 80,498 | 80,689 |
| IoU 35% | 85,234 | 85,193 |
| Màu 30% | 77,682 | 77,594 |
| Màu lưng | 79,764 | 79,574 |

## Kiểm chứng

- [x] 6.5.1. API /api/vigil/profile phân tích vùng với Gemma, pose, độ sâu và landmark. Player cho 27 mặt nạ ứng viên gồm 10 ngón khi dùng hồ sơ lưu sẵn. Gemma chạy riêng trên ảnh cắt tay. Mặt nạ là ước lượng, ngón chồng nhau chỉ đạt 0,17–0,26. GLB chỉ giữ tóm tắt vùng, bỏ PNG.
- [x] 6.5.2. Player có ba mảnh hoa phù hợp, 6.035 texel UV suy đoán. Khóa vùng quan sát, bỏ qua khi có ảnh lưng thật. LaMa sửa dải nối khuất, 865–1.773 texel/mẫu. Màu lưng Player giảm từ 80,375 xuống 78,908. Vị trí và hình hoa chưa trùng mẫu, gấu áo còn lem.
- [x] 6.5.3. Player có robe_inner_shirt riêng bên dưới áo mở. Điều chỉnh mép, đường may, cánh tay, khớp ngón và mật độ lưới. Cả bốn qua kiểm tra gập sau xử lý. Player và Learner dùng tay thả lỏng dự phòng vì tư thế đầu tự giao.
- [x] 6.5.4. Gemma nhận ảnh gốc và tám góc hình học cách nhau 45 độ. Sửa có giới hạn ở lưng, tóc và nếp vải. Kiểm tra độ giãn, dịch chuyển và IoU trước khi giữ sửa đổi. Lượt riêng Player trả về none, IoU trước 0,88646. Kiểm thử có nhánh chấp nhận và hoàn tác.
- [ ] Mở rộng ngoài hoa sáng trên nền bão hòa, đo lại trên bộ độc lập. Ưu tiên phân biệt tay thật và tay dự phòng, chấm texture từng vùng và sửa gấu áo. Chưa tự tái dựng mọi vùng bằng AI.

## Tái lập

Chạy python scripts/install_lama.py để lấy [LaMa ONNX](https://huggingface.co/Carve/LaMa-ONNX) và xác thực SHA-256. Trọng số nằm ngoài Git. Studio dùng API cục bộ và hồ sơ desktop. Khi thiếu LaMa, giữ UV thuật toán.

TypeScript, 15 kiểm thử Node và ba kiểm thử Python đạt. Dùng benchmarks/ai_batch.mjs trên workspace/audit65/rc2 với ảnh và hồ sơ Gemma khóa như RC1. Blender 5.3 chạy benchmarks/tripo_reference.py với bốn góc 0/90/180/270, 400.000 tam giác và 53 xương. Chạy python -X utf8 benchmarks/audit65.py và node scripts/version-chart.mjs --renders với dữ liệu cục bộ của RC1 và RC2. Bộ so sánh cố định không chạy lại Gemma cho cả bốn mẫu. Chưa tách điểm đóng góp riêng của từng phần.

![Điểm](benchmarks/v6.5-R2-scores.png)
![Player](benchmarks/v6.5-R2-player.png)
