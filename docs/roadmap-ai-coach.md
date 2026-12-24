# Rubik Lab · Lộ trình học CFOP 3×3

**Mục tiêu** — Người chơi mang bất kỳ scramble 3×3 hợp lệ vào bài học, tự xoay và hỏi về đúng thế khối đang nhìn. Coach giúp họ nhận ra viên cần tìm, dự đoán tác dụng của nước đi và cuối cùng tự giải một đề mới.

**Điểm xuất phát** — `main` tại `1e844dc` sau PR #129–#132. Quyết định mới của chủ dự án thay thế thứ tự bài trong đặc tả AI Coach v1. Chỉ hiển thị CFOP, giữ dữ liệu các bài cũ. MVP đi thẳng từ Cross đến F2L, OLL và PLL. Giữ nguyên nguyên tắc local-first và các lỗi Dot đã báo. Thứ tự PR chi tiết dưới đây là đề xuất triển khai. Mỗi mục cần nghiệm thu trước khi mở cho người học.

| Mốc | Người học làm được gì? | Trạng thái |
|---|---|---|
| 1 · Cross trắng | Mở đề từ trang chủ, luyện trắng ở đáy D, hỏi vì sao, xem cách khác và tự thử đề mới | Đã có trên main, còn lỗi phiên và thao tác |
| 1.1 · Ổn định | Đổi ngôn ngữ, đổi bài, hoàn tác và xóa tiến độ an toàn | Phần giao diện đang Preview. Kiểm tra hồi quy phần dựng thế, xử lý phiên và tải chậm |
| 2 · F2L | Tự nhận diện và ghép bốn cặp theo thứ tự tùy chọn, biết giữ Cross | Bài mới đầu tiên |
| 3 · OLL và PLL | Xử lý tầng cuối theo hai bước mỗi phần và chỉnh U (AUF) | Hoàn thành MVP khi có thể tự giải một đề mới trọn vẹn |
| 4 · Hội thoại | Đặt câu hỏi tự do, nhận giải thích bám sát thế khối | Sau MVP, tùy ngân sách |
| 5 · Sau lượt | Xem lại một đoạn khó và luyện lại từ đúng thế | Sau MVP, độc lập với dịch vụ AI |
| Roux | Dựng hai block, xử lý góc và sáu cạnh cuối | Nhánh sau MVP, cần duyệt riêng |

## Chọn bài theo kỹ năng

Phần này chuyển các gợi ý trong tài liệu CFOP do chủ dự án cung cấp thành bài luyện cho Rubik Lab. Các mốc thời gian chỉ giúp gợi ý bài. Người học được tự chọn, kể cả khi chưa có thành tích. Bài chưa triển khai được ghi rõ là sắp tới.

**Khi giải một đề**, đi theo Cross → F2L → OLL → PLL, rồi chỉnh U nếu cần. Coach nhận diện phần đã hoàn thành để bỏ qua. **Khi luyện riêng**, có thể bắt đầu ngay từ tầng cuối bằng thế mẫu. Thứ tự phát triển vẫn ưu tiên F2L sau Cross để nối liền hai bước đầu trên chính scramble của người học.

| Điểm bắt đầu | Bài nên chọn | Dấu hiệu nên chuyển bài |
|---|---|---|
| Chưa đọc được ký hiệu | Bài ngắn về U/D, R/L, F/B, dấu nghịch, xoay đôi và đổi góc cầm. Thử đoán mặt và chiều trước khi xem mẫu. | Tự thực hiện được `R U R' U'` và nhận ra nước nghịch sau khi đổi góc nhìn. |
| Chưa tự làm được Cross | Cross trắng ở đáy, tìm cạnh và đối chiếu màu tâm bên. Học F2L trực quan từng cặp rồi hoàn tất tầng cuối. | Làm được Cross ở đề mới mà không cần mũi tên, giải thích được vì sao bốn cạnh khớp. |
| Đã biết giải 3×3, muốn chuyển sang CFOP | OLL hai bước → PLL hai bước → F2L trực quan → tối ưu Cross. Bài OLL dùng thế có sẵn hai tầng đầu, bài PLL có sẵn mặt trên đồng màu. | Nhận diện được từng nhóm khi đổi hướng U, sau đó áp dụng trong một lượt tự giải. |
| Đã giải được CFOP | Chọn đoạn thường dừng lâu hoặc hay sai. Luyện một kỹ năng, sau đó thử lại trên đề khác. | Tự nhận diện và thực hiện được cả ở góc nhìn khác, không cần hiện công thức. |

