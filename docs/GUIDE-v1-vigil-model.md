# Vigil Model · Desktop HQ

15/12/2026 · Thử nghiệm trên nền V6.3. Ưu tiên độ giống và hình học desktop, tạm hoãn tối ưu mobile.

## Dùng trên máy

Trong Studio chọn luồng dựng offline, bật **Vigil Model · Desktop HQ**, chọn ngân sách tam giác và tạo nhân vật. Cần chạy Engine API cùng phiên bản. Mặc định dùng 127.0.0.1 cổng 8787. Đặt VIGIL_ENGINE_PORT cho cả server và lúc build Studio nếu cần đổi cổng. Bản thử trên máy dùng 8789. Nạp JSON cũ sẽ dùng dữ liệu trong tệp, bỏ qua quét mới.

Studio gửi ảnh đến POST /api/vigil/profile của dịch vụ cục bộ, nhận hồ sơ theo SHA-256 ảnh. Worker tạo lưới và GLB. Bước xem lại bằng Gemma có thể phát sinh thêm lời gọi nội bộ. API profile riêng chỉ trả JSON. Có thể chạy từ gốc kho mã bằng lệnh sau.

```powershell
python services/engine-api/pipeline/analysis/vigil_model.py input.png profile.json
```

Dùng thêm `--cached previous.json` để đo ảnh hưởng của nhóm model mới với cùng dữ liệu Gemma. Chỉ dùng hồ sơ tin cậy của chính ảnh đó.

- [x] Gemma 4 E2B Vision phân tích trang phục. BiRefNet-lite và GFPGAN hỗ trợ tách người và phục hồi chân dung nếu có thể. MediaPipe chạy tại Studio.
- [x] YOLO26-seg và pose giới hạn vùng thân theo vai, hông và cổ tay. Bỏ qua khi nhiều người hoặc mốc yếu. DA2 Base với DA3 Small tùy chọn cung cấp độ sâu tương đối. Real-PLKSR 4x bổ sung tín hiệu tần số cao với vùng nhỏ tối đa 384 px.
- [x] Dùng tín hiệu cho normal và roughness của vải nhìn thấy trong vùng thân. Không dùng để tô albedo, thay đổi lưới, nhân bản hoa văn lưng hoặc sửa ngón tay. Khi thiếu chứng cứ thì giữ vật liệu ban đầu. Nếu thiếu Gemma, Studio có thể chuyển sang dựng cơ bản.
- [ ] MPFB2 và mô phỏng vải Blender vẫn ở luồng riêng. Cần đối chiếu tư thế, tỉ lệ cơ thể và chuyển trọng số xương trước khi đưa chúng vào worker.

## Đối chứng

Hai cặp GLB 400k dùng cùng hồ sơ nền. Chạy `python benchmarks/vigil_hq.py` sau khi có hai thư mục baseHQ và vigil trong workspace/exports/v6.3. Công cụ kiểm tra dữ liệu lưới và texture, tạo hq.html trong dist cục bộ.

| Mẫu | Bản đồ màu giữ nguyên | Normal map thay đổi | Điểm ảnh UV có tín hiệu |
|---|---:|---:|---:|
| Áo trắng | 41/41 | 15 | 52.591 |
| Player | 19/19 | 2 | 4.683 |

![Player bên trái V6.3, bên phải Desktop HQ](benchmarks/desktop-hq-player.png)

Player từ [iamlukethedev và cộng sự](https://github.com/iamlukethedev/gta-vi-caliber/blob/main/docs/ASSETS.md), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), đã chỉnh tư thế, dựng lại và render. Khác biệt thị giác nhẹ. Vai còn nhọn, biên da và tay áo còn lem. Số texel là phạm vi áp dụng. Chưa có điểm chất lượng mới. Lượt riêng dùng API từ đầu với Player đã chạy năm model bổ sung, BiRefNet và phục hồi mặt, xuất GLB 400k.

## Đóng gói về sau

1. Đóng gói một ứng dụng Vigil Model có lệnh tạo nhân vật, Studio, worker, dịch vụ loopback, runtime và các trọng số được phép phân phối. Tách phần cài trọng số khác. Ghi nguồn, phiên bản, băm SHA-256 và điều kiện sử dụng của từng thành phần. Không kèm trọng số trong kho mã.
2. Hiện cần VIGIL_WEIGHTS_DIR cho ONNX, YOLO và projector, VIGIL_GEMMA_DIR cho llama.cpp và GGUF, bộ nhớ đệm Hugging Face có DA2 Base, VIGIL_DA3_PY và VIGIL_DA3_MODEL cho DA3. Vẫn có đường dẫn dự phòng riêng máy. Cần kiểm thử bản cài trên máy sạch ngắt mạng trước khi gọi là bản độc lập.
3. Nếu cần một bộ trọng số riêng, chuẩn bị dữ liệu được phép huấn luyện, ảnh đa góc cùng hình học chuẩn và đánh giá trên nhân vật giữ kín. Huấn luyện từng tác vụ rồi thử chưng cất. Giữ Blender, xuất GLB và kiểm tra hình học dưới dạng công cụ.
