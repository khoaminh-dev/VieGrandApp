# VieGrand verification

## Đã kiểm tra

- TypeScript: `npx tsc --noEmit` — đạt.
- ESLint: không có lỗi; chỉ còn cảnh báo hook/unused cũ.
- Web export: `npx expo export --platform web` — đạt, 43 route tĩnh.
- Firebase: đã gỡ khỏi source và dependency trực tiếp.
- Push notification: đã gỡ module, màn hình và package liên quan.
- Auth: đăng nhập/đăng ký dùng Supabase email + mật khẩu; không còn bắt buộc admin VPS.
- Premium: chỉ còn giao diện mock, không gọi API mua/gia hạn.
- Voice WebSocket: kết nối `/voice` trên VPS đã smoke-test thành công.
- OCR huyết áp: ảnh test Omron đã đọc đúng `140/88`, nhịp `70` bằng Groq vision `qwen/qwen3.6-27b`.
- Database migration VPS: các bảng `reminders`, `safety_checkin_settings`, `safety_checkins`, `camera_snapshots`, `stroke_risk_profiles` đã tạo và bật RLS.
- Chat/thuốc/hồ sơ/nhắc nhở/safety/liên hệ khẩn cấp: đã có UI thao tác thật qua Supabase RLS.

## Giới hạn theo backend hiện tại

- Báo cáo/chat là API admin-scoped nên tài khoản thường chỉ vào được phần UI chung; dữ liệu admin cần quyền VPS.
- Chat hiện chỉ đọc danh sách/phòng/lịch sử; gửi tin nhắn chưa có endpoint app-facing.
- Chụp ảnh máy đo, OCR và ghi measurement đã chạy qua Groq + bảng `health_measurement_sessions`.
- Camera đo huyết áp vẫn là camera điện thoại chụp ảnh → OCR. Camera an ninh đã có màn hình người thân, schema/RLS camera và compose HLS lặp video trong `camera-stream/`; cần nạp video, DNS và áp migration trên VPS để bật stream thật.
- Voice hiện dùng STT trên thiết bị + text pipeline VPS + TTS; chưa phải audio streaming hai chiều liên tục.

## Kết luận

App build được và đã bám các endpoint đang tồn tại trên VPS. Các tính năng thiếu API được giữ ở trạng thái chưa bật/mock để chờ backend contract tiếp theo.