## 1.1 · Ổn định Cross trước khi thêm bài

Preview gồm khung 3D, chữ, nút ngôn ngữ, hai nút Học / Đặt lại và lộ trình chỉ có CFOP. Bài cũ được giữ nguyên, tiếp tục bằng bản sao CFOP với mã phiên khác. Không ghi đè bản gốc khi F5. Kiểm tra cả VI và EN, hai theme, màn hình nhỏ, phím Tab, đổi ngôn ngữ rồi F5 và thanh công cụ sau Space.

**PR tiếp theo đề xuất là COACH-01.** Tách lỗi còn mở thành từng PR nhỏ, bắt đầu bằng ca tái hiện. Bài mới đầu tiên sau ổn định là ghép một cặp F2L.

| Thứ tự | Việc cần làm | Điều kiện nghiệm thu |
|---|---|---|
| 1 · COACH-01 · P2 | Ngăn tab cũ phục hồi phiên đã xóa. Kiểm tra cả giao dịch IndexedDB, bản dự phòng trong tab và tác vụ ghi đang chờ. Xem xét lưu thế hệ dữ liệu và kiểm tra ngay trong giao dịch ghi. | B tạo bài, A xóa thành công, B xoay tiếp rồi F5 vẫn không làm sống lại phiên cũ. Bài tạo sau khi xóa lưu và mở lại được. Giả lập cả tab ngủ, mất thông báo và ghi chậm. |
| 2 · COACH-02 · Kiểm tra Preview | Tách thao tác dựng thế CFOP khỏi nước người chơi. Giữ ranh giới hoàn tác qua F5, chuyển đề từ trang chủ và chơi lại. | CFOP mới có trắng ở D và không hiện Hoàn tác. Xoay một nước rồi hoàn tác trở lại đúng thế. Người chơi tự nhập `z2` vẫn được hoàn tác. Không lọc mọi chuỗi `z2`. |
| 3 · COACH-03 · P3 | Khóa nút chọn đề ngay trong HTML đến khi đọc xong phiên đầu tiên, kèm trạng thái đang tải và đường thử lại khi lỗi. | Làm chậm JS và Worker. Không có nút trông sẵn sàng nhưng nuốt lần bấm. Lần bấm hợp lệ đầu tiên vào `R D` không bị kết quả khởi tạo `F D` ghi đè. |

**Cần chốt trước khi thay đổi dữ liệu** — Hiện bản ghi lưu mức trợ giúp cao nhất. Đề xuất lưu riêng mức đang hiển thị, mức cao nhất đã dùng và chế độ tự luyện. Khi tải lại, bài tự luyện vẫn ẩn gợi ý, bài đã xem mẫu vẫn tính có trợ giúp và không tự phát lại mẫu. Đọc được bản v1, giữ nguyên đề và nước đã đi. Không suy đoán mức đang mở từ mức cao nhất.

Các lỗi Time Limit (TL-01), liên kết tài khoản (AUTH-01), nhãn bảng xếp hạng (BXH-01) và quyết định dịch chính sách riêng tư thuộc các PR riêng ngoài Học.

## 2 · F2L sau Cross

### 2A · Nền tảng dùng cho mọi bài

