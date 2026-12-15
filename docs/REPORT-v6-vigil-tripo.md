# Vigil V6.1 — Đối chiếu với bốn nhân vật Tripo

Ngày 15/12/2026. [So sánh 4 hướng](http://127.0.0.1:5199/tripo61/index.html) · [Xoay hai phiên bản](http://127.0.0.1:5199/v61.html?compare=1).

## Kết quả

| Mẫu hoặc chỉ số | V6.0 | V6.1 | Chênh lệch |
|---|---:|---:|---:|
| Learner | 72.92 | 78.04 | +5.12 |
| Man | 67.40 | 74.50 | +7.09 |
| Player | 61.31 | 68.60 | +7.28 |
| Woman | 69.69 | 72.58 | +2.89 |
| Trung bình | 67.83 | 73.43 | +5.60 |
| Bề mặt | 59.51 | 66.16 | +6.65 |
| Đường bao | 79.19 | 80.47 | +1.28 |
| Màu | 64.29 | 73.69 | +9.40 |

Khoảng cách tới mốc 90 là 16.57 điểm trên thang đo này. Đây là điểm tái dựng các GLB công khai. Không thể suy ra tỷ lệ chất lượng thẩm mỹ so với dịch vụ Tripo, độ giống người thật hoặc chất lượng tối đa của [Tripo H](https://developers.tripo3d.ai/en/docs/generation-image-to-model/standard). Không biết phiên bản Tripo cho từng GLB. Cả bốn mẫu đã được xem trong quá trình hiệu chỉnh, chưa có tập kiểm tra độc lập.

## Nguồn và phương pháp

- [iamlukethedev và cộng sự](https://github.com/iamlukethedev/gta-vi-caliber/blob/main/docs/ASSETS.md), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Ba nhân vật game trong game/assets/characters/coastal_residents, lần lượt npc_man, npc_woman và player, 3.168, 3.368 và 3.523 tam giác. Đã qua tối ưu lưới.
- [MUSE, SkylarWJY và cộng sự](https://github.com/SkylarWJY/muse-infinity-openai-build-week/blob/main/docs/PROVENANCE.md), assets/characters/learner.glb, 37.659 tam giác, nguồn Tripo đa góc. Chỉ dùng bản cục bộ để đánh giá.
- Chỉnh tư thế bằng xương vai, hạ hai tay về khoảng 12° so với phương đứng. Dùng một ảnh trực giao PNG 448×672 có alpha cho mỗi nhân vật, không cung cấp góc khác, không gọi Gemma hay tách nền. Khung ảnh đầu vào có lề do tính cả đối tượng hỗ trợ. Kiểm tra hai phiên bản nhận cùng byte ảnh. Tái dựng 400.000 tam giác mỗi GLB. Đây là bài thử từ ảnh render đã tách nền, có thể dễ hơn ảnh chụp thật.
- Để chấm, chỉ tính mesh hiển thị. Căn giữa hộp bao, chuẩn hóa theo chiều cao, không tối ưu tư thế sau dựng. Blender 5.3.1 Cycles 2 mẫu, AgX, ánh sáng và camera đồng nhất. Chấm 35% F1 hai chiều tại khoảng cách 1,5% chiều cao trên các điểm bề mặt đầu tiên nhìn thấy từ tám hướng. Cộng 35% IoU đường bao alpha >127 và 30% tỷ lệ điểm ảnh ΔE76 ≤18 trong vùng giao sau lọc Gaussian 3×3. Hai chỉ số ảnh lấy trung bình bốn hướng 0°, 90°, 180°, 270° ở 320×480. Mỗi nhân vật có trọng số như nhau. Trọng số và ngưỡng là lựa chọn kỹ thuật nội bộ. Sai số render nhỏ có thể ảnh hưởng thứ hạng sát nhau. Không có chỉ số riêng cho mắt, ngón tay hay nếp vải.
- Dữ liệu thô trong services/engine-api/workspace/exports/v6.1/compare/comparison.json có F1 tại ngưỡng 1% và 2% để kiểm độ nhạy. Lượt đầu chỉ sửa áo dài và tóc đạt 67,81. Lượt hai thêm đo thân áo và suy màu theo độ cao đạt 72,44. Lượt cuối bổ sung kiểm tra gáy khi thiếu mô tả tóc.

## Thay đổi và kiểm tra hồi quy

- Sửa thứ tự lớp lưng và đai, bo vai, chia lọn tóc, nội suy chi tiết vải. Với quần áo rời, dùng khoảng trống hai bên thân để đo rộng áo, giảm gấu phồng, dùng màu cắt bỏ 20% giá trị hai đầu theo từng dòng UV cho vùng khuất và giữ cờ suy đoán. Chỉ dùng thông tin ảnh chính diện khi sinh mesh. Không ghi đè mô tả tóc Gemma.
- Trên bốn ảnh nội bộ dùng lại mô tả Gemma cục bộ của V6.0. Số tia có đai chìm trong áo giảm từ 630 xuống 0 trên 13.284 tia ở giữa lưng khi đứng yên. Chỉ kiểm cửa sổ 81×41 ở trung tâm đai. Chưa xác nhận hết xuyên lớp khi cử động. Mỗi GLB có 400.000 tam giác, 53 xương. Tám bàn tay kín theo phép đếm cạnh, Euler 2 và 16 xương có trọng số mỗi tay. Chưa xác nhận chất lượng giải phẫu bằng điểm này.
- IoU chính diện nội bộ ở ngưỡng 16 thay đổi từ 96,25 đến 95,92% với áo trắng, 90,73 đến 90,68% với thư sinh, 93,69 đến 93,70% với áo đỏ và 85,97 đến 85,64% với lữ khách. Không dùng các số này làm điểm Tripo.

## Bước tiếp theo

1. Khớp độ dày thân, vai, khuỷu và cổ tay theo tiết diện và khớp giải phẫu. Player còn sai dáng cánh tay và thể tích hông. Kiểm tra góc ngang trước khi tăng mật độ lưới.
2. Phân biệt gấu áo, quần, da và giày theo biên vật liệu. Màu trung bình theo hàng vẫn gây sọc và không phục hồi được hoa văn phía sau. Chỉ lan họa tiết khi đủ bằng chứng, giữ nhãn suy đoán.
3. Tách kiểm tra khuôn mặt, bàn tay ở ảnh cận và khi chuyển động. Chấm mù thẩm mỹ trên bộ ảnh mới, bổ sung áo nhiều lớp, góc nghiêng và vật che. Giữ cố định bộ đo trước khi mở tập mới.

## Chạy lại tại thư mục dự án

Dùng thư mục compare đã lưu cùng ảnh đầu vào, GLB tham chiếu và worker V6.0 đóng băng. Sau npm run build, chạy python benchmarks/publish_v61.py rồi sao chép compare/v60benchmark.js vào apps/web-studio/dist/assets khi cần dựng lại V6.0. Dùng máy chủ tĩnh tại 127.0.0.1:5199 ở thư mục dist. Chạy node benchmarks/ai_batch.mjs với từng đường dẫn compare/old và compare/new. Chạy Blender nền với --python benchmarks/tripo_reference.py -- và lần lượt đường dẫn compare, compare/old, compare/new. Chạy python benchmarks/tripo_score.py với đường dẫn compare rồi python benchmarks/publish_v61.py. Không gửi ảnh ra mạng.
