# GDTG — Giao diện web giao dịch trung gian

Landing page cho dịch vụ giao dịch trung gian (escrow) **GDTG**, viết bằng HTML, CSS và JavaScript thuần, không cần bước build. Giao diện lấy cảm hứng cấu trúc từ [lowpay.vn](https://lowpay.vn) nhưng được thiết kế lại theo hướng doanh nghiệp: nền trung tính, màu nhấn xanh dương – navy, kiểu chữ sans-serif và bố cục lưới rõ ràng.

**Xem trước:** https://anuragaming.github.io/gdtg/

## Chạy local

```bash
cd gdtg
python3 -m http.server 8000
# mở http://localhost:8000
```

Hoặc mở trực tiếp `index.html` bằng trình duyệt.

## Giao diện đã có

- Hero bất đối xứng với thẻ **Phòng giao dịch** mẫu: số tiền đang giữ, phí, hai bên và tiến độ 4 bước.
- Dải tin cậy 4 mục: giữ tiền trung gian, thanh toán VietQR, miễn phí dưới 20.000đ, mã phòng 8 ký tự.
- Quy trình 4 bước: tạo phòng & gửi mã, thanh toán VietQR, bàn giao & kiểm tra, tất toán.
- Biểu phí dịch vụ và máy tính phí theo giá trị giao dịch (dưới 20.000đ miễn phí; 3.000đ / 5.000đ / 10.000đ / 1%).
- 5 cam kết: giữ tiền an toàn, xử lý tranh chấp, biên bản đầy đủ, cập nhật tức thời, xác nhận hai chiều.
- Dialog **Tạo phòng**: chọn vai trò, nhập giá trị, tính phí trực tiếp và sinh mã phòng 8 ký tự (chạy hoàn toàn phía trình duyệt).
- Dialog **Vào phòng**: nhập mã 8 ký tự, xem phòng mẫu.
- Dải CTA navy, footer 4 cột, dialog thông tin pháp lý, menu di động, nút sao chép mã, focus ring, hỗ trợ `prefers-reduced-motion`.
- Hiệu ứng chuyển động nhẹ chỉ dùng `transform`/`opacity`: nội dung hiện dần khi cuộn tới, thanh tiến trình đọc trang, số tiền hero chạy một lần, thẻ phòng nghiêng rất nhẹ theo chuột trên desktop; pulse trạng thái tự tạm dừng khi thẻ ra khỏi màn hình và toàn bộ hiệu ứng tự tắt ở chế độ `prefers-reduced-motion`.
- Responsive từ 320px đến desktop; font tự host (không gọi Google Fonts lúc chạy).

## Lưu ý

Đây là **bản giao diện xem trước**, chưa kết nối máy chủ hay cơ sở dữ liệu:

- Dữ liệu phòng (`KQ4M2X7D`, `Minh Anh`, `Hoàng Nam`, `2.500.000đ`…) là dữ liệu mẫu.
- Mã phòng sinh từ dialog Tạo phòng chỉ hiển thị trên trình duyệt, không được lưu lại.
- Phòng hiện ra từ dialog Vào phòng là phòng mẫu, không phụ thuộc mã đã nhập.
- Các mục Pháp lý đang để nội dung chờ hoàn thiện.

Khi nối backend, các điểm cần thay nằm trong `assets/app.js` (tính phí, tạo phòng, vào phòng, sao chép) và dữ liệu mẫu trong `index.html`.

## Cấu trúc

```
gdtg/
├── index.html              # Toàn bộ nội dung, dialog và SVG
├── favicon.svg
├── .nojekyll               # GitHub Pages không chạy Jekyll
└── assets/
    ├── styles.css          # Token, layout, component, responsive
    ├── app.js              # Máy tính phí, dialog, menu, sao chép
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
