# VieGrand VPS integration

Mobile UI dùng các Docker service đang chạy trên VPS Windows làm nguồn dữ liệu.

## Services

- Admin API: `https://admin.viegrand.site/api/admin/*`
- Supabase Auth/API: `https://api.viegrand.site`
- Voice backend: `https://chat.viegrand.site`
- Voice WebSocket: `wss://chat.viegrand.site/voice`

Auth trong app hiện là email + mật khẩu qua Supabase Auth. Admin API vẫn yêu cầu access token Supabase và quyền admin tương ứng.

## Read APIs hiện có

```text
GET /api/admin/me
GET /api/admin/health
GET /api/admin/overview
GET /api/admin/users
GET /api/admin/voice/sessions
GET /api/admin/conversations
GET /api/admin/health-measurements
GET /api/admin/chat/rooms
GET /api/admin/audit-logs

Voice WebSocket:
wss://chat.viegrand.site/voice
```

## Các API còn thiếu

Các luồng app-facing mới dùng trực tiếp Supabase REST/RLS trên VPS cho `profiles`, `health_measurement_sessions`, `chat_rooms`, `chat_messages`, `medications`, `medication_schedules`, `medication_logs`, `emergency_contacts` và các bảng mới `reminders`, `safety_checkin_settings`, `safety_checkins`, `camera_snapshots`, `stroke_risk_profiles`.

Camera đo huyết áp và camera an ninh là hai luồng riêng. Camera đo huyết áp vẫn chụp ảnh trên điện thoại để OCR. Camera an ninh dùng service HLS trong `camera-stream/`, phát video trên VPS theo thời gian thực và lặp vô hạn. App người thân xem qua `/camera-monitor`.

## Camera an ninh

- Stream hostname dự kiến: `https://camera.viegrand.site/<camera-path>/index.m3u8`.
- Video chỉ lưu trong `C:/sankit/apps/viegrand-camera-stream/videos`, không đưa lên GitHub.
- Bảng `security_cameras` lưu tên, HLS URL và quyền sở hữu; `security_camera_viewers` cấp quyền xem cho tài khoản người thân.
- Cần tạo DNS `camera.viegrand.site` trỏ về VPS trước khi mở stream production.

## Local configuration

Copy `.env.example` thành `.env` khi cần đổi môi trường:

```env
EXPO_PUBLIC_SUPABASE_URL=https://api.viegrand.site
EXPO_PUBLIC_SUPABASE_ANON_KEY=
EXPO_PUBLIC_VPS_API_URL=https://admin.viegrand.site
```
