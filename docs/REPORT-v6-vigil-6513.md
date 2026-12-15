# Vigil Engine V6.5.13 · Tóc, mặt, vai và phụ kiện

## Thay đổi

- [x] Phân bổ thêm lưới trong ngân sách tóc và tay áo cho đuôi tóc, lọn dài và vải rủ. Giữ nguyên tổng mục tiêu tam giác.
- [x] Chia 13 lọn tóc sau và khối tóc giữa thành 6 nhóm với 13 điểm điều khiển mỗi nhóm. Giới hạn dịch chuyển bằng bề mặt lưng lấy mẫu theo từng mốc. Tính độ trễ từ gia tốc đầu bằng hệ lò xo có giảm chấn.
- [x] Thêm ba biến dạng tương đối cho khuôn mặt quét được. Chớp mắt trên các clip dài và khi tiếp đất, chuyển động nhẹ ở chân mày và hàm. Không chớp theo mỗi chu kỳ đi hoặc chạy.
- [x] Cập nhật chuyển động vai, cổ tay, ngón tay, hỗ trợ nhảy thẳng tại chỗ có lấy đà và hạ người khi đáp. Chỉnh mặt trong ống tay theo biên thân áo dài.
- [x] Phụ kiện có mesh riêng như dây cổ, vòng ngọc, dải rủ, bọc cổ tay và tóc mai có điểm neo và phản ứng khác nhau. Chi tiết chỉ còn trong ảnh texture chưa thể đung đưa riêng.
- [x] Ghi chuyển động vào GLB. Thử Chrome, kiểm tra TypeScript, 25 bài kiểm tra Node và 25 bài Python. Kiểm tra các kênh đã xuất bằng `node benchmarks/verify_secondary.mjs <file.glb>`.

## Đo trên mẫu áo xanh một triệu tam giác

![Tóc với trang phục](benchmarks/v6.5.13-hair.png)

Blender BVH kiểm tra 20 tư thế mỗi clip. Trên 100 tư thế của năm động tác đi, chạy, trèo, ngồi xổm và nhảy, không phát hiện giao nhau giữa tóc dài sau đầu với các phần lưng áo, thân, đai và váy được đo. Phép đo riêng cho bốn lớp váy với nhau và với chân, ủng cũng cho kết quả 0. Không kiểm mọi thời điểm, tự xuyên hoặc mọi cặp mesh. Số cặp phụ thuộc mật độ chia lưới và có thể lặp qua nhiều tư thế. Dùng `blender -b --factory-startup --python-exit-code 1 -P benchmarks/cloth_motion_audit.py -- 2 old.glb new.glb --hair` cho phần tóc. Bỏ `--hair` để đo váy.

### Tay áo vẫn cần cải thiện

Tổng cặp tam giác giao nhau giữa tay áo với các lớp áo thân, đai và thân người ở tám tư thế mỗi clip. Số này tính cả giao tại chỗ may vai, không đồng nghĩa số lỗi thấy được trên ảnh. Dùng bước 5 và `--sleeves` với lệnh trên.

| Động tác | V6.5.12 | V6.5.13 |
|---|---:|---:|
| Đi | 42.142 | 6.717 |
| Chạy | 39.956 | 6.871 |
| Trèo | 17.601 | 2.252 |
| Ngồi xổm | 32.350 | 6.160 |
| Nhảy | Chưa có | 5.941 |

## Kiểm tra trình xem

Trong Chrome headless 1440 × 900 trên Radeon RX 6600M, thử chọn Nhảy rồi chuyển sang Chạy. Studio ở chế độ toàn bộ lưới dùng 577/577 lượt trình duyệt cấp trong 3,51 giây, tương đương 164,4 lượt vẽ/giây. Đây là phép đo ngắn, không thể hiện mọi máy hay số khung hình màn hình thực sự hiển thị.

## Giới hạn

Hệ thống tính trước chuyển động theo clip. Chưa hỗ trợ va chạm liên tục với môi trường, khóa bàn chân bằng IK, tự va chạm giữa từng sợi hay tái tạo cơ mặt đầy đủ. Tay áo có thể chạm thân và cằm vẫn dùng kết cấu từ ảnh. Các mốc gương mặt ở ảnh nhỏ dễ gây biến dạng khi chớp mắt. Hệ xương mới lớn hơn, mẫu áo xanh có 267 khớp. Cần kiểm tra giới hạn của phần mềm nhập GLB. Giữ ảnh, video và mẫu riêng ở máy. Chỉ số này không thay thế đánh giá thẩm mỹ hoặc điểm Tripo4.
