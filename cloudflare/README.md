# GDTG trên Cloudflare Workers (+ Pages)

Trang tĩnh để trên **Cloudflare Pages** (thư mục `cloudflare/pages/`), còn WebSocket chạy trên **Worker** với một **Durable Object** giữ phòng. Giao thức giữa client và Worker giữ nguyên như `server.js` (Node), nên client hiện tại dùng lại được — chỉ cần trỏ tới endpoint `wss://...` của Worker.

## Kiến trúc

```
Trình duyệt ──https──> Cloudflare Pages (index.html, assets/)   [tĩnh]
Trình duyệt ──wss────> Worker gdtg-ws (/ws)
                         └─> Durable Object RoomHub (một instance "gdtg-rooms")
                               giữ + lưu bền toàn bộ phòng trong DO storage
```

- Phòng được lưu vào DO storage sau mỗi thao tác: Worker khởi động lại **không mất phòng** (khác `server.js` chạy Node, mất phòng khi restart). Phòng trống quá 24 giờ được dọn bởi alarm của DO.
- Một Durable Object cho toàn bộ phòng: đủ cho test và vận hành nhỏ. Muốn mở rộng theo từng phòng thì tách DO theo mã phòng sau này.
- Worker chỉ phục vụ `/ws` và `/healthz`; các đường khác trả 404.

## Deploy Worker

Cần tài khoản Cloudflare và công cụ `wrangler` (chạy bằng `npx`, không cần cài sẵn). Lệnh chạy ở **gốc repo** (nơi có `wrangler.toml`):

```bash
npx wrangler login     # mở trình duyệt, đăng nhập Cloudflare (lần đầu, khi chạy bằng máy tính)
npx wrangler deploy
```

Qua dashboard Cloudflare (Workers Builds nối GitHub): chọn repo này, **Build command để trống**, giữ nguyên lệnh deploy mặc định `npx wrangler deploy` rồi bấm Deploy — `wrangler.toml` ở gốc repo sẽ được tự nhận.

Xong sẽ nhận URL kiểu `https://gdtg-ws.<tài-khoản>.workers.dev`, endpoint WebSocket là:

```
wss://gdtg-ws.<tài-khoản>.workers.dev/ws
```

Kiểm tra nhanh: mở `https://gdtg-ws.<tài-khoản>.workers.dev/healthz` phải thấy `{"ok":true,"rooms":...}`.

## Nối trang web với Worker

Hai cách (chọn một):

1. **Nhanh để test:** thêm tham số vào URL trang, ví dụ
   `https://gdtg.pages.dev/?ws=wss://gdtg-ws.<tài-khoản>.workers.dev/ws`
   (cả hai bên cùng dùng URL có tham số này, hoặc dùng link mời `?room=...` kèm `ws`).
2. **Cố định (đang dùng):** thẻ meta trong `cloudflare/pages/index.html`:
   `<meta name="gdtg-ws-url" content="wss://gdtg.nhatanhngo627.workers.dev/ws">`
   muốn đổi máy chủ thì sửa thẻ meta rồi upload lại Pages.

## Đưa trang lên Cloudflare Pages — kéo-thả, không cần GitHub

1. Vào dashboard Cloudflare → **Workers & Pages** → **Create** → tab **Pages** → **Upload assets**.
2. Đặt tên project (ví dụ `gdtg`) → chuôi tên miền sẽ là `https://gdtg.pages.dev` (mỗi tài khoản có đuôi riêng).
3. Kéo-thả **toàn bộ thư mục `cloudflare/pages/`** (hoặc file zip đã đóng gói sẵn trong thư mục gốc của bản copy này) vào ô upload → **Deploy site**.

Thư mục `cloudflare/pages/` chỉ chứa phần web tĩnh (`index.html`, `assets/`, `favicon.svg`) — không chứa mã Worker/Node. Sửa web sau này: sửa trong thư mục đó rồi upload lại (Pages → Deployments → Create new deployment), hoặc nối repo Git nếu muốn tự động hoá.

## Đăng nhập, quay lại phòng & chống robot

