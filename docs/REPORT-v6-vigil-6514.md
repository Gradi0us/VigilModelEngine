# Vigil Engine V6.5.14 · Tóc khi chạy và chuyển động toàn thân

![So sánh đường điều khiển tóc và sai lệch cổ chân](benchmarks/v6.5.14-flow.png)

## Checklist

- [x] Tóc dài từ 13 lên 51 lọn, ba lớp, thuôn và lệch ngọn. Rút phần lõi về gáy. Từ 6 × 13 lên 16 × 17 điểm điều khiển tính cả lõi. Tăng mật độ lấy mẫu, dùng độ trễ dọc lọn, lực gió theo động tác, lọc biên va chạm theo thời gian.
- [x] Thêm IK hai đoạn cho chân trụ khi đi và chạy. Bù góc cổ chân, ngực, cổ và đầu.
- [x] Tăng từ ba lên sáu kênh biến dạng mặt quét được bằng cách thêm nâng má, khóe môi và nheo mắt.
- [x] Trong Studio, thêm mô phỏng bước cố định 1/120 giây cho tóc, phụ kiện có xương và bốn lớp váy dài. XPBD một chiều theo từng hàng ở mặt trước và sau mỗi lớp, có ràng buộc thứ tự độ dịch chuyển ra ngoài. Không giới hạn FPS. GLB dùng độc lập chỉ mang theo phần chuyển động tính trước.
- [x] Dựng lại bốn mẫu Costume4 và mẫu nam áo trắng. Kiểm tra TypeScript, 25 bài Node, 25 bài Python và các kênh GLB. Chrome trên RX 6600M phát thử nhảy và chạy. Giữ ảnh, model và video đối chiếu riêng trên máy.

## Đo trên mẫu lam bạc

Mẫu một triệu tam giác có 461 xương và 7 clip. Đo sai lệch RMS của vị trí cổ chân theo trục trước sau so với đường đi đều nối hai đầu pha chống chân. Lấy 21 mốc mỗi chân. Đây là phép đo trên clip tại chỗ. Độ trượt thực tế còn tùy tốc độ di chuyển trong game.

| Phép đo | V6.5.13 | V6.5.14 |
|---|---:|---:|
| Đi bộ | 26,84 mm | 4,35 mm |
| Chạy | 54,06 mm | 6,74 mm |
| Tóc dài giao lưng và trang phục, 100 tư thế | 0 | 0 |
| Váy giao chân hoặc giữa các lớp được kiểm, 100 tư thế | 0 | 0 |
| Tay áo giao thân và áo khi chạy, 8 tư thế | 6.871 | 6.871 |

Dùng `node benchmarks/stance6514.mjs old.glb new.glb` và `node benchmarks/verify_secondary.mjs new.glb`. Với Blender dùng `blender -b --factory-startup --python-exit-code 1 -P benchmarks/cloth_motion_audit.py -- 2 new.glb --hair`. Bỏ `--hair` để đo váy, dùng bước 5 và `--sleeves` để đo tay áo. Đã sửa phép đo để nội suy theo thời gian của từng kênh. Blender đo GLB, chưa tính phần mô phỏng thêm của Studio. Đếm cặp tam giác có thể lặp và gồm cả đường may.

## Tổng kết và giới hạn

Tóc có ngọn tách rõ và bay ra sau nhiều hơn. Chân di chuyển đều hơn trong pha trụ. Hình công khai minh họa độ dịch chuyển của các nhóm xương theo chiều sâu, cùng góc và cùng pha chạy. Bản render đối chiếu từ ảnh riêng chỉ có trong trình xem cục bộ.

Còn giao nhau ở tay áo. Chưa mô phỏng tự va chạm từng sợi, từng tam giác vải, IK tay bám vật hay tiếp xúc địa hình. Phụ kiện chỉ có trên texture vẫn dính vào áo. Các biểu cảm còn phụ thuộc chất lượng mốc mặt. Cần dựng lại mẫu cũ để có lưới và xương mới.
