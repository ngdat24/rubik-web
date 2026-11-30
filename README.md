# Rubik Lab

Ứng dụng luyện giải Rubik 3D trên trình duyệt, kết hợp bấm giờ, lịch sử, bảng xếp hạng, đấu 1v1, Time Limit và hệ thống skin.

**[Chơi tại rubiklab.online](https://rubiklab.online/)** · [Tiến trình và lịch sử PR #1–#107](docs/progress.md)

## Tính năng chính

- Mô phỏng Rubik **2×2 đến 10×10**, animation xoay lớp, camera và zoom; điều khiển bằng bàn phím, chuột và cảm ứng. Có cấu hình phím, hồ sơ phím và nhập/xuất JSON.
- Luyện tập với scramble, inspection, timer tự bắt đầu theo nước xoay và tự dừng khi giải xong; +2/DNF, lịch sử và single/mo3/ao5/ao12 theo kích thước. Lưu IndexedDB, backup JSON và xuất CSV.
- Hồ sơ khách và các luồng liên kết/đăng nhập Google; luồng tên đăng nhập/mật khẩu có trong code và phụ thuộc cấu hình. Tên hiển thị không tự cấp quyền truy cập hồ sơ trên máy khác.
- BXH lượt giải 2×2/3×3, trang toàn cầu tối đa 1.000 lượt, bảng tuần và bảng Time Limit. Một người có thể có nhiều lượt trên bảng.
- **1v1:** tạo/vào phòng bằng mã, sẵn sàng, đấu lại, bỏ cuộc và rời phòng; 2×2, 3×3, F2L, một mặt; chọn 1–5 ván và 1–5 phút/ván. Có cược CB/ZN, tùy chọn skin đối phương và giảm đồ họa.
- **Time Limit solo:** mục tiêu full/F2L/một mặt, bảng kết quả riêng; có vé và phần thưởng theo luật kinh tế.
- Ví CB/ZN, nhiệm vụ ngày/online, thưởng PB/tuần/mùa; shop, hòm, vòng quay, kho và trang bị skin theo kích thước. Champion và Prometheus có hình ảnh/hiệu ứng riêng.
- Chat cộng đồng với thời gian Việt Nam; gửi tin yêu cầu tài khoản liên kết Google. Giao diện Việt/Anh, điều hướng chung và bố cục điện thoại.

Đây là các chức năng có trong source tại `c1ceb06` (sau PR #107), không phải cam kết mọi cấu hình backend đã được bật trên mọi deployment. Xem [progress](docs/progress.md) để phân biệt triển khai, study/demo và các thay đổi lịch sử đã được thay thế.

## Chạy local

Cài **Git và Node.js 22.12+** (CI dùng Node 22; chọn bản Node đáp ứng yêu cầu dependency trong lockfile). Trình duyệt cần hỗ trợ WebGL. Chạy từ gốc repository:

```powershell
git clone https://github.com/ngdat24/rubik-web.git
cd rubik-web
npm.cmd ci
npm.cmd run dev
```

Mở địa chỉ Vite in trong terminal. PowerShell có thể dùng `npm.cmd` khi `npm.ps1` bị chặn; macOS/Linux dùng `npm`. Không cần Supabase/Vercel để chạy phần luyện tập local. Vite không tự khởi động các Vercel API, nên đăng nhập, chat, kinh tế và thi đấu cloud cần môi trường backend tương ứng.

### Thao tác cơ bản

- Space chuẩn bị scramble, Space lần nữa bắt đầu inspection; Shift+Space đổi scramble khi chưa chạy. Nước xoay lớp đầu tiên bắt đầu timer, giải xong tự dừng; Esc mở xác nhận hủy, không dừng đồng hồ.
- U/R/F/D/L/B xoay mặt; Shift đảo chiều, Alt quay đôi; W kết hợp phím mặt cho wide move; giữ số chọn lớp/độ rộng; X/Y/Z xoay toàn khối; M/E/S chỉ cho 3×3. Có thể đổi phím trong giao diện.
- Chuột trái kéo lớp, chuột phải xoay góc nhìn, cuộn để zoom; cảm ứng hỗ trợ kéo lớp/camera và pinch zoom. Phím theo góc nhìn bật mặc định; khóa xoay phím dùng hệ trục cố định.
- Prometheus có chu trình chuẩn bị riêng: animation trộn khoảng 3,5 giây, dùng dạng nhẹ khi giải và chờ bấm chuẩn bị lượt mới sau hiệu ứng hoàn thành.
- 1v1 dùng nhịp đồng bộ riêng: đếm ngược 3 giây, inspection cố định 15 giây, sau đó mới tính thời gian giải theo cài đặt phòng; không dùng thao tác Space để bỏ qua inspection.

### Chạy LAN

```powershell
npm.cmd run lan
```

Dùng địa chỉ server in trong terminal trên các thiết bị cùng mạng; cho phép Node qua firewall mạng riêng khi cần. Dữ liệu LAN nằm trong `lan-data/` và không commit. Sau khi đã build, có thể dùng `npm.cmd run start:lan`. Danh tính/dữ liệu LAN và cloud không tự chuyển đổi cho nhau.

## Các lệnh chính

| Lệnh tại gốc repo | Mục đích |
| --- | --- |
| `npm ci` | Cài dependency đúng lockfile |
| `npm run dev` | Build các thư viện rồi mở Vite dev server |
| `npm run build` | Build engine → renderer → controller → timer → web |
| `npm run lint` | Kiểm tra lint/boundary ở các workspace |
| `npm run typecheck` | Kiểm tra TypeScript |
| `npm test` | Unit tests các workspace |
| `npm run test:e2e` | Playwright của web |
| `npm run test:lan` | API và trình duyệt cho LAN |
| `npm run test:cloud` | Kiểm tra cloud/Auth/input/skin, tuần tự để tránh tranh tài nguyên Chrome/WebGL |
| `npm run test:race` | Kiểm tra phòng và thi đấu |
| `npm run test:time-limit` | Kiểm tra Time Limit |
| `python -B tools/reference/check-engine.py` | Đối chiếu engine đã build với reference Python |
| `npm run benchmark` | Đo engine khi cần, không phải kiểm tra thường lệ |

Build trước các test tích hợp sử dụng package dist. Kiểm tra trình duyệt cần Chrome/Playwright phù hợp; CI đặt `PLAYWRIGHT_CHANNEL=chrome` cho e2e và dùng Python 3.11. Workflow trong [.github/workflows/ci.yml](.github/workflows/ci.yml) chạy trên PR vào main và push main, hủy run cũ cùng ref. Chọn kiểm tra local theo phạm vi; PR cần các kiểm tra bắt buộc của dự án, không thay CI bằng trạng thái deploy.

## Kiến trúc và triển khai cloud

| Thư mục | Vai trò |
| --- | --- |
| `packages/engine` | Trạng thái Rubik, parser, permutation, predicates, scramble, thống kê |
| `packages/renderer` | Three.js, geometry, camera, animation |
| `packages/controller` | Cube, input, locks/gates và keymap |
| `packages/timer` | Timer và lịch sử thuần |
| `apps/web` | Vite + TypeScript, UI DOM, skin và đồng bộ |
| `api`, `server`, `shared` | Vercel entry points, xử lý backend và luật dùng chung |
| `supabase` | Migration và SQL tests |
| `tools/lan`, `tools/reference` | LAN server và reference Python |

Controller áp nước vào engine và ghi timestamp input; renderer chỉ hiển thị snapshot. Timer không lấy thời gian animation kết thúc. Backend kiểm tra danh tính và replay nước bằng engine dùng chung.

[Vercel config](vercel.json) build từ gốc repo, xuất `apps/web/dist`, Functions tại `icn1` và có cron bảo trì kinh tế. Supabase cung cấp Auth và dữ liệu. Biến mẫu nằm ở [.env.example](.env.example): `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `CRON_SECRET`.

Code Auth còn đọc `VITE_ACCOUNT_LOGIN_ENABLED`: `google-only` cho luồng Google-only, `1` cho luồng tài khoản đầy đủ; giá trị khác không bật giao diện nâng cấp tài khoản tương ứng. Provider Google, callback/redirect URL và các điều kiện xác thực phải cấu hình trên môi trường đích; bật biến không tự cấu hình provider. Tham khảo code `apps/web/src/auth-client.ts` và `account-access.ts` trước khi đổi rollout.

Chỉ public key được đưa vào biến `VITE_`; tuyệt đối không đưa secret/service-role key vào browser, Git hoặc tài liệu. Migration, cron, provider và môi trường Preview/Production cần được chủ dự án điều phối. Không tự áp migration hay kiểm thử ghi dữ liệu trên backend dùng chung chỉ để chạy local.

## Giới hạn và cộng tác

- Replay xác nhận chuỗi nước hợp lệ, chưa chứng minh thời gian client trung thực hoặc chống solver ngoài. Chưa có cam kết tải đồng thời từ benchmark/load test.
- Các mục tiêu F2L/một mặt không đồng nghĩa có solver/trainer. Không coi roadmap hoặc trang study là tính năng đã phát hành.
- Lưu trữ trình duyệt gắn với origin; đổi tên miền, xóa dữ liệu hoặc đổi thiết bị có thể làm mất bản local. Giữ backup và liên kết tài khoản khi cần truy cập hồ sơ cloud.
- Đọc [AGENTS.md](AGENTS.md) trước khi sửa. Một agent ghi checkout tại một thời điểm; xem file bàn giao local nếu được cung cấp. Merge PR và thay đổi dữ liệu cần đúng quyền đã duyệt.
- [Tiến trình đến #107](docs/progress.md) là mục lục phát triển mới. [Spec](docs/spec/) và [decisions](docs/spec/decisions.md) giữ hợp đồng kỹ thuật; tài liệu lịch sử cũ vẫn được giữ nhưng phải đối chiếu code/PR mới trước khi dùng.