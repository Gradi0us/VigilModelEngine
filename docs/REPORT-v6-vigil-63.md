# Vigil Engine V6.3 · Đánh giá sau nâng cấp

15/12/2026 · Bản thử nghiệm. [Kế hoạch ban đầu](PLAN-v6-vigil-63.md) · [Số liệu theo mẫu](benchmarks/v6.3-runs.json) · [Hướng V6.4](PLAN-v6-vigil-64.md)

**79,93/100 trên bốn nhân vật Tripo, tăng 4,75 điểm.** Mức cải thiện tập trung ở vị trí cánh tay và độ dày thân. Khi đổi sang 12 nhân vật Blender có màu, bề mặt và đường bao tốt hơn nhưng màu giảm đủ để kéo điểm tổng xuống. Giữ V6.2 làm mốc ổn định.

![Vigil Engine qua bốn phiên bản](benchmarks/v6.3-scores.png)

## Đo trên cùng ảnh đầu vào

Theo [quy trình Tripo](REPORT-v6-vigil-tripo.md), mỗi GLB tham chiếu cho một ảnh trước. Điểm gồm 35% F1 bề mặt ở ngưỡng 1,5% chiều cao, 35% IoU đường bao và 30% tỷ lệ màu ΔE76 ≤ 18 trong vùng giao nhau ở bốn góc. Đo bề mặt từ tám hướng. Các cột dưới đây tính trên thang 100, làm tròn sau khi lấy trung bình. Hai lần chạy lại R1, R2 khớp mốc 6.2. Đây là bộ phát triển đã dùng chỉnh thuật toán. Khoảng cách đến 90 còn 10,07 điểm. Chưa có đánh giá thẩm mỹ mù hoặc cặp ảnh gốc và kết quả Tripo của người dùng.

| Bước tích lũy | Bề mặt | IoU | Màu | Tổng |
|---|---:|---:|---:|---:|
| R1 · 6.2 |69,35|81,95|74,09|75,18|
| A · Trục đốt ngón, đệm, móng |69,35|82,03|74,09|75,21|
| B · Độ sâu khuôn mặt |69,35|82,03|74,08|75,21|
| C · Độ dày thân, lớp vải |71,00|83,73|74,26|76,43|
| D · Độ sâu cánh tay, thử lặp UV |77,70|83,73|77,44|79,73|
| E · Lọc họa tiết, cấu hình Gemma cũ |77,70|83,73|77,82|79,84|
| F · 6.3 với cấu hình mới |77,70|83,73|78,12|79,93|
| Kiểm tra lại bằng Gemma trực tiếp |77,70|83,73|78,12|79,93|
| Đối chứng F tắt Gemma |77,70|83,73|78,29|79,98|

Các bước ghép nhiều thay đổi chỉ đo hiệu quả chung. Learner 81,51 → 83,76, Man 75,11 → 81,30, Player 70,97 → 77,26, Woman 73,13 → 77,42. Sửa nhãn trước/sau trong region_audit.py theo quy ước trước là −Y, điểm tổng không đổi.

![Player cùng góc trước và sau](benchmarks/v6.3-player.png)

