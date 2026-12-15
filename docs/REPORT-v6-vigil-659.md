# Vigil Engine V6.5.9 · Bảo vệ màu, tách tay áo và phục hồi tà sau

Bản thử nghiệm desktop, dùng lại hồ sơ vùng và chiều sâu của V6.5.8 để cô lập tác động của các thay đổi. Tái dựng chín GLB ở mức 400.000 tam giác và render Blender từ bốn hướng. Ảnh, GLB và dữ liệu riêng được giữ cục bộ.

## Kết quả

Tripo4 tăng từ 81,1871 lên 81,2641/100. Điểm màu chính diện tăng từ 91,0211 lên 92,4716, màu phía sau giảm từ 79,5781 xuống 79,1046. Điểm màu chung tăng từ 76,9946 lên 77,2512. Bề mặt và đường bao giữ 80,9819 và 84,9860. Mục tiêu 90 điểm chưa đạt.

Lượt đầu đạt 79,0130 điểm khi áp dụng thể tích hông mới cho mọi bộ quần áo. Đã giới hạn thay đổi này cho áo thắt nút có vạt dài, yêu cầu dấu hiệu bổ sung khi tách tay và dựng lại cả bốn mẫu tham chiếu.

| Mẫu riêng | IoU chính diện V6.5.8 | V6.5.9 |
|---|---:|---:|
| Hắc bào | 87,15% | 87,15% |
| Võ phục vàng | 90,86% | 91,49% |
| Lam y | 93,52% | 93,52% |
| Bạch ngọc | 88,25% | 88,25% |
| Trung bình bốn mẫu | 89,945% | 90,1025% |

IoU đo đường bao sau căn giữa và chuẩn hóa chiều cao. Mốc 90% IoU không tương đương mục tiêu 90 điểm Tripo4. Trên võ phục vàng, mức nhảy độ sáng trung bình lớn nhất giữa hai hàng trong dải hông phía sau giảm từ 0,0394 xuống 0,0375 trên thang 0–1. Phép đo này cũng nhạy với đường viền trang phục.

## Checklist

- [x] Lưu các mẫu màu đã chiếu vào UV và kiểm tra lại sau khi điền vải, chuyển hoa văn. Bảo vệ ô có dữ liệu quan sát khi chạy AI. Có 221 bản ghi kiểm tra UV trên chín mẫu. Kiểm tra này bắt đầu sau nội suy và lọc vật liệu. Ánh sáng, góc chiếu, lọc màu và thay đổi hình học vẫn có thể làm ảnh render khác ảnh đầu vào.
- [x] Dùng chuỗi nhãn da và vải dọc cánh tay, kết hợp màu và ranh giới. Yêu cầu thêm dấu hiệu về vị trí gấu tay hoặc dải quấn trước khi thay đổi khớp. Võ phục vàng có hai cẳng tay, hai tay áo và hai dải quấn cổ tay riêng. Nới mép áo và điều chỉnh phần vai tại vị trí phát hiện tay ngắn.
- [x] Chỉnh độ cong phía sau hông và đùi. Trên áo thắt nút có đủ dấu hiệu vạt dài, nối dài tà sau theo chiều dài vạt trước và thu phần đầu ống quần. Đây là phần suy đoán. Đường cắt ngang hông được che, vẫn còn khe bên sườn và mép vai chưa tự nhiên.
- [x] Chạy LaMa và MI-GAN cục bộ, tạm che hai dải cạnh vùng cần điền. Chọn MI-GAN nếu sai số tuyệt đối trung bình trên dải thử thấp hơn LaMa trên 0,05 mức RGB. Chỉ ghi vào vùng yêu cầu. Ở lượt đầu MI-GAN được chọn trên tà áo Learner. Sau khi giới hạn thay đổi hình học, LaMa được chọn cho cả 18 mảnh. Vải xung quanh có thể đã được ước lượng. Chưa có bằng chứng MI-GAN mạnh hơn toàn diện.
- [x] Giữ kiểm tra tám góc và hoàn tác sửa xuyên vải nếu không giảm số vùng nghi lỗi hoặc làm thay đổi đường bao chính diện. Khôi phục màu UV được bảo vệ nếu phát hiện ghi đè. Khoảng hở trung vị giữa tà áo và lớp lót trên ba mẫu có cặp tương ứng giữ nguyên ở 17,02, 17,47 và 17,63 mm.
- [ ] Chưa có cơ chế bảo đảm mọi chỉnh sửa hình học đều tăng chất lượng ở mọi góc. Chưa biết hoa văn thật của mặt khuất. Các vùng không đủ bằng chứng vẫn có thể dùng chung một lưới. Chưa đánh giá va chạm khi chuyển động.

## Tái lập

Cài trọng số một lần bằng `python scripts/install_migan.py`, `python scripts/install_lama.py` và `python scripts/install_clothes.py`. Mã kiểm tra SHA-256 trước khi chạy. Đầu vào không được gửi đến dịch vụ sinh ảnh bên ngoài. Khi thiếu MI-GAN, bước phục hồi dùng LaMa.

Kiểm tra TypeScript, 23 ca Node và 25 ca Python. Sau khi có các thư mục render cục bộ, dùng `python benchmarks/bench659.py OLD_ROOT NEW_ROOT` cho từng bộ, `python -X utf8 benchmarks/audit65.py --659` và `node scripts/version-chart.mjs --renders`. Các thử nghiệm vạt sau và dải quấn sử dụng bản dựng bổ sung cho võ phục vàng. Những mẫu không kích hoạt hai nhánh này giữ lượt dựng trước đó.

![Điểm Tripo4](benchmarks/v6.5.9-scores.png)
![Player](benchmarks/v6.5.9-player.png)
![Hai góc nghiêng](benchmarks/v6.5.9-profile.png)
