# GDTG — Giao diện web giao dịch trung gian (Cloudflare Pages)

Đây là repo **giao diện**: toàn bộ file tĩnh của landing page GDTG nằm ngay ở gốc repo để đưa thẳng lên **Cloudflare Pages** bằng cách nối repo này vào Pages (build tự chạy mỗi lần push, không cần build command). Phần máy chủ WebSocket nằm ở repo riêng: [anuragaming/gdtg-ws](https://github.com/anuragaming/gdtg-ws) (Cloudflare Worker + Durable Object, hoặc Node cục bộ). Hai repo giao tiếp qua giao thức JSON/WebSocket hiện tại; trang này nối tới Worker qua thẻ meta `gdtg-ws-url` trong `index.html`.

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

Máy chủ WebSocket + đăng nhập nằm ở repo [anuragaming/gdtg-ws](https://github.com/anuragaming/gdtg-ws): Worker Cloudflare (`worker.js`, Durable Object lưu bền phòng/tài khoản) và bản Node cục bộ (`server.js`). Cách test hai cửa sổ: mở trang này ở cửa sổ A → **Tạo phòng** → **Sao chép link mời**; cửa sổ B mở link mời → tự nhận vai còn thiếu. Luồng thao tác: chat trong phòng (tối đa 300 ký tự/tin), người mua bấm “Tôi đã thanh toán VietQR” → người bán “Đánh dấu đã bàn giao” → người mua “Xác nhận hoàn tất — tất toán”; tranh chấp/huỷ phòng trước thanh toán cũng có. Rời phòng trước thanh toán nhường lại vai; sau thanh toán chỉ ngắt kết nối.

Đăng nhập email/mật khẩu, quay lại phòng bằng tài khoản, Google/Facebook và Turnstile được cấu hình ở Worker trong repo `gdtg-ws` (xem README của repo đó) — repo giao diện này chỉ chứa phần hiển thị và gọi API của Worker.

## Giao diện đã có

- Hero bất đối xứng với thẻ **Phòng giao dịch** mẫu: số tiền đang giữ, phí, hai bên và tiến độ 4 bước.
- Dải tin cậy 4 mục: giữ tiền trung gian, thanh toán VietQR, miễn phí dưới 20.000đ, mã phòng 8 ký tự.
- Quy trình 4 bước: tạo phòng & gửi mã, thanh toán VietQR, bàn giao & kiểm tra, tất toán.
- Biểu phí dịch vụ và máy tính phí theo giá trị giao dịch (dưới 20.000đ miễn phí; 3.000đ / 5.000đ / 10.000đ / 1%).
- 5 cam kết: giữ tiền an toàn, xử lý tranh chấp, biên bản đầy đủ, cập nhật tức thời, xác nhận hai chiều.
- Dialog **Tạo phòng**: chọn vai trò, nhập giá trị, tính phí trực tiếp và sinh mã phòng 8 ký tự.
- Dialog **Vào phòng**: nhập mã 8 ký tự để vào phòng.
- Phòng trực tiếp qua WebSocket (Worker ở repo `gdtg-ws`): hai bên thấy trạng thái, kết nối, khung chat trực tiếp và nhật ký phòng cập nhật tức thời; nút sao chép link mời (`?room=MÃ_PHÒNG`), nút thao tác theo vai trò (thanh toán, bàn giao, xác nhận, tranh chấp, huỷ); tự kết nối lại khi máy chủ quay lại và khôi phục phòng sau khi tải lại trang trong cùng thẻ. Nếu cùng phiên được mở ở nơi khác, thẻ cũ dừng kết nối và báo rõ thay vì giành lại phiên. Khi không kết nối được máy chủ, giao diện tự chuyển sang chế độ xem trước.
- Đăng nhập bằng email/mật khẩu qua nút **Đăng nhập** trên header (xử lý ở Worker repo `gdtg-ws`, mật khẩu băm PBKDF2, phiên 30 ngày). Phòng tạo/vào khi đã đăng nhập tự lưu vào mục **Phòng của tôi** để quay lại phòng từ trình duyệt/thiết bị khác. Google/Facebook và xác minh Turnstile (không phải robot) tự bật khi cấu hình khoá ở Worker — xem README repo `gdtg-ws`.
- Dải CTA navy, footer 4 cột, dialog thông tin pháp lý, menu di động, nút sao chép mã, focus ring, hỗ trợ `prefers-reduced-motion`.
- Hiệu ứng chuyển động nhẹ chỉ dùng `transform`/`opacity`: nội dung hiện dần khi cuộn tới, thanh tiến trình đọc trang, số tiền hero chạy một lần, thẻ phòng nghiêng rất nhẹ theo chuột trên desktop; pulse trạng thái tự tạm dừng khi thẻ ra khỏi màn hình và toàn bộ hiệu ứng tự tắt ở chế độ `prefers-reduced-motion`.
- Responsive từ 320px đến desktop; font tự host (không gọi Google Fonts lúc chạy).

## Lưu ý

- Thẻ phòng ở hero và các số liệu mẫu (`KQ4M2X7D`, `Minh Anh`, `Hoàng Nam`, `2.500.000đ`…) là dữ liệu minh hoạ.
- Nút “Tôi đã thanh toán VietQR” chỉ mô phỏng bước xác nhận thanh toán — chưa nối cổng thanh toán hay tài khoản ngân hàng thật.
- Máy chủ Worker lưu phòng bền trong Durable Object; bản xem trước cục bộ không lưu gì.
- Các mục Pháp lý đang để nội dung chờ hoàn thiện.

Giao diện này không chứa mã máy chủ: mọi phòng, tài khoản và phiên đăng nhập do repo `gdtg-ws` xử lý. Muốn đổi máy chủ WebSocket, sửa thẻ meta `gdtg-ws-url` trong `index.html` hoặc truyền `?ws=` trên URL.

## Cấu trúc

```
gdtg/                         # repo giao diện → Cloudflare Pages (root directory = .)
├── index.html              # Toàn bộ nội dung, dialog và SVG
├── favicon.svg
└── assets/
    ├── styles.css          # Token, layout, component, responsive
    ├── app.js              # Máy tính phí, dialog, menu, sao chép, WebSocket client
    ├── og.png              # Ảnh chia sẻ 1200×630
    └── fonts/              # Be Vietnam Pro, JetBrains Mono (OFL)
```

## Hướng thiết kế

- **Sản phẩm:** dịch vụ giữ tiền trung gian cho giao dịch online giữa người mua và người bán tại Việt Nam, thanh toán VietQR.
- **Tính cách:** điềm tĩnh, rõ ràng, công bằng.
- **Thế giới:** doanh nghiệp tài chính – công nghệ, nền trung tính lạnh, một màu nhấn xanh dương, các khối dữ liệu có cấu trúc.
- **Điểm nhấn:** thẻ phòng giao dịch ở hero; bảng cân đối tiền trong mục “Giữ tiền an toàn”; biểu phí kèm máy tính phí; dải CTA navy.
- **Chi tiết đặc trưng:** lưới 12 cột, thẻ bo góc nhất quán theo vai trò, số liệu dùng `tabular-nums`, mã phòng và mốc thời gian dùng font mono.

## Ghi công

- Quy trình thiết kế: [**unslop**](https://github.com/heydamir/unslop) của Damir Sokolovsky, giấy phép CC BY 4.0.
- Font: Be Vietnam Pro, JetBrains Mono — SIL Open Font License 1.1 (xem `assets/fonts/licenses/`).
- Cấu trúc nội dung và các mốc biểu phí tham khảo từ lowpay.vn; mã nguồn, giao diện và hình ảnh trong repo này được viết mới.