Player do [iamlukethedev và cộng sự](https://github.com/iamlukethedev/gta-vi-caliber/blob/main/docs/ASSETS.md) cung cấp theo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), đã chỉnh tư thế, dựng lại và render. Các mẫu khác theo [MUSE](https://github.com/SkylarWJY/muse-infinity-openai-build-week/blob/main/docs/PROVENANCE.md).

## Checklist chất lượng

- [x] **Tay.** F1 cửa sổ tay tăng 40,03 → 66,43. Riêng bước A chỉ tăng đến 40,42. Việc đặt tay đúng chiều sâu ảnh hưởng lớn. Trên bốn nhân vật cục bộ, tám bàn tay kín lưới. Blender đo móng đi trung bình 35,39 → 49,44 mm và quay về vị trí ban đầu. Tỷ lệ thể tích giữ lại lúc gập giảm từ 97,96% xuống 95,91%.
- [x] **Giới hạn gập.** Kiểm lại 32 GLB 400 nghìn tam giác sau khi sửa giới hạn theo khớp. Từ 24 lên 32 lượt đạt kiểm tra nội bộ với trần giãn 1,92 lần. So băm vùng dữ liệu lưới và ảnh nhúng đều khớp bản đo tĩnh. Góc gập bốn nhân vật cục bộ giữ nguyên. Các lượt tổng hợp có dùng lại 12 hình thể.
- [ ] Chưa đo giảm 20% sai số đầu ngón so với tư thế chuẩn. Móng còn cứng. Kiểm tra độ giãn chưa loại trừ xuyên đốt.
- [x] **Mặt.** Thử lại landmark và điều chỉnh độ sâu theo độ tin cậy, giữ UV. Đã render đất sét năm hướng. F1 vùng đầu 81,22 → 85,12 có tính cả tóc, tư thế và chuẩn hóa kích thước.
- [ ] Bước B gần như đứng yên. Mặt áo trắng chỉ rộng khoảng 35 px, vùng mắt và mũi còn góc cạnh khi tắt texture. Chưa chứng minh giảm 15% lỗi mặt hoặc đạt sai số chiếu dưới 2% khoảng cách hai mắt.
- [x] **Vải.** Tách lớp lót, viền, độ dày và độ nhám. F1 vùng sau 61,39 → 67,23. Lúc nghỉ không thấy đảo lớp ở 13.284 phép dò đai sau và 423 phép dò lót. Bốn GLB cục bộ có 53 xương, 43 khung đi mỗi mẫu, độ giãn tối đa khoảng 1,31 lần khi đi.
- [ ] Chưa đo đủ lỗi đường may theo khung và mục tiêu giảm 15%. Vai còn nhọn. Màu trước giảm 93,69 → 92,75. Màu sau tăng 78,51 → 79,93, thiếu 0,58 điểm so với mục tiêu tăng 2.
- [x] **Gemma.** Phân tích cục bộ vùng vải, trả chỉ dẫn có cấu trúc. Thuật toán khóa texel rõ, kiểm chứng lặp và từ chối sao chép họa tiết đơn. Cả bốn mẫu F thiếu chứng cứ để lặp hoa văn. Lưng Player còn thiếu hoa. Gemma không trực tiếp sinh ảnh hoặc mesh.
- [ ] Kiểm tra trực tiếp cả bốn mẫu đều trả về không sửa. Bật Gemma thấp hơn đối chứng 0,05 điểm. Thời gian trung bình khoảng 24,6 giây có kiểm tra so với 4,4 giây dùng cấu hình lưu sẵn, chưa gồm phân tích ban đầu và tải máy khác nhau.
- [x] **Chạy thử.** TypeScript, build Studio, 10 bài test, tải lại offline, trình xem so sánh và clip Hand_Grip qua Chrome. Desktop thử thêm 300k và 500k. Chrome Android V2502A dựng một ảnh tổng hợp nền trong 300k, 53 xương trong 3,49 giây khi tắt Gemma trước lần chỉnh giới hạn gập cuối.
- [ ] Chưa đo RAM đỉnh, chưa kiểm đủ thiết bị, ảnh nền phức tạp hay toàn bộ chuỗi Gemma trên điện thoại.

## Thử trên hình thể khác

Dùng figures63.py tạo 12 nhân vật Blender độc lập với mẫu Tripo. Cùng 12 hình thể được đo hai lần, một lần vật liệu xám và một lần có màu. Chỉ cấp ảnh trước nền trong. Các mẫu thiếu rig chuẩn nên chỉ đối chiếu hình tĩnh. Sau khi xem điểm chỉ điều chỉnh giới hạn chuyển động.

| Bộ | V6.2 | V6.3 | Chênh lệch |
|---|---:|---:|---:|
| Xám |83,65|83,30|−0,35|
| Có màu |82,68|82,25|−0,44|
| Áo dài 00–03 có màu |79,76|79,89|+0,13|
| Ngắn tay 04–07 có màu |86,45|83,11|−3,34|
| Khoác 08–11 có màu |81,84|83,74|+1,90|

Chín mẫu màu tăng. Ba mẫu 04, 05, 07 giảm, nặng nhất là 05 với −7,15 điểm. Toàn bộ mẫu màu có F1 bề mặt 83,38 → 83,93, IoU 85,51 → 85,84 và màu 78,57 → 76,10. Cần kiểm riêng biên da và vải trước khi kết luận nguyên nhân. Bộ này đã được xem kết quả nên V6.4 cần thêm mẫu giữ kín.

Các công cụ trong benchmarks gồm ai_batch.mjs để xuất, ai_views.py và hand_motion63.py để kiểm trong Blender, score63.py để chấm, check_guard63.py để so GLB và publish_v63.py để tạo trang xem cục bộ khi đã có dữ liệu. Ảnh riêng, GLB và thư mục làm việc ở lại máy.
