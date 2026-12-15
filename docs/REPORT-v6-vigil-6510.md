# Vigil Engine V6.5.10 · Lưới trang phục và chuyển động

Trong Studio, chọn Vigil Offline, mở **Tam giác từng lớp vải** và nhập mục tiêu cho từng nhóm. Trường trống sẽ tự phân bổ. Các giá trị tùy chỉnh được giữ khi đổi preset. Chọn **Tự chia tất cả** để xóa chúng. Dựng lại để thay đổi lưới. Mẫu cũ có rig Vigil tương thích có thể thử thêm động tác ngay trên dòng thời gian. Các clip mới chỉ được đóng vào GLB khi dựng mới.

| Cấu hình | Tam giác cơ sở | Biên độ vải |
|---|---:|---:|
| Mượt | 240.000 | 75% |
| Cân bằng | 400.000 | 100% |
| Chi tiết | 720.000 | 100% |

Mục tiêu thay phần tự chia của cả nhóm, gồm hai bên nếu có. Có thể nhập vượt 500K. Lưới gốc, số cạnh dùng chung, RAM và dung lượng GLB giới hạn kết quả. Lớp không có trong mẫu sẽ bị bỏ qua. Biên độ chỉ điều chỉnh phần chuyển động phụ. Lưới dày hơn tăng chi phí hiển thị và không tự tăng FPS.

## Checklist

- [x] Tách ngân sách áo ngoài, áo trong, tay áo, tà ngoài, lớp lót, vạt trước, váy trong, quần và viền đai. Lưu số thực tế trong GLB.
- [x] Thử cùng một trang phục ở 240.000, 400.000 và 869.335 tam giác. Lần cuối đặt cơ sở 720.000 cùng ba mục tiêu. Tà ngoài đạt 120.000, tay áo 90.000, lót 45.000.
- [x] Đưa chuyển động hông, đầu gối và gấu váy vào các clip. Đường may theo đúng lớp. Tay áo rủ có thêm khớp bù xoay cẳng tay. Các mẫu thử dùng 53–55 khớp.
- [x] Kiểm tra clip đi, chạy, leo tại chỗ và ngồi xổm trong Chrome. Giữ đứng nghỉ và nắm tay trên rig có ngón. Kiểm tra vòng lặp, trọng số, tải ngoại tuyến và mở GLB cũ. Studio khởi động trống sau khi bỏ mẫu mặc định.
- [x] Đối chiếu 4 mẫu Tripo, 4 bộ trang phục riêng và nam áo trắng ở 400K. Render tĩnh bằng Blender. Kiểm tra chuyển động sau chỉnh trọng số bằng Chrome. Dữ liệu riêng giữ trên máy.
- [ ] Chưa có giải va chạm vải theo từng khung hình, khóa bàn chân với sàn hay bám tay vào thang. Gập sâu có thể xuyên lớp. Chưa đo FPS trên nhiều cấu hình.

## Tổng kết

Tripo4 tĩnh giữ 81,26/100 so với V6.5.9. Bề mặt 80,98, đường bao 84,99 và màu 77,25. Điểm này đo độ khớp bốn mẫu cùng góc ở tư thế chuẩn. Chất lượng chuyển động cần đánh giá riêng.

![Điểm theo phiên bản](benchmarks/v6.5.10-scores.png)

![Player trước và sau](benchmarks/v6.5.10-player.png)

![Player hai góc nghiêng](benchmarks/v6.5.10-profile.png)

Player · iamlukethedev et al. · CC BY 4.0 · Chỉnh tư thế, render và tái dựng · https://github.com/iamlukethedev/gta-vi-caliber
