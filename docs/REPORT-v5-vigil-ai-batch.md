**Last Updated**: 2026-12-15 — Kiểm tra V5.6 trên ba ảnh ImageGen mới

# Khả năng dựng các kiểu trang phục khác nhau

Mở index.html trong services/engine-api/workspace/exports/v5.6-ai. Mỗi thư mục con có input.png, gemma.json, model.glb, meta.json, scores.json và bốn hình Blender. prompts.json lưu câu lệnh ImageGen tích hợp. Mỗi ảnh 1024 × 1536 dùng một lần phân tích Gemma 4 E2B cục bộ và GFPGAN riêng. Chrome chạy worker production với giữ nét mặt, ngân sách 60.000 tam giác. Blender 5.3.1 nhập GLB, kiểm tra các lưới hiển thị gắn với armature rồi render tư thế nghỉ. Chưa kiểm tra biến dạng khi đi bộ trên ba mẫu mới.

| Mẫu | IoU toàn thân | Tam giác | Lỗi thấy rõ |
|---|---:|---:|---|
| scholar | 77,37% | 58.528 | Thiếu tay rủ, chân dạng rộng, thêm vòng ngọc bên trái |
| lady | 77,95% | 60.040 | Mất ống loe, đai lặp, bàn tay sẫm, vượt 40 tam giác |
| traveler | 71,08% | 57.016 | Tóc ngắn thành búi dài, quần thành tà liền, hở da sau nách |

Đo hình chiếu chính diện theo khung bao ảnh đầu vào. Tách nền theo sai lệch RGB trung bình bình phương lấy căn so với màu nội suy từ hai mép. Giữ các thành phần lớn hơn 0,2% diện tích ảnh để tính cả giày tách khỏi gấu. Dùng ngưỡng 16 và kiểm tra lại với 10, 22. Khác phương pháp tách nền của mẫu 01, tránh suy diễn trực tiếp từ chênh lệch với mẫu 01. IoU không đo danh tính. Cả ba mẫu đều lấy được 478 mốc và có 23 xương.

## Ưu tiên sửa

1. gemma_details.py chỉ cho trường skirt hai lựa chọn pleated và smooth. generate.worker.ts chọn nhánh theo mặt và tỷ lệ khung, fitted/index.ts luôn gọi fittedRobe. Cần nhận diện quần qua khoảng âm dọc hai chân và dựng hai ống độc lập trước khi chiếu ảnh.
2. Gemma trả straight cho cả ba kiểu tay. fitted/limbs.ts dùng chung hình tay bó. Cần nhánh ống loe và mảnh vải rủ độc lập. Phân vùng da tay tránh lấy màu từ áo.
3. fitted/head.ts gắn trâm theo kiểu búi kể cả khi headpiece là none. Tách quyết định tóc và trang sức. Kiểm tra lại vị trí phụ kiện trước khi tạo lưới để hạn chế chi tiết lặp.

## Chạy lại

Giữ các ảnh gốc và hồ sơ tương ứng. Chạy npm run build, phục vụ apps/web-studio/dist trên 127.0.0.1:5199. Thay ROOT bằng thư mục v5.6-ai. Sao lưu kết quả trước khi chạy lại cùng thư mục.

```
node benchmarks/ai_batch.mjs ROOT
python benchmarks/ai_scores.py ROOT
blender -b --factory-startup --python-exit-code 1 --python benchmarks/ai_views.py -- ROOT
```

Các lệnh cập nhật lưới, số đo và ảnh render. Báo cáo HTML và nhận xét là bản chụp của lượt thử V5.6 này.
