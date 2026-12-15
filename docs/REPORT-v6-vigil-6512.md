# Vigil Engine V6.5.12 · Chuyển động từng lớp áo dài

V6.5.11 đã có các mesh và ngân sách tam giác riêng nhưng nhiều đỉnh nhận cùng trọng số từ chân. Khi gập gối, vạt áo và lớp lót bị kéo theo bắp chân. Có giao nhau ngay cả tại đai lúc đứng yên.

- [x] Tạo 16 hàng điều khiển trước và sau cho mỗi nhóm gồm váy trong, vạt trước, lót và tà ngoài. Mỗi nhóm có 32 khớp riêng. Đường may đi theo lớp tương ứng.
- [x] Ước lượng vùng chân và giày chiếm chỗ ở mỗi mốc, giữ khoảng hở từ trong ra ngoài, thêm độ trễ và độ xòe khác nhau. Thu phần neo dưới đai và tăng khoảng trống khi hai chân đứng rộng.
- [x] Xuất chuyển động vào GLB, giữ nguyên số tam giác. Mẫu một triệu tam giác có 183 khớp. Cần dựng lại hoặc cập nhật rig cho các GLB cũ.
- [x] Kiểm tra TypeScript, các bài kiểm tra lưới và vòng lặp, xem trong Chrome, đo bằng Blender. Video, model và ảnh cá nhân giữ trên máy.
- [ ] Chưa xử lý mọi lớp áo thân trên, va chạm tay áo, tự xuyên trong một mesh, clip bên ngoài hoặc mọi tư thế chuyển tiếp. Mẫu quần không dùng hệ váy dài. Khi nâng gối cao, vải vẫn có thể phồng rộng vì dùng chung vùng bao hai chân.

## Đối chiếu trên cùng mẫu một triệu tam giác

| Động tác | Vải với vải cũ | Vải với vải mới | Vải với chân và ủng cũ | Vải với chân và ủng mới |
|---|---:|---:|---:|---:|
| Đi bộ | 355.645 | 0 | 13.597 | 0 |
| Chạy bộ | 646.883 | 0 | 53.530 | 0 |
| Leo trèo | 716.939 | 0 | 24.617 | 0 |
| Ngồi xổm | 547.310 | 0 | 12.015 | 0 |

![Đối chiếu chuyển động](benchmarks/v6.5.12-cloth.png)

Tổng số cặp tam giác giao nhau theo từng tư thế, tính lặp nếu cùng một cặp chạm nhau ở nhiều thời điểm. Kiểm tra 40 mốc và 40 điểm giữa của mỗi clip. Tư thế nghỉ giảm từ 3.955 cặp vải giao nhau xuống 0. Với mẫu đen kiểm 320 tư thế, mẫu ngọc và nam áo trắng kiểm 160 tư thế mỗi mẫu, không tìm thấy giao nhau trong phạm vi đo sau hiệu chỉnh. Mẫu quần được dựng để kiểm tra nhánh không dùng váy. Không suy rộng kết quả sang mọi hình thể hay hoạt ảnh.

Chạy lại bằng `blender -b --factory-startup --python-exit-code 1 -P benchmarks/cloth_motion_audit.py -- 0.5 old.glb new.glb`. Công cụ dành cho GLB xuất từ Vigil với bốn clip có 41 mốc tính cả mốc lặp. Kiểm tra giữa các mesh chính ở lưới đầy đủ, bỏ qua đường may, phụ kiện và đế rời. Bản này thay chuyển động, không chấm lại Tripo4 tĩnh.