1. **Nhận diện giai đoạn.** Dựng lại khối từ đề và thao tác hợp lệ. Tìm mục tiêu đầu tiên chưa đạt theo thứ tự CFOP, màu tâm và hướng cầm. Nếu người học đã giải trước một phần thì bỏ qua phần đã xong. Nếu họ làm hỏng phần trước thì giải thích và tính lại từ thế mới.
2. **Lưu và tiếp tục.** Bổ sung phiên bản dữ liệu cho bài nhiều giai đoạn sau khi chốt hành vi F5. Lưu mốc hoàn thành theo bài, giữ đề ban đầu và kiểm tra lại điều kiện bằng engine khi mở lại. Phân biệt đổi góc camera với xoay khối thật. Không ghi thao tác demo.
3. **Thử giả định.** Thêm `tryMoves` trả `comparison` trên bản sao. Kiểm tra ký hiệu, so sánh trước/sau, nêu viên khớp thêm, phần bị phá và số nước HTM. Không sửa phiên, Undo hay tiến độ. Với `R D`, thử `R'` phải báo hoàn thành Cross và khối đang luyện vẫn là `R D`.
4. **Giải thích sai lệch.** Thêm `whatBroke` so sánh hai trạng thái thực trước và sau nước vừa đi. Chỉ đúng viên, màu tâm và vị trí thay đổi. Nếu chỉ thay góc nhìn hoặc chưa có nước, giải thích lý do không có phần bị phá. Cho chọn sửa tiếp hoặc hoàn tác.
5. **Learning Hub.** Cho tiếp tục bài gần nhất, bắt đầu lại từ đề gốc hoặc chọn thế hiện tại có lịch sử dựng lại được. Hiển thị mục tiêu đang học, phần đã đạt, mức hỗ trợ và nút luyện lại. Cho thu gọn bảng trên điện thoại để vẫn xoay được khối. Chỉ bật bài đã qua kiểm thử.

### 2B · Bài mới đầu tiên, từ một cặp đến bốn khe

| PR đề xuất | Người học làm gì? | Điều kiện đạt |
|---|---|---|
| F2L-01 · Nhận diện | Tìm góc có màu trắng, tìm cạnh cùng hai màu bên, chỉ ra khe đích giữa hai tâm. | Kiểm tra Cross, bốn khe và từng cặp với API engine. Nhận diện cả góc đúng khe sai chiều, cạnh lật, hai viên nằm ở hai khe khác nhau. |
| F2L-02 · Một cặp | Chọn một khe, ghép góc với cạnh ở tầng U rồi đưa cặp vào khe. Học cách lấy viên mắc trong khe ra. | Worker trả cụm nước từ thế thực, giải thích vì sao. Replay xong đúng cặp, Cross và các khe đã giải được bảo toàn. Nếu không tìm được thì báo rõ. |
| F2L-03 · Bài tương tác | Tự tìm → tô góc, cạnh và khe → xem nước → làm mẫu trên bản sao. Xem tại sao tách cặp hoặc chọn cách khác. | Có lời giảng VI/EN cho từng tình huống, tên màu và ký hiệu. Dừng mẫu trả đúng thế. Không tự lộ nước khi chọn tự luyện. |
| F2L-04 · Bốn cặp | Giải khe bất kỳ, đổi lựa chọn giữa chừng, đi lệch rồi sửa tiếp. Tự luyện lại các ca khó. | Tính lại số cặp sau từng nước, chấp nhận thứ tự khác. F5 giữ đề và tiến độ. Chỉ mở OLL khi cả hai tầng đầu đã giải. |

**Qua mốc 2** khi học viên có thể làm liên tục Cross và F2L từ đề mới, hoặc bắt đầu ngay ở cặp còn thiếu nếu thế mang sang đã có Cross. Các chức năng thử giả định và giải thích sai lệch có thể triển khai song song về kế hoạch, không chặn bài một cặp.

## 3 · Tầng cuối và hoàn thành CFOP

