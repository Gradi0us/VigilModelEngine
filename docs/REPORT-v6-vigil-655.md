# Vigil Engine V6.5.5 · Cằm, cổ và trang phục khi xoay

Kiểm thử ngày 2026-12-15 trên desktop. Dùng ảnh và hồ sơ Gemma cố định của RC2. Mỗi GLB có 400.000 tam giác, 53 xương. Bộ ảnh riêng chỉ lưu cục bộ.

## Nguyên nhân và sửa đổi

Trên Costume4, đỉnh 152 của khuôn mặt nằm sau bề mặt cổ. Ở góc nghiêng, đường viền cổ nối gần như thẳng từ môi xuống vai. Vùng cổ còn nhận cả màu tóc và áo từ phép chiếu chính diện.

- [x] Nâng độ sâu cằm theo môi dưới trước khi tách lưới mặt và sọ. Bảo toàn tọa độ XY và UV. Ước lượng vùng khuất, chưa có ảnh nghiêng thật để xác minh hình dáng cằm.
- [x] Điều chỉnh các vòng cổ theo cằm, dùng màu da lấy từ má, hạ cổ đứng. Tăng độ dày trước cổ khi đầu lớn. Chọn mesh cổ thay vì xương trùng tên.
- [x] Tách tay áo rủ khi nhiều hàng đường bao lệch cùng phía và ảnh cắt có nếp tụ. Chỉ dựng vòng ngọc nổi khi có tín hiệu vật liệu đá. Dây treo đơn lẻ chưa đủ để suy ra hình ngọc.
- [x] Giảm kéo màu sườn áo bằng cách hòa màu vải theo từng hàng UV ở vùng chưa quan sát. Thêm nếp gấp ở mặt sau váy trong. Vẫn có thể mất hoa văn ở lưng và sai hướng phụ kiện.

## Đo trực tiếp trên GLB

Chạy `python benchmarks/jaw655.py <thư mục RC2> <thư mục mới>`. Chênh lệch Z giữa mốc 152 và điểm cổ nhô nhất trong dải ±18 mm quanh độ cao cằm. Số âm báo nguy cơ che cằm. Khoảng 12–48 mm là ngưỡng cảnh báo nội bộ ở chiều cao model 1,8 m, không phải chuẩn giải phẫu. Kiểm tra thêm ảnh render hai phía, cổ áo, tóc và phần da dưới hàm.

## Đánh giá

| Bộ | RC2 | 6.5.5 |
|---|---:|---:|
| Costume4 · IoU đường bao trước | 88,60 | 90,00 |
| Tripo4 · Bề mặt | 80,689 | 80,982 |
| Tripo4 · IoU | 85,193 | 84,986 |
| Tripo4 · Màu | 77,594 | 77,264 |
| Tripo4 · Màu lưng | 79,574 | 79,154 |
| Tripo4 · Hình học lưng trên | 58,685 | 58,969 |
| Tripo4 · Tổng | 81,337 | 81,268 |

Costume4 chỉ đo đường bao từ mặt nạ chính diện. Đây không phải tỷ lệ giống Tripo. Hắc bào tăng 6,40 điểm nhờ tay áo rủ. Ba mẫu còn lại giảm 0,02–0,42 điểm. Khoảng cách cằm so với cổ từ −14,5 đến −8,3 mm chuyển thành 26,4–35,2 mm. Mẫu nam áo trắng từ −16,9 lên 25,8 mm. Bốn mẫu Tripo đạt 37,9–38,3 mm sau khi điều chỉnh cổ cho đầu lớn.

- [x] Chín GLB đạt kiểm tra cằm. TypeScript, 15 kiểm thử Node và 3 kiểm thử Python đạt. Bốn mẫu trang phục và mẫu áo trắng có lượt Gemma xem tám góc riêng. Kiểm tra lại bản build cuối cho kết quả trùng vị trí đỉnh và ảnh texture của năm mẫu đã render.
- [x] Dựng lại Tripo4 với hồ sơ cố định. Chạy `python -X utf8 benchmarks/audit65.py --655` và `node scripts/version-chart.mjs --renders` với dữ liệu thử nghiệm cục bộ tại workspace/audit65/tlast và các phiên bản cũ.
- [ ] Màu lưng chưa vượt RC2. Còn vệt sáng gần tai, màu da lem qua tay áo, chất liệu lưng ít hoa văn và dáng tay dự phòng ở hắc bào. Thử tiếp tách mặt nạ da và vải theo góc, kiểm tra UV sát tai và nách, dùng ảnh nghiêng thật để xác minh.

![Hai góc nghiêng](benchmarks/v6.5.5-profile.png)
![Điểm](benchmarks/v6.5.5-scores.png)
![Player](benchmarks/v6.5.5-player.png)
