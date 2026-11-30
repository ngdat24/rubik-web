# Bàn giao Rubik Lab cho Antigravity và Codex CLI

Cập nhật: 30/11/2026 (Việt Nam). File do người dùng yêu cầu tạo để bàn giao ngữ cảnh. Đây là ảnh chụp trạng thái, không thay thế code, AGENTS.md hoặc kiểm tra GitHub hiện tại.

## 1. Bắt đầu tại đây

- Thư mục: `C:\Users\lenovo\rubik-web`.
- Repository: https://github.com/ngdat24/rubik-web
- Website chính: https://rubiklab.online/ (trước đây dùng tên miền Vercel).
- Đọc `AGENTS.md`, `docs/project-history-and-github-workflow.md`, `docs/spec/decisions.md` và spec/API liên quan trước khi sửa code. Tài liệu lịch sử có thể chứa URL, trạng thái và thông số cũ; đối chiếu code mới.
- Trao đổi bằng tiếng Việt; giải thích dễ hiểu, ngắn gọn. Người dùng đang học thêm về Git, CI, Vercel, Supabase.
- Khi nhận phiên mới: kiểm tra `git status --short`, `git branch --show-current`, `git log -5 --oneline`; kiểm tra PR/CI mới nhất trước hành động phát hành.

## 2. Trạng thái local đã kiểm tra lúc tạo file