| Thứ tự | Nội dung | Kiểm tra chính |
|---|---|---|
| LL-01 · OLL hai bước | Nhận diện hướng cạnh rồi góc theo mặt trên và màu bên. Cho xem các hướng xoay U tương đương. | Mặt trên đồng màu, F2L giữ nguyên. Bỏ qua bước đã đạt. |
| LL-02 · PLL hai bước và AUF | Xác định đổi góc, đổi cạnh và chỉnh U cuối. Dạy nhận diện thay vì chỉ đưa công thức. | Bao phủ trường hợp chỉ cần AUF, bỏ qua PLL và đổi hướng nhìn. Kết thúc bằng `isSolved()`. |
| LL-03 · Tự giải | Chọn đề mới, mặc định giấu hỗ trợ, tự mở từng mức khi cần. | Đi từ Cross đến khối hoàn chỉnh, lưu rõ tự lực hay có trợ giúp qua F5. |
| LL-04 · Bộ trường hợp mở rộng (sau MVP) | Sau khi hai bước ổn định, bổ sung nhận diện OLL/PLL đầy đủ và luyện riêng trường hợp hay sai. | Mỗi trường hợp có thế mẫu, mô tả VI/EN, công thức có nguồn và replay độc lập. |

**Qua MVP** khi người học giải trọn vẹn 3×3 bằng Cross → F2L → OLL hai bước → PLL hai bước → AUF. Replay các đề cố định, ngẫu nhiên có seed và thế đã giải một phần. Kiểm tra đi lệch, đổi góc, F5 và mất mạng sau tải ở từng giai đoạn. Chỉ thêm bảng tra lớn sau khi đo dung lượng, tốc độ và bộ nhớ trên điện thoại.

### Luyện thuật toán tầng cuối

Theo bộ bài trong tài liệu tham khảo, phần hai bước gồm 16 công thức mẫu. Người học có thể dùng lời giải khác nếu đạt đúng mục tiêu.

| Bài | Nhóm luyện | Kiểm tra sau khi xoay |
|---|---|---|
| OLL cạnh | 3 mẫu gồm chấm, chữ L, đường thẳng | Bốn cạnh hướng lên, hai tầng đầu nguyên vẹn. |
| OLL góc | 7 mẫu, nhóm theo vị trí màu vàng trên mặt trên và hai mặt bên | Mặt trên đồng màu, giữ nguyên F2L. |
| PLL góc | 2 mẫu đổi góc kề hoặc đối diện | Các góc đúng vị trí tương đối, cho phép lệch một phép chỉnh U. |
| PLL cạnh | 4 mẫu Ua, Ub, H, Z | Nhận diện hướng đổi cạnh, chỉ còn AUF nếu cần. |

**Một lượt luyện** — Chọn nhóm → xem thế mẫu ở hướng U ngẫu nhiên → đoán trường hợp → tự xoay → xem kết quả. Khi cần, mở từng cụm động tác ngắn (trigger), xem chậm rồi tự làm lại. Lượt ôn tiếp theo đổi hướng cầm và ẩn tên trường hợp. Cho chọn ôn mẫu hay nhầm hoặc trộn tất cả mẫu đã học.

**Theo dõi tiến bộ** — Tách số lần nhận diện đúng, số lần thực hiện đúng và số lần cần mở gợi ý. Chỉ chấm nhận diện khi người học đã chọn đáp án trước khi xem mẫu. Tách thời gian suy nghĩ khỏi thời gian xoay nếu có đo. Lưu cục bộ, cho phép ôn nhiều hơn học mới, gợi ý mỗi lần chỉ thêm một hoặc hai công thức. Không ghi bài luyện vào lịch sử thi đấu.

## Sau MVP · Luyện tốc độ

Các mốc sub-X dưới đây là gợi ý từ tài liệu cho người thường giải dưới X giây. Không dùng một kỷ lục cá nhân để tự chuyển cấp. Ưu tiên kỹ năng còn yếu nếu khác với gợi ý theo thời gian.

