# GDTG — Giao diện web giao dịch trung gian (Cloudflare Pages)

Đây là repo **giao diện**: toàn bộ file tĩnh của landing page GDTG nằm ngay ở gốc repo. Domain chính **https://gdtg.nhatanhngo627.workers.dev/** chạy bằng Workers Static Assets (`npx wrangler deploy` hoặc Workers Builds tự chạy mỗi lần push); bản trên **Cloudflare Pages** (`gdtg.pages.dev`) dùng `_redirects` cho fallback SPA. Phần máy chủ WebSocket nằm ở repo riêng: [anuragaming/gdtg-ws](https://github.com/anuragaming/gdtg-ws) (Cloudflare Worker + Durable Object, hoặc Node cục bộ). Hai repo giao tiếp qua giao thức JSON/WebSocket hiện tại; trang này nối tới Worker qua thẻ meta `gdtg-ws-url` trong `index.html`.

Giao diện lấy cảm hứng cấu trúc từ [lowpay.vn](https://lowpay.vn) nhưng được thiết kế lại theo hướng doanh nghiệp: nền trung tính, màu nhấn xanh dương – navy, kiểu chữ sans-serif và bố cục lưới rõ ràng.

**Xem trực tiếp:** https://gdtg.pages.dev/ (Cloudflare Pages + WebSocket tới repo `gdtg-ws`)

## Chạy xem giao diện

Mở trực tiếp `index.html` bằng trình duyệt, hoặc phục vụ tĩnh bằng bất kỳ máy chủ tĩnh nào:

```bash
python3 -m http.server 8000
# mở http://localhost:8000
```

Trang sẽ nối tới WebSocket trong thẻ meta (`wss://gdtg-ws.nhatanhngo627.workers.dev/ws`) nếu có mạng. Muốn dùng máy chủ Node cục bộ ở repo `gdtg-ws` thay thế, thêm `?ws=ws://localhost:3000/ws` vào URL.

## Phần máy chủ (repo riêng `gdtg-ws`)

Máy chủ WebSocket + đăng nhập nằm ở repo [anuragaming/gdtg-ws](https://github.com/anuragaming/gdtg-ws): Worker Cloudflare (`worker.js`, Durable Object lưu bền phòng/tài khoản) và bản Node cục bộ (`server.js`), dùng chung nghiệp vụ trong `core.mjs`. Cách test hai cửa sổ: mở trang này ở cửa sổ A → chọn vai trò → **Tạo phòng** → **Sao chép link mời**; cửa sổ B mở link mời → tự nhận vai còn thiếu. Luồng thao tác: đủ hai người → người bán nhập số tiền → người mua xác nhận (hoặc yêu cầu chỉnh lại) → thanh toán VietQR (2 ngân hàng: Cake và VietABank) → người bán bàn giao (chữ + ảnh) → người mua xác nhận hoặc mở khiếu nại. Tuỳ chọn “giam account có thời hạn” được hai bên xác nhận trước khi thanh toán. Không có hẹn giờ tự hoàn/tất toán: admin xử lý thủ công mọi khoản tiền. Phòng chỉ bị xoá khi cả hai bên bấm **Rời phòng**; tải lại trang hoặc đóng tab không làm mất phòng.

Đăng nhập là tuỳ chọn (khách vẫn dùng phòng được). Đăng ký và quên mật khẩu dùng OTP 6 số gửi tới Gmail; trang `/admin` chỉ đăng nhập bằng OTP của email trong `ADMIN_EMAILS`. Google/Facebook và Turnstile được cấu hình ở Worker trong repo `gdtg-ws` (xem README của repo đó) — repo giao diện này chỉ chứa phần hiển thị và gọi API của Worker.

## Giao diện đã có

- Hero 2 cột, căn trái: headline một câu nói đúng dịch vụ ("Giữ tiền cho đến khi hai bên xong việc"), ba dòng sự thật kiểm chứng được (giữ hộ, phí, tranh chấp) và bảng tạo/vào phòng ngay trong màn đầu.
- Dải thông tin dưới hero: 4 sự thật plain-text kẻ line kiểu biên lai (không icon, không logo giả).
- Quy trình 4 bước: tạo phòng & gửi mã, thanh toán VietQR, bàn giao & kiểm tra, tất toán.
- Biểu phí dịch vụ và máy tính phí theo giá trị giao dịch (dưới 20.000đ miễn phí; 3.000đ / 5.000đ / 10.000đ / 1%).
- 5 mục giải thích dịch vụ (giữ tiền trung gian, xử lý tranh chấp, biên bản đầy đủ, cập nhật tức thời, xác nhận hai chiều) trình bày dạng sổ đối soát: chữ bên trái, bằng chứng bên phải.
- Panel tạo phòng ngay ở hero: chọn vai trò (chưa chọn không tạo được), mô tả tuỳ chọn, sinh mã phòng 8 ký tự; ô nhập mã để vào phòng đã có.
- Dialog **Vào phòng**: nhập mã 8 ký tự để vào phòng.
- Phòng trực tiếp qua WebSocket (view `/room/:code`, Worker ở repo `gdtg-ws`): hai tab **Giao dịch** và **Trò chuyện**; người bán nhập số tiền, người mua xác nhận/khiếu nại số tiền; QR VietQR 2 ngân hàng với nút sao chép; bàn giao và bằng chứng bằng ảnh (tự nén tối đa ~1600px / 180KB); “giam account có thời hạn” (7–365 ngày, phí `ceil(ngày/7) × 3.000đ` trừ người bán, GDTG chỉ giữ tiền); khiếu nại, gửi bằng chứng, đề nghị huỷ, hoàn tiền & rút, nhập thông tin ngân hàng nhận tiền; biên bản tải `.txt`/`.json` kèm SHA-256. Tải lại trang không rời phòng; về trang chủ vẫn giữ thanh phòng đang mở; chỉ nút **Rời phòng** mới rời thật. Nếu cùng phiên mở ở nơi khác, thẻ cũ dừng kết nối và báo rõ.
- Đăng nhập là tuỳ chọn qua nút **Đăng nhập** trên header (mật khẩu băm PBKDF2, phiên 30 ngày); đăng ký/quên mật khẩu cần OTP 6 số gửi tới Gmail. Phòng tạo/vào khi đã đăng nhập tự lưu vào mục **Phòng của tôi** để quay lại từ thiết bị khác. Trang **quản trị** (`/admin`) đăng nhập riêng bằng OTP Gmail của `ADMIN_EMAILS` (phiên 8 giờ): đối soát thanh toán, tất toán, hoàn tiền, chia tiền khiếu nại, đều ghi vào biên bản.
- Google/Facebook và xác minh Turnstile (không phải robot) tự bật khi cấu hình khoá ở Worker — xem README repo `gdtg-ws`.
- Dải CTA là panel nền mực bo góc có mép đục lỗ kiểu biên lai, footer 4 cột, dialog thông tin pháp lý, menu di động, nút sao chép mã, focus ring, hỗ trợ `prefers-reduced-motion`.
- Giao diện theo hướng **doanh nghiệp (navy/slate + xanh dương)**: header kính mờ (chỉ lớp này dùng `backdrop-filter` thật để không lag khi cuộn), card kính bán trong suốt, CTA/footer navy đậm, và **chế độ tối tự động** theo cài đặt hệ điều hành — chi tiết hiệu năng trong [DESIGN.md](DESIGN.md).
- Không có fade-in khi cuộn và không có thanh tiến trình đọc trang; chuyển động chỉ ở trạng thái thật (ví dụ chấm kết nối khi đang kết nối) và tắt hoàn toàn ở chế độ `prefers-reduced-motion`.
- Responsive từ 320px đến desktop; font tự host (không gọi Google Fonts lúc chạy).

## Lưu ý

- Trang không chứa số liệu giả, logo giả hay testimonial; mọi con số hiển thị là biểu phí và công thức thật.
- Chế độ mặc định là **demo**: người mua bấm “Xác nhận đã chuyển khoản (demo)” để mô phỏng giữ tiền. Đặt `PAYMENT_MODE=real` ở Worker thì người mua báo đã chuyển khoản và quản trị viên đối soát thủ công mới xác nhận giữ tiền. Mọi khoản tất toán/hoàn tiền đều do admin chuyển thủ công rồi xác nhận trên trang quản trị.
- Máy chủ Worker lưu phòng bền trong Durable Object; bản xem trước cục bộ không lưu gì.
- Các mục Pháp lý đang để nội dung chờ hoàn thiện.

Giao diện này không chứa mã máy chủ: mọi phòng, tài khoản và phiên đăng nhập do repo `gdtg-ws` xử lý. Muốn đổi máy chủ WebSocket, sửa thẻ meta `gdtg-ws-url` trong `index.html` hoặc truyền `?ws=` trên URL.

## Cấu trúc

```
gdtg/                         # repo giao diện → Cloudflare Pages (root directory = .)
├── index.html              # Toàn bộ nội dung, dialog và SVG (trang chủ / phòng / quản trị dùng chung SPA)
├── worker.js                 # Worker tĩnh: fallback SPA cho /room/* và /admin trên workers.dev
├── wrangler.toml             # Cấu hình Worker "gdtg" (Static Assets)
├── favicon.svg
└── assets/
    ├── styles.css          # Token, layout, component, responsive
    ├── app.js              # Máy tính phí, dialog, menu, sao chép, WebSocket client
    ├── og.png              # Ảnh chia sẻ 1200×630
    └── fonts/              # Be Vietnam Pro, JetBrains Mono (OFL)
```

## Hướng thiết kế

Chi tiết đầy đủ trong [DESIGN.md](DESIGN.md). Tóm tắt:

- **Concept:** “biên lai giữ tiền có đóng dấu” — giao diện dựng từ đồ nội thất thật của sản phẩm (biên lai, mã phòng 8 ký tự, dòng kẻ chấm sổ đối soát, dấu xác nhận), không phải dashboard SaaS.
- **Palette:** nền giấy biên lai ấm (`#faf8f3`), một mực mực (`#221f1a`), một dấu mộc xanh (`#0f5c46`) cho trạng thái hợp lệ và focus; be/đỏ chỉ mang nghĩa trạng thái.
- **Bố cục:** hero 2 cột căn trái, sổ đối soát dạng hàng cho mục giải thích, dòng facts plain-text dưới hero; không eyebrow, không fade-in, không thanh tiến trình.
- **Giữ nguyên:** Be Vietnam Pro + JetBrains Mono (tự host), `tabular-nums`, mã phòng và thời gian dùng font mono.

## Ghi công

- Quy trình thiết kế: [**unslop**](https://github.com/heydamir/unslop) của Damir Sokolovsky, giấy phép CC BY 4.0.
- Font: Be Vietnam Pro, JetBrains Mono — SIL Open Font License 1.1 (xem `assets/fonts/licenses/`).
- Cấu trúc nội dung và các mốc biểu phí tham khảo từ lowpay.vn; mã nguồn, giao diện và hình ảnh trong repo này được viết mới.
