# Costume4 · Kiểm thử trang phục từ một ảnh

**Last Updated**: 2026-12-15 — Bộ kiểm thử cục bộ bổ sung từ V6.5 RC2.

Bốn ảnh giữ nguyên thứ tự dưới đây. Mỗi lần nâng cấp chất lượng dựng người đều chạy đủ bốn mẫu này, song song với bộ Tripo có tham chiếu 3D. Không gộp điểm giữa hai bộ. Ảnh nam áo trắng ban đầu là mẫu bổ sung.

| ID | Kiểm tra bằng mắt ở mặt trước | Kiểm tra ở góc nghiêng và lưng |
|---|---|---|
| 01-black | Bên trái ảnh ngắn tay, bên phải tay áo rộng rủ, dây đỏ ở eo, họa tiết chìm | Khoảng hở cánh tay, tà lệch, ủng và thể tích nếp vải |
| 02-gold | Hai tay ngắn, quấn cổ tay, đai thắt nút, tà vạt chéo | Quần tách hai chân, băng quấn ống chân, búi tóc |
| 03-blue | Hai tay loe, tà nhiều lớp, ống và dây ngọc bên phải ảnh | Khoảng hở tay áo, phụ kiện nổi và độ dày gấu váy |
| 04-jade | Cổ giao lĩnh xanh, ngọc ở cổ, dây tua giữa eo, thêu trắng | Tà mỏng, lưng áo và tóc, hai giày sát nhau |

## Dữ liệu riêng trên máy

Thư mục gốc là `services/engine-api/workspace/audit65`. Ảnh ở `costume4/<ID>/input.png`, khóa bằng SHA-256 trong `costume4/inputs.json`. Giữ nguyên kết quả RC2. Mỗi phiên bản dùng thư mục kết quả mới. Không đưa ảnh, tên tệp cá nhân, hồ sơ AI, ảnh render hay model vào Git hoặc GitHub. Nếu máy khác thiếu bộ ảnh, ghi rõ chưa chạy.

1. Kiểm tra SHA-256 và dùng bản build worker đúng phiên bản. Chạy API cục bộ `/api/vigil/profile` cho từng ảnh. Ghi rõ nếu tái dùng hồ sơ thay vì chạy mới.
2. Dùng `benchmarks/ai_batch.mjs` với ngân sách 400.000 tam giác, 53 xương, bật review trực tiếp. Kiểm tra model.glb, meta.json, tư thế bàn tay dự phòng và cảnh báo. Render Blender 5.3 bốn góc 0°, 90°, 180°, 270° bằng `benchmarks/tripo_reference.py` ở 768×1152, 4 samples như bản cục bộ single.py.
3. Dùng `gallery.py` tại thư mục gốc của bộ cục bộ, đổi đường dẫn dữ liệu và trang theo phiên bản khi chạy bản mới. Ghi IoU giữa mặt nạ BiRefNet và alpha Blender ở ngưỡng 128, căn giữa hộp bao và đưa cùng chiều cao 960 trên khung vuông 1024. Kiểm tra trực quan với ảnh gốc vì mặt nạ cũng có thể sai.
4. Mở trang so sánh, xoay GLB và xem chế độ đất sét. Ghi rõ lỗi trái/phải, sai phụ kiện, mất lớp, tự giao hoặc lộ da. IoU chỉ đánh giá đường bao trước. Không chấm độ chính xác mặt khuất khi chưa có ảnh thật.