- Nhánh hiện tại: `codex/ci-browser-resource-limit`.
- HEAD: `c6eee2a` — Serialize cloud browser tests to avoid CI resource contention.
- Commit trước: `c1788c2` — Gọn thanh điều hướng điện thoại thành hai dòng (#106).
- Commit trước nữa: `78e227a` — Match Prometheus turn progress to the standard renderer (#105).
- Không có thay đổi tracked khi kiểm tra; có các mục untracked từ trước, phải giữ nguyên:
  - `.codex-attachments/`
  - `docs/ban-giao-sang-va-ai-skin-system.md`
  - `docs/ghi-chu-loi-race-polling.md`
  - `docs/tong-hop-chinh-sua-pr43-pr49.md`
  - `phan-tich-tien-te-va-skin-collaborator.md`
  - `sfx-edit/`
- File bàn giao này được tạo sau lần kiểm tra trên, chưa commit. Không tự đưa các file untracked khác vào PR.

## 3. PR còn cần chú ý

Theo lần kiểm tra GitHub trước trong cuộc trò chuyện, chưa kiểm tra lại từ xa khi viết file này:

- PR #106 đã merge: điều hướng điện thoại hai dòng; dòng đầu có Rubik Lab, CB/ZN, ngôn ngữ; dòng dưới có Trang chủ, Mode, BXH nhỏ hơn, Thời trang và tam giác mở Hồ sơ.
- Main push CI từng fail vì test Chrome/WebGL timeout; chạy lại job lỗi đã pass.
- PR #107: https://github.com/ngdat24/rubik-web/pull/107
- PR #107 chỉ thêm `--test-concurrency=1` vào script `test:cloud` ở `package.json`, tránh test trình duyệt/WebGL tranh tài nguyên. Không tăng timeout, bỏ test hoặc thay giao diện.
- Lần kiểm tra trước: local `test:cloud` pass 14/14 và CI PR pass; PR #107 còn mở, chưa được người dùng duyệt merge riêng.
- Phải xác minh trạng thái/head/CI hiện tại trước khi tiếp tục. Yêu cầu tạo file bàn giao không phải quyền merge #107.

## 4. Kiến trúc và điểm cần giữ

- TypeScript monorepo: `packages/engine`, `packages/renderer`, `packages/controller`, `packages/timer`, `apps/web`; web dùng Vite và Three.js.
- Engine thuần, không phụ thuộc DOM/Three.js/React. Không sửa engine khi chưa được cho phép theo AGENTS.md.
- Controller sở hữu Cube, áp nước và ghi timestamp input. Renderer nhận snapshot để hiển thị, không tự áp nước hay quyết định thời gian giải.
- `enqueueMove(move, stateAfter)` hiển thị chuyển động; `setState` hủy animation/hàng đợi và hiển thị ngay. Không thay nhầm animation bằng cập nhật tức thì.
- Vercel phục vụ frontend; Supabase cung cấp dữ liệu, Auth và các dịch vụ backend liên quan. CI là kiểm tra riêng, deployment thành công không đồng nghĩa CI pass.
- Điều hướng chung: `apps/web/src/navigation.ts`, `apps/web/src/navigation.css`.
- Phòng 1v1, Time Limit, shop, skin, tiền tệ, chat và liên kết Google đã có triển khai; kiểm tra code thực tế trước khi cho rằng một chức năng còn thiếu.

## 5. Prometheus: các yêu cầu quan trọng đã làm gần đây

- Người dùng nhiều lần báo lag, chỉ xoay được một nước, mất hiệu ứng và sai tốc độ; không coi một ảnh tĩnh hay demo riêng là đủ để xác nhận hết lỗi.
- Chỉ riêng Prometheus: chuẩn bị scramble có hoạt ảnh khoảng 3–4 giây, chuyển từ dạng chi tiết sang dạng nhẹ để chơi; khi giải xong hiện hiệu ứng hoàn thành, chờ người chơi bấm chuẩn bị lượt tiếp theo, không tự scramble ngay.
- Giữ animation xoay lớp theo thao tác kéo, góc thả, vệt xoay và hướng quay đúng; không để xoay tức thì hoặc mất hiệu ứng vì dùng dạng nhẹ.
- PR #105 căn tiến trình/tốc độ animation Prometheus theo renderer thường. Không hoàn tác khi tối ưu hiệu năng.
- Phản hồi trước còn có đỏ/cam khó phân biệt và thiếu art gốc; đối chiếu bản đang chạy khi nhận lỗi mới.

## 6. Quy trình và giới hạn

- Mỗi việc một nhánh/PR nhỏ, làm đúng scope. Người dùng duyệt merge từng PR; quyền merge một PR không áp dụng cho PR khác.
- Fast mode: kiểm tra local đúng phạm vi, gom một Preview khi xong nếu có thay đổi cần xem; CI đầy đủ trên PR. Báo rõ phần chưa kiểm tra; không chạy mô phỏng hay lặp test dài không cần thiết.
- Lệnh gốc: `npm run dev`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`; chọn thêm test cloud/race/time-limit theo phạm vi và quy định AGENTS.md.
- Không tự sửa tài liệu hay tạo thêm báo cáo MD/TXT khi chưa được yêu cầu. File này là ngoại lệ đã được yêu cầu rõ.
- Không tự đổi giao diện khi chỉ được yêu cầu sửa flash trắng/hiệu năng/CI.
- Không đổi inventory, số dư, tài khoản, dữ liệu production hoặc apply migration nếu chưa có quyền cụ thể cho việc đó. Preview có thể dùng chung backend; không suy Preview là môi trường dữ liệu an toàn riêng.
- Supabase Log Query từng tăng mạnh: tránh đọc log rộng, quét lặp hoặc polling Logs Explorer. Ưu tiên code, test và truy vấn chẩn đoán có phạm vi nhỏ khi thực sự cần.
- Không ghi mật khẩu, client secret, token hoặc service-role key vào file/PR/chat. Không sao chép bí mật từ lịch sử vào bàn giao.

## 7. Phối hợp Antigravity, Codex và Orchestra

- Luật phối hợp chính thức nằm trong AGENTS.md; các luật kỹ thuật, scope và quyền merge của dự án vẫn giữ nguyên. STATUS.md hiện chưa có, không tạo thêm ở task này.
- Antigravity Neon/Hydrogen triển khai tính năng, UI/CSS/3D và refactor nhỏ theo kế hoạch đã chốt. Carbon dùng cho thiết kế phức tạp hoặc bug chưa giải được sau hai vòng có chẩn đoán; người dùng chọn model/phiên và chuyển về model thường sau thiết kế.
- Codex review diff, edge-case, test và build; được sửa lỗi trong scope khi nhận lượt ghi độc quyền. Ưu tiên Sol cho việc thường, Astra cho logic phức tạp nếu người dùng chọn và tài khoản hỗ trợ; tên model không phải điều kiện bắt buộc.
- Gemini Web chỉ cố vấn ngoài luồng; mọi đề xuất phải đối chiếu code/spec, không thay thế kiểm thử hay quyền duyệt của người dùng.
- Orchestra trong Antigravity là vai trò điều phối: chia task, phạm vi file, người thực hiện, tiêu chí đạt và tổng hợp kết quả. Chưa xác minh plugin/cấu hình Orchestra thực tế; không giả định có cầu nối Codex, tự chia sẻ hội thoại hoặc khóa file tự động.
- Chỉ một agent được ghi trong checkout, bao gồm tài liệu, lockfile, Git index và output build. Agent còn lại chỉ đọc/chờ, không chạy build/test ghi output. Không tự spawn subagent hoặc chạy nhiều agent ghi song song khi chưa được người dùng yêu cầu cụ thể.
- Vòng làm việc: người dùng giao scope → Orchestra lập thứ tự (nếu dùng) → Antigravity nhận lượt ghi/triển khai → dừng tác vụ ghi và bàn giao → Codex nhận lượt, review/test/sửa trong scope → ghi kết quả và trả lượt. Đổi kiến trúc hoặc scope cần người dùng duyệt hướng.
- Quyền ghi là quy ước, không phải mutex tự động. Xác nhận người nhận trước khi chuyển; không tự giành lượt từ timestamp cũ. Trước khi bàn giao phải kiểm tra git diff/status và dừng tác vụ ghi đang chạy.
- Muốn song song phải được đồng ý và dùng worktree/checkouts riêng; hai tên nhánh trong cùng thư mục không cách ly file. Task này không tạo worktree.
- Pass nghĩa là các kiểm tra cần thiết cho scope đã đạt trên đúng commit/nội dung hiện tại; ghi lệnh, kết quả và phần chưa kiểm tra. PR vẫn cần lint/typecheck/test/build và CI theo luật gốc, kiểm tra UI khi phù hợp. CI xanh không tự cấp quyền merge, deploy hay thay đổi dữ liệu/migration Supabase.
- Chỉ cập nhật ngắn mục bàn giao đang hoạt động khi chuyển lượt; không tự sửa tài liệu khác. Nếu sau này người dùng yêu cầu STATUS.md, giữ dưới 60 dòng về mục tiêu/tiến độ, không chép lại bàn giao.
- CLI đã được xác nhận lên 0.172.0 ở lần kiểm tra trước; xác minh lại khi chẩn đoán. Model khả dụng phải kiểm tra theo tài khoản/client, không suy giới hạn Plus chỉ từ lỗi model.
- Phiên mới có ngữ cảnh riêng; có thể resume cùng hội thoại hoặc fork nếu client hỗ trợ. Không cùng điều khiển hội thoại đang mở ở app khác, không xóa khóa để ép mở.
- Kit=Code đã được gỡ theo yêu cầu người dùng; không tự cài hoặc bật lại.

## 8. Bàn giao đang hoạt động

- Task: viết lại README.md và tạo docs/progress.md; ngày 30/11/2026.
- Agent/lượt ghi: Codex hoàn tất tài liệu, trả lượt; người nhận tiếp theo xác nhận trước khi ghi.
- Nhánh/gốc: `codex/docs-readme-progress`, HEAD `c1ceb06` (merge #107).
- File sửa/tạo: `README.md`, `docs/progress.md`; chỉ cập nhật thêm mục 8 này theo yêu cầu. AGENTS.md đang có thay đổi từ trước, không sửa ở task này.
- Nguồn: code hiện tại, git log và gh pr list --state merged; đã lấy 104 PR trong phạm vi #1–#107, không có #24/#37/#71 trong danh sách merged.
- Nội dung: README về tính năng/chạy local/LAN/lệnh/kiến trúc; progress nhóm lịch sử PR, liệt kê đầy đủ các PR merged và tính năng đối chiếu source. Giữ nguyên tài liệu cũ.
- Kiểm tra: diff --check, phạm vi file, link tương đối và độ phủ số PR; không chạy build/test ứng dụng vì chỉ Markdown. Chưa xác minh cấu hình/deployment/Supabase thực tế.
- Chưa commit/push/merge. Cần review độ chính xác nội dung và các link; không đưa file untracked ngoài scope vào commit.

Khi chuyển task, thay nội dung mục này bằng bản bàn giao mới; không nối lịch sử dài. Giữ các trường task, agent/lượt ghi, nhánh/commit, file đã sửa, thay đổi chính, lệnh test và kết quả/giới hạn, điểm cần review và người nhận.

## 9. Prompt gợi ý cho phiên mới

> Đọc AGENTS.md, BAN_GIAO_ANTIGRAVITY_CODEX.md và STATUS.md nếu có. Kiểm tra Git, PR #107 và mục bàn giao đang hoạt động. Chỉ báo cáo; chưa sửa file hoặc chạy build/test ghi output tới khi nhận lượt ghi. Không tự merge, đổi model, spawn agent, bật hook hay thay dữ liệu Supabase. Nếu dùng Orchestra, điều phối tuần tự theo luật một agent ghi tại một thời điểm. Giữ các file untracked ngoài scope.
