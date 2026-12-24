# GDTG — Giao diện web giao dịch trung gian

Landing page cho dịch vụ giao dịch trung gian (escrow) **GDTG**: nền trung tính, màu nhấn xanh dương – navy, kiểu chữ sans-serif, bố cục lưới rõ ràng — nhưng nay kèm **máy chủ WebSocket thật** để tạo/vào phòng và cập nhật tức thời hai bên.

**Xem trước:** https://anuragaming.github.io/gdtg/

> Trên GitHub Pages, giao diện chỉ chạy ở chế độ xem trước (dữ liệu mô phỏng phía trình duyệt).
> Nhấn **Tạo phòng / Vào phòng** khi đã khởi chạy máy chủ bên dưới để dùng **thật** qua WebSocket.

## Chạy local (khuyến nghị)

```bash
cd gdtg
npm install
npm start
# mở http://localhost:8000  (hoặc $PORT khác)
```

Máy chủ (`server/index.js`) đồng thời:
- phục vụ toàn bộ landing page tĩnh,
- mở WebSocket endpoint `ws://localhost:8000/ws` để tạo phòng, vào phòng, và tất toán — cập nhật **tức thời** cho cả hai bên.

Không cần bước build, chỉ cần Node.js ≥ 18.

Để chạy nhanh không cần cài gì: vẫn `python3 -m http.server 8000` như cũ, hoặc mở `index.html` trực tiếp — giao diện sẽ hiển thị chế độ xem trước.

## WebSocket & phòng giao dịch thực

Luồng hoạt động (hai cửa sổ / hai thiết bị, cùng một máy chủ):

1. **Tạo phòng** — nhập vai trò (người mua/người bán), giá trị, tên (tùy chọn), mô tả (tùy chọn). Máy chủ sinh mã 8 ký tự duy nhất và giữ phòng trong bộ nhớ.
2. **Vào phòng** — đối tác nhập mã 8 ký tự (+ tên tùy chọn). Vai trò tự suy từ phòng còn thiếu (ví dụ creator là người mua thì người tham gia là người bán).
3. **Cập nhật tức thời** — cả hai bên cùng nhìn thấy trạng thái và lịch sử hoạt động qua WebSocket (`room_update` broadcast đến mọi thành viên phòng):
   - Người mua thanh toán (mô phỏng) → trạng thái `paid`
   - Người bán bàn giao → trạng thái `shipped`
   - Người mua xác nhận → trạng thái `completed` (tiền được chuyển cho người bán)
   - Either bên có thể huỷ phòng khi chưa hoàn tất (`cancelled`) — huỷ ở giai đoạn chưa tất toán.
4. **Rời phòng** — tách mình khỏi phòng mà giữ kết nối; khi người rời, đối tác thấy `Đã rời` trên thẻ.

Phí, hạn mức, mã phòng, và trạng thái phòng đều do **máy chủ** tính và quyết định; frontend chỉ hiển thị kết quả. Chế độ mô phỏng: **chưa có tiền thật được chuyển**, lịch sử/trạng thái là sự kiện mô phỏng.

### Giao thức (JSON qua WS tại `/ws`)

Client → server:

| Loại | Nội dung |
| --- | --- |
| `create` | `{ role: "buyer"\|"seller", amount: number, desc?: string, name?: string }` |
| `join` | `{ code: string, role?: "buyer"\|"seller", name?: string }` — `role` tùy chọn, dùng để nối lại phòng sau reconnect |
| `action` | `{ action: "pay"\|"ship"\|"confirm"\|"cancel" }` |
| `leave` | rời phòng |
| `ping` | kiểm tra kết nối |

Server → client:

| Loại | Nội dung |
| --- | --- |
| `welcome` | `{ viewerId }` |
| `room_created` / `room_joined` | kết quả độc quyền của client vừa tạo/tham gia |
| `room_update` | trạng thái phòng mới nhất cho mọi thành viên (broadcast) |
| `action_result` | `{ action, ok, status }` — phản hồi cho thao tác |
| `error` | `{ message }` — lỗi cho request đang chờ hoặc thao tác |
| `pong` | trả lời `ping` |

### Cấu trúc

