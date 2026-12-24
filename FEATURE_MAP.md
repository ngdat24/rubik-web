# Tra cứu giao diện Rubik Lab

Đường dẫn HTML tính từ apps/web. Đường dẫn TS/CSS tính từ apps/web/src.

| Trang hoặc vùng | Entry point và CSS | Selector cốt lõi |
| --- | --- | --- |
| AI Coach · learn.html | learn.ts, coach/copy.ts, coach/handoff.ts · learn.css | #viewport, #coach-panel, #learning-hub, #method-group, #assist-levels, #coach-why, #coach-alt, #coach-demo, #coach-blind-next, #coach-lang, #key-hint |
| Trang chủ / luyện tập · index.html | main.ts, timer-controls.ts, keyboard.ts, drag.ts · style.css | #viewport, #timer-start, #timer-readout, #timer-phase, #key-settings-open, #key-settings, #skin-low-fx |
| Cửa hàng / kho skin · index.html | shop.ts · shop.css | #shop-open, #economy-wallet, #shop-dialog |
| 1v1 · race.html | race-entry.ts → one-on-one.ts nếu bật VITE_ONE_ON_ONE_MATCHES và không có room; còn lại race.ts · one-on-one.css, style.css | #duel-create, #duel-join, #duel-mode, [data-chip-for]; dự phòng #race-create, #race-join-form, #race-mode, #race-lobby-controls |
| Time Limit · time-limit.html | race.ts, time-limit-board.ts · time-limit.css, style.css | #viewport, #race-create, #race-mode, #race-clock, #tl-ticket-badge, #tl-focus-btn, #tl-tab-board, #tl-tab-chat, [data-tl-mode], [data-time-mode] |
| BXH · leaderboard.html | full-leaderboard.ts · full-leaderboard.css, style.css | #board-title, #board-refresh, [data-size], [data-community-chat] |
| Tài khoản · account-access.html | account-access.ts, auth-client.ts · account-access.css, style.css | #access-status, #access-home, #login, #signup |
| Xem thử skin · skin-preview.html | skin-preview.ts, skin-preview-registry.ts · CSS trong HTML | #skin, #size, #stage |
| Điều hướng chung | navigation.ts, i18n.ts, theme.ts · navigation.css, theme-tokens.css | [data-nav=home], [data-nav=learn], [data-nav=board], #economy-wallet, #nav-theme-toggle, html[data-theme] |
| Chat cộng đồng | community-chat.ts · community-chat.css | [data-community-chat], [data-quick-chat] |

Playwright nằm ở apps/web/e2e. Dùng **npm run check:ui** trước bàn giao và trong Pre-Push Gate. Lệnh đối chiếu với merge-base của origin/main và kiểm tra cả thay đổi local. Với snapshot đã commit, truyền --base, --head và --branch sau dấu --.

Selector động và reduced motion có cascade phức tạp có thể cần kiểm tra thủ công. Playwright xác nhận hành vi thực tế.
