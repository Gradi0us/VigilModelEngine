# Vigil Engine V6.5.15 · Mặt, màu da và Studio

Bản này thay cách dựng đầu khi quét được mốc khuôn mặt. Cần dựng lại từ ảnh để nhận lưới và màu mới. GLB cũ giữ nguyên.

## Checklist

- [x] Thay ba mảnh mặt, sọ và cổ bằng lưới dùng chung đỉnh qua hàm. Làm mềm vùng tiếp giáp bằng các đỉnh lân cận. Vòng đáy cổ mở để đi vào áo.
- [x] Lấy tông da từ hai má, vẽ nền da và đường mày theo mốc giải phẫu. Đo 41 lát cắt mỗi bên mày để suy ra độ dày và sắc độ, lọc trung vị rồi vẽ đường cong. Giữ chi tiết ảnh cục bộ ở mắt, môi và vùng lỗ mũi. Đây là thuật toán chạy tại máy. Không có mô hình sinh ảnh mới.
- [x] Điều chỉnh màu bàn tay theo cẳng tay lộ da, giảm chênh sáng giữa vật liệu vải. Dùng **Màu gốc** để xem màu texture khi bỏ ánh sáng, **PBR** để xem khi có ánh sáng.
- [x] Dùng tỉ lệ khuôn mặt và các lát cắt cơ thể để tiếp nhận dáng rộng. Vẫn có thể nhận sai khi người bị che, đầu quá nhỏ hoặc ảnh cắt mất chân.
- [x] Chọn hai ảnh cùng lúc, kiểm tra thứ tự trước/sau rồi bấm **Tách HD tất cả**. API cục bộ có đường dẫn riêng cho BiRefNet. Ảnh chân dung chi tiết được giữ riêng.
- [x] Chọn clip trong khung nhìn, đổi tốc độ và phát lại. Model nhập cần có sẵn clip tương ứng.

## Kiểm tra

![Vigil Engine · Biên hở theo mẫu](benchmarks/v6.5.15-head.png)

Đếm cạnh chỉ thuộc một tam giác trên head_face có ít nhất một đầu cao hơn mốc cằm trừ 3 cm. Năm mẫu tương ứng có 289, 289, 576, 288, 288 cạnh như vậy ở V6.5.14. Cả năm mẫu và một mẫu bổ sung có ảnh trước và sau đều về 0 cạnh tại vùng đo ở V6.5.15. Sáu GLB qua kiểm tra track chuyển động. Đây là biên của từng mesh, không phải số lỗ nhìn thấy. Kiểm tra bằng benchmarks/verify_head.mjs. Bộ thử đầu dùng thông tin quét lưu cục bộ và tắt phục hồi vải để tách riêng ảnh hưởng lên mặt. Ảnh đối chiếu cùng góc và GLB cá nhân chỉ lưu tại máy.

Kiểm tra thao tác Chrome bằng benchmarks/studio15.mjs. Kiểm tra vùng da bằng benchmarks/paint_skin.test.mjs với hai ảnh giả lập có độ sáng đối lập và hai chân mày có độ dày khác nhau. Tổng cộng 30 bài JavaScript và 25 bài Python đã qua.

## Đánh giá

Trên mẫu xanh bạc, vệt tóc nằm trong màu má và bậc dưới cằm đã biến mất ở góc thấp. Nền da còn mịn quá mức, chân mày còn đậm ở một số mẫu, cổ có sọc sáng nhẹ, vùng dưới hàm còn bóng gãy nhẹ. Mẫu áo xanh dang tay còn bị lem màu da vào cổ áo. Vẽ lại có thể làm mất nốt ruồi, sẹo, râu hoặc trang điểm ngoài vùng giữ chi tiết. Ưu tiên tiếp theo là phân biệt những nét đó với tóc phủ, đo màu dưới cùng nguồn sáng và kiểm tra thêm góc nghiêng. Chưa có căn cứ quy đổi sang phần trăm giống người thật.
