# Quy ước làm việc

## Phối hợp Antigravity, Codex CLI và Orchestra

- Trước khi thao tác file: đọc AGENTS.md, BAN_GIAO_ANTIGRAVITY_CODEX.md và STATUS.md nếu có; sau đó đọc spec/API liên quan. Hiện không có STATUS.md: không tạo file trạng thái trùng lặp. Quy tắc kỹ thuật bên dưới vẫn áp dụng; bàn giao không tự mở rộng scope hay quyền phát hành.
- **Phân công mặc định 70/30** theo công sức ước tính cho mỗi đầu việc. Tỷ lệ này giúp tiết kiệm quota Codex, không phải số đo quota thực tế.
  - **Antigravity (AGY) ~70%** nhận việc ngay khi chốt phạm vi. AGY khảo sát mã nguồn, lập kế hoạch, triển khai logic/backend/UI/3D/Skin thông thường, viết test, sửa lỗi, kiểm tra theo phạm vi và chuẩn bị một bản Preview gộp nếu có thay đổi hiển thị.
  - **Codex ~30%** chốt phạm vi và tiêu chí nghiệm thu, quyết định thiết kế quan trọng, chỉ trực tiếp viết phần rủi ro cao khi cần. Codex review tập trung vào rủi ro và hợp đồng, phụ trách Pre-Push Gate, Git, PR, CI và merge.
  - Giao trọn phần việc cho AGY ngay từ đầu. Khi bàn giao, dùng diff và kết quả kiểm tra ngắn gọn. Tránh đọc lại, triển khai lại hoặc chạy trùng kiểm tra còn hiệu lực. Vẫn chạy đủ Pre-Push Gate trên đúng nội dung sẽ push.