Worker có sẵn các đầu mối HTTP (trang trên Pages gọi sang, đã mở CORS cho `Authorization`):

| Đầu mối | Việc |
| --- | --- |
| `GET /auth/config` | Trạng thái tính năng: `captchaSiteKey`, nhà cung cấp OAuth nào đang bật |
| `POST /auth/register` | Đăng ký email/mật khẩu (mật khẩu ≥ 8 ký tự, băm PBKDF2-SHA256 100k vòng) → trả phiên |
| `POST /auth/login` | Đăng nhập → trả phiên (30 ngày) |
| `GET /auth/me` | Thông tin tài khoản từ `Authorization: Bearer <token>` |
| `POST /auth/logout` | Thu hồi phiên |
| `GET /rooms/mine` | Danh sách phòng gắn với tài khoản (để quay lại phòng) |
| `GET /auth/google`, `/auth/facebook` + `/callback` | Luồng OAuth (chỉ khi đã cấu hình khoá) |

Qua WebSocket, client đã đăng nhập gửi `{type:"auth", token}` ngay sau khi nối: phòng tạo/vào lúc này được gắn với tài khoản, để sau đó client dùng `{type:"resumeUser", code}` quay lại phòng từ trình duyệt/thiết bị khác (kể cả sau khi Worker khởi động lại).

### Bật Turnstile (xác minh không phải robot)

1. Dashboard Cloudflare → **Turnstile** → Add site → thêm domain `gdtg.pages.dev` (đổi theo tên project Pages của bạn) và `localhost` nếu test cục bộ.
2. Lấy **Site Key** đặt vào biến `TURNSTILE_SITE_KEY`, **Secret Key** đặt vào secret `TURNSTILE_SECRET_KEY` của Worker (Settings → Variables and Secrets).
3. Phải đặt **cả hai** khóa cùng lúc: chưa cấu hình gì thì Turnstile tự tắt (vẫn đăng nhập bình thường, tiện cho phát triển); đã đặt site key mà thiếu secret thì đăng nhập bị chặn (fail-closed) cho đến khi đặt đủ secret.

### Bật Google / Facebook

Tạo ứng dụng OAuth ở Google Cloud Console / developers.facebook.com, đặt biến `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` (hoặc `FACEBOOK_APP_ID` + `FACEBOOK_APP_SECRET`) cho Worker, và khai báo redirect URI:

- `https://gdtg.nhatanhngo627.workers.dev/auth/google/callback`
- `https://gdtg.nhatanhngo627.workers.dev/auth/facebook/callback`

(đổi tên miền nếu Worker của bạn khác). Nút Google/Facebook chỉ hiện trên trang khi biến đã đặt; đăng nhập xong Worker đưa người dùng về lại trang kèm phiên trong URL băm, trang tự cất phiên và xoá băm khỏi URL. Trang trả về được phép mặc định gồm mọi tên miền `*.pages.dev` và `localhost` — có thể mở thêm bằng biến `AUTH_RETURN_ORIGIN`.

## Giới hạn cần biết

- **Workers Free** có hạn mức request theo ngày và Durable Object trên free plan cũng có hạn mức riêng — đủ cho test cá nhân/ít người dùng; vượt hạn mức thì bị tạm dừng tới chu kỳ tiếp theo chứ không phát sinh phí bất ngờ.
- Chưa có heartbeat kiểu Node (`server.js` tự đóng socket chết): trên Worker, socket chết được phát hiện qua sự kiện đóng kết nối của nền tảng.
- Chưa có giới hạn dung lượng tin nhắn 16KB như bản Node; tin chat vẫn bị cắt tối đa 300 ký tự ở máy chủ như cũ.

## Kiểm tra logic không cần Cloudflare

```bash
node cloudflare/mock-test.mjs
```

Test này giả lập tối thiểu runtime Durable Object ngay trong Node (socket giả + storage giả) và chạy toàn bộ luồng phòng/chat/resume qua restart. Muốn kiểm tra đóng gói trước khi deploy:

```bash
npx wrangler deploy --dry-run   # chạy ở gốc repo
```
