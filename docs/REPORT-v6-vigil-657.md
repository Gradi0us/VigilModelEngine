# Vigil Engine V6.5.7 · Kiểm tra suy đoán trang phục

Bản thử nghiệm desktop chạy cục bộ. Kết quả rõ nhất là sửa đúng phía tay áo bất đối xứng trên một mẫu. Điểm Tripo4 giữ nguyên. Chưa có bằng chứng cho thấy độ giống tổng thể tăng.

## Checklist

- [x] Gemma xem thân trên và vùng đai trên cả ảnh gốc và ảnh lật. So sánh kiểu vạt, cách buộc đai, phía treo phụ kiện và độ dài hai tay áo. Đảo lại trái phải trước khi so. Nếu hai lượt mâu thuẫn, đánh dấu chưa rõ. Điểm tin cậy tính theo quy tắc, chưa hiệu chuẩn thành xác suất.
- [x] Lưu vùng, vật liệu, quan hệ giữa các lớp và mâu thuẫn trong `garmentGraph`. Chỉ tạo liên kết khi cả hai vùng đã được nhận diện. Kiểm tra riêng màu và đường bao cẳng tay. Màu tương phản có thể đến từ găng tay hoặc vải.
- [x] Dùng kết quả trong bước tạo hình cổ chéo, nút buộc, đồ treo và cẳng tay. Hắc bào có tay ngắn bên trái ảnh và ống tay dài bên phải. Phép đo này dành cho người đứng thẳng chính diện.
- [x] Kiểm tra GLB và render bốn góc trên chín mẫu, mỗi mẫu 400.000 tam giác. Giữ ảnh và GLB riêng trên máy. Tái sử dụng hồ sơ nền cùng SHA-256 để tách tác động của thay đổi, chạy thêm 36 lượt đọc vùng bằng Gemma. Đây là thử nghiệm có dùng bộ nhớ đệm.
- [ ] Mặt sau hắc bào còn đốm màu da trên tay áo dài. Lưng võ phục vàng còn phẳng. Vạt chéo bạch ngọc vẫn bị phân loại mở. Chưa đo độ chính xác trên tập ảnh độc lập.

## Kết quả

Gemma trả lời tay trái dài trên cả ảnh gốc và ảnh lật của cả năm mẫu cổ trang. Đối chiếu đường bao và màu cho kết quả tay phải dài ở hắc bào và hai tay cân ở bốn mẫu còn lại. Không đủ mẫu bất đối xứng để suy ra tỷ lệ đúng chung.

| Costume4 | IoU trước V6.5.6 | IoU trước V6.5.7 | Khe tà và lót trung vị V6.5.7 |
|---|---:|---:|---:|
| Hắc bào | 87,36% | 87,15% | 17,02 mm |
| Võ phục vàng | 90,86% | 90,86% | Không có cặp tương ứng |
| Lam y | 93,52% | 93,52% | 17,47 mm |
| Bạch ngọc | 88,25% | 88,25% | 17,63 mm |

IoU chính diện trung bình từ 89,9975% xuống 89,9450%. Khoảng cách giữa hai lớp giữ nguyên ở ba mẫu, không có tia nào dưới 2 mm trong 1.811 tia hợp lệ ở tư thế nghỉ. Khoảng hở cằm giữ nguyên trên chín mẫu. Chưa kiểm tra giao cắt khi chuyển động.

Tripo4 giữ 81,2679/100 theo công thức 35% bề mặt, 35% đường bao và 30% màu. Đây là điểm khớp với bốn mẫu tham chiếu, chưa thể dùng để kết luận tỷ lệ chất lượng chung so với Tripo AI. Bước tiếp theo nên tách riêng vùng da và vải theo từng tay rồi kiểm tra ảnh sau khi chiếu texture ở hai góc nghiêng và sau lưng.

## Kiểm thử

TypeScript, 17 ca Node và 13 ca Python đạt. Dùng `benchmarks/layers656.py` trong Blender 5.3 để đo khe, `benchmarks/jaw655.py` để so cằm. Khi có đủ thư mục render cục bộ, chạy `python -X utf8 benchmarks/audit65.py --657` rồi `node scripts/version-chart.mjs --renders`.

![Điểm Tripo4](benchmarks/v6.5.7-scores.png)
![Player](benchmarks/v6.5.7-player.png)
![Góc nghiêng](benchmarks/v6.5.7-profile.png)
