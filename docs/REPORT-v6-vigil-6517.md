# Vigil Engine V6.5.17 · Đường cổ và ve áo

![Vigil Engine · Đường cổ áo](benchmarks/v6.5.17-neck.png)

## Checklist

- [x] Dùng cùng các mặt cắt cổ khi có và khi thiếu mốc khuôn mặt. Chuyển trọng số từ đầu qua cổ xuống ngực, thu gọn độ sâu trước cổ và giữ các vòng lưới theo thứ tự từ trên xuống.
- [x] Dựng áo trong, vai và ve áo theo đường mở chữ V tính từ cằm. Giảm tác động của phép chiếu theo chiều sâu lên đoạn vải quấn cổ và giấu mép trên của vạt trước dưới vai.
- [x] So màu da với màu vải ở phần ve tách riêng. Giữ nguyên hình chữ V trong texture của áo liền.
- [x] Chọn vị trí dây đeo ngọc theo cổ và bề mặt vải thay cho cao độ cố định.

## Đánh giá

Ảnh trên minh họa hai thuật toán dựng áo trên cùng một mẫu giả lập ở cùng góc, dùng đường dựng dự phòng khi không có mốc mặt. Các số đo bên dưới ảnh lấy từ sáu GLB có quét mặt. Dữ liệu nhân vật và ảnh so sánh thật lưu riêng tại máy.

Dùng benchmarks/verify_neckline.mjs với các đường dẫn GLB. Đặt VIGIL_BASELINE=1 khi đo bản cũ. Cắt lưới đầu tại mặt phẳng giữa thân, lấy điểm trước nhất tại 17 cao độ từ 1,6% đến 4,8% chiều cao cơ thể dưới cằm. Độ nhô là hiệu độ sâu ở hai đầu đoạn. Mẫu chuẩn cao 1,8 m. Phép đo mô tả độ loe, không có nghĩa cổ càng thẳng càng đẹp.

Ở mẫu áo đen, độ nhô từ 23,91 mm xuống 8,47 mm. Hai mũi vải dựng đứng phía trước đã hạ xuống. Ở mẫu áo xanh có hai ảnh, mảng màu da trên ve áo đã hết trong góc chính diện đã kiểm tra, nhưng cổ nhìn hơi dài và hoa văn gần vai còn kéo giãn. Áo liền vẫn dựa vào ảnh để thể hiện phần cổ mở. Đường viền ở vai có thể gãy nhẹ, họa tiết mờ khi phóng to và dây đeo chưa có mô phỏng va chạm động đầy đủ.

## Phạm vi thử

- Dùng benchmarks/neckline.test.mjs để kiểm tra bốn cao độ cằm, độ liên tục của hai ve và trọng số ở chân cổ.
- Kiểm tra lưới, trục đầu, chuyển động và mặt cắt của sáu mẫu. Năm mẫu một ảnh dùng thông tin quét đã lưu, tắt phục hồi vải và dùng mức texture 1024 để kiểm tra hình học. Mẫu còn lại dùng ảnh trước và sau. Các mẫu được dựng lại theo từng nhánh thay đổi.
- So ảnh hai bên và chính diện khi đứng, lấy một khung chạy ở 24% chu kỳ. Chưa kiểm tra liên tục mọi tư thế hoặc mọi kiểu áo. Cần dựng lại từ ảnh để nhận hình học mới.
