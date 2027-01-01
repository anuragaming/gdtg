# GDTG — Hướng thiết kế sau redesign

## Concept sentence

GDTG là **biên lai giữ tiền có đóng dấu**: toàn bộ giao diện được dựng từ chính đồ nội thất của sản phẩm — tờ biên lai, mã phòng 8 ký tự, dòng kẻ chấm của sổ đối soát, dấu xác nhận — chứ không phải một dashboard SaaS được choàng thêm lớp "escrow".

Lý do chọn ý tưởng thứ ba (không phải ý đầu tiên "trust + fintech blue"): sản phẩm thật sự ràng buộc bằng giấy tờ (biên bản giao dịch, mã SHA-256, nhật ký phòng). Đó là thứ skeptical user kiểm tra được trong một phút, và cũng là thứ không sản phẩm escrow nào khác ở VN làm nổi bật.

## Từ chối category default

Escrow/fintech mặc định là: nền navy/indigo + vàng marigold, hoặc nền trắng + xanh dương ngân hàng, headline có một từ gradient, trust strip logo, 3 card tính năng icon. GDTG redesign từ chối tất cả những thứ đó.

## Palette (có lý do)

| Token | Giá trị | Vì sao |
|---|---|---|
| `--bg` | `#faf8f3` giấy biên lai | Nền "giấy" ấm; không phải off-white + rust vì điểm nhấn là mực và con dấu, không phải rust |
| `--ink` | `#221f1a` mực | Mực đen ấm thay vì #14161a xanh xám; số và chữ đều dùng chung một mực |
| `--accent` | `#0f5c46` dấu mộc xanh | Màu "đã xác nhận/đóng dấu" — dùng cho trạng thái hợp lệ và focus; không trùng màu danger |
| `--warning` / `--danger` | be / đỏ gạch giữ nguyên vai trò | Chỉ mang nghĩa trạng thái, không trang trí |
| `--font-sans` | Be Vietnam Pro (giữ) | Không phải Inter/default; subset vi+latin tự host, đúng dấu tiếng Việt |
| `--font-mono` | JetBrains Mono (giữ, chỉ cho mã/số thật) | Mã phòng, SHA-256, số tiền — nơi tabular figures là chức năng |

## First-screen evidence

Không số liệu bịa, không testimonial. Thứ "một phút kiểm chứng được" trên trang: biểu phí thật (dưới 20.000đ miễn phí), công thức phí giam account, cam kết "không tự động hoàn/tất toán", và chế độ demo xác nhận một chạm (người dùng thử tạo phòng ngay trên hero).

## Signature element (một điểm táo bạo, không phải nhiều)

**Đường xé răng cưa của biên lai** (perforation) + dòng kẻ chấm leader trong mọi bảng số tiền. Hai thứ này lặp lại nhất quán ở hero, biểu phí, CTA. Mọi nơi khác giữ im lặng.

## Đã xóa (name it)

- Backdrop-filter blur trên header (glassmorphism trang trí) → nền giấy đặc.
- `.scroll-progress` bar (decoration, không ai đọc).
- `[data-reveal]` fade-in-on-scroll (template motion; không ưu tiên, không che nội dung chờ animation).
- Eyebrow pill có dấu chấm ở mọi section (hero, room-gate, admin).
- Trust strip 4 icon → dòng thông số plain-text có kẻ trên/dưới kiểu biên lai.
- `card-index` mono uppercase; `why-icon` tròn (icon-in-circle lặp lại).
- Footer middle-dot meta string.

## Bất biến giữ nguyên

Mọi id/class mà `app.js` hook vào (`#tao-phong`, `#home-create-btn`, `[data-quick-tab]`, `[data-role-pick]`, `.site-header.is-scrolled`, room/admin views, dialogs...), WebSocket, OTP, admin, demo/real mode, reduced-motion, focus-visible đều được giữ.