- Logic/Backend/Test (`LOGIC_TEST`) theo thứ tự Codex chốt phạm vi → AGY `PLAN` và `WRITE`, kiểm thử → Codex `REVIEW_READONLY` và Pre-Push Gate.
- UI/3D & Skin (`UI_3D`) và việc có thay đổi hiển thị theo thứ tự Antigravity Neon `WRITE` và Preview → `PREVIEW_WAIT_USER` → người dùng `APPROVED` → Codex review và Pre-Push Gate.
- Nếu AGY không khả dụng, Codex báo ngắn gọn và tiếp tục phần cần thiết khi đã xác nhận quyền ghi. Giữ nguyên giới hạn xử lý `BLOCKER` và điều kiện phát hành bên dưới.
- Sonnet 5.5 review state và Playwright. Chỉ bật Carbon/Opus/GPT-6-Astra khi kẹt sau hai vòng có chẩn đoán và người dùng chọn model/phiên khả dụng.
- Gemini Web chỉ cố vấn: đề xuất phải đối chiếu code/spec; không thay thế quyết định người dùng, kiểm thử hay quyền merge/migration.
- Orchestra là vai trò điều phối trong Antigravity nếu có: chia task, phạm vi, tiêu chí kiểm tra và tổng hợp kết quả; không tự coi là cơ chế khóa file hoặc cầu nối Codex. Không giả định tích hợp/model chưa được xác minh.
- Chỉ một agent được ghi file trong checkout tại một thời điểm, kể cả tài liệu, lockfile và output build. Agent khác chỉ đọc/chờ, không chạy test/build có ghi output. Không tự spawn subagent; chỉ dùng khi người dùng yêu cầu cho task cụ thể. Orchestra không mặc nhiên cấp quyền chạy nhiều agent sửa song song.
- Trước khi ghi, chạy `git branch --show-current` và `git status`, nhận bàn giao rõ ràng và xác nhận khóa đơn ghi. Ghi agent giữ quyền, chế độ, tuyến, nhánh/commit gốc và phạm vi file ở đầu file bàn giao. Khóa là quy ước phối hợp, không tự nhận lượt từ bản ghi cũ.
- Khi sửa `packages/*`, bắt buộc chạy `npm run build` trước test tích hợp. Không chạy test Chrome/WebGL song song với dev server.
- Review ở chế độ `REVIEW_READONLY`. `BLOCKER` gồm lỗi build, Gate/Playwright không đạt hoặc đụng vùng cấm. Dừng phát hành và trả lượt về `ANTIGRAVITY` tối đa một lần mỗi PR. Nếu còn BLOCKER sau lần sửa, dừng merge và báo người dùng.
- `NITPICK` gồm chỉnh format/lint máy móc và tiểu tiết CSS/text. Sau khi nhận quyền ghi, Codex tự sửa trong scope và chạy lại Gate. Nếu sửa tác động tới hiển thị CSS hoặc bố cục DOM, chuyển `PREVIEW_WAIT_USER` và chờ `APPROVED` mới trước khi phát hành.
- Nhánh `ui/*` tuyệt đối không sửa `packages/`, `api/`, `server/`, `supabase/`, `apps/web/skin-preview.*` hay `apps/web/src/shop.ts`. Tách công việc cần các file này sang nhánh `feat/*` hoặc `chore/*`.
- Antigravity chạy `npm run check:ui` trước bàn giao. Lệnh tự áp vùng cấm trên `ui/*`; dùng `npm run check:ui -- --ui-only` khi muốn kiểm tra phạm vi UI trên nhánh khác. Tra `FEATURE_MAP.md` để tìm entry point và selector chính.
- Preview UI/UX tại `/` bằng `npm run dev`. Preview Skin dùng cổng chung `apps/web/skin-preview.html?skin=<slug>` (URL trên Vite là `/skin-preview.html?skin=<slug>`). Không tạo thêm HTML preview lẻ hay sửa file của trang chủ/shop khi chưa được duyệt.
- Zero-Push khi Preview. Trong `PREVIEW_WAIT_USER` không push hay mở PR. Điều kiện phát hành là hết `BLOCKER`, người dùng ghi `APPROVED` nếu thuộc tuyến `UI_3D`, và Pre-Push Gate xanh sau khi kiểm tra diff/status, `npm run check:ui`, lint, typecheck, build và test trên đúng nội dung sẽ push.
- Khi đủ điều kiện phát hành, Codex tự commit đúng phạm vi, push một lần, mở PR bằng `gh pr create` và theo dõi `gh pr checks --watch`. Ngay khi CI xanh trên đúng commit đầu PR, Codex chạy `gh pr merge --squash --delete-branch`, chuyển về `main`, chạy `git pull --ff-only`, đưa `BAN_GIAO_ANTIGRAVITY_CODEX.md` về `IDLE` rồi mới báo cáo hoàn tất.
- Trước khi chuyển lượt: ngừng mọi tác vụ ghi, đối chiếu git diff/status, ghi file đã sửa, thay đổi chính, test/kết quả/giới hạn và điểm cần review vào file bàn giao; trả quyền ghi rồi agent tiếp theo mới nhận.
- Chỉ agent giữ quyền ghi cập nhật mục `Checkpoint ngữ cảnh` trong file bàn giao. Ghi đè bản cũ khi chốt phạm vi hoặc quyết định, hoàn thành một phần việc, gặp lỗi chặn, có kết quả Gate/PR/CI, trước khi chuyển lượt và trước compact nếu biết trước.
- Ghi ngắn gọn mục tiêu, giới hạn, quyết định và lý do, tiến độ, HEAD và diff chưa commit, PR/CI, lệnh và phiên bản đã kiểm tra, lỗi, tác vụ đang chạy và bước tiếp theo. Dùng lại các trường đầu file, không chép log, token hay bí mật.
- Sau compact hoặc khi mở phiên mới, đọc lại quy ước và bàn giao, đối chiếu yêu cầu mới nhất, quyền ghi, nhánh, HEAD, status/diff, tác vụ đang chạy và PR/CI nếu có. Xác minh điểm lệch trước khi tiếp tục. Không tự nhận lượt, suy ra duyệt visual hoặc lặp thao tác phát hành từ checkpoint.
- Khi kết thúc task (sau merge và đồng bộ main nếu có PR), trả về `NONE` / `IDLE`, xóa nội dung checkpoint nhưng giữ mẫu, việc vận hành chưa giải quyết và ngoại lệ. Không tự cập nhật tài liệu khác. Nếu có STATUS.md theo yêu cầu riêng, chỉ ghi mục tiêu/tiến độ dưới 60 dòng, không chép lại bàn giao.
- Pass nghĩa là các kiểm tra cần thiết cho scope đã đạt; ghi rõ lệnh và commit được kiểm tra. PR vẫn cần lint, typecheck, test, build và CI theo luật gốc; UI cần kiểm tra trực quan khi phù hợp. Không báo xanh cho phần chưa chạy hoặc sau khi code đã đổi.
- Tự merge áp dụng cho PR đúng phạm vi đã giao. Deploy thủ công hoặc thay đổi dữ liệu/migration Supabase dùng chung cần quyền cụ thể. Không sửa engine hoặc kiến trúc ngoài scope đã được duyệt.

