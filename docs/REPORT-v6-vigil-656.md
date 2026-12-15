# Vigil Engine V6.5.6 · Độ rủ và khoảng hở giữa các lớp áo

Bản desktop thử nghiệm ngày 2026-12-15. So cùng ảnh, hồ sơ Gemma của V6.5.5 và ngân sách 400.000 tam giác, 53 xương. Giữ dữ liệu cá nhân trên máy.

## Kiểm tra hình học

- [x] Tà ngoài mở chéo, lớp lót rơi dọc. Mỗi lớp có tần số nếp riêng, mép cuộn và độ dày riêng. Ép gần đai và tăng khoảng hở dần xuống gấu. Vạt giữa nằm dưới lớp lót tại vùng giao.
- [x] Tăng từ 12 lên 24 vòng giải cho các lớp chồng khi bật mô phỏng. Kiểm tra tiếp xúc sau mỗi sáu vòng. Đây là xử lý tư thế nghỉ. Chưa kiểm chứng va chạm trên toàn bộ clip.
- [x] Với áo thắt nút nằm ngoài quần, kiểm tra màu vải dưới đai để tạo thêm vạt giữa và hai vạt bên. Kiểm tra bằng cách ẩn từng lớp và xoay góc nghiêng.
- [x] Giảm tự sáng của vải nhiều lớp, điều chỉnh độ nhám và dùng màu đỉnh để xấp xỉ bóng tiếp xúc quanh đường may. Đây là hiệu ứng tĩnh theo khoảng cách. Không thay thế mô phỏng ánh sáng.
- [ ] Chưa phục hồi được toàn bộ hoa văn mặt khuất. Vẫn dùng hồ sơ vùng, bản đồ chiều sâu và LaMa trong phạm vi hỗ trợ sẵn. Chưa tự phân đoạn và tái tạo riêng từng mảnh vải bị che. Phần sau võ phục vàng còn phẳng, vạt trước hơi cứng và có thể lem màu tại tay áo.

## Đo trên GLB xuất ra

Chạy Blender 5.3 với `-b --factory-startup --python-exit-code 1 -P benchmarks/layers656.py -- <thư mục cũ> <thư mục mới>`. Lấy mẫu tia ngang từ hai phía ở 13 độ cao, 24 hướng mỗi bên. Tính khoảng cách theo tia giữa mặt ngoài của lớp lót và mặt trong tà ngoài ở nơi gặp cả hai. Không phải độ dày của vải. Số tia hợp lệ thay đổi theo diện tích chồng lớp.

| Mẫu | V6.5.5 | V6.5.6 | Tia hợp lệ V6.5.6 |
|---|---:|---:|---:|
| Hắc bào | 7,67 mm | 17,02 mm | 603 |
| Lam y | 7,52 mm | 17,47 mm | 601 |
| Bạch ngọc | 7,27 mm | 17,63 mm | 607 |
| Nam áo trắng | 7,61 mm | 17,14 mm | 602 |

Không có tia hợp lệ nào ở bản mới cho khoảng hở dưới 2 mm. Võ phục vàng không có cặp tà ngoài và lớp lót tương ứng. Phép đo này không loại trừ mọi giao cắt.

## Kiểm thử

Costume4 đạt IoU chính diện trung bình 89,9975 so với 90,0025 trước đó. Đây là phép đo đường bao hai chiều. Không dùng chỉ số này để kết luận về chất lượng phân lớp. Kiểm thử TypeScript, 17 ca Node và 3 ca Python đạt. Tái chấm Tripo bằng `python -X utf8 benchmarks/audit65.py --656` rồi `node scripts/version-chart.mjs --renders`.

Tripo4 giữ 81,2679/100. Lượt đầu giảm còn 81,1655 do bóng phụ trên áo ngắn. Đã giới hạn tô bóng mới cho trang phục có vạt chồng và dựng lại cả bốn mẫu. Cả chín mẫu giữ khoảng hở cằm như V6.5.5. Hắc bào còn dùng dáng tay thả lỏng dự phòng. Đây là bản thử nghiệm, chưa xác minh tương tác giữa các lớp khi chuyển động mạnh.

![Điểm Tripo4](benchmarks/v6.5.6-scores.png)
![Player](benchmarks/v6.5.6-player.png)
![Góc nghiêng](benchmarks/v6.5.6-profile.png)