```
gdtg/
├── index.html                # Toàn bộ nội dung, dialog và SVG (+ dialog phòng trực tiếp)
├── favicon.svg
├── .nojekyll                  # GitHub Pages không chạy Jekyll
├── package.json               # Cấu hình `ws` (dependency) và npm start
├── server/
│   └── index.js               # Static files + WebSocket (rooms, trạng thái, broadcast)
├── assets/
│   ├── app.js                 # Logic giao diện + kết nối realtime.js
│   ├── realtime.js            # Client WebSocket (kết nối, reconnect, API phòng)
│   ├── styles.css             # Token, layout, component, giao diện phòng trực tiếp
│   ├── og.png                 # Ảnh chia sẻ 1200×630
│   └── fonts/                 # Be Vietnam Pro, JetBrains Mono (OFL)
└── README.md
```

## Giao diện đã có

- Hero bất đối xứng với thẻ **Phòng giao dịch** mẫu: số tiền đang giữ, phí, hai bên và tiến độ 4 bước.
- Dải tin cậy 4 mục: giữ tiền trung gian, thanh toán VietQR, miễn phí dưới 20.000đ, mã phòng 8 ký tự.
- Quy trình 4 bước: tạo phòng & gửi mã, thanh toán VietQR, bàn giao & kiểm tra, tất toán.
- Biểu phí dịch vụ và máy tính phí theo giá trị giao dịch (dưới 20.000đ miễn phí; 3.000đ / 5.000đ / 10.000đ / 1%).
- 5 cam kết: giữ tiền an toàn, xử lý tranh chấp, biên bản đầy đủ, cập nhật tức thời, xác nhận hai chiều.
- Dialog **Tạo phòng**: chọn vai trò, nhập giá trị, tính phí trực tiếp và tạo phòng qua WebSocket (chế độ xem trước nếu không có máy chủ).
- Dialog **Vào phòng**: nhập mã 8 ký tự, vào phòng qua WebSocket (chế độ xem trước nếu không có máy chủ).
- Dialog **Phòng trực tiếp**: mã phòng, trạng thái (`Đang chờ thanh toán` / `Đã thanh toán` / `Đã bàn giao` / `Hoàn tất` / `Đã huỷ`), số tiền, hai bên tham gia (xem online/rời), nút hành động theo vai trò và lịch sử hoạt động, cập nhật realtime qua WebSocket.
- Pill trạng thái kết nối ở header: `Trực tiếp` / `Xem trước` — khi online, nhấn mở lại dialog phòng.
- Pill hiệu ứng chuyển động nhẹ chỉ dùng `transform`/`opacity`, hỗ trợ `prefers-reduced-motion`.
- Responsive từ 320px đến desktop; font tự host.

## Lưu ý

- Khi chạy trên GitHub Pages, toàn bộ dữ liệu phòng là **mẫu phía trình duyệt** (hero card, chế độ xem trước của Tạo/Vào phòng).
- Khi chạy bằng `npm start`, tạo/vào phòng thật — nhưng chỉ trong **bộ nhớ đang chạy**: restart server là mất phòng. Muốn lưu bền vững cần thêm cơ sở dữ liệu.
- Chế độ mô phỏng: nút **"Xác nhận đã thanh toán / bàn giao / xác nhận"** chỉ đóng vai trò giả lập giao dịch, **không** chuyển tiền thật. Tích hợp VietQR và xử lý tiền thực là bước tiếp theo ngoài phạm vi dự án này.
- Pháp lý hiện để nội dung chờ hoàn thiện.

## Hướng thiết kế

- **Sản phẩm:** dịch vụ giữ tiền trung gian cho giao dịch online giữa người mua và người bán tại Việt Nam, thanh toán VietQR.
- **Tính cách:** điềm tĩnh, rõ ràng, công bằng.
- **Điểm nhấn:** thẻ phòng giao dịch ở hero; bảng cân đối tiền; biểu phí kèm máy tính phí; dialog phòng trực tiếp ở chế độ thật; dải CTA navy.

## Ghi công

- Quy trình thiết kế: [**unslop**](https://github.com/heydamir/unslop) của Damir Sokolovsky, giấy phép CC BY 4.0.
- Font: Be Vietnam Pro, JetBrains Mono — SIL Open Font License 1.1 (xem `assets/fonts/licenses/`).
- Cấu trúc nội dung và các mốc biểu phí tham khảo từ lowpay.vn; mã nguồn, giao diện và hình ảnh trong repo này được viết mới.
