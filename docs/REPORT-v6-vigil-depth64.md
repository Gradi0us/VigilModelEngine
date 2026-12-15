# Vigil Engine V6.4 · Thử nghiệm độ sâu desktop

15/12/2026 · Mặc định thử DA3 Mono Large. Hai bản Large chạy nối tiếp cũng được thử. Không nâng mốc ổn định. [Dữ liệu từng mẫu](benchmarks/depth64.json)

![Độ sâu trên bảy mẫu](benchmarks/depth64.png)

| Cấu hình | Sai số trung bình theo chiều cao | Thay đổi tương đối |
|---|---:|---:|
| V6.3 HQ · DA2 Base + DA3 Small | 1,399% | Mốc |
| DA2 Large | 1,498% | Tăng 7,1% |
| DA2 Large + DA3 Mono Large | 1,117% | Giảm 20,1% |
| DA3 Mono Large | 1,091% | Giảm 22,0% |

- [x] Đã chạy CPU offline sau khi cài trọng số. Bốn mẫu Tripo công khai và ba mẫu Blender 00, 05, 08. Đã xem trước các nhân vật này. V3 Mono Large cải thiện 6/7 mẫu so với mốc. Man tăng lỗi từ 1,8792% lên 1,9756%.
- [x] Với mỗi ảnh trước 320 × 480, lấy bề mặt gần nhất trên lưới chiếu từ đám mây tám hướng trong tripo_reference.py. Loại viền mặt nạ 2 px, đảo độ sâu V3 sang nghịch đảo, chuẩn hóa theo phân vị 2–98% trên vùng người cho hai bản Large. Trung bình hai tín hiệu khi ghép. Căn chỉnh tỉ lệ dương hoặc bằng 0 và độ lệch riêng từng ảnh với bề mặt chuẩn, tính trung bình sai số tuyệt đối theo chiều cao. Bộ cũ giữ cách lọc nguyên gốc. Kết quả phụ thuộc cả tiền xử lý và độ phân giải. Chỉ dùng mặt nạ chuẩn cho bài đo, thực tế dùng YOLO.
- [x] Thử 4 GLB 400k tam giác, hai nhân vật và hai cấu hình Large, dùng lại hồ sơ Gemma để so công bằng. Cả bốn qua kiểm tra độ giãn gập tay. Trên áo trắng, V3 tác động 7.193 đỉnh tối đa 0,60 mm. Player có 4.176 đỉnh thay đổi tối đa 1,50 mm. Độ nổi này là ước lượng có giới hạn, chưa khôi phục phần khuất. Real-PLKSR chỉ bổ sung tín hiệu vật liệu.
- [x] Blender đo GLB Player bốn góc và tám hướng lấy mẫu hình học theo [phương pháp cũ](REPORT-v6-vigil-tripo.md). V6.3 HQ đạt 77,259, Dual 77,274 và V3 đạt 77,281. Chênh lệch nhỏ, chưa xác nhận ý nghĩa thị giác. Ảnh đầu vào khi dựng dùng lại bộ F, còn bài đo bản đồ độ sâu dùng ảnh trực tiếp từ bộ posed.
- [ ] Cần kiểm đủ GLB đa nhân vật, tiếp xúc giữa lớp áo khi chuyển động, hình khối vai và mặt khuất. Chưa cập nhật điểm tổng Tripo. Ưu tiên fit bề mặt theo từng lớp và hướng pháp tuyến thay vì tăng biên độ biến dạng đồng loạt.

![Player bên trái V6.3 HQ và bên phải V6.4 Mono Large](benchmarks/depth64-player.png)

Player từ [iamlukethedev và cộng sự](https://github.com/iamlukethedev/gta-vi-caliber/blob/main/docs/ASSETS.md), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), chỉnh tư thế, dựng lại và render. Nguồn khác theo [MUSE](https://github.com/SkylarWJY/muse-infinity-openai-build-week/blob/main/docs/PROVENANCE.md).

## Cài bổ sung trên desktop đã có V6.3 HQ

Dùng bản mã nguồn [Depth Anything 3](https://github.com/ByteDance-Seed/Depth-Anything-3) cố định trong workspace riêng. Tải một lần trên máy mới. [DA3 Mono Large](https://huggingface.co/depth-anything/DA3MONO-LARGE) ghi Apache-2.0. [DA2 Large](https://huggingface.co/depth-anything/Depth-Anything-V2-Large-hf) ghi CC BY-NC 4.0, chỉ thử phi thương mại. Không đóng gói lại trọng số. Vẫn cần kiểm tra các thành phần khác trước khi phân phối.

```powershell
$ws = 'services/engine-api/workspace'
git clone https://github.com/ByteDance-Seed/Depth-Anything-3.git "$ws/da3-src"
git -C "$ws/da3-src" checkout 3d835ec1a5802d64a8b8b15f817a1ab54809bfe4
python -m pip install --target "$ws/da3-lib" --no-deps omegaconf==2.3.0 antlr4-python3-runtime==4.9.3 einops==0.8.2 addict==2.4.0
python -c "from huggingface_hub import snapshot_download; snapshot_download('depth-anything/DA3MONO-LARGE',revision='f465978e618db8cc79c83b8bbf24964857db1875',allow_patterns=['*.json','*.safetensors'])"
# Tùy chọn khi thử V2 Large
python -c "from huggingface_hub import snapshot_download; snapshot_download('depth-anything/Depth-Anything-V2-Large-hf',revision='7581137eff8d4e94f6e796d3baea0e9fa79b22d2',allow_patterns=['*.json','*.safetensors'])"
```

VIGIL_DEPTH nhận v3 (mặc định), v2, dual hoặc base trước khi chạy server. Nếu thiếu model thì thử model còn lại trong chế độ dual, sau đó về bộ cũ. Kiểm tra vigilModel.models trong hồ sơ và depthTrial trong GLB. Studio dùng cổng cấu hình khi build, phiên thử Mono trên máy dùng 8791. Dùng ảnh gốc, JSON cũ không chứa trường mới.

Chạy python benchmarks/depth64.py với dữ liệu V6.3 và các model đã cài. Thư mục exports/v6.4 lưu tạm bản đồ theo tên mẫu. Khi đổi model hoặc ảnh hãy dùng thư mục kết quả mới để tránh tái sử dụng dữ liệu cũ. Chạy node scripts/depth-chart.mjs để tạo biểu đồ từ docs/benchmarks/depth64.json. Trang đối chiếu cục bộ dùng benchmarks/publish_depth64.py sau vigil_hq.py với hai thư mục dual và v3 đã có GLB.
