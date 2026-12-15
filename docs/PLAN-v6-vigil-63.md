# Vigil Engine V6.3 — Tay khi gập, hình khối mặt và lớp chi tiết khuất

Đã có [checklist kết quả V6.3](REPORT-v6-vigil-63.md) và [kế hoạch V6.4](PLAN-v6-vigil-64.md). Giữ nguyên mục tiêu ban đầu dưới đây.

15/12/2026 · Kế hoạch thử nghiệm. V6.2 là bản đã đo. Mọi ngưỡng V6.3 dưới đây là đề xuất nghiệm thu, chưa phải kết quả.

![Biểu đồ so sánh phiên bản](benchmarks/v6.2-scores.png)

> Đính chính khi chạy V6.3. Camera trước đặt tại Y âm. Hai nhãn F1 thân đã được sửa theo chiều camera. Điểm tổng và số liệu màu giữ nguyên.

## 1. Đánh giá V6.2 trước khi thay đổi

Đọc thêm [kết quả từng mẫu](REPORT-v6-vigil-62.md), [nguồn và phương pháp](REPORT-v6-vigil-tripo.md) và [dữ liệu](benchmarks/tripo4.json). Điểm trên 100 là mức tái dựng bốn GLB qua một ảnh, chưa đo được thị hiếu hay độ giống người thật. Mỗi bước dưới đây kế thừa bước trước, nên chênh lệch có thể phụ thuộc thứ tự. Tính chênh lệch trước khi làm tròn.

| Bước | Tổng | Δ | Kết luận |
|---|---:|---:|---|
| V6.1 | 73,43 | — | Mốc cũ |
| A · Hình khối và giải phẫu | 74,67 | +1,24 | Tăng nhiều nhất. Tay nằm đúng vị trí hơn. Chưa tách được đóng góp riêng của mặt, tay và thân. |
| B · Biên vật liệu, tay áo, quần và giày | 74,78 | +0,12 | Bề mặt và màu tăng, IoU giảm từ 81,80 xuống 81,75. Man và Woman giảm. Cần kiểm vùng đường may khi gập. |
| C · Gemma phân loại vải và gấu | 74,76 | −0,02 | Màu giảm từ 74,62 xuống 74,55. Chỉ Player tăng. Chênh nhỏ, chưa đủ bằng chứng về lợi ích. Lượt này không chạy vòng tự đánh giá đa góc. |
| D · Cổ tay, hông, bốt và xử lý dự đoán xung đột | 75,18 | +0,42 | F1 tăng từ 67,95 lên 69,35. Màu giảm từ 74,55 xuống 74,09. Man giảm tiếp. Cần giữ riêng lựa chọn hình học và màu. |

**Tổng kết.** V6.0 đạt 67,83, V6.1 đạt 73,43 và V6.2 đạt 75,18. Còn 14,82 điểm tới 90. V6.2 cải thiện cả bốn mẫu so với V6.1 nhưng mức tăng dao động từ 0,55 đến 3,47. Trên bộ nội bộ chỉ Traveler tăng IoU chính diện, từ 85,64 lên 88,47. Áo trắng giữ 95,92. 8 bàn tay kín, 53 xương và 43 khung kiểm tra trên mỗi nhân vật. Không có tia đai chìm trong 13.284 mẫu vùng lưng ở tư thế nghỉ. Những kiểm tra này chưa đánh giá hình dạng ngón khi chạm nhau.

![So sánh trước và sau của Player](benchmarks/v6.2-player.png)

