# Vigil V6.0 — Bản kiểm tra hình học và phục hồi cục bộ

Ngày 15/12/2026. Bản thử dành cho người đứng toàn thân nhìn từ trước. Chưa có chấm điểm thẩm mỹ độc lập.

## Chạy và xem kết quả

- Mở `services/engine-api/workspace/exports/v6.0/index.html`. Kéo thanh xoay, mở vùng ảnh cận và so sánh bàn tay, đầu, áo với V5.8. File GLB chứa 53 xương và ba clip. File Blender đã đóng gói texture. Chọn Hand_Grip trong Action Editor để xem gập ngón.
- Trong Studio chọn Vigil V6.0 Offline, chọn 300K, 400K hoặc 500K. Mặc định 400K. Bộ xem giảm số tam giác từ xa bằng meshoptimizer trong worker, giữ nguyên mesh xuất. Các mức xem nhắm tới 150K, 75K, 30K, 12K. Không có bốn file LOD riêng. Số lượng thực tế phụ thuộc topology.
- Mở chế độ Suy đoán để xem mặt nạ UV 32×32. Màu cam biểu thị vùng ước lượng, xanh là ô có điểm ảnh tham chiếu. Đây là chỉ báo thô theo ô, không phải bản đồ độ tin cậy từng pixel. Những bộ phận không có UV quan sát được đánh dấu cam.
- Gemma Vision là tùy chọn. Chạy Engine API với Python và bộ trọng số cục bộ hoặc nạp JSON đúng SHA-256. API mới có POST /api/gemma/review nhận ảnh ghép PNG và trả kết quả phân loại. Phiên API cũ đang mở cần được khởi động lại để nhận route mới. Profile cũ vẫn được đọc. Khi không có API, Studio vẫn dựng cục bộ và báo tình trạng. Dùng JSON không tự gửi ảnh đi đánh giá lại.
- Chạy lại bộ dựng thử bằng `node benchmarks/ai_batch.mjs services/engine-api/workspace/exports/v6.0` trên bản dist được phục vụ tại 127.0.0.1:5199. Các công cụ kiểm tra gồm hand_integrity.py, ai_scores.py, ai_views.py, verify_layered_glb.py, native_scene.py, holdout.mjs và review.test.mjs. Hai script tạo cảnh cần Blender 5.3 chạy nền. Hồ sơ Gemma và gói ZIP chứa ảnh gốc, chỉ chia sẻ khi được phép.

## Thay đổi đã kiểm chứng

- Trường khoảng cách tạo bề mặt tay liền khối bằng Surface Nets, tiết diện biến đổi theo từng đốt, có mô ngón cái, kẽ ngón, móng và sắc da. Dùng mốc tay khi phù hợp, dáng giải phẫu dự phòng khi ảnh quá nhỏ hoặc lưới bị lỗi. Phát hiện lưới hở hoặc cạnh thừa và thử lại. Tách độ phân giải lấy mẫu tay khỏi ngân sách xuất. Làm mượt trọng số theo lưới và giới hạn biên độ gập theo độ giãn cạnh.
- Phân bổ tam giác theo nhóm bộ phận rồi chia cạnh theo chiều dài và thay đổi pháp tuyến. Giữ UV, trọng số, đường bao phần mặt. Bổ sung chiều sâu mí mắt, mũi, môi, cụm tóc sau, điều chỉnh nếp ống tay. Tối ưu tĩnh một số vạt vải bằng XPBD với ràng buộc khoảng cách và phép dò khoảng hở theo bán kính. Đây chưa phải mô phỏng va chạm mọi lớp khi chuyển động.
- Đọc 27 vùng bằng Gemma 4 E2B Vision. Chạy llama-server cục bộ có khóa ngẫu nhiên theo phiên, dùng CLI dự phòng. Bốn hồ sơ chính giữ lại chín vùng của V5.8, thêm 18 vùng trong 56–80 giây mỗi mẫu. Quét mới hoàn toàn trên ảnh áo trắng qua Engine API mất 154,66 giây, nhận đủ 27 vùng. Phép đo này không bao gồm dựng và render. Một phần trường chỉ phục vụ kiểm tra. Gemma trả nhãn. Thuật toán dùng dữ liệu này để điều chỉnh hình học và tổng hợp texture vùng chưa nhìn thấy. Chưa có mô hình sinh ảnh inpainting riêng.
- Bản kiểm tra trực tiếp với API mới trên cổng thử cục bộ nhận ba hình chiếu và ảnh nguồn cho mẫu 300K. Gemma trả none ngay vòng đầu. Các nhánh thử sửa và hoàn tác đã qua ba bài kiểm thử mô phỏng. Sửa tự động chỉ áp dụng cho độ sâu phía sau, tóc và nếp vải. Tay và mặt được cảnh báo để xem lại. Bốn model 400K được tạo từ JSON đã lưu, không nhận chỉnh sửa live.

## Kết quả Blender 5.3.1

| Mẫu | Tam giác hai tay | Tay có mốc | IoU trước V5.8 → V6 | Giãn lớn nhất khi gập |
|---|---:|---:|---:|---:|
| Áo trắng | 56.000 | 0/2 | 96,50% → 96,25% | 1,764× |
| Thư sinh | 55.998 | 2/2 | 90,57% → 90,73% | 1,777× |
| Áo đỏ | 56.000 | 0/2 | 93,67% → 93,69% | 1,764× |
| Lữ khách | 56.622 | 2/2 | 85,72% → 85,97% | 1,898× |

- Mỗi mẫu có đúng 400.000 tam giác. Cả tám lưới tay đều có đặc trưng Euler bằng 2 và mỗi cạnh thuộc đúng hai tam giác. Không có cạnh giãn gấp đôi ở 172 khung đi bộ và 76 mẫu gập tay. Kiểm tra 423 tia tại tư thế nghỉ không ghi nhận đảo lớp vạt ngoài với váy trong. Không dùng số này để khẳng định tuyệt đối không xuyên vải.
- Thêm 16 ô ảnh nhân vật tổng hợp và bốn ảnh thử có sẵn, gồm tám ô dành riêng cho kiểm tra. Tổng cộng 20 trường hợp bổ sung đã sinh GLB, mười mẫu 300K và mười mẫu 500K. Đây là kiểm tra kỹ thuật không dùng Gemma, không phải 20 đánh giá nghệ thuật hoặc 20 ảnh người thật độc lập. Đợt đầu phát hiện lỗi lấy mẫu bàn tay. Một mẫu cần chạy lại do dist được build lại giữa đợt. Kết quả sau khi chạy lại nằm ở results.json.
- Chrome offline đã sinh model 400K từ hồ sơ đã lưu, ghi IndexedDB và mở lại sau khi reload. Đã kiểm tra shell offline, typecheck, build, 4 test phân tích ảnh và 3 test review. Bản Windows debug chưa ký, chưa thử chạy trực tiếp. Chưa xác nhận trên Android, macOS, Linux hoặc máy yếu.
- IoU dùng mặt nạ tự động ngưỡng 16. Không suy ra độ giống khuôn mặt hoặc điểm đẹp từ IoU. Tỷ lệ 8/10 chưa được xác nhận. Những giới hạn chính là tay còn thon dài khi thiếu mốc, góc gập bị giới hạn, nếp vải và tóc lưng còn đều, chi tiết khuất là giả định. Cấu hình texture 4K/8K giới hạn ngân sách các bản đồ từng phần, chưa phải atlas 4K/8K hoàn chỉnh. Luồng lưu .blend đang qua script Blender. Cấu hình chỉ chạy cục bộ áp dụng cho Vigil Offline, các backend cũ tách riêng.