- Trao đổi và giải thích thay đổi bằng tiếng Việt. Mỗi issue có nhánh `codex/gd3-r<số>` hoặc `codex/gd4-i<số>` / `codex/gd5-t<số>` và PR nhỏ.
- Đọc docs/project-history-and-github-workflow.md, docs/spec/decisions.md và API engine trước khi code; đối chiếu main/PR mới nhất.
- Chỉ sửa file cần thiết cho issue; chỉ cập nhật tài liệu được yêu cầu.
- Giai đoạn 3: không sửa packages/engine khi chưa được người dùng đồng ý rõ ràng.
- Engine TypeScript thuần giữ trạng thái; không phụ thuộc DOM, Three.js hay React.
- Controller bên ngoài renderer sở hữu Cube, áp nước ngay khi nhận input và lưu timestamp của input.
- Renderer chỉ hiển thị; không sở hữu Cube hoặc áp nước vào engine.
- API animation khi triển khai R3/R4: enqueueMove(move, stateAfter). Renderer chốt màu từ snapshot sau animation.
- setState hủy animation/hàng đợi và hiển thị tức thì. Callback onMoveAnimated chỉ phục vụ hiển thị/âm thanh.
- Timer giai đoạn 5 dùng timestamp input ở controller, không lấy thời gian kết thúc animation.
- Mặc định: 150 ms/nước đơn, nước đôi 1,5 lần, màu phương Tây, cảm ứng OrbitControls bật.
- Renderer là lớp TypeScript thuần; demo dùng Vite + TypeScript, chưa dùng React.
- Ghim chính xác phiên bản three. Hỏi trước khi thêm thư viện lớn ngoài lựa chọn đã duyệt.
- Toán vị trí, chọn lớp và chiều quay tách khỏi WebGL, lấy quy ước từ engine/spec.
- M/E/S chỉ trên 3x3; các lớp khối lớn theo parser hiện có.
- Giai đoạn 4: bàn phím theo 06-keybindings.md và D-019 (event.code, Shift nghịch, Alt đôi, W wide, số chọn lớp); không sửa engine.
- Không làm phím tự chỉnh, kéo lớp, timer hay backend trong giai đoạn 3.
- Chạy lint, typecheck, test, build cho PR; kiểm tra trình duyệt khi phù hợp và báo giới hạn kiểm tra.
- Chỉ thêm Playwright ở R6. Không nhân bản project hoặc chạy mô phỏng dài không cần thiết.
- AGENTS.md dưới 150 dòng; decisions.md ghi quyết định đã chốt. Không tạo lại PLAN/STATUS hoặc bản tổng kết trùng lặp nếu chưa được yêu cầu.
- Nếu người dùng yêu cầu duyệt merge riêng cho một task cụ thể, ưu tiên yêu cầu đó.

## Giai đoạn 5

- Đọc 04/09/12 và D-022..D-024; mỗi task một PR theo quy trình phối hợp ở trên.
- Timer thuần chỉ phụ thuộc engine. Timestamp ở controller (keydown/pointerup); giữ origin chính xác, floor chênh lệch. Date chỉ cho startedAt.
- Named locks drag/context/timer/disposed độc lập; chỉ gỡ khóa của mình. Gate kiểm tra trước mutate; khi có gate thì từ chối batch nhiều hơn một nước để không vượt điểm kết thúc solve.
- Space hai bước: chuẩn bị scramble rồi mới inspection; Shift+Space đổi scramble khi chưa chạy. Hộp hủy không dừng đồng hồ.
- Solve gốc bất biến, penaltyOverride là metadata local riêng. History ban đầu trong phiên; Giai đoạn 6 đã thêm IndexedDB/backup và LAN, thống kê vẫn dùng engine theo size.
- Không sửa engine, không thêm backend/lưu history lâu dài hoặc tự đổi hợp đồng dữ liệu ngoài task được duyệt.

## Lệnh tại thư mục gốc

- `npm install`: cài dependency workspace.
- `npm run dev`: build các thư viện rồi chạy demo Vite.
- `npm run build`: engine → renderer → controller → timer → web.
- `npm run lint`, `npm run typecheck`, `npm test`: kiểm tra các workspace.
- `python -B tools/reference/check-engine.py`: đối chiếu engine đã build với Python.
- `npm run benchmark`: benchmark engine; chỉ chạy khi cần đo hiệu năng engine.
- `npm run lan` / `npm run start:lan`: build/chạy hoặc chỉ chạy server LAN; dữ liệu ở lan-data/ (không commit).
- `npm run test:lan`: integration API và Chrome hai trình duyệt cho LAN.

## Mốc Giai đoạn 6

- Web: phím theo góc nhìn mặc định bật; Khóa xoay phím bật hệ trục cố định. Web 40 ms, range 30–100; API renderer mặc định 150 ms.
- Chuột kéo lớp hệ số 0,675; touch/camera riêng. Người dùng đã thử nhiều thiết bị, chưa ghi số đo FPS/latency.
- IndexedDB local tự lưu; backup nhập không tự lên bảng. LAN nhận Solve gốc mới 2×2/3×3, không nhận override local.
- Không suy kết quả replay thành chống gian lận thời gian; hosting online/Sandbox/solver là scope tiếp theo.
