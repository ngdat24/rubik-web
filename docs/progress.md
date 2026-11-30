# Tiến trình Rubik Lab đến PR #107

Đối chiếu ngày 30/11/2026, code tại `c1ceb06` trên nhánh `codex/docs-readme-progress`. Đây là lịch sử triển khai trong repository, không phải xác nhận trạng thái deployment, cấu hình Auth hay migration trên máy chủ hiện tại.

## Nguồn và cách đọc

Danh sách dưới lấy trực tiếp bằng `gh pr list --repo ngdat24/rubik-web --state merged --limit 200 --json number,title,url`, lọc số PR từ 1 đến 107 và đối chiếu `git log` cùng source hiện tại. Số PR không liên tục: #24, #37 và #71 không có trong kết quả đã merge; không suy đoán nội dung hoặc tính là đã phát hành. Các PR sửa lại hành vi cũ được diễn giải theo code cuối cùng, không cộng tất cả hành vi lịch sử thành tính năng hiện hành.

## Tính năng đã có trong code

| Nhóm | Chức năng hiện có | Điểm đối chiếu |
| --- | --- | --- |
| Engine | Rubik N=2..10; parser mặt/lớp/wide/x-y-z, M/E/S cho 3×3; scramble seed, predicates, thống kê | `packages/engine/src/index.ts` |
| Hiển thị và input | Three.js, animation hàng đợi, camera/zoom, WebGL recovery; bàn phím tùy chỉnh, hồ sơ phím, chuột trái kéo lớp kể cả khe/viền, chuột phải xoay camera, cảm ứng | `packages/renderer`, `packages/controller`, `apps/web/src/drag.ts` |
| Luyện tập | Chuẩn bị scramble, inspection, timer timestamp input, +2/DNF, lịch sử/thống kê theo size; IndexedDB và backup JSON/CSV | `packages/timer`, `apps/web/src/timer-controls.ts` |
| Hồ sơ và Auth | Hồ sơ khách, liên kết và đăng nhập Google; code luồng tên đăng nhập/mật khẩu tùy cờ cấu hình | `apps/web/src/auth-client.ts`, `account-access.ts`, `server` |
| BXH | Top lượt giải 2×2/3×3, trang toàn cầu tối đa 1.000 lượt, bảng tuần và bảng Time Limit | `apps/web/src/weekly-board.ts`, `time-limit-board.ts`, `server` |
| 1v1 | Mã phòng, tạo/vào/sẵn sàng/thoát/đấu lại; 2×2, 3×3, F2L, một mặt; 1–5 ván, 1–5 phút/ván, đổi mode giữa ván; đối thủ thu nhỏ; tùy chọn skin/giảm đồ họa và cược CB/ZN | `apps/web/src/one-on-one.ts`, `shared/race-rules.mjs`, `server` |
| Time Limit | Solo theo thời gian, mục tiêu full/F2L/một mặt; bảng riêng, vé và thưởng theo luật kinh tế | `apps/web/src/race.ts`, `server`, `supabase/migrations` |
| Kinh tế và shop | CB/ZN, ledger, nhiệm vụ ngày/online/PB, thưởng tuần/mùa, giữ tiền cược; shop/hòm/vòng quay/kho/trang bị, skin theo kích thước | `apps/web/src/shop.ts`, `wallet.ts`, `daily-quests.ts`, `server` |
| Skin đặc biệt | Champion 2×2/3×3; tên riêng, hiệu ứng và SFX; Prometheus có art chi tiết, dạng giải nhẹ, trộn có animation và hiệu ứng hoàn thành | `apps/web/src/champion-ice-turn.ts`, `prometheus-live.ts`, `prometheus-unification.ts` |
| Cộng đồng và UI | Chat chung, thời gian Việt Nam, phân trang; gửi yêu cầu liên kết Google; Việt/Anh; thanh điều hướng chung, bố cục mobile hai dòng; privacy policy | `apps/web/src/community-chat.ts`, `navigation.ts`, `navigation.css`, `auth-client.ts` |
| Vận hành | LAN server, Vercel Functions + Supabase; CI PR/main, test Chrome/WebGL tuần tự trong test:cloud | `tools/lan`, `vercel.json`, `.github/workflows/ci.yml`, `package.json` |

