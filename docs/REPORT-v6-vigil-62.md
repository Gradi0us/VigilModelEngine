# Vigil V6.2 · 75,18 / 100 · +1,75 điểm so với V6.1

[Checklist](http://127.0.0.1:5199/tripo62/index.html) · [So sánh 3D](http://127.0.0.1:5199/v62.html?compare=1)

| Bước | Bề mặt | Đường bao | Màu | Tổng | Δ bước |
| --- | --- | --- | --- | --- | --- |
| V6.1 | 66,16 | 80,47 | 73,69 | 73,43 | — |
| A · Giải phẫu | 67,81 | 81,80 | 74,35 | 74,67 | +1,24 |
| B · Trang phục | 67,94 | 81,75 | 74,62 | 74,78 | +0,12 |
| C · Gemma | 67,95 | 81,75 | 74,55 | 74,76 | -0,02 |
| D · V6.2 | 69,35 | 81,95 | 74,09 | 75,18 | +0,42 |

| Mẫu | V6.1 | A | B | C | V6.2 | Δ tổng |
| --- | --- | --- | --- | --- | --- | --- |
| Learner | 78,04 | 79,87 | 80,21 | 80,20 | 81,51 | +3,47 |
| Man | 74,50 | 75,75 | 75,47 | 75,33 | 75,11 | +0,62 |
| Player | 68,60 | 70,05 | 70,52 | 70,59 | 70,97 | +2,38 |
| Woman | 72,58 | 72,99 | 72,93 | 72,92 | 73,13 | +0,55 |

## Checklist

- [x] A. Quét tiết diện tay tách khỏi thân, dời khớp khuỷu và cổ tay. Chỉnh đốt ngón sau khi tạo lưới và thêm độ nổi ở mũi, cằm, miệng theo khoảng cách hai mắt.
- [x] B. Dùng nhiều đường lấy mẫu màu để phát hiện biên trang phục, tạo cổ tay áo, gấu, ống, bốt và phần da lộ ra. Chỉnh khoảng hở viền cổ.
- [x] C. Gemma Vision chạy trên thiết bị, phân loại bốn đặc tính từ ảnh. Gợi ý ưu tiên biên, độ rủ và tính lặp của vải. Thuật toán suy màu vùng khuất, giữ cờ UV. Chưa tái tạo đúng từng họa tiết. C giảm nhẹ so với B.
- [x] D. Khử biến động cục bộ ở cổ tay, đo hông bằng phần giữa ảnh. Ưu tiên nhận diện bốt cao và tay áo có nếp gấp khi chỉ dẫn xung đột.
- [x] Kiểm tra 400.000 tam giác, 53 xương, 43 khung mỗi GLB nội bộ, 8 bàn tay kín theo số cạnh và Euler. Có 0 tia đai bị chìm trên 13284 tia ở vùng lưng kiểm tra khi đứng yên.
- [ ] Mốc 90 còn cách 14,82 điểm. Chưa có tập độc lập, đánh giá mù khuôn mặt và giải phẫu hay kiểm tra tất cả thiết bị.

## IoU chính diện nội bộ, ngưỡng 16

| Mẫu | V6.1 | A | B | C | V6.2 | Δ tổng |
| --- | --- | --- | --- | --- | --- | --- |
| Original | 95,92 | 95,92 | 95,92 | 95,92 | 95,92 | +0,00 |
| Lady | 93,70 | 93,70 | 93,70 | 93,70 | 93,70 | +0,00 |
| Scholar | 90,68 | 90,68 | 90,68 | 90,68 | 90,68 | +0,00 |
| Traveler | 85,64 | 88,13 | 87,49 | 87,46 | 88,47 | +2,83 |

## Cách đo và tái kiểm

Đọc [phương pháp và nguồn V6.1](REPORT-v6-vigil-tripo.md). Giữ cùng ảnh, góc, độ phân giải, quy tắc tổng hợp và ngân sách. Mẫu Tripo dùng alpha sẵn. A và B không dùng Gemma trên nhóm này. C và D chỉ thêm lượt phân tích bốn trường. Bốn ảnh nội bộ tái sử dụng hồ sơ cũ, C và D bổ sung lượt phân tích mới. Không bật vòng tự đánh giá sau dựng. Đã dùng các mẫu này để cải tiến nên chưa thể suy ra điểm thẩm mỹ trên ảnh mới.

Dữ liệu ở services/engine-api/workspace/exports/v6.2. A, B, C, D lần lượt là anatomy, garments, final, verified/release. Model nội bộ D ở verified/local. Chạy python benchmarks/score62.py anatomy garments final verified/release để đo từ ảnh và bề mặt Blender đã lưu. Sau npm run build chạy python benchmarks/publish_v61.py rồi python benchmarks/publish_v62.py. Mở máy chủ tĩnh tại 127.0.0.1:5199 từ apps/web-studio/dist. JSON chi tiết tại tripo62/data.json.
