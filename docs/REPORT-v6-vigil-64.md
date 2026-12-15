# Vigil Engine V6.4 · Đánh giá GLB desktop

15/12/2026 · Bản thử nghiệm CPU. [Dữ liệu](benchmarks/v6.4-runs.json) · [Các mục tiêu ban đầu](PLAN-v6-vigil-64.md) · [Kế hoạch V6.5](PLAN-v6-vigil-65.md)

**81,38/100**, tăng 1,45 điểm trên bốn nhân vật Tripo. Thiếu 8,62 điểm để chạm 90. Đây là độ khớp khi dựng lại từ ảnh chính diện của GLB tham chiếu. Chưa có chấm mù thẩm mỹ hoặc cặp ảnh người dùng và GLB tương ứng từ Tripo.

![Điểm tái dựng](benchmarks/v6.4-scores.png)

## 1. Phần nào làm thay đổi điểm?

Giữ [cách đo cũ](REPORT-v6-vigil-tripo.md) với 400.000 tam giác, 53 xương, F1 bề mặt 35%, IoU đường bao 35% và tỷ lệ màu đạt ngưỡng 30%. Blender dùng tám hướng lấy mẫu bề mặt và bốn góc render. Làm tròn sau khi tính.

| Lượt | Bề mặt | Đường bao | Màu | Tổng |
|---|---:|---:|---:|---:|
| V6.3 |77,70|83,73|78,12|79,93|
| F · V6.4 trước khi chỉnh chân |77,33|83,50|78,21|79,75|
| stance · V6.4 có chỉnh chân |80,40|85,49|77,73|81,38|

Lượt F gồm thay đổi vai, tay, vải, mặt và DA3 Mono Large. Bước tiếp theo dùng độ dốc chiều sâu từ đùi xuống cẳng chân khi thấy hai chân tách rời, chỉnh cổ chân, giày và khớp bàn chân theo cùng độ dịch. Bước này tăng 1,63 điểm trên bộ phát triển đã dùng để tìm lỗi. Cần thử thêm ảnh thật có chuẩn 3D.

| Mẫu | V6.3 | V6.4 | Thay đổi |
|---|---:|---:|---:|
| Learner |83,76|83,47|−0,29|
| Man |81,30|81,51|+0,20|
| Player |77,26|80,56|+3,30|
| Woman |77,42|79,98|+2,56|

![Player ở hai góc qua các phiên bản](benchmarks/v6.4-player.png)

