# AGENTS.md — Quy luật dự án Vigil Model Engine

**Project**: `Vigil Model Engine` (`D:\VigilModelEngine`) — Independent standalone repository.

## 1. Kiến trúc & Biên giới
- **UI Studio (`apps/web-studio`)**: React 19 + Tailwind v4 + Zustand + Three.js (`ModelViewportEngine`) + HTML5 Canvas 2D Timeline (`AnimationTimeline`). Không chạy inference nặng trên main thread; giao tiếp với `services/engine-api` qua REST + SSE.
- **Engine API (`services/engine-api`)**: Python `ThreadingHTTPServer` phục vụ cổng `8787`, chạy Local CV+Blender 5.3 pipeline (`pipeline/analysis` + `pipeline/blender`) và adapter cloud tùy chọn (`Hunyuan3D 2.1`, `TRELLIS.2`, `Tripo v3 API`, `Custom Endpoint`).
- **Tài liệu chuẩn hóa**: `docs/DESIGN-v1-vigil-model-engine-deep-research.md` là nguồn sự thật về ngân sách bone theo từng vùng (110 / 220 / 420 / 539 bones) và kiến trúc hybrid.

## 2. Quy tắc UI Brand (Vigil Dark Studio)
- Tuân thủ `.agents/rules/RULE-v1-vigil-model-design-system.md`.
- Không dùng gradient tím/hồng neon, không nhồi emoji vào nút bấm công cụ, luôn dùng `IBM Plex Sans` + `JetBrains Mono` (`tabular-nums`).

## 3. Quy tắc An toàn & Cô lập
- Không sửa các repo khác (`D:\AI\Mobile_Indle`, `D:\WebEdit`, `D:\Vivo`).
- Không commit secret, API key hoặc file build/workspace tạm.
- Không `git push` khi người dùng chưa yêu cầu.

## 4. Phát hành từng bản nâng cấp (15/12/2026)

Theo yêu cầu người dùng, mỗi bản nâng cấp đã kiểm thử cần đẩy lên GitHub cùng biểu đồ Vigil Engine, ảnh render đối chiếu cùng góc, checklist từng bước và tổng kết. Cập nhật README, giữ ảnh phiên bản cũ, gắn tag và kiểm tra GitHub Release. Dùng ảnh được phép công bố, giữ ảnh cá nhân và dữ liệu workspace trên máy. Xem docs/PLAN-v6-vigil-63.md mục 3.

## 5. Bộ kiểm thử trang phục riêng

Từ V6.5 RC2, khi đánh giá bản nâng cấp dựng người, chạy thêm cả bốn mẫu Costume4 theo [hướng dẫn](docs/GUIDE-v1-vigil-costume4.md). Giữ dữ liệu người dùng và kết quả của bộ này trên máy.
