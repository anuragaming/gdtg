# GDTG trên Cloudflare Workers (+ Pages)

Trang tĩnh để trên **Cloudflare Pages** (hoặc GitHub Pages như hiện tại), còn WebSocket chạy trên **Worker** với một **Durable Object** giữ phòng. Giao thức giữa client và Worker giữ nguyên như `server.js` (Node), nên client hiện tại dùng lại được — chỉ cần trỏ tới endpoint `wss://...` của Worker.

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
   `https://anuragaming.github.io/gdtg/?ws=wss://gdtg-ws.<tài-khoản>.workers.dev/ws`
   (cả hai bên cùng dùng URL có tham số này, hoặc dùng link mời `?room=...` kèm `ws`).
2. **Cố định:** điền URL `wss://...` vào thẻ meta trong `index.html`:
   `<meta name="gdtg-ws-url" content="wss://gdtg-ws.<tài-khoản>.workers.dev/ws">`
   rồi commit/push (hoặc deploy lại Pages).

## Đưa trang lên Cloudflare Pages (tuỳ chọn)

Trang đang chạy tốt trên GitHub Pages nên không bắt buộc. Nếu muốn chuyển hẳn sang Cloudflare Pages: tạo Pages project từ cùng repo GitHub này, build command để trống, output directory là `.` (gốc repo). Các file `server.js`, `package.json`, thư mục `cloudflare/` và `node_modules/` không cần cho bản tĩnh nhưng để nguyên cũng không hại.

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
