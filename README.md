# GDTG — Giao diện web giao dịch trung gian

Landing page cho dịch vụ giao dịch trung gian (escrow) **GDTG**, viết bằng HTML, CSS và JavaScript thuần, không cần bước build cho giao diện. Phần web tĩnh nằm trong `cloudflare/pages/` để đưa thẳng lên **Cloudflare Pages**; kèm theo là máy chủ Node + WebSocket (`server.js`) để test cục bộ và Worker trên Cloudflare (`cloudflare/worker.js`). Giao diện lấy cảm hứng cấu trúc từ [lowpay.vn](https://lowpay.vn) nhưng được thiết kế lại theo hướng doanh nghiệp: nền trung tính, màu nhấn xanh dương – navy, kiểu chữ sans-serif và bố cục lưới rõ ràng.

**Xem trực tiếp:** https://gdtg.pages.dev/ (Cloudflare Pages + WebSocket tới Cloudflare Worker)

## Chạy xem giao diện

```bash
cd gdtg
python3 -m http.server 8000
# mở http://localhost:8000
```

Hoặc mở trực tiếp `cloudflare/pages/index.html` bằng trình duyệt. Trang sẽ nối tới WebSocket trong thẻ meta nếu có mạng.

## Test WebSocket thật

Cần Node.js >= 18:

```bash
cd gdtg
npm install
npm start
# mở http://localhost:3000
```

Máy chủ phục vụ luôn trang web ở cổng 3000 (đổi bằng `PORT=4000 npm start`) và điểm WebSocket ở `/ws` cùng cổng. Cách test:

1. Cửa sổ A (trình duyệt thường): **Tạo phòng** với vai trò “Người mua”, nhập giá trị rồi gửi mã hoặc bấm **Sao chép link mời** (`?room=MÃ_PHÒNG`) cho đối tác.
2. Cửa sổ B (ẩn danh hoặc trình duyệt khác): mở link mời hoặc **Vào phòng bằng mã** — sẽ tự nhận vai còn thiếu trong phòng.
3. Luồng thao tác: hai bên có thể chat trực tiếp ngay trong phòng (tối đa 300 ký tự/tin, có đếm tin chưa đọc ở thanh phòng trực tiếp); người mua bấm “Tôi đã thanh toán VietQR” → người bán bấm “Đánh dấu đã bàn giao” → người mua bấm “Xác nhận hoàn tất — tất toán”. Hai bên cũng mở được tranh chấp hoặc huỷ phòng trước khi thanh toán, và thấy trạng thái cập nhật tức thời. Rời phòng trước khi thanh toán sẽ nhường lại vai đó cho người khác vào thay; rời phòng sau khi đã thanh toán chỉ ngắt kết nối, vai vẫn được giữ.
4. Muốn test hai thiết bị: để cả hai cùng một WiFi, mở địa chỉ IP máy chạy máy chủ mà terminal in ra (ví dụ `http://192.168.1.10:3000`) thay cho `localhost`.

Cloudflare Pages là bản tĩnh nhưng thẻ meta `gdtg-ws-url` hiện đã trỏ tới Cloudflare Worker (`wss://gdtg.nhatanhngo627.workers.dev/ws`), nên mở link Pages là dùng WebSocket thật, không cần thêm tham số. Nếu mở trang từ một máy chủ tĩnh khác cổng (ví dụ `python3 -m http.server 8000`), hãy thêm tham số `?ws=ws://localhost:3000/ws` vào URL để ghi đè sang máy chủ Node cục bộ.

### Chạy WebSocket trên Cloudflare Workers + Pages

Thư mục `cloudflare/` chứa bản Worker tương đương `server.js` (cùng giao thức) và bản web tĩnh trong `cloudflare/pages/`; `wrangler.toml` ở gốc repo để deploy Worker bằng CLI lẫn Workers Builds trên dashboard: một Durable Object giữ toàn bộ phòng và lưu bền vào DO storage — phòng không mất khi Worker khởi động lại. Worker hiện tại đã deploy tại `wss://gdtg.nhatanhngo627.workers.dev/ws` và được cấu hình trong thẻ meta `gdtg-ws-url` của `cloudflare/pages/index.html`; muốn đổi máy chủ thì sửa thẻ meta hoặc truyền `?ws=` trên URL. Đưa web lên Cloudflare Pages bằng cách kéo-thả thư mục `cloudflare/pages/` (hoặc file zip đã đóng gói sẵn) vào Pages → Upload assets. Chi tiết và giới hạn free tier: xem `cloudflare/README.md`.

**Đăng nhập & bảo vệ chống robot (Cloudflare):** tài khoản lưu trong Durable Object (mật khẩu băm PBKDF2, phiên 30 ngày). Để bật thêm các tính năng bảo vệ/đăng nhập nhanh, đặt biến cho Worker trong dashboard (Settings → Variables and Secrets): `TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` (tạo widget ở mục Turnstile, thêm domain `gdtg.pages.dev` và `localhost`), `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` và/hoặc `FACEBOOK_APP_ID` + `FACEBOOK_APP_SECRET` (tạo ứng dụng OAuth, redirect URI `https://gdtg.nhatanhngo627.workers.dev/auth/google/callback` và `.../auth/facebook/callback`). Chưa đặt biến nào thì đăng nhập email/mật khẩu vẫn chạy, nút Google/Facebook và ô Turnstile tự ẩn.

## Giao diện đã có

- Hero bất đối xứng với thẻ **Phòng giao dịch** mẫu: số tiền đang giữ, phí, hai bên và tiến độ 4 bước.
- Dải tin cậy 4 mục: giữ tiền trung gian, thanh toán VietQR, miễn phí dưới 20.000đ, mã phòng 8 ký tự.
- Quy trình 4 bước: tạo phòng & gửi mã, thanh toán VietQR, bàn giao & kiểm tra, tất toán.
- Biểu phí dịch vụ và máy tính phí theo giá trị giao dịch (dưới 20.000đ miễn phí; 3.000đ / 5.000đ / 10.000đ / 1%).
- 5 cam kết: giữ tiền an toàn, xử lý tranh chấp, biên bản đầy đủ, cập nhật tức thời, xác nhận hai chiều.
- Dialog **Tạo phòng**: chọn vai trò, nhập giá trị, tính phí trực tiếp và sinh mã phòng 8 ký tự.
- Dialog **Vào phòng**: nhập mã 8 ký tự để vào phòng.
- Phòng trực tiếp qua WebSocket (máy chủ Node cục bộ hoặc Cloudflare Worker đã cấu hình trong thẻ meta): hai bên thấy trạng thái, kết nối, khung chat trực tiếp và nhật ký phòng cập nhật tức thời; nút sao chép link mời (`?room=MÃ_PHÒNG`), nút thao tác theo vai trò (thanh toán, bàn giao, xác nhận, tranh chấp, huỷ); tự kết nối lại khi máy chủ quay lại và khôi phục phòng sau khi tải lại trang trong cùng thẻ. Nếu cùng phiên được mở ở nơi khác, thẻ cũ dừng kết nối và báo rõ thay vì giành lại phiên. Khi không kết nối được máy chủ, giao diện tự chuyển sang chế độ xem trước.
- Đăng nhập bằng email/mật khẩu (mật khẩu băm PBKDF2 ở Worker, phiên 30 ngày) qua nút **Đăng nhập** trên header. Phòng tạo/vào khi đã đăng nhập tự lưu vào mục **Phòng của tôi** để quay lại phòng từ trình duyệt/thiết bị khác. Google/Facebook và xác minh Turnstile (không phải robot) tự bật khi cấu hình khoá trong Cloudflare — xem mục Cloudflare bên dưới.
- Dải CTA navy, footer 4 cột, dialog thông tin pháp lý, menu di động, nút sao chép mã, focus ring, hỗ trợ `prefers-reduced-motion`.
- Hiệu ứng chuyển động nhẹ chỉ dùng `transform`/`opacity`: nội dung hiện dần khi cuộn tới, thanh tiến trình đọc trang, số tiền hero chạy một lần, thẻ phòng nghiêng rất nhẹ theo chuột trên desktop; pulse trạng thái tự tạm dừng khi thẻ ra khỏi màn hình và toàn bộ hiệu ứng tự tắt ở chế độ `prefers-reduced-motion`.
- Responsive từ 320px đến desktop; font tự host (không gọi Google Fonts lúc chạy).

## Lưu ý

- Thẻ phòng ở hero và các số liệu mẫu (`KQ4M2X7D`, `Minh Anh`, `Hoàng Nam`, `2.500.000đ`…) là dữ liệu minh hoạ.
- Nút “Tôi đã thanh toán VietQR” chỉ mô phỏng bước xác nhận thanh toán — chưa nối cổng thanh toán hay tài khoản ngân hàng thật.
- Máy chủ hiện lưu phòng trong bộ nhớ: khởi động lại máy chủ là các phòng cũ không còn.
- Các mục Pháp lý đang để nội dung chờ hoàn thiện.

Khi đưa lên vận hành thật, cần thay tầng lưu trữ trong `server.js` bằng cơ sở dữ liệu, thêm tài khoản/phân quyền, nối cổng thanh toán thật và chạy máy chủ sau HTTPS (`wss://`). Giao diện tự nhận điểm WebSocket cùng tên miền khi được máy chủ phục vụ, hoặc đọc thẻ meta `gdtg-ws-url` nếu máy chủ tách riêng.

## Cấu trúc

```
gdtg/
├── server.js               # Máy chủ Node cục bộ (phục vụ cloudflare/pages + WebSocket)
├── cloudflare/
│   ├── worker.js           # Worker + Durable Object cho WebSocket/auth
│   ├── pages/              # ĐỔI LÊN CLOUDFLARE PAGES thư mục này (chỉ phần tĩnh)
│   │   ├── index.html
│   │   ├── favicon.svg
│   │   └── assets/         # styles.css, app.js, og.png, fonts/
│   ├── mock-test.mjs       # Kiểm tra logic Worker không cần Cloudflare
│   └── README.md           # Hướng dẫn deploy Worker + Pages
├── wrangler.toml           # Cấu hình Worker (deploy từ gốc repo)
├── package.json            # Lệnh npm start và phụ thuộc ws
└── package-lock.json       # Khoá phiên bản phụ thuộc ws
```

## Hướng thiết kế

- **Sản phẩm:** dịch vụ giữ tiền trung gian cho giao dịch online giữa người mua và người bán tại Việt Nam, thanh toán VietQR.
- **Tính cách:** điềm tĩnh, rõ ràng, công bằng.
- **Thế giới:** doanh nghiệp tài chính – công nghệ, nền trung tính lạnh, một màu nhấn xanh dương, các khối dữ liệu có cấu trúc.
- **Điểm nhấn:** thẻ phòng giao dịch ở hero; bảng cân đối tiền trong mục “Giữ tiền an toàn”; biểu phí kèm máy tính phí; dải CTA navy.
- **Chi tiết đặc trưng:** lưới 12 cột, thẻ bo góc nhất quán theo vai trò, số liệu dùng `tabular-nums`, mã phòng và mốc thời gian dùng font mono.

## Ghi công

- Quy trình thiết kế: [**unslop**](https://github.com/heydamir/unslop) của Damir Sokolovsky, giấy phép CC BY 4.0.
- Font: Be Vietnam Pro, JetBrains Mono — SIL Open Font License 1.1 (xem `cloudflare/pages/assets/fonts/licenses/`).
- Cấu trúc nội dung và các mốc biểu phí tham khảo từ lowpay.vn; mã nguồn, giao diện và hình ảnh trong repo này được viết mới.