Lưu ý: F2L/một mặt là mục tiêu thi đấu, không đồng nghĩa có trainer/solver. Replay xác minh chuỗi nước, không chứng minh thời gian client trung thực. Quà một lần và nghiệm thu staging trong lịch sử không phải phần thưởng lặp lại cho mọi tài khoản mới. Luồng Auth thực tế phụ thuộc biến môi trường và provider; không kết luận từ code rằng production đã bật mọi luồng.

## Các nhóm PR đã merge

### PR #1–#8: Nền tảng engine và renderer

Từ engine thuần đến hình học 2–10, màu, animation, camera, tối ưu instancing và kiểm tra WebGL.

- [#1](https://github.com/ngdat24/rubik-web/pull/1) — cập nhật giai đoạn 2
- [#2](https://github.com/ngdat24/rubik-web/pull/2) — Giai đoạn 3 · R0: Khung renderer và demo 3D
- [#3](https://github.com/ngdat24/rubik-web/pull/3) — Giai đoạn 3 · R1: Hình học tĩnh Rubik N=2..10
- [#4](https://github.com/ngdat24/rubik-web/pull/4) — Giai đoạn 3 · R2: Đồng bộ màu, Reset và Scramble
- [#5](https://github.com/ngdat24/rubik-web/pull/5) — Giai đoạn 3 · R3: Animation xoay lớp và đối chiếu hoán vị
- [#6](https://github.com/ngdat24/rubik-web/pull/6) — Giai đoạn 3 · R4: Hàng đợi animation và tốc độ động
- [#7](https://github.com/ngdat24/rubik-web/pull/7) — Giai đoạn 3 · R5: Camera và nhập chuỗi nước
- [#8](https://github.com/ngdat24/rubik-web/pull/8) — Giai đoạn 3 · R6: InstancedMesh, WebGL recovery và Playwright

### PR #9–#13: Controller và thao tác

Input gate, phím tùy chỉnh, kéo lớp và cảm ứng; named locks chuẩn bị cho timer.

- [#9](https://github.com/ngdat24/rubik-web/pull/9) — I0: shared controller, input gating and move events
- [#10](https://github.com/ngdat24/rubik-web/pull/10) — I1: mnemonic keyboard controls, held layers and wide moves
- [#11](https://github.com/ngdat24/rubik-web/pull/11) — I2: custom keybindings, profiles and JSON backups
- [#12](https://github.com/ngdat24/rubik-web/pull/12) — Complete Phase 4: picking, layer dragging and touch
- [#13](https://github.com/ngdat24/rubik-web/pull/13) — T0: named input locks and atomic move gates

### PR #14–#23: Timer, lịch sử và LAN

Inspection, timestamp input, thống kê, giao diện luyện tập, lưu local/backup và LAN.

- [#14](https://github.com/ngdat24/rubik-web/pull/14) — T1: pure input-clock inspection and solve timer
- [#15](https://github.com/ngdat24/rubik-web/pull/15) — T2: timer UI, two-step Space and optional view-relative keyboard
- [#16](https://github.com/ngdat24/rubik-web/pull/16) — T3: solve history, original penalties and per-size statistics
- [#17](https://github.com/ngdat24/rubik-web/pull/17) — UI: cube-first workspace, compact timer and session sidebar
- [#18](https://github.com/ngdat24/rubik-web/pull/18) — T4: timer browser validation and touch run coverage
- [#19](https://github.com/ngdat24/rubik-web/pull/19) — T5: Phase 5 specifications, decisions and final status
- [#20](https://github.com/ngdat24/rubik-web/pull/20) — Polish controls, view-relative defaults and LAN compatibility
- [#21](https://github.com/ngdat24/rubik-web/pull/21) — Local history persistence and validated JSON/CSV backups
- [#22](https://github.com/ngdat24/rubik-web/pull/22) — Server LAN: tự lưu kết quả và bảng xếp hạng 2×2, 3×3
- [#23](https://github.com/ngdat24/rubik-web/pull/23) — Khép Giai đoạn 6: timer batch, lưu trữ và đồng bộ đặc tả

### PR #24–#42: Cloud, thi đấu và tài liệu nền

Đồng bộ tăng dần, BXH, hồ sơ khách, phòng mời/tái sử dụng, Time Limit, ngôn ngữ và workflow. Luật phòng 3 phút ở giai đoạn này đã được #91 mở rộng.

- [#25](https://github.com/ngdat24/rubik-web/pull/25) — Giảm băng thông: đồng bộ lịch sử tăng dần, dừng tab ẩn
- [#26](https://github.com/ngdat24/rubik-web/pull/26) — Top 10 lượt giải từ trước tới nay, cho phép lặp người chơi
- [#27](https://github.com/ngdat24/rubik-web/pull/27) — 11b: Phòng mời 1v1, giờ server và xác minh từng khối
- [#28](https://github.com/ngdat24/rubik-web/pull/28) — Hồ sơ chỉ đặt tên: bỏ giao diện email và mật khẩu
- [#29](https://github.com/ngdat24/rubik-web/pull/29) — Ổn định đồng hồ và polling của test 1v1 trên CI
- [#30](https://github.com/ngdat24/rubik-web/pull/30) — 1v1: Rubik của mình bên trái, đối thủ bên phải
- [#31](https://github.com/ngdat24/rubik-web/pull/31) — 1v1: không bỏ qua Sẵn sàng/Bỏ cuộc khi đang đồng bộ
- [#32](https://github.com/ngdat24/rubik-web/pull/32) — 1v1: thêm Một mặt bất kỳ, mọi mode thi đấu 3 phút
- [#33](https://github.com/ngdat24/rubik-web/pull/33) — Luyện tập: tự scramble sau hủy/giải xong, giữ nguyên khi DNF
- [#34](https://github.com/ngdat24/rubik-web/pull/34) — Time Limit: solo 3 phút, ba mục tiêu và bảng xếp hạng riêng
- [#35](https://github.com/ngdat24/rubik-web/pull/35) — Giảm lag online: API gần database và lấy scramble khi hết đếm ngược
- [#36](https://github.com/ngdat24/rubik-web/pull/36) — Tài liệu: tổng kết triển khai, workflow hai người và hướng dẫn AI cộng tác viên
- [#38](https://github.com/ngdat24/rubik-web/pull/38) — Tài liệu: hướng dẫn bạn mới tham gia từ setup đến PR đầu tiên
- [#39](https://github.com/ngdat24/rubik-web/pull/39) — Dọn tài liệu lỗi thời và thống nhất hướng dẫn hiện hành
- [#40](https://github.com/ngdat24/rubik-web/pull/40) — Phòng 1v1 dùng lại: mã 8 ký tự, đổi mode, đấu lại và rời phòng
- [#41](https://github.com/ngdat24/rubik-web/pull/41) — Time Limit: làm rõ mode lượt chơi và tab bảng xếp hạng
- [#42](https://github.com/ngdat24/rubik-web/pull/42) — Codex/language switcher

### PR #43–#55: Shop, kinh tế và phát hành

Inventory, challenge/replay, ví, nhiệm vụ, vé, bảng tuần, escrow, chốt mùa; shop Hydrogen và nghiệm thu. Các PR quà tặng là sự kiện một lần.

- [#43](https://github.com/ngdat24/rubik-web/pull/43) — Thêm kho skin và trang bị bảng màu
- [#44](https://github.com/ngdat24/rubik-web/pull/44) — Xác minh lượt luyện tập từ scramble máy chủ
- [#45](https://github.com/ngdat24/rubik-web/pull/45) — Thêm ví, sổ cái và thưởng luyện tập Solo
- [#46](https://github.com/ngdat24/rubik-web/pull/46) — Thêm nhiệm vụ ngày, chuyên cần và thưởng PB
- [#47](https://github.com/ngdat24/rubik-web/pull/47) — Thêm vé và thưởng Time Limit Full 3×3
- [#48](https://github.com/ngdat24/rubik-web/pull/48) — Thêm bảng xếp hạng tuần và chốt thưởng ZN
- [#49](https://github.com/ngdat24/rubik-web/pull/49) — Thêm giữ tiền cược và quyết toán 1v1
- [#50](https://github.com/ngdat24/rubik-web/pull/50) — Chốt mùa và hoàn cược trước khi reset ví
- [#51](https://github.com/ngdat24/rubik-web/pull/51) — Hoàn thiện cửa hàng và vòng quay Hydrogen v2
- [#52](https://github.com/ngdat24/rubik-web/pull/52) — Ghi lịch sử shop, skin, tiền tệ và nghiệm thu staging
- [#53](https://github.com/ngdat24/rubik-web/pull/53) — Tặng ngay 200 CB quà tân thủ khi tạo hồ sơ
- [#54](https://github.com/ngdat24/rubik-web/pull/54) — Phát hành shop, skin và hệ thống tiền tệ Hydrogen v2
- [#55](https://github.com/ngdat24/rubik-web/pull/55) — Sửa kiểm tra reset mùa trên staging đã có ví

### PR #56–#67: Điều khiển, nhiệm vụ và Champion

Tinh chỉnh skin/nhiệm vụ, đổi lại chuột trái kéo lớp ở #59, kéo từ khe/viền; Champion riêng theo kích thước và tối ưu.

- [#56](https://github.com/ngdat24/rubik-web/pull/56) — Tinh chỉnh hai skin và sửa lưu nhiệm vụ ngày
- [#57](https://github.com/ngdat24/rubik-web/pull/57) — Chuột phải kéo lớp, chuột trái xoay camera tự do 360°
- [#58](https://github.com/ngdat24/rubik-web/pull/58) — Tặng một lần 1.000 CB cho tài khoản cũ
- [#59](https://github.com/ngdat24/rubik-web/pull/59) — Chuột trái kéo lớp, chuột phải xoay góc nhìn giữ hướng đứng
- [#60](https://github.com/ngdat24/rubik-web/pull/60) — Cho phép kéo lớp từ viền đen và khe giữa sticker
- [#61](https://github.com/ngdat24/rubik-web/pull/61) — Sửa nhiệm vụ luyện tập: 3 lượt 3×3 thay cho 5×5
- [#62](https://github.com/ngdat24/rubik-web/pull/62) — Điều chỉnh thưởng kinh tế, giữ nhiệm vụ online 10 phút
- [#63](https://github.com/ngdat24/rubik-web/pull/63) — Thêm Champion Apex Chrono 2×2/3×3, cấp riêng và đổi tên 500 CB
- [#64](https://github.com/ngdat24/rubik-web/pull/64) — Tối ưu Champion: gộp chi tiết, dùng chung texture và nghỉ render khi đứng yên
- [#65](https://github.com/ngdat24/rubik-web/pull/65) — Đưa Champion vào kho skin 2×2/3×3 và bỏ trang chọn viền
- [#66](https://github.com/ngdat24/rubik-web/pull/66) — Tổng quan Rubik Lab đến #65 và làm rõ tài liệu lỗi thời
- [#67](https://github.com/ngdat24/rubik-web/pull/67) — Sửa chữ ký/logo Champion 2×2 bị nhân đôi sau scramble

### PR #68–#85: Vật liệu skin, BXH và điều hướng

Study Prometheus, skin trắng/xanh/tím, Top 1000, điều hướng, nhiệm vụ và CI; demo tím riêng đã gỡ bằng #82, không coi study là đầy đủ tính năng web chính.

- [#68](https://github.com/ngdat24/rubik-web/pull/68) — Prometheus: giao diện vòng quay và tên riêng; study đã tách
- [#69](https://github.com/ngdat24/rubik-web/pull/69) — [Study] Prometheus 3D: tối ưu giữ nguyên hiệu ứng, tách khỏi bản phát hành
- [#70](https://github.com/ngdat24/rubik-web/pull/70) — Giữ Champion 3×3 đã trang bị khi vào Time Limit và 1v1
- [#72](https://github.com/ngdat24/rubik-web/pull/72) — Bảy skin trắng: vật liệu, kiểu viền và logo tâm
- [#73](https://github.com/ngdat24/rubik-web/pull/73) — Tặng một lần 5 ZN cho 17 hồ sơ trước cutoff 19/11
- [#74](https://github.com/ngdat24/rubik-web/pull/74) — Thêm trang Bảng xếp hạng tối đa 1.000 lượt giải 2×2 / 3×3
- [#75](https://github.com/ngdat24/rubik-web/pull/75) — Bảy skin xanh: vật liệu, logo ĐS vàng và kiểu nắp riêng
- [#76](https://github.com/ngdat24/rubik-web/pull/76) — Thêm thanh điều hướng chung, menu Mode và đếm ngày mùa
- [#77](https://github.com/ngdat24/rubik-web/pull/77) — Tránh chạy CI trùng trên PR và hủy run đã lỗi thời
- [#78](https://github.com/ngdat24/rubik-web/pull/78) — Tinh gọn Trang chủ và hiển thị tiến trình nhiệm vụ ngày
- [#79](https://github.com/ngdat24/rubik-web/pull/79) — Đồng bộ tên migration nhiệm vụ ngày với Supabase
- [#80](https://github.com/ngdat24/rubik-web/pull/80) — feat(web): bộ demo vật liệu và ngoại hình 9 skin tím
- [#81](https://github.com/ngdat24/rubik-web/pull/81) — feat(shop): áp dụng 9 skin tím vào catalog và renderer web thật
- [#82](https://github.com/ngdat24/rubik-web/pull/82) — Gỡ trang demo 9 skin tím của #80
- [#83](https://github.com/ngdat24/rubik-web/pull/83) — Đồng bộ tên migration skin tím với Supabase
- [#84](https://github.com/ngdat24/rubik-web/pull/84) — Tăng nhẹ ánh sáng Vảy Giáp Rồng và Bánh Răng Cơ Khí
- [#85](https://github.com/ngdat24/rubik-web/pull/85) — Tách nguồn nhận 6 skin tím Tiêu chuẩn và 4 skin Mùa 1

### PR #86–#92: Tài khoản, chat và 1v1 mới

Liên kết hồ sơ/Google-only, privacy policy, sửa skin và nhắc đăng nhập; chat; 1v1 nhiều ván/mode/thời gian/cược và tốc độ tương đương Trang chủ.

- [#86](https://github.com/ngdat24/rubik-web/pull/86) — Đăng nhập bằng tên và mật khẩu, liên kết hồ sơ cũ
- [#87](https://github.com/ngdat24/rubik-web/pull/87) — Add Rubik Lab privacy policy
- [#88](https://github.com/ngdat24/rubik-web/pull/88) — Allow a Google-only account rollout
- [#89](https://github.com/ngdat24/rubik-web/pull/89) — fix lỗi skin time limit và đăng nhập
- [#90](https://github.com/ngdat24/rubik-web/pull/90) — Thêm Kênh chat trên trang chủ
- [#91](https://github.com/ngdat24/rubik-web/pull/91) — Đổi mới phòng đấu 1v1
- [#92](https://github.com/ngdat24/rubik-web/pull/92) — Đồng bộ tốc độ xoay 1v1 với Trang chủ

### PR #93–#100: Hiệu năng, tải trang và Champion 2×2

Tích hợp Prometheus, giảm chờ tác vụ, chống flash trắng nhưng khôi phục stylesheet/bố cục 1v1, hiệu ứng băng/SFX Champion và dừng polling trận kết thúc.

- [#93](https://github.com/ngdat24/rubik-web/pull/93) — Sửa khối 3D skin mùa giải Lửa thiêng Prometheus
- [#94](https://github.com/ngdat24/rubik-web/pull/94) — Giảm độ trễ thao tác ở cửa hàng và Trang chủ
- [#95](https://github.com/ngdat24/rubik-web/pull/95) — Sửa nháy trắng khi vào 1v1
- [#96](https://github.com/ngdat24/rubik-web/pull/96) — Ổn định kiểm thử đồng bộ khi tab bị ẩn
- [#97](https://github.com/ngdat24/rubik-web/pull/97) — Khôi phục bố cục cũ của 1v1
- [#98](https://github.com/ngdat24/rubik-web/pull/98) — Thay hiệu ứng xoay Champion 2×2 bằng dải băng
- [#99](https://github.com/ngdat24/rubik-web/pull/99) — Đổi tiếng xoay Champion 2×2
- [#100](https://github.com/ngdat24/rubik-web/pull/100) — Dừng polling khi trận 1v1 đã kết thúc

### PR #101–#107: Prometheus, mobile và CI

Khôi phục art/solve FX, input sau từng nước, scramble 3,5 giây/dạng nhẹ, kéo tầng/FX và tiến trình xoay; mobile hai dòng; cloud browser tests chạy tuần tự.

- [#101](https://github.com/ngdat24/rubik-web/pull/101) — Khôi phục chi tiết, hiệu ứng hoàn thành và độ mượt Prometheus
- [#102](https://github.com/ngdat24/rubik-web/pull/102) — Sửa Prometheus chỉ xoay được một nước và giảm tính toán shader thừa
- [#103](https://github.com/ngdat24/rubik-web/pull/103) — Prometheus: trộn 3,5 giây, dạng giải nhẹ và giữ khối sau hoàn thành
- [#104](https://github.com/ngdat24/rubik-web/pull/104) — Khôi phục kéo tầng và hiệu ứng xoay Prometheus ở dạng nhẹ
- [#105](https://github.com/ngdat24/rubik-web/pull/105) — Đồng bộ tốc độ xoay Prometheus với Rubik thường
- [#106](https://github.com/ngdat24/rubik-web/pull/106) — Gọn thanh điều hướng điện thoại thành hai dòng
- [#107](https://github.com/ngdat24/rubik-web/pull/107) — Ổn định CI: tránh chạy chồng các test Chrome/WebGL
