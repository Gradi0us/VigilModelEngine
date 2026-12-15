# Vigil Engine V6.4 · Khôi phục màu và giữ hình khi chuyển động

Đã có [báo cáo V6.4](REPORT-v6-vigil-64.md) và [kế hoạch GPU V6.5](PLAN-v6-vigil-65.md). Giữ nguyên các chỉ tiêu ban đầu.

15/12/2026 · Đề xuất dựa trên [kết quả V6.3](REPORT-v6-vigil-63.md). Các ngưỡng sau là điều kiện nghiệm thu đề xuất.

## Điều chỉnh ưu tiên · 15/12/2026

Theo yêu cầu mới, tạm hoãn mobile và mọi điều kiện nghiệm thu Android bên dưới. Tập trung chất lượng desktop offline. [Thử nghiệm Vigil Model](GUIDE-v1-vigil-model.md) đã nối phân tích chiều sâu vào vật liệu vải. Tiếp theo đo sai số vai, mép tay áo và chuyển độ sâu đáng tin cậy sang hình học thực. Chưa chốt V6.4.

## 1 · Khóa phép đo trước khi sửa

- [ ] Giữ nguyên camera, chuẩn hóa, ánh sáng, cấu hình 400k và cách chấm V6.3. Lưu ảnh, phiên bản, seed, thời gian từng bước và RAM đỉnh. Đo riêng máy tính và Android ở 300k, 400k, 500k. Giữ chế độ cục bộ và hạ độ phân giải trung gian khi thiếu RAM.
- [ ] Dùng lại 4 Tripo, 12 Blender và 4 ảnh riêng để tìm lỗi. Tách thêm tối thiểu 12 nhân vật mới có quyền sử dụng, cân bằng tay áo, màu da, tóc, góc người, độ che và nền. Khóa danh sách và mã băm trước thử nghiệm, chỉ mở kết quả sau khi chọn cấu hình.
- [ ] Mỗi bước xuất một GLB đối chứng và một GLB mới trên cùng ảnh. So trung bình, từng nhóm, mẫu tệ nhất và ảnh cận cảnh. Không dùng tên file hay ID nhân vật để điều chỉnh thuật toán.

## 2 · Thứ tự triển khai

| Ưu tiên | Việc làm và phép thử | Điều kiện đề xuất |
|---|---|---|
| P0 · Tay áo | Trước hết so 04, 05, 07 với 06. Xuất bản đồ da, vải, UV, vùng khuất và sai màu theo góc. Lần lượt tắt thay đổi độ sâu tay, chiếu màu và lặp vải. Xác định đường kết thúc tay áo theo từng bên, chặn lấy màu xuyên biên da. | Nhóm ngắn tay ≥86,45, màu cả bộ ≥78,57 và tổng ≥82,68. Kiểm tra từng mẫu giảm trên 1 điểm. |
| P1 · Bàn tay | Tạo tư thế chuẩn mở, co từng ngón, nắm và kẹp trong Blender. Đo khoảng cách đầu ngón, xuyên đốt, thể tích và đường đi móng theo khung. Thử hiệu chỉnh thể tích theo góc ở khớp, kiểm cả GLB sau khi xuất. | Giảm ≥20% sai số đầu ngón so với 6.3, giữ ≥97,96% thể tích trung bình, độ giãn ≤1,92 lần và không xuyên ở bộ chuẩn. |
| P1 · Mặt | Tách nhóm mặt dưới 64 px. Fit mí, hốc mắt, cánh mũi, môi, cằm trên lưới có vòng cạnh. So năm góc đất sét và PBR, thêm chớp mắt và mở miệng. Giới hạn biến dạng khi landmark yếu. | Giảm ≥15% sai số bề mặt mặt đã loại tóc trên mẫu có chuẩn. Sai số chiếu trung vị <2% khoảng cách hai mắt với mặt đủ nét. Chấm mù theo cặp riêng từng nhóm. |
| P2 · Lớp vải | Đo khe hở vai, nách, cổ, gấu, lót và đai trong 43 khung. Ghi nguồn quan sát, nội suy hoặc suy đoán cho từng vùng UV. Tách nếp lớn trên mesh và sợi mảnh trên normal. | Giảm ≥15% lỗi biên vật liệu, giữ kiểm tra đai và lót không đảo lớp, không sửa texel đã khóa. |
| P2 · Gemma | Giữ mẫu màu nền làm đối chứng. So ghép mảnh và lặp UV có kiểm chứng trên cùng lưới. Thử che một vùng đã biết rồi so lại bản gốc. Chỉ chạy Gemma khi thiếu thông tin, lưu lý do từ chối, có đường chạy khi thiếu model. | Chỉ bật mặc định khi vượt đối chứng trên bộ mới, không giảm màu trước, tăng ≥2 điểm màu sau và không nhân bản biểu tượng đơn. |

## 3 · Quyết định phát hành

- [ ] Báo riêng chỉ số tái dựng Tripo và mức ưa thích của người chấm mù. Mục tiêu dài hạn trên 90/100 trên bộ Tripo cần thêm mẫu độc lập. Không suy ra tỷ lệ giống về thẩm mỹ từ điểm hình học.
- [ ] Chặn nâng lên ổn định nếu bộ giữ kín giảm so với mốc ổn định, lỗi áo ngắn tay còn tái diễn hoặc chuyển động phá lưới. Kiểm Studio offline, Android, desktop và thời gian đầu cuối theo ngân sách 5–10 phút, báo riêng máy chậm.
- [ ] Cập nhật biểu đồ Vigil Engine, ảnh cùng góc, bảng kết quả từng bước, README, tag và GitHub Release. Giữ nguyên ảnh các phiên bản trước và dữ liệu cá nhân trên thiết bị.
