# Vigil Engine V6.5.16 · Tai và trục đầu cổ

![Vigil Engine · So sánh tai và độ lệch](benchmarks/v6.5.16-ear.png)

## Thay đổi

- [x] Thay khối bầu dục và hai ống rời bằng một lưới kín cho mỗi tai. Dùng chiều cao khuôn mặt, mốc mắt và mũi để chọn kích thước và cao độ. Dò mặt bên của sọ để đặt gốc tai. Hai tai gắn vào xương đầu.
- [x] Ép phần tóc sát da đầu lùi vào trong bên dưới vành tai. Giữ các lọn tóc mai độc lập.
- [x] Dùng chung trục thân trên cho đầu và cổ khi dựng người toàn thân. Căn lại đường giữa khuôn mặt sau khi cân bằng mắt, giữ tọa độ ngang của cằm khi làm mượt. Đặt khớp cổ và đầu theo chiều cao từng mẫu.
- [x] Kiểm tra chiều quấn tam giác, cạnh kín và trọng số xương cho cả hai tai. Kiểm tra ba mốc giữa mặt, cao độ mắt và trục xương trên GLB.

## Cách đo

Dùng benchmarks/verify_alignment.mjs với các đường dẫn GLB. VIGIL_BASELINE=1 chỉ in số đo để đối chiếu với phiên bản cũ. Biểu đồ đo độ lệch ngang lớn nhất giữa trán, gốc mũi, cằm và tâm thân trên do thuật toán ước lượng ở tư thế nghỉ. Chỉ số này phản ánh việc căn trục theo thiết kế. Nó không đo độ giống với ảnh hoặc sai số giải phẫu thực tế.

Hình tai trên biểu đồ minh họa hai thuật toán ở cùng tỉ lệ, dùng đầu giả lập cao 15 cm tính từ cằm tới trán. Ảnh nhân vật và GLB đối chiếu được giữ cục bộ. Bộ kiểm thử tập trung vào đầu và cổ, tắt phục hồi vải trên năm mẫu một ảnh. Mẫu thứ sáu dùng cả ảnh trước và sau.

## Giới hạn

Cần dựng lại model từ ảnh. Chỉ áp dụng hình dạng tai mới khi quét được mốc mặt. Tai được suy đoán theo tỉ lệ và bề mặt sọ nên các nếp nhỏ có thể khác ảnh gốc. Tư thế nghỉ ưu tiên đầu thẳng, kể cả khi ảnh gốc cố ý nghiêng đầu. Khi chạy, khớp cổ và đầu vẫn xoay theo clip. Chưa kiểm tra mọi góc quay và va chạm tóc trong mọi khung hình.