Player từ [iamlukethedev và cộng sự](https://github.com/iamlukethedev/gta-vi-caliber/blob/main/docs/ASSETS.md), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Đã chỉnh tư thế, render và tái dựng. Các nguồn còn lại theo [MUSE](https://github.com/SkylarWJY/muse-infinity-openai-build-week/blob/main/docs/PROVENANCE.md).

## 2. Thử trên nhân vật khác

| Nhóm | V6.3 | V6.4 | Chênh lệch |
|---|---:|---:|---:|
| 12 Blender có màu |82,25|83,41|+1,17|
| Trong đó 4 áo ngắn tay |83,11|86,61|+3,50|
| 12 Blender biến thể mới |81,17|81,60|+0,43|

Hai bộ Blender dùng ảnh PNG trong suốt, không có hồ sơ Gemma hoặc tín hiệu Large. Các kết quả này kiểm tra thuật toán dựng từ ảnh, chưa kiểm chứng độ chính xác của bước chân trên ảnh mới. Biến thể mới thay tỉ lệ, tóc, màu, độ dài tay áo và vị trí tay. Ảnh được băm trước phép thử, dùng chung trình tạo hình với bộ cũ. Mẫu màu 06 giảm 1,81 điểm và biến thể 04 giảm 1,73 điểm. Chưa đạt mục tiêu giữ chất lượng từng mẫu.

## 3. Checklist và bài học

- [x] **Tay áo.** Giảm phần nhô ở vai, thu viền tay áo, giảm lấy màu chéo biên tay, bỏ đai mặc định khi không có chứng cứ, giảm độ dày áp lên áo mỏng. Nhóm ngắn tay vượt 86,45 của V6.2. Màu cả bộ tăng 76,10 → 77,26, còn dưới 78,57.
- [x] **Gập ngón.** Thêm hai kênh morph vào Hand_Grip. Ước lượng độ bù theo thể tích và diện tích từng tay. Blender kiểm tra bốn nhân vật cục bộ, tám bàn tay kín lưới. Thể tích giữ lại 95,91% → 98,90%, móng di chuyển trung bình 49,44 mm và trở về ban đầu. 32/32 GLB qua kiểm tra độ giãn nội bộ, cực đại 1,919 lần. Tác dụng bù thể tích cần trình đọc hỗ trợ kênh morph trong clip.
- [x] **Chuyển động.** Blender kiểm tra 43 khung đi trên mỗi mẫu thuộc nhóm bốn Tripo và bốn ảnh cục bộ. Không phát hiện cạnh giãn quá hai lần. Không có đảo lớp ở 423 phép dò lót lúc nghỉ trên ba mẫu áo dài.
- [ ] **Hình dáng tay và lưng.** Trên Tripo, F1 vùng tay 66,43 → 61,00, lưng 67,23 → 58,12. Tư thế và thay đổi tâm hộp bao cũng ảnh hưởng phép đo. Cần đo lại theo khung thân cố định và tư thế chuẩn đầu ngón. Chưa đủ bằng chứng về xuyên ngón hoặc khe hở mọi đường may khi chuyển động.
- [ ] **Mặt.** Tăng từ 49 lên 72 điểm điều khiển độ nổi, tập trung mí, cánh mũi, môi và cằm. F1 vùng đầu 85,12 → 86,53 có tính cả tóc. Chưa đạt đủ bằng chứng về độ giống, biểu cảm và mức giảm 15% lỗi mặt.
- [ ] **Màu Tripo.** Trước 92,75 → 92,69, sau 79,93 → 80,01. Chưa đạt tăng 2 điểm sau. Hoa văn khuất vẫn là suy đoán.
- [x] **Chạy thử.** TypeScript, build, 10 bài test, tải lại offline, xem đối chiếu và chọn clip trong Chrome. Bốn ảnh Tripo và bốn ảnh riêng dùng hồ sơ Gemma cũ khớp SHA-256, chạy bổ sung YOLO, DA3 Mono Large và Real-PLKSR cục bộ. Không đo lại hiệu quả riêng của Gemma. Chưa đo RAM đỉnh hoặc thời gian đầu cuối từ ảnh chưa có hồ sơ.
- [ ] **GPU.** Đưa V2 Large và V3 Mono Large lên GPU trong V6.5. [Thử nghiệm chiều sâu](REPORT-v6-vigil-depth64.md) cho thấy trung bình đều hai bản Large kém V3 đơn trên bảy ảnh. Cần tách tốc độ GPU khỏi chất lượng ghép.

## 4. Tái lập

Dùng benchmarks/figures63.py thêm --variant64 cho bộ mới, tripo_reference.py để lấy ảnh chuẩn và bề mặt, ai_batch.mjs để xuất GLB. Tên thư mục dưới exports/v6.4 gồm F, stance, local, color, reserveTruth, reserve63 và reserve. F là mốc chẩn đoán trước bước chỉnh chân. Lưu SHA-256 của reserveTruth theo thứ tự 00–11 vào reserve.lock trước khi đánh giá. Kiểm tra bằng verify_layered_glb.py với --metrics và hand_motion63.py. Chạy score64.py với tên từng thư mục, sau đó publish, chạy node scripts/version-chart.mjs --renders và python benchmarks/publish_v64.py khi đã có dữ liệu V6.3. Không đưa GLB, ảnh riêng hoặc trọng số lên GitHub.
