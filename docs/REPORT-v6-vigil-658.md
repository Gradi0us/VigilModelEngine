# Vigil Engine V6.5.8 · Tách da và vải, phục hồi lưng áo, kiểm tra tám góc

Bản thử nghiệm desktop. Dùng lại hồ sơ đầu vào của V6.5.7, chạy thêm SegFormer trên ảnh và ảnh lật rồi dựng lại chín GLB ở 400.000 tam giác. Bốn mẫu Costume4 và nam áo trắng chỉ lưu trên máy. Mỗi GLB được render từ bốn hướng trong Blender. Tám hướng kiểm tra nội bộ dùng bản đồ độ sâu và mã mesh ở tư thế nghỉ.

## Checklist

- [x] SegFormer B2 Clothes phân loại trang phục và bộ phận cơ thể. GrabCut tinh chỉnh vùng cánh tay. Trước khi chiếu màu lên vải, kiểm cả bốn điểm nội suy để chặn da, mặt và tóc. Khi tay áo và cẳng tay dùng chung bề mặt trên bộ quần áo ngắn, giữ màu cẳng tay. Lượt đầu đã làm tối cẳng tay võ phục vàng. Đã sửa và kiểm lại ảnh sau.
- [x] Trích biến thiên độ sáng từ một vùng vải thân trên, trải lên UV khuất theo từng mảnh áo. Dùng LaMa offline để điền dải hẹp trên lưng và đuôi áo. Khóa vùng đã quan sát khi điền. Bỏ qua bước này nếu có ảnh lưng hợp lệ. Vân ước lượng được đánh dấu trong dữ liệu GLB.
- [x] Tìm các vùng nhỏ của tay hoặc lớp lót bị vải bao quanh khi chiếu. Thử đẩy cục bộ vải, giới hạn tổng dịch chuyển ở 0,4% chiều cao. Dựng lại tám góc và hoàn tác khi số vùng nghi lỗi không giảm hoặc đường bao chính diện thay đổi. Kiểm tra các thành phần rời của lưới tay.
- [ ] Chưa phân tách được mọi tà cùng màu thành mặt nạ riêng. Vân lưng là suy đoán, chưa phục hồi chính xác họa tiết bị che. Vẫn còn khe bên sườn và đường nối hông trên võ phục vàng. Hắc bào dùng dáng tay thả lỏng dự phòng. Kiểm tra theo góc nhìn có thể nhầm mép lót lộ chủ ý với lỗi xuyên vải. Chưa sửa tự động mọi lỗi giải phẫu hoặc kiểm tra va chạm trong chuyển động.

## Kết quả

| Mẫu | Vùng lót nghi xuyên trước → sau | Điểm ảnh UV LaMa sửa | IoU chính diện |
|---|---:|---:|---:|
| Hắc bào | 16 → 14 | 17.872 | 87,15% |
| Võ phục vàng | 0 → 0 | 8.815 | 90,86% |
| Lam y | 15 → 14 | 8.650 | 93,52% |
| Bạch ngọc | 17 → 17 | 8.704 | 88,25% |
| Nam áo trắng | 22 → 22 | 8.702 | — |

Số vùng tính cộng theo các góc, một lỗi có thể xuất hiện nhiều lần. Vigil hoàn tác sửa hình học trên Bạch ngọc và nam áo trắng do không giảm được số vùng nghi lỗi. Số điểm UV ghi lại mức can thiệp, không đo độ chính xác. Cả chín mẫu có lượt LaMa thành công sau khi dựng lại những mẫu từng gặp lỗi dịch vụ. Các lượt thành công trước khi bổ sung cơ chế thử lại được giữ nguyên.

Costume4 giữ IoU trung bình 89,945% theo bốn giá trị đã làm tròn. Khoảng hở trung vị giữa tà ngoài và lớp lót lần lượt 17,02 mm, 17,47 mm và 17,63 mm trên Hắc bào, Lam y và Bạch ngọc. Tất cả 1.811 tia hợp lệ vẫn có khoảng hở ít nhất 2 mm.

Tripo4 đạt 81,1871/100 so với 81,2679 ở V6.5.7. Bề mặt 3D giữ 80,9819 và đường bao giữ 84,9860. Điểm màu từ 77,2639 xuống 76,9946. Riêng màu chính diện từ 92,6066 xuống 91,0211, màu mặt sau từ 79,1543 lên 79,5781. Điểm khớp trên bộ tham chiếu này chưa đạt 90. Đây không phải tỷ lệ chất lượng chung của hai hệ thống. Khoảng hở cằm của chín mẫu giữ nguyên.

Ưu tiên tiếp theo là đối chiếu sai số màu từng vùng khi chiếu ngược về ảnh gốc. Chỉ nhận chỉnh sửa khi giảm lem mà vẫn giữ được chi tiết nhìn thấy. Cần tách riêng bề mặt da và vải trên các mesh đang dùng chung.

Một phép đo cục bộ trên Hắc bào cho thấy số điểm màu ấm sáng giảm từ 501 xuống 0 ở vùng ống tay sau. Dùng ảnh 768 × 1152, góc 180°, x từ 220 đến 315 và y từ 490 đến 619, điều kiện R > 80, R − G > 12, R − B > 16, alpha > 240. Chỉ báo này kiểm tra đốm màu cụ thể, không chứng minh mọi lỗi lem đã hết.

## Kiểm thử và tái lập

Chạy `python scripts/install_clothes.py` và `python scripts/install_lama.py` một lần khi có mạng. Trình cài đặt kiểm tra SHA-256. Trọng số nằm trong workspace cục bộ. Khi thiếu model, Vigil có thể dùng bước dự phòng. Xem `vigilModel.parseSkip`, cảnh báo và `completion.seam` để xác nhận.

TypeScript đạt. 23 ca Node và 24 ca Python đạt, gồm 11 ca cho bộ phân vùng bằng đầu ra mô phỏng. Đã kiểm tra thêm HTTP 409 khi dịch vụ bận. Chạy `python -X utf8 benchmarks/audit65.py --658` trên các thư mục render cục bộ rồi `node scripts/version-chart.mjs --renders`.

![Điểm Tripo4](benchmarks/v6.5.8-scores.png)
![Player](benchmarks/v6.5.8-player.png)
![Góc nghiêng](benchmarks/v6.5.8-profile.png)
