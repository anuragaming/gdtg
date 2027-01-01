# GDTG — Hướng thiết kế

Giao diện được xây dựng theo bộ nguyên tắc từ các skill thiết kế trên GitHub:
- **heydamir/unslop** (Damir Sokolovsky, CC BY 4.0): giữ chrome yên tĩnh, bỏ gradient/glow/blob/icon-in-box, lưới khoảng cách 4px, một chi tiết đặc trưng từ chính sản phẩm.
- **felipebasurto/unslop-ui**: bỏ eyebrow pill, chấm tròn trang trí, mũi tên trên nút/link, nhãn lặp lại heading, ALL-CAPS theo dõi chữ, fade-in khi cuộn và dải viền dày một cạnh.
- **anthropics/frontend-design**: chốt hệ token và bố cục trước khi viết CSS, tránh màu nhấn 1 từ trong headline và thẻ SaaS giống nhau.
- **ui-ux-pro-max (Minimalism & Swiss / Banking & Legal)**: bảng màu trung tính lạnh (`#f7f8fa`, `#ffffff`, `#101828`) + xanh hải quân `#1e3a8a`.

## Palette

| Token | Light | Dark | Vai trò |
|---|---|---|---|
| `--bg` | `#f7f8fa` | `#0c111d` | Nền trang |
| `--bg-alt` / `--surface` | `#ffffff` | `#101828` / `#111827` | Bề mặt chính, header, bảng |
| `--surface-2` | `#f2f4f7` | `#172033` | Hộp tính phí, track tab, nền phụ |
| `--ink` | `#101828` | `#f2f4f7` | Chữ chính |
| `--ink-2` | `#475467` | `#cbd5e1` | Nội dung phụ |
| `--ink-3` | `#667085` | `#94a3b8` | Nhãn phụ, chú thích |
| `--primary-bg` | `#101828` | `#f2f4f7` | Nút hành động chính (tương phản cao, không gradient) |
| `--accent` | `#1e3a8a` | `#93c5fd` | Focus ring, vai trò đang chọn, logo (nền sáng) |

Màu ngữ nghĩa (`--positive`, `--warning`, `--danger`) chỉ dùng cho trạng thái thật. Mã VietQR luôn giữ nền trắng `#ffffff` để quét ổn định cả ở Dark mode.

## Bố cục

- **Hero 2 cột bất đối xứng:** bên trái là thông điệp chính và 3 thông số kiểm chứng được (biểu phí, hạn mức, quy tắc 24h); bên phải là thẻ tạo/vào phòng trực tiếp.
- **Dải thông tin:** 4 ô chữ thuần ngăn cách bằng đường kẻ `1px` (không icon lặp).
- **Quy trình 4 bước:** 4 cột Swiss kẻ trên bằng hairline, đánh số `01`–`04` theo đúng trình tự thật.
- **Biểu phí & Giam account:** 2 cột văn bản + bảng/máy tính phí phẳng (khớp công thức `ceil(số ngày / 7) × 3.000đ`).
- **Cam kết vận hành:** hàng đối chiếu trái/phải ngăn bằng đường kẻ ngang (bỏ lưới 5 card icon SaaS).
- **Chi tiết đặc trưng:** dòng sổ đối soát nét đứt (`.ledger` / `.mini-ledger`) với chữ số `tabular-nums` (`JetBrains Mono`).
- **CTA:** dải ngang màu tối (`--invert-bg`) không glow/blob, một nút chính sáng và một nút phụ viền mảnh.
- **Footer:** nền sáng, 4 cột gọn, sentence case.

## Đã loại bỏ

- Eyebrow pill + chấm tròn trên hero, room gate, admin login/dashboard.
- Nền radial gradient, lưới kẻ trang trí sau hero, gradient nút/tab/bong bóng chat, bóng màu xanh.
- Đường viền accent dày (`border-left: 4px`, thanh gradient `::before` trên thẻ, thanh `::after` dưới heading).
- Icon đóng khung vuông/tròn lặp trên từng card và mũi tên `→` / `←` trang trí.
- `[data-reveal]` fade-in khi cuộn, `.scroll-progress` và hiệu ứng nhấc card khi hover.
- ALL-CAPS letter-spaced labels, màu nhấn 1 từ trong H1.

## Bất biến giữ nguyên

Toàn bộ `id`, `class` và `data-*` hook mà `assets/app.js` sử dụng (hero tabs, role picker, calculators, room/chat/admin views, dialogs, auth, OTP, WebSocket, reduced-motion, focus-visible) được giữ nguyên.
