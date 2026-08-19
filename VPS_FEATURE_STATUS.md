# VieGrand VPS integration status

App UI lấy dữ liệu từ các dịch vụ đang chạy trên VPS Windows. Firebase, push notification và luồng liên kết người thân/private key đã được loại khỏi app.

## Đã kết nối

- Supabase Auth: đăng ký/đăng nhập email + mật khẩu đơn giản.
- Admin API: `https://admin.viegrand.site/api/admin/*`.
- Voice backend: `https://chat.viegrand.site`, WebSocket `/voice`.
- Home, hồ sơ, báo cáo huyết áp, chat, thuốc, nhắc nhở, safety check-in, liên hệ khẩn cấp và đo sức khỏe dùng dữ liệu VPS/Supabase khi tài khoản đã đăng nhập.

## Backend có dữ liệu/schema tương tự nhưng chưa có API app-facing

Qua kiểm tra database của container `viegrand-admin-api`, VPS có các nhóm bảng:

- Chat: `chat_rooms`, `chat_messages`, `chat_participants` — hiện API chỉ đọc phòng/tin nhắn và xóa tin nhắn admin; chưa có API gửi/tạo phòng cho app.
- Thuốc: `medications`, `medication_schedules`, `medication_logs` — có schema, chưa có route CRUD.
- An toàn/liên hệ: `emergency_contacts`, `emergency_events` — có schema, chưa có route app-facing.
- Chăm sóc/gia đình: `care_circles`, `care_invitations`, `care_members`, `contacts`, `friendships` — có schema nhưng UI liên kết đã bỏ theo yêu cầu và chưa có route dùng được.
- Premium: `premium_status` — có dữ liệu trạng thái, chưa có API mua/gia hạn; app chỉ giữ màn hình mock.
- Hồ sơ: `profiles` — admin API đọc được trong ngữ cảnh quản trị, chưa có API cập nhật hồ sơ/avatar cho app.

## Tình trạng từng nhóm chức năng

- Đăng ký/đăng nhập: dùng được qua Supabase Auth; không còn bắt buộc là admin VPS.
- Home/thời tiết: dùng được; tổng quan VPS chỉ hiện khi tài khoản có quyền admin.
- Hồ sơ: xem, sửa tên/số điện thoại và lưu avatar được qua bảng `profiles`.
- Báo cáo sức khỏe: đọc dữ liệu huyết áp, thuốc và lịch sử tuân thủ theo quyền RLS.
- Chat: tạo phòng, xem lịch sử và gửi tin nhắn được qua `chat_rooms`/`chat_messages`.
- Chụp ảnh máy đo: chụp/chọn ảnh, OCR Groq và ghi measurement lên VPS đã nối; model hiện dùng `qwen/qwen3.6-27b`.
- Voice: WebSocket kết nối được, nhận lệnh/text được; chưa có luồng audio realtime đầy đủ.
- Thuốc, nhắc nhở, điểm danh an toàn, liên hệ khẩn cấp: đã có thao tác đọc/ghi thật qua Supabase RLS.
- Camera đo huyết áp: dùng camera điện thoại chụp ảnh và OCR.
- Camera an ninh: đã có màn hình app người thân, service HLS Docker chạy video lặp vô hạn, schema camera và RLS cấp quyền xem. Còn cần nạp video, tạo DNS `camera.viegrand.site`, áp migration và tạo bản ghi camera trên VPS để xem được stream thật.
- Push notification: đã gỡ khỏi app; backend cũng chưa có notification API.
- Premium: mock giao diện, không gọi backend và không có thanh toán.