| Mức tham khảo | Bài luyện | Cách Coach phản hồi |
|---|---|---|
| Mọi mức | Cross hiệu quả | Thử hai phương án trên cùng đề. So sánh HTM, cách một nước tác động lên nhiều cạnh và số nước chỉnh đáy. Luôn kiểm tra cả tâm bên ở cuối. |
| Sub-45 | Full PLL, 21 trường hợp | Ôn lại mẫu đã biết, xếp cạnh nhau các trường hợp dễ nhầm. Gợi ý nhận diện từ hai mặt và cách chỉnh U sau cùng. |
| Sub-40 | Cross nâng cao | Cho chọn thứ tự cạnh, thử dựng Cross lệch tạm thời rồi chỉnh D. So sánh với cách ghép từng cạnh và cho xem lại từng bước. |
| Sub-30 | F2L nâng cao | Thử vừa đưa viên ra khỏi khe vừa ghép cặp, chèn vào khe sau và giải cùng thế theo hai cách. Kiểm tra các khe đã hoàn thành. |
| Sub-25 | Full OLL, 57 trường hợp | Mở theo nhóm hình, chỉ dấu hiệu ở mặt bên, các trường hợp đối xứng và cụm động tác chung. |
| Sub-20 | X-Cross và look-ahead | So sánh Cross kèm một cặp với giải riêng hai bước trên cùng đề. Khi đã quen F2L, tập xoay chậm và theo dõi cặp kế tiếp. Không ép dùng X-Cross ở mọi đề. |
| Sub-15 | Dự đoán cặp đầu và tối ưu thao tác | Chọn trước góc và cạnh, dự đoán vị trí sau Cross rồi đối chiếu replay. Bắt đầu không giới hạn, sau đó tự thử mốc 15 giây trong bài luyện. So sánh số lần xoay cả khối, nước thừa và AUF. |
| Sub-12 | Nối Cross với hai cặp đầu | So sánh các Cross gần bằng nhau theo thế F2L để lại. Trên đề thuận lợi, dự đoán vùng xuất hiện của cặp thứ hai rồi kiểm tra bằng replay. |

**Giới hạn phản hồi** — Chỉ báo số nước, vị trí viên và khoảng dừng khi có dữ liệu tương ứng. Không suy đoán ánh mắt, cách đặt ngón hay số lần đổi thế tay từ chuỗi phím. Với finger tricks, cho người học xem hướng dẫn, tự thử và tự đánh giá. Không mở gợi ý trong inspection hoặc lượt thi đấu thật.

## Sau MVP · Các hướng mở rộng khác

- **Mốc 4 · Hỏi tự do.** Trước tiên ánh xạ câu hỏi sang các thao tác đã kiểm chứng. Nếu thiếu thông tin thì hỏi lại. LLM chỉ diễn đạt bằng chứng do bộ giải trả về. Mặc định tắt, cần duyệt nhà cung cấp, dữ liệu gửi, giới hạn mỗi người, tổng ngân sách và thời gian chờ. Khi mất mạng, hết hạn mức hoặc lỗi 429, trả lời cục bộ ngay, không tự gửi lại.
- **Mốc 5 · Học từ lượt vừa giải.** Người chơi tự chọn lượt đã kết thúc. Dựng lại bản sao từ lịch sử, chỉ ra một đoạn có thể cải thiện kèm trạng thái trước/sau và phương án thay thế. Mở bài luyện từ đoạn đó. Nếu lịch sử không đủ, nói rõ giới hạn. Giữ nguyên Solve, thời gian và xếp hạng.
- **Roux.** Chốt hệ quy chiếu hai block đối diện. Tách First Block → Second Block → CMLL → LSE. Viết điều kiện riêng cho block 1×2×3, góc, sáu cạnh và lớp giữa. Kiểm tra bảo toàn phần trước sau từng cụm. Không bắt đầu bằng điều kiện Cross và không tải solver Roux trong MVP.