Nguồn Player từ [iamlukethedev và cộng sự](https://github.com/iamlukethedev/gta-vi-caliber/blob/main/docs/ASSETS.md), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Đã chỉnh tư thế, render và tái dựng. V6.2 cải thiện tay và hông, lưng áo vẫn bị sọc ngang và thiếu hoa. Từ một ảnh không thể xác định chắc chắn hoa văn lưng.

### Đo bổ sung để chọn ưu tiên

Chạy `python benchmarks/region_audit.py` trên kho kết quả cục bộ. F1 dùng khoảng cách 1,5% chiều cao, tính riêng trong từng cửa sổ không gian trước khi lấy trung bình. Cửa sổ có thể lẫn tóc, quần áo và da. Điểm tay bao gồm tác động vị trí cổ tay, không chứng minh tăng chất lượng ngón. Không cộng các chỉ số này vào tổng.

| Vùng | V6.1 | V6.2 | Nhận xét |
|---|---:|---:|---|
| F1 đỉnh đầu đến 15% chiều cao | 81,11 | 81,22 | Chưa có bằng chứng về nhận diện gương mặt |
| F1 hai vùng bàn tay | 8,68 | 40,03 | Còn sai nhiều, cần đo ở hệ tọa độ cổ tay |
| F1 giữa thân trước | 52,34 | 51,05 | Cần tách biên và độ dày |
| F1 giữa thân sau | 61,12 | 61,39 | Ưu tiên sửa hình khối khuất |
| Màu chính diện | 94,90 | 93,69 | Suy giảm 1,21 điểm |
| Màu phía sau | 78,37 | 78,51 | Chưa khôi phục đúng hoa văn |

## 2. Thứ tự thực hiện V6.3

Giữ xử lý trên máy, một ảnh toàn thân, 400.000 tam giác, cùng camera và 53 xương ở bài đo chính. Kiểm thêm ngân sách 300K và 500K. Tái phân bổ tam giác trong từng vùng. Trên máy yếu chạy tuần tự, ghi thời gian, RAM đỉnh và khả năng quay về thuật toán khi thiếu Gemma.

### 6.3.0 · Khóa bộ đo trước khi chỉnh

- [ ] Đóng băng V6.2, mã băm ảnh, phiên bản mô hình và tham số render. Giữ bốn Tripo làm bộ phát triển. Tạo riêng tối thiểu 12 mẫu người được phép sử dụng, chia đều áo nhiều lớp, áo ngắn và áo khoác. Có cả tay bị che và mặt nhỏ. Chỉ mở kết quả bộ độc lập khi chọn xong cấu hình.
- [ ] Dùng Blender dựng ảnh kiểm tra từ mesh có rig, chỉ cấp ảnh trước cho engine. Giữ mesh gốc, góc nghiêng, lưng, pose và nhãn vật liệu bên đánh giá. Không dùng ảnh Tripo tĩnh để suy kết quả động.
- [ ] Chạy V6.2 ba lần, đo dao động cho từng chỉ số. Mỗi bước sau chạy cả bật và tắt trên cùng đầu vào, lưu thay đổi từng mẫu, thời gian, ảnh clay và vật liệu. Không kết luận thắng nếu thay đổi nằm trong dao động.

### 6.3.1 · Tay và tiếp xúc khi gập

Trong `apps/web-studio/src/offline/fitted/`, xem `anatomy.ts`, `hands.ts`, `skinSurface.ts` và `skinWeights.ts`. V6.2 khuếch tán trọng số theo mặt lưới rồi giảm biên độ cả clip khi cạnh căng. Góc gốc ngón được ghi chỉ khoảng 16,5–23,4° trên bốn mẫu. Hai mẫu nội bộ dùng gợi ý tư thế thay cho landmark tay.

- [ ] Đo riêng chiều dài từng đốt và trục xoay cục bộ từ 21 mốc nếu đủ tin cậy. Khi bị che, dùng tỷ lệ bàn tay có ràng buộc và đánh dấu ước lượng. Dựng mô ngón cái, nếp gấp, đệm đầu ngón và móng theo hướng đốt cuối.
- [ ] Tách trọng số theo đốt, giữ thể tích mặt trong khớp bằng biến dạng hiệu chỉnh. Kiểm va chạm ngón–ngón và ngón–lòng tay, giới hạn riêng khớp gây lỗi thay vì giảm toàn bộ clip.
- [ ] Kiểm hai tay ở 0/25/50/75/100% gập và khi mở lại. Mục tiêu giảm ít nhất 20% sai số đầu ngón sau căn cổ tay trên mẫu có nhãn. Không xuyên quá 2 mm, không cạnh lỗi, không giảm biên độ để vượt kiểm tra. Báo thêm tỷ lệ thể tích và góc từng khớp.

### 6.3.2 · Mặt có chiều sâu khi tắt texture

- [ ] Trong `face.ts` và `fitted/head.ts`, thay dịch chuyển Z rời rạc bằng khớp bề mặt liên tục có ràng buộc mí mắt, môi, sống mũi, cằm và góc hàm. Giữ tọa độ chiếu của mốc chắc chắn. Giảm mức chỉnh khi ảnh nhỏ như mặt áo trắng rộng 35 px.
- [ ] Render clay, ánh sáng xiên và PBR ở 0°, ±45°, ±90°. Tắt phát sáng và map ảnh trong lượt clay. So độ sâu mũi, hốc mắt và môi với mesh gốc đã giữ riêng, chuẩn hóa theo khoảng cách hai mắt.
- [ ] Mục tiêu giảm 15% sai số hình học vùng mặt, sai lệch chiếu trung vị dưới 2% khoảng cách hai mắt trên ảnh đủ nét. Báo riêng mặt dưới 64 px. Chấm mù theo cặp cho cả clay và PBR.

### 6.3.3 · Lớp chi tiết phụ có nguồn gốc

- [ ] Trong `wardrobe.ts`, `boundary.ts`, `contact.ts`, `tailor.ts` và `project.ts`, xây lớp dữ liệu riêng cho vùng bộ phận, trật tự che, hướng sợi, đường may, nếp gấp, độ dày và độ tin cậy. Mỗi lớp ghi vùng quan sát, nội suy hoặc suy đoán.
- [ ] Dùng hình học cho ve áo, miệng tay, mép vải và đường may có bóng đổ. Dùng normal và roughness cho sợi và nếp nhỏ. Không đóng bóng chụp vào albedo hoặc nhân bản trang sức sang lưng. Tính riêng chi phí lưới, texture và bộ nhớ.
- [ ] So từng lớp bật/tắt ở ảnh cận và khi đi bộ. Mục tiêu giảm ít nhất 15% sai số biên vật liệu, giữ 0 tia đai chìm trong bài cũ, kiểm thêm vai, cổ, nách, gấu ở 43 khung. Lưu ảnh lỗi lớn nhất.

### 6.3.4 · Gemma và phần khuất

- [ ] Trong `gemma_details.py`, chỉ yêu cầu Gemma trả cấu trúc vật liệu, loại họa tiết, hướng lặp, vùng chứng cứ và trạng thái không rõ. Kiểm chứng bằng tương quan ảnh dọc/ngang. Gemma chưa phải trình tạo ảnh hay mesh.
- [ ] Thử ba phương án trên cùng mesh gồm màu nền, ghép mảnh vải có kiểm soát và lặp theo UV khi có bằng chứng. Khóa texel nhìn rõ. Loại da, chữ, logo đơn lẻ và phụ kiện khỏi nguồn. Với hình học lưng, dùng tiết diện thân, độ dày vải và điều kiện tiếp xúc.
- [ ] Trong `review.ts`, tách lựa chọn hình học và texture, kiểm đường nối, xuyên lớp, độ liên tục và thay đổi vùng thấy được. Khi tạo thật chỉ dùng bằng chứng từ ảnh trước. Ảnh lưng giữ lại chỉ dùng chấm ngoại tuyến.
- [ ] So bốn cấu hình gồm thuật toán, thêm phân loại, thêm tổng hợp vật liệu và thêm tự kiểm. Mục tiêu tăng ít nhất 2 điểm màu lưng, 3 điểm F1 vùng lưng và không sửa texel đã khóa. Nếu không vượt dao động, giữ nhánh thử nghiệm tắt mặc định.

## 3. Checklist phát hành

- [ ] Bảng sau từng bước có F1, IoU, màu, tổng, chênh lệch, mẫu giảm, sai số vùng, giây/model và RAM đỉnh. Giữ công thức 35/35/30. Đề xuất mốc V6.3 là 78/100 trên bộ phát triển, không giảm điểm trung bình bộ độc lập. Báo riêng khoảng cách tới 90.
- [ ] Kiểm tra GLB thực, animation, tải offline, Chrome desktop và ít nhất một thiết bị di động. Ghi rõ nền tảng chưa thử.
- [ ] Chạy `npm run typecheck`, `npm run build` và `node --test benchmarks/review.test.mjs`. Cập nhật `docs/benchmarks/tripo4.json` bằng kết quả đo thật, chạy `node scripts/version-chart.mjs`. Bổ sung cột V6.3 cho ảnh render, giữ nguyên các PNG V6.2. Chỉ dùng mẫu có quyền chia sẻ.
- [ ] Đưa biểu đồ, ảnh cùng góc, nguồn, số liệu, lỗi còn lại và báo cáo vào README và GitHub Release. Kiểm tra diff, commit, push, tag đúng SHA và kiểm tra tải được cả hai PNG. Không tạo tag cho mốc chưa có mã nguồn xác thực.
