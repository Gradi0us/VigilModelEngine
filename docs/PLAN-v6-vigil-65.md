# Vigil Engine V6.5 · Hai model Large trên GPU và độ chính xác theo vùng

15/12/2026 · [Kết quả V6.4](REPORT-v6-vigil-64.md). Chỉ tập trung desktop offline. Các ngưỡng dưới đây là đề xuất để nghiệm thu.

## Bài học cần áp dụng

1. V3 Mono Large đạt sai số 1,091% chiều cao trên bảy ảnh. Trung bình V2 Large và V3 Mono Large đạt 1,117%. Cần đo độ tin cậy từng vùng trước khi ghép. [Bài đo đầu vào](REPORT-v6-vigil-depth64.md).
2. Điểm tổng tăng khi dịch mắt cá theo chiều sâu. Điểm tay và lưng giảm dù thao tác này chỉ tác động chân. Chuẩn hóa hộp bao cả người có thể dịch gốc đo. Giữ phép đo cũ và bổ sung phép đo theo hệ tọa độ thân cố định để phân biệt sai lệch căn chỉnh với lỗi thật.
3. Tách riêng ba tiêu chí của tay gồm hình dáng tĩnh, thể tích khi gập và vị trí đầu ngón. Hai tiêu chí cuối cần clip có chuẩn giải phẫu. Thể tích tốt vẫn có thể đi kèm xuyên ngón.

## P0 · Chạy V2 Large và V3 Mono Large trên Radeon RX 6600M

- [ ] Tạo môi trường runtime GPU riêng, giữ bản CPU hiện tại để đối chứng. Đóng băng trọng số theo revision trong desktop_depth.py. Xuất từng mạng sang ONNX từ bản đã kiểm tra, kiểm shape, chuẩn hóa ảnh, thứ tự kênh, nội suy và phép đổi V3 sang nghịch đảo. Giữ phép tính chuẩn hóa ở FP32, thử FP16 sau khi đối chiếu FP32.
- [ ] Thử [ONNX Runtime DirectML](https://onnxruntime.ai/docs/execution-providers/DirectML-ExecutionProvider.html) trên Windows. Xác nhận đúng adapter AMD, tránh adapter màn hình ảo. Với DirectML đặt ORT_SEQUENTIAL và tắt memory pattern. Tách phiên cho từng mạng. Nếu op không hỗ trợ, ghi tên và tỷ lệ thời gian chạy CPU trong [bản ghi thực thi](https://onnxruntime.ai/docs/performance/tune-performance/profiling-tools.html).
- [ ] Chạy cả hai model trên GPU lần lượt cho cùng ảnh. Đo VRAM đỉnh trước khi thử giữ cả hai phiên trong bộ nhớ. Khi thiếu VRAM, giải phóng từng phiên rồi thử lại. Ghi rõ trường hợp dùng CPU. Không gắn nhãn GPU chỉ dựa trên tên provider.
- [ ] Lưu thời gian nạp, suy luận nóng/lạnh, p50/p95, RAM, VRAM và lỗi từng vùng trên cùng đầu vào. Yêu cầu mỗi mạng có bằng chứng chạy GPU, không tràn bộ nhớ trong 20 lượt và sai lệch bản đồ đã chuẩn hóa so với CPU dưới 0,5% trung bình. Đo thêm thời gian từ ảnh đến GLB có Gemma.
- [ ] Cho chọn CPU, GPU đơn và GPU kép. V2 Large ghi [CC BY-NC 4.0](https://huggingface.co/depth-anything/Depth-Anything-V2-Large-hf). Tách tùy chọn nghiên cứu và xác minh quyền dùng trước khi phát hành thương mại. [V3 Mono Large](https://huggingface.co/depth-anything/DA3MONO-LARGE) là phương án đơn hiện tại.

## P1 · Ghép theo vùng, kiểm trên GLB

- [ ] Căn chỉnh hai bản đồ trong mặt nạ, đo nhất quán khi lật ngang, biên che khuất và ổn định đa tỉ lệ. Đánh trọng số riêng cho mặt, ngón, tay áo, lưng và chân. Loại điểm cận biên không tin cậy. Mặt khuất luôn đánh dấu suy đoán.
- [ ] So bốn cấu hình V3 đơn, V2 đơn, ghép 50/50, ghép thích ứng. Chốt trước danh sách nhân vật mới có nguồn khác bộ Blender cũ. Chỉ đổi mặc định khi giảm sai số trên tập mới và tăng chất lượng GLB. Giữ V3 đơn làm phương án dự phòng.
- [ ] Ổn định độ sâu trên toàn thân trước khi tinh chỉnh nếp vải. Kiểm vị trí cổ tay so với khuỷu, độ dày lưng, xuyên lớp vai/cổ/nách và vị trí chân khi đi. Xử lý lỗi tay áo màu 06, biến thể 04 và Learner bằng điều kiện hình học chung.
- [ ] Fit từng ngón theo khớp, đo xuyên đốt và sai số đầu ngón so với tư thế chuẩn, giữ thể tích ≥98% và độ giãn <1,92. Đo riêng mặt dưới 64 px và mặt rõ, thử khép mí và mở môi, chấm mù năm góc đất sét và PBR.
- [ ] Mục tiêu kiểm tra lại trên cùng bộ Tripo gồm tay ≥66,43, lưng ≥67,23, màu ≥78,12 và điểm tổng vượt 81,38. Trên 12 mẫu màu giữ nhóm ngắn tay ≥86,61 và màu ≥78,57. Công bố từng ca giảm, đặc biệt sai khác trên 1 điểm.

## P2 · Phát hành

- [ ] Tách kết quả CPU/GPU, ghi cấu hình và mã băm. Cập nhật biểu đồ, ảnh cùng góc, checklist, báo cáo, GitHub Release và kiểm tra lại tệp tải về. Không đưa ảnh cá nhân, trọng số hoặc workspace lên GitHub. Mục tiêu dài hạn trên 90/100 còn cần kiểm chứng trên nhiều ảnh thật độc lập.