## Quy tắc nghiệm thu xuyên suốt

| Phạm vi | Điều phải chứng minh |
|---|---|
| Đúng trạng thái | Controller giữ khối. Worker trả lời theo `sessionId`, `revision`, `requestId`. Bỏ phản hồi cũ sau khi xoay, đổi bài hoặc chuyển giai đoạn. Engine replay từng cụm trước khi hiển thị, nêu đúng phần tạm di chuyển và phần được khôi phục. |
| Học chủ động | Tự thử → tìm viên → chỉ nước → làm mẫu trên bản sao. Dừng mẫu trả nguyên thế. “Vì sao?” và “Cách khác” phải khớp viên thực. Với thế dựng `z2` của CFOP, đổi từ `R D` sang `F D` phải đổi nước hoàn thành Cross từ `L'` sang `F'`. |
| Tiếp cận | Chuột, chạm và bàn phím. Tab đến đúng điều khiển, focus còn sau đổi ngôn ngữ. Dùng tên màu và chữ ngoài viền sáng. Khi giảm chuyển động, cung cấp hình trước/sau. Kiểm tra màn hẹp và hai theme bằng Preview. |
| Tách thi đấu | Không phân tích trong inspection, lượt tính giờ hoặc trận đang diễn ra. Bản luyện riêng không thay đổi Solve, nhiệm vụ, BXH hay phần thưởng. |
| Lưu cục bộ | IndexedDB riêng cho Coach. Khi ghi lỗi, thử dự phòng theo tab, thông báo nếu chỉ lưu trong bộ nhớ. Thử quota đầy, giao dịch hủy, F5, xóa ở tab khác, Worker lỗi và phản hồi trễ. |
| Quota và tốc độ | MVP có **0 request backend từ Coach**. Chỉ tải Worker và dữ liệu bài khi cần. Đo riêng byte tải lần đầu/lần lặp, thời gian đến gợi ý đầu, p50/p95 sau khởi động, bộ nhớ và độ mượt khi xoay trên điện thoại. Ghi thiết bị và kết quả trong PR. Tài nguyên tĩnh vẫn dùng băng thông Vercel. |

## Bản đồ triển khai

- **UI và chuyển bài** — `apps/web/index.html`, `apps/web/src/main.ts`, `apps/web/learn.html`, `apps/web/src/learn.ts`, `learn.css`. Nội dung, nhãn và danh sách bài trong `apps/web/src/coach/copy.ts`.
- **Logic** — Trong `apps/web/src/coach/`, bắt đầu ở `protocol.ts`, `client.ts`, `worker.ts`, `cross-solver.ts`. Tách bộ giải theo giai đoạn CFOP. Dùng API engine hiện có, xin duyệt riêng nếu cần sửa engine hoặc thêm thư viện lớn.
- **Phiên** — `progress-db.ts` quản lý giao dịch, `handoff.ts` xử lý chuyển bài và dự phòng. Kiểm tra tương thích dữ liệu cũ trước khi đổi schema.
- **Kiểm thử** — Bắt đầu bằng `npm test --workspace=@rubik/web -- coach` và các file `apps/web/test/coach-*.test.ts`. Bổ sung kiểm thử trình duyệt cho nhiều tab và tải chậm. Dùng bộ đề có seed, ghi lỗi bằng chuỗi nước tối thiểu, không gửi telemetry.
- **Bàn giao** — Theo AGENTS.md, mỗi lần một PR. Antigravity lập kế hoạch logic, Codex viết và kiểm thử, Antigravity review chỉ đọc. UI cần Preview và duyệt riêng. Dot có thể soạn bài, phản biện lời giải và ca kiểm thử ngoài checkout. Chỉ phát hành sau Gate và CI đúng commit.
