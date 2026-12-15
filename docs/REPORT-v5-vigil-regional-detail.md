# Vigil V5.8 • Chi tiết trang phục và bàn tay

Ngày 15/12/2026. Áp dụng cho luồng Vigil Offline dựng người toàn thân đứng, dáng tay thả xuống, ảnh dọc có tỉ lệ chiều rộng nhân vật trên chiều cao dưới 0,66. Dáng ngoài phạm vi này có thể dùng lưới dự phòng.

## Cách dùng

Chọn Vigil V5.8 Offline, bật Gemma Vision, giữ tùy chọn quét mặt. Đặt ngân sách 120.000 để dùng mức chi tiết như bộ thử. Máy có Engine API tại cổng 8787 có thể đọc ảnh bằng Gemma cục bộ. Máy khác có thể nạp JSON đã quét và đúng ảnh gốc, được kiểm tra SHA-256. JSON có thể chứa dữ liệu mặt và mặt nạ, cần bảo quản như ảnh gốc.

## Phân công

- Gemma 4 E2B IT Vision đọc toàn thân, đầu, ngực, eo, ve áo, phần dưới, giày và hai tay. Mỗi vùng trả thuộc tính từ danh sách giới hạn. Hồ sơ cũ vẫn đọc được. Dùng gemma_details.py ảnh kết_quả.json --refine hồ_sơ_cũ.json để giữ bốn vùng ban đầu, mặt nạ và mặt rồi đọc lại năm vùng mới. Kiểm tra missingZones khi một vùng lỗi.
- BiRefNet-lite hỗ trợ tách người, GFPGAN phục hồi chi tiết ảnh mặt, MediaPipe quét 478 điểm mặt và tối đa 21 điểm mỗi bàn tay. Quét tay trên ảnh gốc, có thử xoay ảnh. Tọa độ không phù hợp cổ tay được thay bằng dáng ước lượng.
- Trình dựng Three.js tạo lưới theo vùng. Bản áo dài có thêm hai mảnh lưng, nẹp và gấu bám lưới sau khi chỉnh đường bao. Vật liệu có độ nhám theo phân loại và bản đồ pháp tuyến từ độ sáng cùng vân dệt. Gemma chỉ tác động đến khoảng cách vạt, không được tự bỏ lớp. Cả bốn ảnh đều bị phân loại single.
- Mỗi bàn tay có năm đường cong lấy mẫu thành tiết diện thay đổi theo đốt, đầu ngón tròn và móng riêng khi tay trần. Các ngón dùng chung xương tay. Lưng, nếp sau, phần ngón bị che vẫn là suy diễn. Chưa kiểm tra dáng nắm đồ vật hoặc bàn tay bắt chéo.

## Kiểm tra Blender 5.3.1

Bốn ảnh dùng hồ sơ V5.7 và chạy lại năm vùng mới trong 28,62–32,19 giây mỗi ảnh trên máy thử. Thời gian này chưa bao gồm bốn vùng cũ và dựng GLB. Mỗi mẫu có 8 render và 43 khung đi bộ. Không có cạnh giãn gấp đôi. 413 lần lấy mẫu giữa váy trong và vạt ngoài ở tư thế nghỉ trên ba áo dài không ghi nhận đảo lớp. Không chứng minh mọi mặt vải đều hết xuyên nhau khi chuyển động.

| Mẫu | Tam giác | Tay có mốc | IoU trước V5.7 | IoU trước V5.8 | Giãn lớn nhất |
|---|---:|---:|---:|---:|---:|
| Gốc | 99.372 | 0 | 96,51% | 96,50% | 1,260 |
| Thư sinh | 90.656 | 2 | 90,59% | 90,57% | 1,260 |
| Áo đỏ | 96.608 | 0 | 93,61% | 93,67% | 1,265 |
| Lữ khách | 53.492 | 2 | 85,78% | 85,72% | 1,245 |

IoU dùng mặt nạ tự động với ngưỡng 16. V5.7 dùng ngân sách 60.000, V5.8 dùng 120.000. Không thể dùng bảng này để kết luận độ giống khuôn mặt, chất lượng thẩm mỹ hoặc tác dụng riêng của Gemma. Điểm yếu còn thấy là khớp lòng bàn tay với ngón, bề mặt tóc phía sau và chi tiết thêu khuất.

Để tạo lại bộ xem, chạy ai_batch.mjs với VIGIL_BUDGET=120000, ai_scores.py, ai_views.py trong Blender, verify_layered_glb.py với --geometry-only từng mẫu rồi regional_gallery.py trên thư mục xuất. Cần ảnh đầu vào, hồ sơ JSON tương ứng và thư mục v5.7 cùng cấp.
