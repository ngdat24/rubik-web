# Tài liệu Nghiên cứu, Huấn luyện & Tối ưu hóa AI Coach CFOP Nâng cao

> Tài liệu tổng hợp toàn bộ kiến thức CFOP nâng cao đã nghiên cứu, cách triển khai thực tế vào hệ thống AI Coach của **Rubik Lab** (nhánh `feat/coach-cfop-advanced`, gốc `main @ d27cbfc`), số liệu benchmark tiến hóa qua **10 vòng tối ưu + stress test 200 scrambles**, và lộ trình những kỹ năng cần học & cải tiến tiếp theo.

---

## 1. Kiến thức CFOP nâng cao đã nghiên cứu & nắm vững

### 1.1. X-Cross & XX-Cross (Extended Cross & Double X-Cross)
- **Bản chất:** Thay vì giải 4 cạnh Cross độc lập rồi mới nhìn tìm cặp F2L đầu tiên, solver tận dụng việc các viên góc–cạnh F2L đã nằm gần nhau hoặc dễ bảo toàn trong quá trình dựng Cross để hoàn thành **Cross + 1 cặp F2L (X-Cross)** hoặc **Cross + 2 cặp F2L (XX-Cross)** trong cùng một chuỗi $\le 8$ nước.
- **Lợi ích:** Một cặp F2L thông thường tốn trung bình 6–8 nước. Nếu chỉ cần thêm 1–2 nước vào Cross để biến thành X-Cross (hoặc +2–3 nước để thành XX-Cross), ta tiết kiệm ròng **4–9 nước** ngay ở giai đoạn mở đầu và loại bỏ hoàn toàn độ trễ tìm cặp đầu tiên.
- **Kỹ thuật tạo X-Cross / XX-Cross:**
  1. *Blockbuilding & Pair Preservation:* Bảo toàn khối $2\times2\times1$ hoặc cặp góc–cạnh đã hình thành sẵn trong khi chèn cạnh Cross cuối.
  2. *Keyhole X-Cross:* Đưa góc F2L về đúng tầng đáy trước khi hoàn thành cạnh Cross cuối, rồi chèn cạnh F2L qua lỗ mở trước khi khép Cross.
  3. *Multi-path Cross Exploration:* Một trạng thái Cross cách đích 3–4 nước thường có nhiều cách giải ngắn bằng nhau (ví dụ đổi thứ tự chèn 2 cạnh hoặc chỉnh `D` trước/sau); kiểm tra nhiều nhánh Cross ngắn khác nhau giúp phát hiện X-Cross/XX-Cross mà đường Cross mặc định vô tình phá hỏng.

### 1.2. Backslotting (Ưu tiên khe sau BL / BR)
- **Bản chất:** Khi nhiều cặp F2L có chi phí tương đương, ưu tiên giải hai khe phía sau (**BL — Back-Left** và **BR — Back-Right**) trước hai khe phía trước (**FL**, **FR**).
- **Lợi ích:** Giữ nửa trước khối Rubik trống để tăng tối đa khả năng quan sát (*lookahead*), tránh phải xoay khối (`y` / `y'`) về sau, và hạn chế các nước xoay mặt sau (`B`) kém thuận tay ở giai đoạn cuối F2L.

### 1.3. Open-Slot Workspace & Trigger 5 nước bảo toàn Cross (`R U R2 U' R`, `R2 U2 R2`)
- **Bản chất:** Khi còn ít nhất 1 khe F2L kề chưa giải (khe mở), ta không bị gò bó chỉ được dùng trigger 3 nước trên đúng khe mục tiêu. Có thể mượn khe mở đó làm không gian trung gian:
  - *Double-turn open-slot triggers:* `R2 U2 R2`, `R2 U R2`, `R2 U' R2` (3 nước) — đưa cặp ở khe đối xứng hoặc cặp bị kẹt về đích cực nhanh.
  - *5-move same-face triggers (Jeff2L / empty-slot):* `R U R2 U' R`, `R' U' R2 U R'`, `R U' R2 U R`, `R' U R2 U' R'` (và 3 mặt còn lại `F`, `L`, `B`). Về mặt toán học, tổng số góc xoay mặt `R` là $1 + 2 + 1 \equiv 0 \pmod 4$, đồng thời cạnh Cross nằm trên mặt `R` di chuyển trong tầng giữa (`FR` $\leftrightarrow$ `BR`) ở cả hai nước `U`/`U'` nên **bảo toàn 100% Cross và hai khe đối diện**, đồng thời có thể giải 1 cặp trong 5 nước hoặc ghép/giải đồng thời 2 cặp trên cùng một mặt!

### 1.4. Keyhole F2L
- **Bản chất:** Khi một cặp F2L đã có **góc nằm đúng khe và đúng hướng** (nhưng cạnh còn ở tầng U) *hoặc* **cạnh đã đúng khe và đúng hướng** (nhưng góc còn ở tầng U), đồng thời còn ít nhất **1 khe F2L khác đang mở (lỗ khóa — keyhole)**:
  1. Xoay tầng Cross (`D`, `D'`, hoặc `D2`) để đưa khe mở tới vị trí cần chèn mảnh còn thiếu.
  2. Chèn mảnh còn thiếu vào khe trong 3–4 nước (bằng trigger chuẩn như `R U' R'`, `F' U F`, v.v.) mà không đụng tới các khe đã giải.
  3. Trả tầng Cross ngược lại (`D'`, `D`, hoặc `D2`).
- **Lợi ích:** Rút gọn các tình huống F2L kẹt mảnh (vốn tốn 8–11 nước nếu tách ra rồi ghép lại) xuống chỉ còn **5–6 nước**.

### 1.5. Pseudoslotting (Pseudo F2L)
- **Bản chất:** Kỹ thuật cao cấp được phổ biến bởi Tymon Kolasiński và các kỷ lục gia thế giới, mở rộng trực tiếp từ Keyhole. Thay vì chỉ chèn 1 mảnh lẻ khi tầng `D` bị lệch, ta cố ý giữ độ lệch `dOffset` $\in \{D, D', D2\}$ rồi ghép & chèn **các cặp giả (pseudo-pairs)**:
  - Khi xoay `dOffset`, tầng đáy (4 góc F2L) dịch đi nhưng tầng giữa (4 cạnh F2L) đứng yên.
  - Để sau khi trả `dRestore = inv(dOffset)` mọi mảnh rơi về đúng khe thật, mỗi khe vật lý $s$ cần nhận **cạnh thật của khe $s$** ghép cùng **góc của khe $c_{\text{owner}}$** sao cho `dRestore(s) = c_owner`.
  - Khi hoàn thành 2 cặp giả khép kín chu trình (ví dụ chu trình 2 cặp đối diện dưới `D2`, hoặc chuỗi 2 cặp liên kết dưới `D`/`D'`) rồi trả `dRestore`, **cả 2 cặp F2L thật lẫn Cross đồng thời hoàn thành**.
- **Lợi ích:** Biến 2 cặp F2L khó (14–16 nước nếu giải riêng) thành 1 chuỗi khép kín chỉ **7–11 nước** (3.5–5.5 nước/cặp).

### 1.6. Multislotting (Giải hoặc thiết lập nhiều cặp cùng lúc)
- **Bản chất:** Khi giải cặp thứ $k$, thay vì chỉ lấy một cách chèn duy nhất ngắn nhất cho cặp $k$, ta cân nhắc nhiều góc chèn khác nhau (đổi mặt chèn, dùng Sledgehammer, Keyhole, open-slot trigger 5 nước) để:
  1. *Simultaneous 2-pair solve:* Một chuỗi nước giải luôn 2 cặp cùng lúc.
  2. *Pair preservation & setup:* Cách chèn cặp $k$ đồng thời ghép sẵn cặp $k+1$ lên tầng U (`top_paired`) hoặc tránh làm kẹt mảnh của cặp kế tiếp vào khe sai.

### 1.7. Edge Control (VHLS / Sledgehammer & Hedgeslammer)
- **Bản chất:** Hai commutator 4 nước trên mỗi khe — **Sledgehammer** (ví dụ `R' F R F'` ở FR) và **Hedgeslammer** (`F R' F' R` ở FR) — bảo toàn hoàn toàn Cross và 3 khe F2L còn lại, nhưng **lật hướng 2 cạnh tầng U** (khác với chèn chuẩn `R U' R'` giữ nguyên tính chẵn lẻ cạnh U).
- **Lợi ích:** Khi áp dụng ở cặp F2L cuối (hoặc giữa F2L), Sledgehammer giúp:
  - Tránh hoàn toàn các hình **Dot OLL** xấu (tốn 12–16 nước).
  - Tạo ra hình **Cross OLL (OCLL)** có 4 cạnh đã lật sẵn để kích hoạt **COLL / ZBLL / OLL Skip**.

### 1.8. Winter Variation (WV), Summer Variation (SV), CLS & VLS (OLL Skip ở khe cuối)
- **Bản chất:** Khi chỉ còn đúng 1 cặp F2L cuối cùng:
  - **Winter Variation (27 cases chuẩn):** Cặp cuối đã ghép sẵn để chèn bằng `R U' R'` và cả 4 cạnh tầng U đã đúng hướng $\rightarrow$ chọn 1 trong 27 công thức WV để vừa chèn cặp cuối vừa định hướng hết 4 góc tầng U (**OLL Skip 100%**).
  - **Summer Variation (SV):** Tương tự WV nhưng cho trường hợp cặp cuối tách sẵn dạng chèn `R U R'`.
  - **CLS (Corners of Last Slot):** Cạnh cuối đã đúng trong khe, chỉ cần chèn góc cuối kết hợp định hướng 4 góc tầng U (**OLL Skip**).
  - **VLS / OLS ngắn:** Chèn cặp cuối kể cả khi cạnh U chưa lật hết để nhảy thẳng sang PLL.

### 1.9. 1-Look OLL, COLL, Mirror OLLCP, ZBLL-lite & 1LLL
- **Bản chất:**
  - **1-Look OLL (57 cases) + 1-Look PLL (21 cases):** Thay thế 2-Look OLL (2 bước, ~14–20 nước) + 2-Look PLL (2 bước, ~18–26 nước) bằng 1 bước OLL + 1 bước PLL (~18–22 nước tổng).
  - **COLL (Corners of Last Layer):** Khi 4 cạnh tầng U đã lật đúng (7 nhóm H, Pi, U, T, L, Sune, Anti-Sune), dùng công thức vừa lật 4 góc vừa hoán vị đúng 4 góc $\rightarrow$ bước sau chắc chắn chỉ còn **EPLL ngắn (Ua/Ub/H/Z: 7–11 nước)** hoặc **PLL Skip (tỉ lệ 1/12 $\Rightarrow$ 1LLL!)**.
  - **Mirror OLLCP:** Mọi công thức OLL khi lấy đối xứng gương L/R (ví dụ `F R U R' U' F'` $\leftrightarrow$ `F' L' U' L U F`) đều giải cùng hình OLL nhưng sinh ra **hoán vị góc/cạnh PLL hoàn toàn khác**, nhân gấp 2–3 lần xác suất gặp **PLL Skip (1LLL)** hoặc PLL ngắn mà không tăng chi phí OLL.

---

## 2. Những kỹ thuật đã triển khai vào AI Coach

Toàn bộ phần tối ưu tuân thủ tuyệt đối quy ước `AGENTS.md`: **không sửa `packages/engine`**, mọi đề xuất đều được xác minh toàn vẹn qua `Cube` replay, giữ 100% tương thích với mọi góc cầm (`z2`, `x`, `y`, `M E' S`, `Rw Fw'`) và mọi bài học đơn lẻ.

| Thành phần | File triển khai | Kỹ thuật & Thuật toán đã áp dụng |
|---|---|---|
| **Cross / X-Cross / XX-Cross** | [`apps/web/src/coach/cross-solver.ts`](../apps/web/src/coach/cross-solver.ts) | `extendedCrossPlans()`: BFS theo tầng với **theo dõi 12 chỉ số sticker trực tiếp** (4 cạnh Cross + 4 góc F2L + 4 cạnh F2L, không clone `Cube` trong vòng lặp), cắt nhánh giao hoán mặt đối (`U/D`, `R/L`, `F/B`), **zero-allocation leaf probe** ở tầng 4, và **multi-path reverse frontier** (lưu tối đa 3 đuôi Cross ngắn nhất khác nhau ở độ sâu $\le 3$) để săn X-Cross và XX-Cross trong $\le 8$ nước. |
| **F2L Engine nâng cao** | [`apps/web/src/coach/f2l-solver.ts`](../apps/web/src/coach/f2l-solver.ts) | 1) Sửa `planF2L` truyền `useOpenSlots` vào cả tìm kiếm chính.<br>2) **Single-pass flat typed-array BFS** (`searchFlat`: `Uint8Array(2916)` visited + parent pointers, zero per-node allocation $\rightarrow$ nhanh hơn 6–10×).<br>3) **Keyhole F2L** (`keyholeCandidates`: 5–6 nước khi góc hoặc cạnh đã đúng khe).<br>4) **Sledgehammer & Hedgeslammer** tự sinh theo hình học 4 khe (bất biến theo góc cầm).<br>5) **Open-slot triggers** (`R2 U/U'/U2 R2` và 16 trigger 5 nước `R U R2 U' R`).<br>6) `planF2LCandidates()` trả về nhiều hướng chèn đa dạng phục vụ Multislotting & Edge Control. |
| **Pseudoslotting** | [`apps/web/src/coach/pseudoslot.ts`](../apps/web/src/coach/pseudoslot.ts) | `findPseudoslotCandidates()`: Thử 3 độ lệch `D / D' / D2` theo `crossFace` thực tế, tính toán ánh xạ `(edgeSlot, cornerSlot)` chính xác qua `inv(dOffset)`, lọc trước tập trigger an toàn 1 lần cho mỗi độ lệch, tìm chuỗi 1-step (gán `keyhole` nếu chỉ giải 1 khe) và 2-step đóng chu trình (4–11 nước giải **≥ 2 cặp F2L cùng lúc**, gán `pseudo`), xác minh nhanh bằng permutation rồi replay kiểm chứng trên `Cube`. |
| **Winter Variation / SV / CLS / VLS** | [`apps/web/src/coach/winter-variation.ts`](../apps/web/src/coach/winter-variation.ts) | `findWinterVariationCandidates()`: Bảng tra cứu $O(1)$ gồm **>120 trạng thái OLL-Skip tự xác minh bằng `Cube` replay** (27 WV chuẩn + SV + CLS + VLS + bản gương L/R), tự động chuyển hệ trục `frame` để hoạt động trên **cả 4 khe (FR, FL, BR, BL)** và **mọi góc cầm**. Chỉ gắn nhãn `wv` khi cặp cuối đã ghép `top_paired` và cả 3 cạnh U còn lại đều đã hướng lên trên; các ca OLL Skip khe cuối khác (SV/CLS/VLS) gắn `ollSkip`. |
| **1-Look OLL / COLL / Mirror OLLCP / ZBLL-lite** | [`apps/web/src/coach/ll-advanced.ts`](../apps/web/src/coach/ll-advanced.ts) | `findOLLVariants()`: Tự động lập chỉ mục toàn bộ 57 OLL + bản gương L/R + bộ COLL (Sune, Anti-Sune, H, Pi, U, T, L) + OLLCP/ZBLL-lite ngắn (**>130 công thức đã tự kiểm chứng**). Tra cứu $O(1)$ theo 12 sticker OLL trả về tới 10 biến thể khác nhau để tối đa hóa **1LLL (PLL Skip)** và **EPLL ngắn**, giữ nguyên 100% tên OLL chính thức kể cả công thức đối xứng. |
| **Planner hợp nhất & Beam Search** | [`apps/web/src/coach/live-plan.ts`](../apps/web/src/coach/live-plan.ts) | **Global Layered Beam Search** theo số khe đã giải (`solved = 0 → 1 → 2 → 3 → 4`), kết hợp transposition table (`visitedCost`), per-plan memoization (`f2lCandCache`, `llSuffixCache`), Backslotting tie-break (`BL`/`BR`), Multislotting heuristic (`gained`, `top_paired`), **9-byte OLL fast early-pruning** (`budget < 6`), và **budget-pruned `bestLLSuffix`** (quét 1LLL trực tiếp không gọi lại `detectCFOPStage`). |
| **Metadata & Hiển thị** | [`apps/web/src/coach/live-route.ts`](../apps/web/src/coach/live-route.ts), [`apps/web/src/coach/live-guide.ts`](../apps/web/src/coach/live-guide.ts) | Bổ sung `xxCross` và `technique` (`xcross`, `xxcross`, `keyhole`, `pseudo`, `multislot`, `sledge`, `wv`, `ollSkip`, `oll1`) vào `PlanRow`; hiển thị nhãn gọn đẹp (`XX-Cross`, `Keyhole`, `Pseudoslot`, `Multislot`, `WV · OLL Skip`, `OLL Skip`) trong `LiveGuide` mà không đổi bố cục DOM/CSS. |
| **Bộ test tự động** | [`apps/web/test/coach-cfop-advanced.test.ts`](../apps/web/test/coach-cfop-advanced.test.ts) | 7 bộ test chuyên biệt kiểm chứng từng kỹ thuật (X-Cross/XX-Cross đa góc cầm, Keyhole, Pseudoslotting 2-cặp, WV/CLS trên 4 khe, toàn bộ 57 OLL variants, 5-move empty-slot trigger, và 25 scramble CFOP toàn diện). |

---

## 3. Kết quả Benchmark (So sánh trên cùng 100 seed & Stress Test 200 seed tách riêng)

Toàn bộ so sánh chính được đo trên **cùng tập 100 seed cố định** (`bench-cfop-0` .. `bench-cfop-99`, `z2`, `goal: 'pll', full: true`) cho cả Baseline v0 (`d27cbfc`) và bản cuối, kiểm chứng **100% giải đúng**, **100% khớp `detectCFOPStage` ở từng bước**, **0 lỗi nhãn kỹ thuật**, và **100% bước Cross $\le 8$ nước**. Bộ stress test **200 seed** (`bench-cfop-0` .. `bench-cfop-199`) được tách bảng riêng bên dưới.

### 3.1. Tiến hóa CFOP Full trên cùng 100 seed (`bench-cfop-0..99`)

| Phiên bản | Thay đổi chính | Avg Raw | **Avg Joined** | Min / P50 / P95 / Max (Joined) | Cross + F2L (Raw) | OLL + PLL (Raw) | X-Cross / XX-Cross | Avg Latency (ms) |
|---|---|---:|---:|---|---:|---:|---|---:|
| **Baseline v0** (`d27cbfc`) | Solver gốc | 48.53 | **47.95** | 35 / 48 / 57 / 60 | 33.07 | 15.46 | 21 / 0 | 48.70 |
| **Cycle 1** | Fast 12-sticker BFS X-Cross & XX-Cross | 45.91 | **45.14** | 33 / 45 / 52 / 54 | 30.65 | 15.26 | 54 / 3 | 60.98 |
| **Cycle 2** | Open-Slot + Keyhole + Sledgehammer + `planF2LCandidates` | 41.20 | **40.48** | 29 / 41 / 46 / 50 | 30.00 | 11.20 | 61 / 3 | 253.11 |
| **Cycle 3** | Pseudoslotting + Multislot scoring + Memoization | 41.12 | **40.29** | 29 / 41 / 46 / 49 | 30.11 | 11.01 | 57 / 3 | 256.96 |
| **Cycle 4** | Global Layered Beam Search + WV/SV/CLS + 1-Look OLL/PLL | 42.01 | **41.29** | 29 / 42 / 49 / 51 | 27.76 | 14.25 | 68 / 5 | 74.71 |
| **Cycle 5** | Flat-Array F2L BFS + `ll-advanced.ts` (COLL + Mirror OLLCP) | 39.98 | **39.39** | 29 / 40 / 45 / 49 | 28.27 | 11.71 | 76 / 5 | 122.08 |
| **Cycle 6** | Zero-alloc Depth-4 Cross probe + Budget-pruned `bestLLSuffix` | 39.06 | **38.41** | 29 / 39 / 44 / 45 | 27.90 | 11.16 | 82 / 5 | 72.24 |
| **Cycle 7** | Fast 1LLL/AUF check + Pre-filtered Pseudoslot + ZBLL-lite | 38.97 | **38.27** | 29 / 39 / 44 / 45 | 27.75 | 11.22 | 82 / 5 | 63.26 |
| **Cycle 8** | Multi-path reverse Cross + `R2` insert + 9-byte OLL pruning | 38.81 | **38.18** | 29 / 38 / 44 / 45 | 27.71 | 11.10 | 82 / 5 | 60.51 |
| **Cycle 9** | 5-move `R U R2 U' R` empty-slot triggers + CLS/VLS | 38.95 | **38.24** | 29 / 38 / 45 / 48 | 27.41 | 11.54 | 79 / 4 | 56.47 |
| **Final (Cycle 10 + Audit)** | 16 trigger 5-nước tinh gọn + Beam `[7,28,38,60]` + chuẩn hóa nhãn `pseudo`/`wv`/`ollSkip` | **38.68** | **37.99** | **29 / 38 / 43 / 45** | **27.69** | **10.99** | **82 / 5** | **74.55** *(200-run avg: 61.24)* |

### 3.2. Phân tách không chồng chéo giai đoạn Tầng cuối (Last Layer) & Kết quả Stress Test 200 seed

Để tránh cộng trùng giữa các dạng kết thúc tầng cuối, bảng sau phân hoạch **100% tách biệt** theo đúng trạng thái thực sau F2L:
- **1LLL thực sự:** Bắt đầu từ trạng thái **OLL chưa giải** $\rightarrow$ giải thẳng về `solved` (hoặc kèm 1 nước AUF) chỉ bằng **1 thuật toán OLL** duy nhất.
- **OLL Skip:** Sau nước F2L cuối, OLL đã giải sẵn (`ollSolved === true`) — tách rõ nguyên nhân (**WV chuẩn**, **OLL Skip khe cuối SV/CLS/VLS**, hay **tự nhiên**) và cách kết thúc sau đó (**PLL một lượt** hay **AUF/Solved**).
- **1-Look OLL + 1-Look PLL:** 1 bước OLL 1 lượt (không skip PLL) nối tiếp 1 bước PLL 1 lượt.
- **2-Look LL fallback:** Có sử dụng 2-Look OLL hoặc 2-Look PLL.

| Nhóm chỉ số | Baseline v0 (100 seed) | Final (cùng 100 seed) | Stress Test riêng (200 seed) |
|---|---:|---:|---:|
| **Avg Raw / Avg Joined** | 48.53 / **47.95** | 38.68 / **37.99** (`-9.96` joined) | 38.53 / **37.92** |
| **Min / P50 / P95 / Max (Joined)** | 35 / 48 / 57 / 60 | **29 / 38 / 43 / 45** | **27 / 38 / 43 / 48** |
| **X-Cross / XX-Cross** | 21 / 0 | **82 / 5** | **165 (82.5%) / 11 (5.5%)** |
| **1LLL thực sự** *(OLL chưa giải $\rightarrow$ solved trong 1 alg)* | 59 (59.0%) | **81 (81.0%)** | **155 (77.5%)** |
| **OLL Skip tổng** *(gồm WV / SV·CLS·VLS / tự nhiên)* | 6 (0 / 0 / 6) | **13 (3 WV / 8 SV·CLS / 2 tự nhiên)** | **23 (6 WV / 15 SV·CLS / 2 tự nhiên)** |
| ↳ *Kết thúc sau OLL Skip: PLL một lượt / AUF·Solved* | *6 / 0* | *13 / 0* | *20 / 3* |
| **1-Look OLL + 1-Look PLL** | 0 (0.0%) | **3 (3.0%)** | **16 (8.0%)** |
| **2-Look LL fallback** *(có thể gồm PLL 1 lượt ở bước cuối)* | 35 (35.0%) | **3 (3.0%)** | **6 (3.0%)** |
| **Tổng kiểm tra phân hoạch** | 100 / 100 | **100 / 100** | **200 / 200** |
| **Số lỗi nhãn kỹ thuật / sai tên OLL** | — | **0** | **0** |
| **Latency (avg / p95)** | 48.70 / 89.16 ms | 74.55 / 137.45 ms *(cold/first run)* | **61.24 / 85.89 ms** |

### 3.3. Kết quả F2L 4 cặp độc lập (40 mẫu Cross chuẩn cố định — số nước thực hiển thị)

> Lưu ý: Trên giao diện bài học **F2L 4 cặp** (`request.full === false, fourPairs === true`), `LiveGuide` **không** nối/hủy nước giữa hai dòng như chế độ giải trọn khối CFOP (`joinFullRunTurns`). Do đó bảng dưới chỉ báo **số nước thực hiển thị (`raw`)**.

| Chỉ số F2L 4 cặp (40 mẫu cố định) | Baseline v0 | Final | Cải thiện |
|---|---:|---:|---:|
| **Avg số nước thực hiển thị (`raw`)** | 23.43 moves | **21.73 moves** | **-1.70 moves (-7.3%)** |
| **Avg Latency / P95 Latency** | 13.49 / 22.11 ms | **9.74 / 12.49 ms** | **Nhanh hơn 27.8% / 43.5%** |
| **Preset `balanced` (hiển thị thực)** | 14 moves | **14 moves** | Giữ tối ưu |
| **Preset `hard` (hiển thị thực)** | 23 moves | **22 moves** | **-1 move thực hiển thị** |
| **Kỹ thuật kích hoạt (40 mẫu)** | Không có | `sledge: 21`, `multislot: 11`, `keyhole: 9`, `pseudo: 4` | Đúng nhãn 100% |

### 3.4. Tổng kết cải thiện trên cùng 100 seed (Baseline v0 $\rightarrow$ Final)
- **Tổng số nước CFOP trung bình (Joined):** `47.95` $\rightarrow$ **`37.99` moves** (**giảm `-9.96` moves = `-20.8%`**; trên stress 200 seed đạt **`37.92`** moves, kỷ lục ngắn nhất **`27` moves**).
- **Trường hợp khó (P95 / Max trên 100 seed):** P95 giảm từ **`57` $\rightarrow$ `43` moves** (`-14` moves); Max giảm từ **`60` $\rightarrow$ `45` moves** (`-15` moves).
- **Tỉ lệ X-Cross / XX-Cross trên 100 seed:** X-Cross tăng từ **`21%` $\rightarrow$ `82%`** (gấp **3.9×**); XX-Cross tăng từ **`0%` $\rightarrow$ `5%`** (`5.5%` trên 200 seed).
- **F2L 4 cặp (40 mẫu cố định):** giảm từ **`23.43` $\rightarrow$ `21.73` moves thực hiển thị** và **nhanh hơn 27.8%** (`13.49 ms` $\rightarrow$ `9.74 ms`).

---

## 4. Những gì còn cần học thêm & Lộ trình cải tiến tương lai

Dù AI Coach đã đạt mốc trung bình **Sub-38 moves CFOP (~60 ms)** — vượt xa trình độ CFOP thông thường của người chơi (~52–58 moves) và tiệm cận giải pháp của các cao thủ FMC/CFOP chuyên nghiệp — vẫn còn nhiều hướng nghiên cứu giá trị để tiếp tục nâng cấp:

### 4.1. Cải tiến thuật toán & kỹ thuật giải
1. **XX-Cross & XXX-Cross chuyên sâu hơn (tăng từ 5.5% lên 15–25%):**
   - Hiện tại `reverse.paths` lưu độ sâu 4 với tối đa 3 đuôi ở độ sâu $\le 3$. Có thể xây **Pattern Database (PDB)** nhỏ cho `Cross + 1 cặp` (chỉ $24 \times 24$ thêm trên trạng thái cặp) hoặc dùng **IDA\*** định hướng theo cặp đã ghép sẵn để tìm XX-Cross dài 7–8 nước hiệu quả hơn mà vẫn giữ thời gian $\le 5\text{ ms}$.
   - Hỗ trợ **Pseudo-X-Cross**: hoàn thành Cross ở trạng thái lệch `D` có sẵn 1 cặp giả rồi nối thẳng sang Pseudoslotting cặp thứ 2 trước khi trả `D'` (kỹ thuật đặc sản của Tymon Kolasiński).
2. **True 2-Pair Joint Multislotting (SMMS — Scholey-McNeill Multi-Slotting):**
   - Hiện tại Multislotting được kích hoạt thông qua Beam Search + nhiều góc chèn + trigger 5 nước (`R U R2 U' R`).
   - Bước tiếp theo là bổ sung bộ **nested/interleaved triggers** (ví dụ `R U L' U' R' L`, `F R U F'`) hoặc một **mini-BFS 2 cặp đồng thời** (theo dõi 2 góc + 2 cạnh trong ngân sách $\le 7$ nước khi cả 4 mảnh nằm ở tầng U/khe mở) để chủ động ghép cặp 2 ngay trong lúc chèn cặp 1.
3. **Full ZBLS (302 cases) + Full ZBLL (493 cases):**
   - Hiện tại AI Coach đã có ~130 công thức OLL/COLL/Mirror-OLLCP/ZBLL-lite giúp đạt **77.5% 1LLL** thông qua việc chọn đường F2L và biến thể OLL thuận lợi.
   - Bổ sung bộ **Full ZBLL (493 cases, nhất là nhóm T, U, L, H, Pi)** kết hợp **ZBLS/VHLS** ở khe F2L thứ 4 sẽ biến gần **100% các trường hợp 4 cạnh U đúng hướng** thành **1LLL thật sự** (chỉ 10–13 nước cho toàn bộ tầng cuối thay vì OLL + PLL ~18–22 nước), hứa hẹn kéo trung bình CFOP xuống **33–35 moves**.
4. **Full VLS / OLS (Valk Last Slot):**
   - Mở rộng `winter-variation.ts` từ ~120 trạng thái WV/SV/CLS/VLS hiện tại lên tập VLS rộng hơn (bao gồm các trường hợp 2 cạnh U chưa lật đúng ở cặp cuối) để tăng tỉ lệ **OLL Skip** từ `11.5%` lên `25–35%`.
5. **Color Neutrality / Dual-Color Cross (Trắng + Vàng):**
   - Hiện tại AI Coach cố định Cross màu trắng (`targetCenter = 0`) theo giáo trình học. Trong chế độ giải nâng cao / phân tích solve, có thể cho tùy chọn **Dual-Color (Trắng/Vàng)** hoặc **Full Color Neutral (6 màu)** — chỉ riêng chọn Cross tốt nhất trong 6 màu đã giảm trung bình **1.2–1.8 nước ở Cross** và tăng xác suất X-Cross/XX-Cross lên **>95% / >20%**!

### 4.2. Cải tiến trải nghiệm học & tính thực chiến cho người dùng (Speedcubing Ergonomics)
1. **Mô hình chi phí công thái học (Ergonomic / Fingertrick Cost Model):**
   - Hiện tại AI Coach tối ưu theo **HTM (Half-Turn Metric)** — coi `R U R'` (3 nước, 0.25 giây) ngang hàng với `B D B'` (3 nước, rất khó bấm).
   - Nên thiết kế thêm chế độ **Speed-Optimal (ưu tiên `<R, U, F, L>` 2-gen/3-gen, phạt nặng nước `B`, `D` liên tiếp và regrip)** song song với chế độ **Move-Optimal (ít nước nhất)** để người học chọn theo mục tiêu luyện tốc độ hay luyện tối ưu nước.
2. **Giải thích trực quan (Explainable AI Coach) cho từng kỹ thuật nâng cao:**
   - Khi Coach chọn `XX-Cross`, `Keyhole`, `Pseudoslot`, `Multislot`, hay `WV · OLL Skip`, bổ sung phần giải thích 1–2 câu ngắn ngay trong thẻ hướng dẫn (ví dụ: *"Mượn khe FL đang trống bằng D, chèn cạnh FR rồi trả D' — tiết kiệm 4 nước so với cách tách cặp thường"*), kèm highlight màu phân biệt khe mượn (*keyhole*) và cặp giả (*pseudo-pair*).
3. **Chế độ luyện tập chuyên đề (Drills) theo từng kỹ thuật:**
   - Sinh scramble chuyên biệt cho **Keyhole Drill**, **Pseudoslot Drill**, **Backslot Drill**, **X-Cross Inspection Drill** và **Winter Variation Drill** tận dụng ngay các bộ nhận diện mới vừa xây dựng.
4. **Hủy nước chủ động giữa các giai đoạn ngay khi chọn tuyến (`Cancel-Aware Beam`):**
   - Ở `live-plan.ts`, có thể tính điểm hủy nước biên giữa Cross$\rightarrow$F2L, F2L$\rightarrow$F2L và F2L$\rightarrow$LL ngay trong quá trình xếp hạng beam (giữ nguyên điều kiện an toàn cho các bài test `explicitSlot`), giúp tiết kiệm thêm ~0.3–0.5 nước thực tế.

---

## 5. Nhật ký tiến hóa AI Coach: Đã làm, Đang làm & Sẽ làm

### 5.1. Đã làm (Đợt 2 — Phản hồi theo từng nước ở mọi chế độ học, nhánh `feat/coach-live-adaptive`)
Mục tiêu của đợt này là giúp AI Coach ở **Cross, F2L 1 cặp, F2L 4 cặp, OLL, PLL và CFOP** phản hồi tự nhiên theo từng nước người chơi thật sự xoay (giống trải nghiệm luyện với Rubik thông minh, chạy hoàn toàn local-first trên thiết bị):

1. **Sửa lỗi `pastSlots` còn nguyên truyền vào `restoreSlots` ([`live-guide.ts`](../apps/web/src/coach/live-guide.ts), [`live-plan.ts`](../apps/web/src/coach/live-plan.ts)):**
   - Trước đây, sau khi người dùng giải xong cặp F2L đầu tiên, `this.past` lưu lại `completedSlot` và gửi mãi vào `restoreSlots` dù cặp đó vẫn đang nguyên vẹn (`solved === true`). Khi đó `buildLivePlan` tắt toàn bộ Beam Search, Keyhole, Pseudoslotting, WV và 1-Look OLL/PLL cho mọi lần replan tiếp theo.
   - Nay lọc `activeRestoreSlots` ở cả hai lớp (`LiveGuide` và `buildLivePlan`), chỉ giữ các khe **thực sự đang bị phá (`!solved`)**. Khi khe đã xong vẫn nguyên vẹn, toàn bộ bộ tối ưu CFOP/F2L4 vẫn chạy đầy đủ; khi khe bị phá thật, vẫn ưu tiên khôi phục khe đó với nhãn `Khôi phục`.
2. **Chấp nhận đảo thứ tự các mặt đối diện giao hoán ([`live-route.ts`](../apps/web/src/coach/live-route.ts), [`f2l-ui.ts`](../apps/web/src/coach/f2l-ui.ts), [`oll-ui.ts`](../apps/web/src/coach/oll-ui.ts), [`pll-ui.ts`](../apps/web/src/coach/pll-ui.ts)):**
   - Bổ sung `consumeStepMove()` hỗ trợ khớp đầu, tách nửa vòng (`X2` $\rightarrow$ `X` + `X`) và **đảo thứ tự mặt đối diện giao hoán** (`U↔D`, `R↔L`, `F↔B`, ví dụ xoay `D` trước khi kế hoạch là `U D` hoặc `U D2`), **luôn chứng minh tương đương bằng `Cube` replay** trước khi nhận. Dùng chung cho `followRoute` và cả `advanceF2LPlan` / `advanceOLLPlan` / `advancePLLPlan`.
3. **Tôn trọng tiến độ người dùng & xoay góc cầm ([`live-route.ts`](../apps/web/src/coach/live-route.ts), [`live-guide.ts`](../apps/web/src/coach/live-guide.ts)):**
   - Bổ sung `madeRealProgress()` (nhận `anchorPlanStage`, đối chiếu cạnh Cross và khe F2L theo **mã màu** nên bất biến dưới xoay cả khối `x/y/z`, hoạt động cho cả chặng Cross của bài CFOP `goal = 'pll'`, đồng thời bảo toàn 100% khôi phục mid-algorithm F2L/OLL/PLL) và `isPureRotationDetour()`: khi người dùng tự tiến thêm một mốc thật hay chỉ xoay góc cầm, `LiveGuide` tiếp tục lập kế hoạch từ trạng thái hiện tại thay vì ép quay lại `anchor` cũ.
4. **Giảm độ trễ gõ nhanh, tránh FIFO backlog & giữ nóng cache Worker ([`live-guide.ts`](../apps/web/src/coach/live-guide.ts), [`live-worker.ts`](../apps/web/src/coach/live-worker.ts)):**
   - Áp dụng hàng đợi **single-flight + latest-pending** (tại mọi thời điểm tối đa 1 job đang chạy và 1 yêu cầu mới nhất đang chờ; 15 nước gõ nhanh cách 40 ms trên worker chậm chỉ gửi đúng 2 job thay vì dồn 15 job vào FIFO), giữ nóng cache `reverse.paths`/`wvTable`/`ollBank`, tự hủy worker khi đổi bài (`reset(true)`) / `dispose()` / lỗi để không chặn job mới, hạ debounce xuống `15 ms` (chế độ đơn) / `25 ms` (F2L4 & CFOP), và thêm **LRU cache 64 trạng thái** trong `live-worker.ts`.
5. **Test hồi quy & kiểm tra Chrome đa màn hình:**
   - Thêm [`apps/web/test/coach-live-adaptive.test.ts`](../apps/web/test/coach-live-adaptive.test.ts) (6 bộ test hồi quy gồm worker chậm 15 nước liên tiếp, Undo/đổi bài/lỗi worker, Cross trong CFOP, F2L xoay cả khối theo mã màu và bảo toàn khôi phục mid-algorithm) và kiểm tra Chrome desktop (`1280×800`) + màn hình hẹp (`390×844`) trên bản build cho cả 6 chế độ.

#### Số liệu đo trước / sau (Đợt 2 — `feat/coach-live-adaptive`)

| Tình huống đo | Trước sửa (`6dea892`) | Sau sửa (`feat/coach-live-adaptive`) | Ghi chú |
|---|---:|---:|---|
| `restoreSlots` gửi nhầm khe đã xong còn nguyên (40 mẫu F2L4 + CFOP) | 39 / 40 (97.5%) | **0 / 37 khe nguyên vẹn** *(chỉ còn 3/40 ca thực sự đang mở do `joinsNext`)* | Bảo toàn hoàn toàn bộ tối ưu |
| Số nước còn lại sau cặp F2L 1 còn nguyên khi rẽ hướng (25 mẫu CFOP) | 62.20 moves *(bị rơi về greedy 2-look)* | **34.76 moves** | **Tiết kiệm -27.44 moves (-44.1%)** |
| Số nước còn lại sau cặp F2L 1 còn nguyên khi rẽ hướng (25 mẫu F2L4) | 20.96 moves | **17.48 moves** | **Tiết kiệm -3.48 moves (-16.6%)** |
| Đảo thứ tự mặt đối diện giao hoán giữ tuyến không phải chờ Worker (68 cặp / 60 scrambles CFOP) | 0 / 68 (0.0%) | **68 / 68 (100.0%)** | Kiểm chứng 100% bằng `Cube` replay |
| Ép phá Cross vừa tự giải để quay lại anchor X-Cross cũ (30 mẫu CFOP) | 2 / 30 | **0 / 30 (0.0%)** | Tôn trọng tiến độ người dùng |
| Số lần `worker.terminate()` trong chuỗi gõ nhanh 6 nước | 5 lần | **0 lần** | Giữ nóng cache, lọc stale qua `seq` |
| Chuỗi 15 nước gõ nhanh cách 40 ms trên worker chậm (unit test giả lập) | Không có hàng chờ giới hạn (15 job FIFO) | **2 job gửi vào Worker** *(job đầu + job mới nhất, 0 FIFO backlog)* | Đã kiểm chứng cùng Undo / `reset(true)` / lỗi worker |
| Bộ test tự động `@rubik/web` (`VITEST_MAX_WORKERS=2`) | 32 file / 183 tests | **33 file / 189 tests PASS** *(gồm 6/6 `coach-live-adaptive.test.ts`)* | `check:ui`, `lint`, `build` & Chrome desktop/hẹp PASS |

#### Giới hạn thực tế còn lại của Đợt 2
- Đảo mặt đối diện giao hoán hiện áp dụng trong cùng một dòng `PlanRow` (chưa băng qua ranh giới giữa hai giai đoạn khác nhau như `cross` $\rightarrow$ `f2l` để giữ nguyên tính rõ ràng của nhãn giai đoạn và tiến trình học).
- Nếu người dùng gõ liên tục nhanh hơn thời gian giải 1 bài CFOP (~60–90 ms), cơ chế single-flight chỉ chạy tối đa 1 job đang thực thi cộng 1 yêu cầu mới nhất đang chờ (không bị dồn FIFO backlog), nhưng lượt tính đang chạy trên luồng nền vẫn chạy xong rồi mới chuyển sang yêu cầu mới nhất kế tiếp (trừ khi đổi bài `reset(true)` hoặc lỗi thì hủy Worker ngay).
- LRU cache 64 mục trong `live-worker.ts` giúp tránh tính lại khi quay về đúng trạng thái đã có trong cache, nhưng chưa có phép đo thời gian thực riêng trên thiết bị di động yếu.
- Chế độ nhận diện bước đi tương đương mới dừng ở mặt đối diện giao hoán và tách nửa vòng; khi người dùng đổi hẳn sang một thuật toán khác (ví dụ đổi công thức OLL/PLL khác hoàn toàn giữa chừng), Coach sẽ tính lại từ trạng thái hiện tại qua Worker thay vì ghép chuỗi giữa chừng.

### 5.2. Đã làm (Đợt 3 — Đồng bộ mũi tên, phím, Demo & giải thích VI/EN trên cả 6 chế độ học, nhánh `feat/coach-guidance-sync`)
Mục tiêu của đợt này là triệt tiêu triệt để lỗi lệch nguồn giữa luồng lập kế hoạch chính (`LiveGuide`) và luồng hiển thị 3D (`applyVisualOverlays`), bảo vệ mũi tên 3D với mọi nước đặc biệt, đồng thời bổ sung lời giải thích ngắn gọn có bằng chứng bằng tiếng Việt và tiếng Anh ngay trong `#coach-status`:

1. **Hợp nhất một nguồn sự thật duy nhất khi xem hướng dẫn ([`guidance-sync.ts`](../apps/web/src/coach/guidance-sync.ts), [`learn.ts`](../apps/web/src/learn.ts)):**
   - Trước đây khi `showPlan === true`, chip nước đi (`#plan-moves`), phím gợi ý (`#key-hint`) và Demo (`#coach-demo`) đọc từ `guide.rows[0]`, nhưng `applyVisualOverlays()`, `peekStickerId` và `renderF2LSlots` lại ưu tiên biến `currentStep` / `f2lPlan` / `ollPlan` / `pllPlan` từ `CoachClient` cũ (2-look / 1 cạnh), gây thiếu mũi tên khi mới mở bài hoặc lệch khe/lệch nước giữa mũi tên 3D và chip/phím/Demo (ví dụ khi `LiveGuide` đề xuất X-Cross, Keyhole, Pseudoslot, 1-look OLL/PLL hoặc 1LLL).
   - Nay tách hàm thuần `resolveCoachVisuals()` làm nguồn duy nhất cho cả mũi tên 3D, viền highlight/đích và nút Nhìn mặt khuất: khi `showPlan === true`, mọi lớp hiển thị bám chặt `guide.rows[0]` và `controller.cube.state` (xóa sạch mũi tên/overlay khi `!guide.rows.length` để không hiện dữ liệu cũ); `CoachClient` chỉ chạy cho `Tìm viên` (`level-1`) và nút `Cách khác` (`explicitAltActive`).
   - Giữ nguyên tuyệt đối bất biến các chế độ: **Tự thử (`level-0`)** kín hoàn toàn, **Tìm viên (`level-1`)** chỉ tô viên/đích không lộ mũi tên xoay hay chuỗi nước, giữ nguyên **viền vuông cam/xanh & màu sticker sáng rõ của F2L (#156)**, hỗ trợ tiếp tục giữ mũi tên chính xác ở giữa công thức OLL/PLL khi F2L tạm mở.
2. **Bảo vệ mũi tên 3D khỏi slice / wide / rotation ([`piece-arrow.ts`](../apps/web/src/coach/piece-arrow.ts), [`guidance-sync.ts`](../apps/web/src/coach/guidance-sync.ts)):**
   - Bổ sung `isSingleFaceTurn()` (`/^[URFDLB]['2]?$/`) kiểm soát ở cả `resolveCoachVisuals()` lẫn `mountPieceArrow(...).show()`: không bao giờ vẽ mũi tên sai hay ném `RangeError` cho nước lớp giữa (`M/E/S`), nước 2 lớp (`Rw/Fw/Lw/...`) hay xoay cả khối (`x/y/z`).
3. **Lời giải thích ngắn gọn VI/EN có bằng chứng trong `#coach-status` ([`guidance-sync.ts`](../apps/web/src/coach/guidance-sync.ts), [`live-guide.ts`](../apps/web/src/coach/live-guide.ts), [`learn.ts`](../apps/web/src/learn.ts)):**
   - Bổ sung `explainPlanRow()` hiển thị 1–2 câu ngắn gọn đúng bằng chứng thật từ `PlanRow` và `cube.state` (không bịa số nước tiết kiệm, không thêm quiz hay hộp UI phụ, không lộ ở Tự thử/Tìm viên, không đè cảnh báo/lỗi/khôi phục).
   - Bao phủ đầy đủ VI/EN cho `Cross`, `X-Cross`, `XX-Cross`, `Keyhole`, `Pseudoslot`, `Multislot`, `WV · OLL Skip`, `OLL Skip`, `Sledgehammer / Edge Control` (đồng bộ thêm nhãn `Sledgehammer` trên chip trong `live-guide.ts`), F2L tiêu chuẩn theo `caseType`, `1LLL`, OLL 1 lượt/2 lượt, PLL 1 lượt/2 lượt và `AUF` (tự cập nhật ký hiệu theo góc nhìn camera Orbit khi xoay), kèm ghi chú ngắn khi nước kế là slice/wide/rotation.
4. **Kiểm thử tự động & xác minh trình duyệt Chrome đa màn hình:**
   - Thêm [`apps/web/test/coach-guidance-sync.test.ts`](../apps/web/test/coach-guidance-sync.test.ts) (17 test hồi quy chứng minh lệch nguồn đã triệt tiêu trên cả 6 chế độ, bảo vệ mũi tên cho `M/E/S`/`Rw`/`x/y/z`, bất biến Tự thử/Tìm viên/Hoàn thành, chạy từng nước theo `buildLivePlan` thật, và kiểm chứng giải thích VI/EN không bịa số liệu).
   - Chạy `npm.cmd run check:ui`, `npm.cmd run lint --workspace=@rubik/web`, `npm.cmd run build --workspace=@rubik/web`, `VITEST_MAX_WORKERS=2 npm.cmd test --workspace=@rubik/web` đạt **34/34 file test (206/206 tests PASS)**.
   - Kiểm tra trực quan bằng Playwright Chrome trên bản production build (`vite preview`, đã tắt dev server) ở cả **desktop (`1280×800`)** và **màn hình hẹp (`390×844`)** qua cả 6 chế độ học (`cross`, `f2l`, `f2l-four`, `oll`, `pll`, `cfop`), kiểm tra thêm tiếng Anh (`lang=en`), PLL `H-perm` (`M2`), đổi khe F2L, đi nước + Undo, và Demo: **0 lỗi console/pageerror, 0 tràn ngang, viền F2L cam/xanh #156 giữ nguyên**.

#### Giới hạn thực tế còn lại của Đợt 3
- Mũi tên 3D hiện hỗ trợ chuẩn hóa cho 6 mặt ngoài (`U/R/F/D/L/B` kèm `'`/`2`); với nước lớp giữa (`M/E/S`), nước 2 lớp (`Rw/Fw/...`) và xoay cả khối (`x/y/z`), hệ thống chủ động tắt mũi tên 3D và hướng dẫn qua chip, phím gợi ý cùng ghi chú ngắn trong `#coach-status` thay vì vẽ mũi tên ước lượng dễ gây nhầm.
- Ở chế độ `Tìm viên (level-1)` khi người dùng tự xoay giữa chừng một công thức OLL/PLL mà không bật `Chỉ nước`, hệ thống vẫn giữ hành vi bảo vệ không lộ nước đi; lời giải thích chi tiết chỉ mở khi bật `Chỉ nước (level-2)`.
- Khi người dùng chọn `Cách khác`, `LiveGuide` vẫn dùng phương án thay thế từ `CoachClient` (2-look / 1-pair) như thiết kế sẵn; mở rộng nguồn `Cách khác` sang nhiều biến thể 1-look/nâng cao hơn là việc của đợt sau.

### 5.3. Đã làm (Đợt 4 — `Cách khác` giữ tuyến gốc & đổi cách giải linh hoạt trên 6 chế độ, nhánh `feat/coach-live-alternatives`)
Mục tiêu của đợt này là thay thế luồng `Cách khác` cũ qua `CoachClient` (vốn tách rời `LiveGuide`, dễ trả trùng công thức đang hiển thị và làm mất lộ trình tối ưu gốc khi xoay vòng) bằng cơ chế `Cách khác` chạy trực tiếp trong Worker của `LiveGuide`:

1. **Bộ sinh phương án thay thế xác minh 100% bằng `Cube` replay ([`live-alternatives.ts`](../apps/web/src/coach/live-alternatives.ts)):**
   - So sánh mọi ứng viên với **chính dãy nước đang hiển thị** (sau `joinFullRunTurns` ở CFOP) ở cả toàn chuỗi lẫn bước đầu để loại bỏ tuyệt đối phương án trùng lặp.
   - Tận dụng các bộ giải sẵn có trên từng chế độ: Cross ngắn / `X-Cross` / `XX-Cross` / Cross bắt đầu từ mặt khác; F2L nâng cao đúng khe (`Keyhole`, `Sledgehammer`, `Pseudoslot`, `Multislot`, `Winter Variation`, góc chèn khác, và đổi khe mở khác khi F2L 4 cặp / CFOP không khóa khe); OLL 1 lượt / COLL / Mirror OLLCP / `1LLL` / 2-look OLL; PLL 1 lượt (kèm biến thể speedcubing chuẩn như MU-gen/R2-gen được kiểm chứng replay) và 2-look PLL.
   - Mọi ứng viên đều đi qua `verifyCandidateRoute()` kiểm tra replay từ trạng thái thực, bảo toàn 100% Cross và các khe F2L đã giải, tôn trọng khe khóa (`explicitSlot`) và mục tiêu từng bài chuyên biệt; không bịa cách khác cho `AUF`, trạng thái giữa công thức hay `recovery`.
2. **Vòng xoay giữ tuyến gốc & chống kết quả cũ trên Worker ([`live-worker.ts`](../apps/web/src/coach/live-worker.ts), [`live-guide.ts`](../apps/web/src/coach/live-guide.ts)):**
   - Mở rộng `live-worker.ts` xử lý `kind: 'alternatives'` với LRU cache 64 mục (không chạy tìm kiếm nặng ở luồng UI, 0 request máy chủ).
   - `LiveGuide.cycleAlternative()` lưu đúng tuyến tối ưu gốc tại vị trí `0` (`1/N`) để xoay vòng `1/N → 2/N → … → N/N → 1/N` luôn trả lại chính xác lộ trình ban đầu; lưu cả trạng thái vòng xoay vào lịch sử `undo` để Undo sau khi thử đi 1 nước vẫn giữ đúng vòng xoay.
   - Chống kết quả cũ (race conditions) bằng `seq` chung + đối chiếu `(state, scope)`: tự hủy/bỏ qua kết quả cũ khi nhấn nhanh liên tiếp, đổi khe/bài, tự xoay, Undo, hoặc đổi mức về Tự thử/Tìm viên (`cancelAlternatives()`), và giữ nguyên tuyến gốc nếu Worker lỗi hoặc hết cách khác.
3. **Đồng bộ UI & thông báo rõ ràng ([`learn.ts`](../apps/web/src/learn.ts), [`copy.ts`](../apps/web/src/coach/copy.ts)):**
   - Tự động đồng bộ tên case, chip nước đi, phím gợi ý, mũi tên 3D, viền F2L, Demo và lời giải thích VI/EN khi chuyển phương án; giữ nguyên phương án và thông báo khi xoay camera Orbit.
   - Ẩn hoàn toàn nút `Cách khác` trong `Tự thử (level-0)` và khi đã hết phương án (`altExhausted`); khi đang giữa công thức hoặc thiếu điều kiện tầng trước thì giữ nguyên tuyến hiện tại và thông báo rõ bằng VI/EN.
4. **Kiểm thử tự động, đo đạc & xác minh Chrome:**
   - Thêm [`apps/web/test/coach-live-alternatives.test.ts`](../apps/web/test/coach-live-alternatives.test.ts) (12 test hồi quy qua 6 chế độ, `explicitSlot`, `AUF`/mid-sequence/recovery, vòng xoay giữ tuyến gốc, Undo, nhấn nhanh, kết quả cũ và lỗi Worker).
   - `npm.cmd run check:ui`, `lint`, `build`, `VITEST_MAX_WORKERS=2 npm.cmd test --workspace=@rubik/web`: **35/35 file test (218/218 tests PASS)**.
   - Playwright system Chrome trên bản production build (`vite preview`, đã tắt dev server) qua desktop `1280×800` và mobile `390×844` ở cả 6 chế độ học (VI/EN, xoay đủ vòng về đúng tuyến gốc, Tự thử ẩn nút, mid-sequence giữ tuyến & báo rõ, Demo trên PLL 1 lượt): **0 lỗi console/pageerror, 0 tràn ngang**.

#### Số liệu đo thực tế `buildLiveAlternatives` (20 mẫu ngẫu nhiên/chế độ = 120 bài thử thật)

| Chế độ | Số mẫu có `Cách khác` | Kích thước vòng xoay TB | Xác minh replay hợp lệ | Trùng dãy hiển thị | Thời gian TB (Worker) | p95 (Worker) |
|---|---:|---:|---:|---:|---:|---:|
| `cross` | 20 / 20 (100%) | 4.00 tuyến | 60 / 60 (100%) | 0 | 12.13 ms | 30.82 ms |
| `f2l` (1 cặp) | 20 / 20 (100%) | 3.15 tuyến | 43 / 43 (100%) | 0 | 1.31 ms | 2.14 ms |
| `f2l-four` | 20 / 20 (100%) | 4.00 tuyến | 60 / 60 (100%) | 0 | 14.37 ms | 31.27 ms |
| `oll` | 20 / 20 (100%) | 3.45 tuyến | 49 / 49 (100%) | 0 | 0.91 ms | 3.04 ms |
| `pll` | 20 / 20 (100%) | 4.00 tuyến | 60 / 60 (100%) | 0 | 4.96 ms | 13.50 ms |
| `cfop` (trọn khối) | 20 / 20 (100%) | 4.00 tuyến | 60 / 60 (100%) | 0 | 120.79 ms | 172.24 ms |

#### Giới hạn thực tế còn lại của Đợt 4
- Ở bài `cfop` trọn khối khi đang ở chặng Cross, việc nối hậu tố F2L+LL tối ưu cho tối đa 3 ứng viên Cross khác nhau khiến thời gian tính trên Worker đạt trung bình `120.79 ms` (`p95 = 172.24 ms`) trên máy phát triển (không chặn luồng UI vì chạy trong Worker và được cache cho các lần xoay vòng kế tiếp, nhưng trên thiết bị di động yếu người học có thể thấy nhãn `Đang tìm cách khác…` thoáng qua ở lần nhấn đầu tiên).
- Một số trường hợp biên đặc biệt (như chỉ còn `AUF`, hoặc một số thế F2L/OLL đặc thù đã chỉ có 1 công thức ngắn hợp lệ trong kho ứng viên hiện có) có thể trả về ít hơn 3 cách khác hoặc báo hết cách khác — đây là hành vi trung thực theo thiết kế.
- Số liệu bảng trên đo trong môi trường Node/Vite SSR trên máy phát triển (sau bước khởi động nóng bảng lookup); chưa đo trực tiếp hiệu năng Worker trên phần cứng điện thoại cấu hình thấp.

### 5.4. Đã làm (Đợt 5 — Đo và giảm độ trễ thực tế AI Coach, nhánh `feat/coach-live-latency`)
Mục tiêu của đợt này là đo điểm chậm thực tế sau Đợt 4 bằng tập đề có seed cố định, tối ưu các thao tác nóng và tái sử dụng kết quả hợp lệ giữa tuyến chính với `Cách khác` mà **không đánh đổi chất lượng lời giải, không giảm số phương án và không dùng cache vô hạn**:

1. **Tái sử dụng `altPool` giữa tuyến chính và `Cách khác` ([`live-plan.ts`](../apps/web/src/coach/live-plan.ts), [`live-alternatives.ts`](../apps/web/src/coach/live-alternatives.ts), [`live-worker.ts`](../apps/web/src/coach/live-worker.ts)):**
   - Tách `buildLivePlanWithAlts()` thu thập tối đa 6 lộ trình hoàn chỉnh khác bước đầu ngay ở tầng `solved === 4` của chính lượt Beam Search tuyến chính (giữ nguyên điều kiện beam `layers[0..3]` của tuyến chính), lưu kèm trong `planCache` có giới hạn cứng (`MAX_CACHE = 64` mục LRU) của Worker.
   - Khi người dùng nhấn `Cách khác`, `live-worker.ts` truyền `planCache.get(reqKey)?.pool` vào `buildLiveAlternatives()`, mọi lộ trình vẫn đi qua `verifyCandidateRoute()` kiểm chứng replay 100% từ `request.state` thật. Khi pool đã đủ 3 cách khác thì trả về không cần chạy lại `buildLivePlan`; khi cần bổ sung thêm hậu tố, dùng cấu hình `fastBeam` nhẹ hơn riêng cho hậu tố phụ (vẫn giữ đủ các kỹ thuật nâng cao).
2. **Loại bỏ tính thừa & cấp phát bộ nhớ trong lõi F2L và X-Cross ([`f2l-solver.ts`](../apps/web/src/coach/f2l-solver.ts), [`cross-solver.ts`](../apps/web/src/coach/cross-solver.ts)):**
   - Trong `searchFlat()`: phát hiện lỗi chạy BFS thừa +3 độ sâu ở khe cuối (`open.length === 1`, vốn chỉ có tối đa 2 mặt chèn nhưng `maxSolutions = 3`) và sửa bằng `targetSolutions = Math.min(maxSolutions, distinctInsertFaces)`; thay cấp phát mảng cục bộ mỗi lần gọi bằng buffer tái sử dụng cấp module + `Uint32Array` stamp (`flatVisited`), thay `permutation.indexOf()` O(54) trong `insertsPair()` bằng `invPerm` O(1).
   - Bổ sung bounded LRU `f2lCandMemo` (tối đa `1024` mục) trong `planF2LCandidates()` đánh khóa thuần theo bất biến hình học `(crossFace, solvedMask, slot, cStart, eStart, flags)` (trả bản sao bất biến, chỉ bắt đúng `timeout` và **không ghi cache khi hết thời gian** để tránh đầu độc kết quả các lần sau), và loại cấp phát mảng lá không cần thiết trong `extendedCrossPlans()`.
3. **Bỏ debounce 25 ms thừa khi mở bài / đổi đề mới ([`live-guide.ts`](../apps/web/src/coach/live-guide.ts)):**
   - Khi `this.past.length === 0` (mở bài mới, đổi đề hoặc đổi khe chưa có chuỗi gõ liên tiếp), gửi job Worker ở `delay = 0`; khi đã có lịch sử gõ tay (`this.past.length > 0`), giữ debounce `15 ms` (đơn) / `20 ms` (F2L4 & CFOP) kết hợp hàng đợi single-flight + latest-pending.
4. **Kiểm thử hồi quy & xác minh đa màn hình:**
   - Thêm [`apps/web/test/coach-live-latency.test.ts`](../apps/web/test/coach-live-latency.test.ts) (5 test hồi quy: đối chiếu `buildLivePlanWithAlts` vs `buildLivePlan`, từ chối `pool` stale / sai góc cầm qua replay verification, cô lập bản sao `f2lCandMemo` qua nhiều góc xoay `z2`/`y`/`x`, không ghi memo khi `searchFlat` hết thời gian `budgetMs=0` trên khóa mới, và kiểm tra `delay = 0` mở bài mới vs gom gõ nhanh).
   - `npm.cmd run check:ui`, `lint`, `build`, `VITEST_MAX_WORKERS=2 npm.cmd test --workspace=@rubik/web`: **36/36 file test (223/223 tests PASS)**.
   - Playwright system Chrome trên bản build (`vite preview`, đã tắt dev server) qua desktop `1280×800` và mobile `390×844` ở cả 6 chế độ học + gõ nhanh 4 phím liên tiếp cách 45 ms: **0 lỗi console/pageerror, 0 tràn ngang**.

#### Cách đo & chỉ dẫn tái lập
- **Microbenchmark bộ giải (Node v26 + Vite SSR, máy phát triển Windows):** Sinh scramble xác định bằng PRNG Mulberry32: seed `1000` (cold start), 40 seed `2001..2040` (CFOP 18 nước + `z2`, kèm 40 pha đi lệch 1 nước), 30 seed `3001..3030` (F2L 4 cặp), 20 seed `4001..4020` (Cross), 20 ca OLL (`10 cases × 2 AUF`), 18 ca PLL (`6 non-AUF cases × 3 góc`). Chạy cùng tập đề trên `main @ a3a28f1` (trước sửa) và `feat/coach-live-latency` (sau sửa).
- **Thời gian thực người học chờ trên Chrome (`1280×800`, production build `vite preview`):** Đo từ sự kiện đầu vào (`goto` / click `#new-scramble` / click `#coach-alt` / `keydown` nước lệch) cho tới khi `#plan-moves` cập nhật xong và không còn trạng thái đang tính.

#### Số liệu so sánh trước / sau trên cùng tập seed cố định (Microbenchmark bộ giải)

| Kịch bản đo (cùng tập seed) | Trước (`a3a28f1`) | Sau (`feat/coach-live-latency`) | Thay đổi | Chất lượng / Hợp lệ |
|---|---:|---:|---:|---|
| `cfop` (40 seeds) · `planMs` TB / p95 | 85.37 / 167.58 ms | **53.20 / 73.16 ms** | **-37.7% / -56.3%** | 40/40 valid · TB 38.60 moves *(100 seeds `5001..5100`: 38.01 moves, 56.65 ms)* |
| `cfop` (40 seeds) · `detourPlanMs` TB / p95 | 89.64 / 176.30 ms | **52.57 / 83.02 ms** | **-41.4% / -52.9%** | Gõ lệch 1 nước tính lại toàn tuyến |
| `cfop` (40 seeds) · `Cách khác` TB / p50 / p95 | 175.46 / 164.21 / 346.20 ms | **19.11 / 0.17 / 98.37 ms** | **-89.1% TB / -71.6% p95** | 120/120 valid · vòng xoay TB **4.00 tuyến** |
| `f2l-four` (30 seeds) · `planMs` TB / p95 | 7.65 / 17.20 ms | **5.48 / 8.75 ms** | **-28.4% / -49.1%** | TB **18.73 moves** *(giữ nguyên 100%)* |
| `f2l-four` (30 seeds) · `Cách khác` TB / p95 | 9.44 / 19.84 ms | **2.35 / 6.40 ms** | **-75.1% / -67.7%** | 90/90 valid · vòng xoay TB **4.00 tuyến** |
| Cold start CFOP (seed `1000`) · Plan / Alt | 157.50 / 156.84 ms | **147.98 / 64.96 ms** | **-6.0% / -58.6%** | 3/3 cách khác hợp lệ |
| `cross` (20) · `oll` (20) · `pll` (18) · Alt TB | 6.51 / 0.31 / 3.00 ms | **6.80 / 0.30 / 3.09 ms** | Tương đương | Vòng xoay TB 4.0 / 3.7 / 4.0 tuyến |

#### Thời gian thực người học chờ trên Chrome Playwright (`vite preview` build, desktop `1280×800`)

| Thao tác người dùng trên Chrome | Mẫu đo (5 lượt warm) | Trung bình | Ghi chú |
|---|---:|---:|---|
| Mở trang `learn.html?lesson=cfop` lần đầu (cold load $\rightarrow$ hiện chip) | 1 lượt cold | **748.5 ms** | Gồm tải bundle, khởi tạo WebGL, boot Worker và giải CFOP đầu tiên |
| Bấm `Đề mới` trên CFOP (click $\rightarrow$ hiện lộ trình mới) | 108.6 – 234.0 ms | **163.0 ms** | Gồm sinh đề, cập nhật UI/lưu tiến độ, Worker và render 3D |
| Bấm `Cách khác` lần đầu ở Cross của CFOP | 25.8 – 34.2 ms *(4/5 lượt hit pool)*; 134.5 ms *(1/5 lượt bổ sung)* | **49.7 ms** | Gồm vòng đi-về Worker + cập nhật chip, phím, mũi tên, giải thích |
| Bấm `Cách khác` lần 2 (xoay vòng sang `3/4`) | 18.6 – 30.6 ms | **21.7 ms** | Đọc trực tiếp từ vòng xoay đã lưu trên `LiveGuide` |
| Bấm phím đi lệch trên CFOP (`keydown` $\rightarrow$ hiện hướng dẫn mới) | 72.3 – 145.8 ms | **97.7 ms** | Gồm debounce 20 ms, Worker replan và cập nhật hiển thị |

#### Ưu, nhược điểm & giới hạn thực tế của Đợt 5
- **Ưu điểm:** Giảm ~89% thời gian tính `Cách khác` trung bình ở CFOP (p50 còn `0.17 ms` trong Worker, E2E trên Chrome TB `49.7 ms`) và giảm ~38–41% độ trễ `buildLivePlan` CFOP + detour, đồng thời giữ nguyên số phương án (`4.00 tuyến/vòng`) và độ chính xác 100% replay; tổng bộ nhớ cache có giới hạn cứng (`64` plan + `64` alt + `1024` F2L hình học, ước tính < 0.5 MB RAM trong Worker).
- **Nhược điểm / giới hạn:**
  - `extendedCrossPlans` dùng ngân sách thời gian thực `budgetMs: 6` ms nên dưới biến thiên tải CPU nhẹ có thể chênh ~0.1–0.15 moves trung bình giữa các lần chạy trên 40 seed (`38.45` vs `38.60`, trên 100 seed vẫn đạt `38.01` moves).
  - Trong ~20% ca CFOP mà 1 nhánh X-Cross quá ngắn áp đảo toàn bộ beam tầng 3–4, `altPool` chỉ có 1–2 `headKey` khác nhau nên `buildLiveAlternatives` vẫn cần chạy thêm 1–2 hậu tố `fastBeam` (`p95 = 98.37 ms` trong Worker, ~135 ms E2E trên Chrome).
  - Thời gian tải lạnh lần đầu trên Chrome (`748.5 ms`) vẫn chủ yếu đến từ khởi tạo WebGL + nạp bundle + dựng bảng lookup `reverse.paths` lần đầu trong Worker.

#### Việc cần xác minh thêm trên thiết bị yếu
- Toàn bộ số liệu microbenchmark và Chrome E2E ở trên được đo trên máy phát triển Windows; **chưa đo thực tế trên điện thoại cấu hình thấp hoặc CPU bị throttle 4×–6×**.
- Trên thiết bị di động yếu, cần theo dõi riêng: (1) thời gian cold start Worker khi mở bài CFOP lần đầu, (2) mức sử dụng RAM với `f2lCandMemo` (1024 mục) + `planCache` (64 mục) khi luyện nhiều phiên liên tục, và (3) liệu `budgetMs: 6` của `extendedCrossPlans` có quá chật trên CPU chậm làm giảm tỉ lệ X-Cross hay không.

### 5.5. Đã làm (Đợt 6 — Kiểm tra xuyên suốt phiên học thực tế & vá lỗi tích hợp, nhánh `fix/coach-session-audit`)
Sau 5 đợt nâng cấp liên tiếp (#157–#161), đã chạy kiểm tra độc lập xuyên suốt các hành trình học thật trên Chrome production build (desktop `1280×800` và mobile `390×844`, context riêng) qua cả 6 chế độ học (giải đến hoàn thành, Hoàn tác kể cả từ màn hình hoàn thành, Làm mẫu trên `Cách khác` và từ `Tự thử`, đổi mức `Tự thử / Tìm viên / Chỉ nước` giữa công thức, khôi phục sau nước sai, tải lại trang, `Xóa tiến độ`, race condition khi Worker đang chờ, xoay khối `y` & Orbit) và khắc phục 4 lỗi thật có bằng chứng tái hiện:

1. **Thông báo trạng thái treo *"Đang tính lại…"* khi chuyển sang `Tự thử`/`Tìm viên` giữa công thức ([`learn.ts`](../apps/web/src/learn.ts), [`copy.ts`](../apps/web/src/coach/copy.ts)):**
   - Khi đang đi dở công thức `F2L`, `OLL`, `PLL` (tầng dưới tạm mở) rồi chuyển sang `Tự thử (level-0)` hoặc `Tìm viên (level-1)`, `renderState()` chỉ kiểm tra biến `f2lPlan`/`ollPlan`/`pllPlan` cũ thay vì `guide.following`, nên rơi vào nhánh cảnh báo `warn` hiển thị mãi dòng *"Đang tính lại đường khôi phục…"* dù không có tiến trình khôi phục hiển thị.
   - Đã bổ sung kiểm tra `guide.following`, thêm `f2lStatusMidClusterSolo` (VI/EN) đồng bộ với OLL/PLL, và sửa các chuỗi `f2lStatusCrossBroken` / `ollStatusF2LBroken` / `pllStatusBlocked` sang thông báo trung thực rằng tầng dưới đang tạm mở (hoàn tất chuỗi hoặc bật Chỉ nước để khôi phục).
2. **`Làm lại` và `Đề mới` làm bật lộ lại `Chỉ nước` khi người học đang ở `Tự thử` ([`learn.ts`](../apps/web/src/learn.ts)):**
   - `setAssistanceLevel(0)` trước đây không đồng bộ `selfPractice = true`, còn `button('restart')` và `button('new-scramble')` truyền cứng `selfPractice` cũ / `false`, khiến người học đang tự giải ở `Tự thử (level-0)` bấm `Làm lại` bị bật ngược lại `Chỉ nước (level-2)` lộ toàn bộ lời giải.
   - Đã đồng bộ `selfPractice = level === 0` trong `setAssistanceLevel()`, giữ nguyên `keepSolo = !showPlan && assistance === 0` khi bấm `Làm lại` hoặc `Đề mới`, đồng thời thêm guard chống click `Đề mới` khi đang animation/Demo.
3. **Phòng vệ kẹt `lastStatus === 'loading'` khi hủy `Tìm viên` chuyển nhanh sang `Tự thử` ([`learn.ts`](../apps/web/src/learn.ts)):**
   - `setAssistanceLevel(0)` gọi `client.cancel()` nhưng trước đây không đặt lại `lastStatus = 'idle'`, có thể để lại trạng thái `"Đang tính đường giải…"` hoặc lỗi cũ của `CoachClient` khi `AbortError` bị bỏ qua. Đã đặt `lastStatus = 'idle'` trong nhánh `level === 0`.
4. **Cố định đồng hồ cho test latency trong [`coach-live-latency.test.ts`](../apps/web/test/coach-live-latency.test.ts) và bổ sung bộ kiểm thử tích hợp xác định:**
   - Trong quá trình chạy Vitest toàn bộ, phát hiện test so sánh `buildLivePlanWithAlts` vs `buildLivePlan` trên scramble 9 nước bị dao động `40` vs `11` moves giữa lần gọi cold JIT và warm JIT do ngân sách thời gian thực `budgetMs: 6` của `extendedCrossPlans`. Đã giữ nguyên so sánh bằng nhau chặt (`expect(moveCount(best)).toBe(moveCount(plain))` và khớp toàn chuỗi nước) bằng cách khóa đồng hồ trong chính bài test (`vi.spyOn(performance, 'now').mockReturnValue(0)` trong khối `try/finally`) mà không sửa mã bộ giải thật.
   - Thêm unit test [`apps/web/test/coach-session-audit.test.ts`](../apps/web/test/coach-session-audit.test.ts) (2 test) và lần đầu bổ sung Playwright E2E xác định cho AI Coach vào suite có sẵn tại [`apps/web/e2e/coach-session.spec.ts`](../apps/web/e2e/coach-session.spec.ts) (3 hành trình thực tế dùng web-first assertions không timing cứng, seed PRNG trình duyệt xác định cho `Math.random`/`crypto.randomUUID` và chọn mẫu OLL `Sune` cố định cho ca giữa công thức và khôi phục nước sai `L` $\rightarrow$ `L'`).
   - Kết quả xác minh: `git diff --check`, `npm.cmd run check:ui` (0 warnings), `lint`, `build`, 3 vòng liên tiếp `coach-live-latency.test.ts` (5/5 mỗi vòng), `VITEST_MAX_WORKERS=2 npm.cmd test --workspace=@rubik/web` (**37/37 file, 225/225 tests PASS**), `PLAYWRIGHT_CHANNEL=chrome npm.cmd run test:e2e --workspace=@rubik/web -- e2e/coach-session.spec.ts --repeat-each=3` (**9/9 lượt PASS, 0 flake**), và audit 7 hành trình Chrome đạt **0 lỗi / 0 phát hiện**.

#### Giới hạn thực tế của Đợt 6
- Suite E2E [`coach-session.spec.ts`](../apps/web/e2e/coach-session.spec.ts) chạy trên system Chrome máy phát triển (`PLAYWRIGHT_CHANNEL=chrome` qua `vite preview`); chưa chạy tự động trên trình duyệt di động thật (iOS Safari / Android Chrome cảm ứng thật) hay kéo lớp bằng thao tác touch trực tiếp.
- Kịch bản giải trọn bài CFOP từ Cross đến Solve chưa đưa vào test E2E mặc định để giữ thời gian chạy suite E2E gọn (~16 s), mà bao phủ đầy đủ qua tổ hợp unit/integration test (`coach-live-plan`, `coach-cfop-advanced`, `coach-guidance-sync`, `coach-live-alternatives`, `coach-live-latency`) cộng hành trình reload/Xóa tiến độ/mobile của CFOP trong `coach-session.spec.ts`.

### 5.6. Đã làm (Đợt 7 — Theo kịp đường giải hợp lệ khác theo thời gian thực, nhánh `feat/coach-route-switch`)
Mục tiêu của đợt này là giúp AI Coach theo kịp ngay lập tức (không tốn nhịp chờ Worker và tránh khôi phục vô ích) khi người học tự đi theo một đường giải hợp lệ khác đã biết — **kể cả khi chưa bấm `Cách khác`** — mà không chạy thuật toán tìm kiếm trên luồng UI và hạn chế kéo dài lời giải:

1. **Khớp tuyến dự phòng thuần túy, chặt chẽ trên luồng UI ([`live-route.ts`](../apps/web/src/coach/live-route.ts), [`live-guide.ts`](../apps/web/src/coach/live-guide.ts)):**
   - Thêm `advanceKnownRoutes()` và `pickMatchedKnownRoute()` chạy `followRoute()` trên danh sách nhỏ ($\le 8$) các tuyến đã được Worker xác minh cho đúng cặp `(state, scope)` (hợp nhất từ `pool` của `live-worker` và vòng xoay `altRing` đã tải khi bấm `Cách khác`, đo trên tập mẫu ở máy phát triển khoảng `0.02–0.07 ms`/lần).
   - **Ưu tiên tuyến đang chọn:** luôn thử `followRoute()` trên tuyến hiện tại trước; đồng thời đẩy tiến song song các tuyến chia sẻ tiền tố (hỗ trợ tách nửa vòng `U2` $\rightarrow$ `U` + `U` và giao hoán mặt đối diện `U↔D`/`R↔L`/`F↔B`) để khi người học rẽ nhánh ở bước thứ 2+, Coach chuyển mượt kèm đúng lịch sử `played`.
   - **Ngưỡng hạn chế kéo dài lời giải:** tự động chuyển từ `pool` chỉ chấp nhận tuyến có số nước còn lại `tailLen <= curLen` (tổng tuyến dự phòng tối đa dài hơn tuyến đang chọn 1 nước, tránh bám vào đường quá dài chỉ vì trùng 1 nước đầu); với `altRing` mà người học đã chủ động mở `Cách khác`, cho phép quay về tuyến gốc `1/N` (`isOriginal`) hoặc tuyến trong vòng xoay có `tailLen <= curLen + 2`. Không nhảy sang tuyến `recovery` và không bỏ qua khóa khe cố định (`explicitSlot`).
   - **An toàn trạng thái đầy đủ:** lưu/khôi phục `knownRoutes` qua `undo()`, dọn sạch khi `reset()` / đổi mục tiêu / đổi khe cố định, chống ghi đè bởi kết quả Worker cũ (`id === this.seq && this.state === request.state && this.scope === scope`), giữ kín hoàn toàn ở `Tự thử (level-0)`, và fallback gọi Worker tính lại bình thường khi nước đi không khớp tuyến nào đã biết.
2. **Tái sử dụng pool Worker cho cả 6 chế độ học ([`live-worker.ts`](../apps/web/src/coach/live-worker.ts), [`live-plan.ts`](../apps/web/src/coach/live-plan.ts), [`cross-solver.ts`](../apps/web/src/coach/cross-solver.ts), [`ll-advanced.ts`](../apps/web/src/coach/ll-advanced.ts), [`live-alternatives.ts`](../apps/web/src/coach/live-alternatives.ts)):**
   - `live-worker.ts` gửi kèm `pool` đã có sẵn từ `buildLivePlanWithAlts` trong bản tin `kind: 'plan'` (với `f2l-four` và `cfop` tái sử dụng trực tiếp pool beam search).
   - Bổ sung `safeFocusedPool()` / `buildFocusedPool()` (đo trên tập mẫu ở máy phát triển đạt `0.29–1.34 ms` cho các bài đơn, bọc `try/catch` để lỗi tìm pool không làm mất `best` hợp lệ) cho các chế độ đơn (`cross` qua `shortestCrossPool()` dùng lại bảng `reverse.paths`, `f2l` 1 cặp / `explicitSlot` tôn trọng khe cố định và luôn xây đủ hậu tố đạt trọn `f2lSolved` kể cả khi có từ 2 khe mở trở lên, `oll` từ 2-look + `findOLLVariants`, `pll` từ 2-look + `findPLLVariants` lọc đúng case chia sẻ giữa `ll-advanced.ts` và `live-alternatives.ts`, và `cfop` đang ở chặng `oll`/`pll`). Mọi ứng viên trong pool đều đi qua `reachesRequestGoal()` xác minh đúng mục tiêu hoàn thành đầy đủ (`crossSolved` / `f2lSolved` / `ollSolved` / `isSolved`) trước khi lưu.
3. **Kiểm thử hồi quy & xác minh đa màn hình:**
   - Thêm [`apps/web/test/coach-route-switch.test.ts`](../apps/web/test/coach-route-switch.test.ts) (11 test hồi quy dùng `Cube` thật: ngưỡng hạn chế kéo dài, tiền tố trùng + tách nửa vòng + mặt đối diện giao hoán, pool đạt đích đầy đủ qua 6 chế độ, F2L 1 cặp có $\ge 2$ khe mở cả có khóa lẫn không khóa khe đều đạt đủ `f2lSolved` và giữ đúng khe chỉ định sau dòng đầu, khóa `explicitSlot` trên F2L4, bảo toàn `best` khi không có ứng viên pool, chuyển tuyến không cần bấm `Cách khác`, chuyển từ `altRing` về gốc `1/N`, bước nhanh + `Undo`, đổi mục tiêu + Worker cũ + `Tự thử`, và fallback Worker khi đi nước lạ).
   - Bổ sung ca E2E chuyển tuyến thực trên Worker thật ở PLL + Undo và kiểm tra cả 6 chế độ học trên desktop (`1280×800`) + mobile (`390×844`) vào [`apps/web/e2e/coach-session.spec.ts`](../apps/web/e2e/coach-session.spec.ts).
   - Kết quả xác minh: `git diff --check`, `npm.cmd run check:ui` (20 paths, 0 warnings), `lint`, `build`, `VITEST_MAX_WORKERS=2 npm.cmd test --workspace=@rubik/web` (**38/38 file, 236/236 tests PASS**), `PLAYWRIGHT_CHANNEL=chrome npm.cmd run test:e2e --workspace=@rubik/web -- e2e/coach-session.spec.ts --repeat-each=2` (**8/8 lượt PASS trong 42.0s, 0 flake**).

#### Số liệu đo trước / sau trên tập seed cố định (138 mẫu / 392 tình huống rẽ đường giải thực qua 6 chế độ)
*(Trước sửa trên `main @ 0d627b5`: tỉ lệ chuyển tuyến tức thì không cần gọi Worker = **0 / 392 (0.0%)** trên mọi chế độ vì `LiveGuide.advance()` chỉ kiểm tra duy nhất `this.rows`. Mọi mẫu đều kiểm chứng đạt trọn đích bài học gồm đủ `f2lSolved` 4/4 khe cho bài `f2l`.)*

| Chế độ | Mẫu / Tình huống rẽ | `planMs` TB (Worker) | Pool TB | Theo kịp tức thì từ `pool` *(chưa bấm `Cách khác`)* | Theo kịp từ `altRing` *(đã mở `Cách khác`)* | Đạt trọn đích `Cube` replay | Thời gian khớp UI | Tiết kiệm Worker TB | Chênh số nước vs replan tươi (TB / max) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `cross` | 20 / 60 | 0.81 ms | 4.40 | **55 / 60 (91.7%)** | **60 / 60 (100.0%)** | 55 / 55 (100%) | 0.065 ms | 0.34 ms | **0.00 / 0** |
| `f2l` (1 cặp) | 20 / 45 | 1.34 ms | 2.10 | **19 / 45 (42.2%)** | **29 / 45 (64.4%)** | 19 / 19 (100%) | 0.019 ms | 1.12 ms | **-3.89 / 0** *(tránh khôi phục Cross)* |
| `f2l-four` | 30 / 90 | 7.71 ms | 3.77 | **16 / 90 (17.8%)** | **56 / 90 (62.2%)** | 16 / 16 (100%) | 0.041 ms | 4.78 ms | **-0.06 / +3** |
| `oll` | 20 / 54 | 0.29 ms | 4.40 | **52 / 54 (96.3%)** | **54 / 54 (100.0%)** | 52 / 52 (100%) | 0.036 ms | 0.25 ms | **-4.52 / 0** *(tránh khôi phục F2L)* |
| `pll` | 18 / 53 | 0.63 ms | 5.33 | **46 / 53 (86.8%)** | **53 / 53 (100.0%)** | 46 / 46 (100%) | 0.041 ms | 0.96 ms | **-5.76 / 0** *(tránh khôi phục F2L)* |
| `cfop` (trọn khối) | 30 / 90 | 60.07 ms | 4.27 | **8 / 90 (8.9%)** | **33 / 90 (36.7%)** | 8 / 8 (100%) | 0.047 ms | **52.48 ms** *(+20 ms debounce)* | +2.13 / +5 |

#### Giới hạn thực tế của Đợt 7
- Trên `cfop` (toàn khối ~38 nước) và `f2l-four`, tỉ lệ tự động chuyển từ `pool` khi chưa bấm `Cách khác` đạt **8.9%** và **17.8%** (tăng lên **36.7%** và **62.2%** sau khi mở `Cách khác`) do hai nguyên nhân có chủ đích: (1) ngưỡng `tailLen <= curLen` chủ động chặn các tuyến dài hơn so với tuyến đang chọn trước bước xoay để hạn chế kéo dài lời giải chỉ vì trùng 1 nước đầu, và (2) `pool` chỉ giữ tối đa 6 lộ trình tiêu biểu từ beam search chứ không vét cạn mọi cách xoay. Các tình huống còn lại rơi an toàn về Worker tính lại như cũ.
- Tuy ngưỡng `tailLen <= curLen` chặn bám vào tuyến dài hơn tuyến ban đầu, trên một số ca `f2l-four` / `cfop`, nước đầu của tuyến dự phòng có thể tình cờ mở ra một thế X-Cross/Multislot sâu hơn mà chỉ lượt Beam Search mới từ trạng thái sau bước đi mới phát hiện ra — vì vậy tuyến chuyển tức thì thực tế vẫn có thể dài hơn một lượt replan tươi tối đa `+3` nước ở `f2l-four` và `+5` nước ở `cfop` (TB `+2.13` trên 8 ca hit), đổi lại phản hồi tức thì (~0.05 ms thay vì chờ ~72 ms Worker + debounce).
- Các con số thời gian (`0.29–1.34 ms` cho `buildFocusedPool`, `0.02–0.07 ms` khớp trên UI) là số đo trên tập mẫu ở máy phát triển Windows, chưa đo trên phần cứng điện thoại yếu.
- Chế độ chuyển tuyến hiện khớp ở mức trạng thái `Cube` của tập tuyến dự phòng đã biết; chưa nhận diện tự động các thuật toán người học tự sáng tạo hoàn toàn nằm ngoài kho `pool` và `altRing` (những ca đó vẫn được Worker tính lại ngay ở nhịp tiếp theo).

### 5.7. Đã làm (Đợt 8 — Tối ưu số nước hiển thị CFOP & F2L 4 cặp sau khi rẽ hướng, nhánh `feat/coach-route-quality`)
Mục tiêu của đợt này là giải quyết bằng chứng Đợt 7 về các ca `cfop` và `f2l-four` dài hơn lượt tính lại tươi (+5 / +3 nước) dù đã đổi đường tức thì, đồng thời tối ưu số nước thật hiển thị (sau `joinFullRunTurns`) cho cả lời giải ban đầu lẫn khi đổi hướng mà vẫn giữ phản hồi ngay, không giật nước người học sắp xoay và không nới ngưỡng dài:

1. **Xếp hạng theo số nước thật hiển thị & mở rộng đa dạng bước đầu của `pool` ([`live-plan.ts`](../apps/web/src/coach/live-plan.ts)):**
   - Trong `consider()` của `buildLivePlanWithAlts`: trên bài `cfop` (`request.full`), ưu tiên trực tiếp số nước thật hiển thị `joined = moveCount(joinFullRunTurns(rows))` làm tiêu chí xếp hạng chính và tách riêng biến `bestRawCost` (chi phí raw của chính `best` dùng để phá hòa khi `joined === bestJoined`) khỏi cận cắt tìm kiếm `bestCost` để phá hòa chính xác mà không làm chậm Worker.
   - Khi xuất `pool`: giữ nguyên toàn bộ top 6 theo `joined` (bao hàm tập cũ để không làm rớt ứng viên sẵn có) và bổ sung tối đa 2 tuyến ngắn nhất theo `joined` cho các nước đầu (`firstMove`) chưa xuất hiện (trần cứng 8 tuyến, khớp giới hạn `LiveGuide`).
2. **Tinh chỉnh ngầm an toàn & ưu tiên thao tác người học trong Worker ([`live-route.ts`](../apps/web/src/coach/live-route.ts), [`live-worker.ts`](../apps/web/src/coach/live-worker.ts), [`live-guide.ts`](../apps/web/src/coach/live-guide.ts)):**
   - Thêm hàm thuần `canApplyRefinedRoute()` và `pickBestRefinedRoute()` trong `live-route.ts`: chỉ chấp nhận thay thế khi tuyến tinh chỉnh (từ `best` hoặc `pool` của Worker) **ngắn hơn thực sự**, **giữ nguyên chính xác nước kế tiếp người học sắp xoay** (`refHead.moves[0] === curHead.moves[0]`), không phải `recovery`, và khi `played.length > 0` không đổi `stage`, không đổi khe `f2l` `goal`, không cướp quyền giữa công thức OLL/PLL.
   - `live-worker.ts` hỗ trợ `kind: 'refine'` tái dùng trực tiếp `planCache` 64 mục LRU; `LiveGuide` chỉ kích hoạt tinh chỉnh ngầm trên `cfop` và `f2l-four` ngay sau khi tự động chuyển tuyến từ `pool` (không chạy khi mở `Cách khác`, `explicitSlot`, bài đơn, `recovery`, có khe `restoreSlots` thực sự đang vỡ, hay Worker đang bận), đợi debounce `50 ms` để chuỗi gõ nhanh hủy tinh chỉnh trước khi gửi job.
   - **Ưu tiên yêu cầu trực tiếp (`dispatchForeground()`):** nếu người học đi lệch cần `kind: 'plan'` mới hoặc bấm `Cách khác` (`kind: 'alternatives'`) trong lúc `kind: 'refine'` nền đang chạy trong Worker, `LiveGuide` ngắt ngay Worker đang chạy `refine` lỗi thời để gửi yêu cầu trực tiếp ngay lập tức (không đẩy yêu cầu thật vào hàng đợi phía sau `refine`), đồng thời tháo handler và kiểm tra danh tính Worker (`this.worker === worker`) để chặn tuyệt đối callback/lỗi muộn từ Worker cũ. Với mọi yêu cầu thông thường (`plan`/`alternatives`), vẫn giữ nguyên cơ chế single-flight + cache nóng không hủy Worker vô ích.
   - Nếu tuyến ngắn hơn tìm được lại bắt đầu bằng nước khác nước sắp xoay: giữ nguyên tuyến đang hiển thị để không làm giật tay người học, đồng thời nạp tuyến ngắn hơn vào `knownRoutes` (`mergeKnownPool()`) để sẵn sàng theo kịp ngay nếu người học tự rẽ sang ở bước kế tiếp. Lỗi Worker trong `refine` được bỏ qua im lặng, không làm hỏng tuyến đang hiển thị.
3. **Kiểm thử hồi quy & xác minh đa màn hình:**
   - Thêm [`apps/web/test/coach-route-quality.test.ts`](../apps/web/test/coach-route-quality.test.ts) (6 test hồi quy dùng `Cube` thật: điều kiện `canApplyRefinedRoute`/`pickBestRefinedRoute`, tính hợp lệ `joined` + `pool <= 8` trên CFOP & F2L4, rút gọn đuôi giữ nguyên nước sắp bấm + hủy khi gõ nhanh `< 50 ms`, không giật nước khi tuyến ngắn hơn khác bước đầu nhưng cache vào `knownRoutes`, im lặng khi Worker lỗi, tôn trọng `Cách khác` / `Undo` / `explicitSlot`, ngắt `refine` chậm ngay khi nhận `plan`/`alternatives` mới kèm chặn callback/lỗi muộn, và bỏ qua `refine` khi `restoreSlots` đang có khe vỡ).
   - Kết quả xác minh: `git diff --check`, `npm.cmd run check:ui` (16 paths, 0 warnings), `lint`, `build`, `VITEST_MAX_WORKERS=2 npm.cmd test --workspace=@rubik/web` (**39/39 file, 242/242 tests PASS**), `PLAYWRIGHT_CHANNEL=chrome npm.cmd run test:e2e --workspace=@rubik/web -- e2e/coach-session.spec.ts --repeat-each=2` (**8/8 lượt PASS, 0 flake**, gồm cả 6 chế độ trên desktop `1280×800` & mobile `390×844`).

#### Cách tái lập & số liệu đo A/B cùng tiến trình (`main @ e0305ad` vs `feat/coach-route-quality`)
- **Cách tái lập:** Chạy trong cùng một tiến trình Node/Vite SSR (nạp mã `live-plan.ts` của `e0305ad` song song với bản mới để loại nhiễu môi trường), dùng PRNG Mulberry32 cố định: **30 seeds `f2l-four` (`3001..3030`)** và **40 seeds `cfop` (`2001..2040`, 18 nước + `z2`)**. Thời gian (`ms`) đo xen kẽ trên đồng hồ thực; chất lượng số nước đo trên đồng hồ khóa (`performance.now = 0`) để không chịu dao động ngân sách 6 ms của `extendedCrossPlans`. Tập nước rẽ cố định (**90 tình huống `f2l-four`**, **120 tình huống `cfop`**) được sinh một lần duy nhất từ các `Cách khác` của baseline và phát lại **cùng chính xác dãy nước rẽ đó** trên cả hai bản; mọi tuyến đầu ra đều kiểm chứng `Cube` replay đạt trọn đích (`f2lSolved` / `isSolved`).

| Chế độ & Hạng mục | Trước (`e0305ad`) | Sau (`feat/coach-route-quality`) | So sánh (Tốt hơn / Xấu hơn / Bằng nhau) | Chi phí đo trên máy phát triển |
|---|---:|---:|---|---|
| `f2l-four` · Lời giải ban đầu (30 seeds) | 20.90 moves | **20.90 moves** | 0 / **0** / 30 | `planMs` TB `14.46 ms`, p95 `30.39 ms` *(trước `28.46 / 49.20 ms`)* |
| `f2l-four` · Cùng 90 nước rẽ cố định | 16 hits · TB `21.69` moves *(delta `-0.06`, max `+3`)* | **16 hits (16/16 đạt `f2lSolved`)** · TB **`21.56` moves** *(delta **`-0.19`**, max `+3`; 2 ca tinh chỉnh)* | **2 / 0 / 14** *(trên 16 ca cùng hit)* | `refineMs` TB `19.50 ms`, p95 `30.66 ms` *(chạy nền sau debounce 50 ms)* |
| `cfop` · Lời giải ban đầu (40 seeds, sau `joinFullRunTurns`) | 37.58 moves | **37.55 moves** | **1 / 0 / 39** | `planMs` TB `174.16 ms`, p95 `343.09 ms` *(trước `207.18 / 332.37 ms`)* |
| `cfop` · Cùng 120 nước rẽ cố định | 9 hits · 8 ca chung TB `41.13` moves *(delta `+2.89`, max `+9`)* | **8 / 120 hits (8/8 đạt `isSolved`)** · 8 ca chung TB **`40.00` moves** *(delta **`+2.13`**, max **`+9`**; 4 ca tinh chỉnh)* | **4 / 0 / 4** *(trên 8 ca cùng hit, giảm `-1.13` moves/ca; các ca `+1/+2/+5` cùng bước kế của tập 30 seeds Đợt 7 đều về delta `0`)* | `refineMs` TB `206.51 ms`, p95 `295.25 ms` *(chạy nền trên Worker, tự ngắt ngay nếu có thao tác trực tiếp mới)* |

#### Đánh đổi & giới hạn thực tế của Đợt 8
- Không giả định tuyến đã tối ưu toàn cục: cả beam search lẫn `refine` đều tìm kiếm heuristic trong ngân sách hạn chế.
- **Đánh đổi của ưu tiên thao tác người học:** khi người học dừng > 50 ms sau auto-switch để `refine` bắt đầu chạy rồi ngay lập tức xoay lệch tiếp hoặc bấm `Cách khác` trước khi `refine` xong, việc ngắt Worker cũ giúp yêu cầu mới chạy ngay không phải chờ ~200 ms phía sau `refine`, nhưng đổi lại Worker mới sẽ cần khởi tạo lại bảng tra cứu/cache ở lần gọi đó (chỉ xảy ra trong cửa sổ hẹp nêu trên; mọi thao tác thường vẫn giữ nguyên Worker ấm).
- Khi tuyến ngắn hơn từ Worker tinh chỉnh bắt đầu bằng **nước khác** nước người học sắp bấm (ví dụ ca `+9` trên seed `2033` và `+4` trên seed `2018` của `cfop`, hoặc 3 ca setup `U`/`U'` `+2/+3` của `f2l-four`), Coach chủ động **giữ nguyên nước sắp xoay** để tránh làm giật tay và chỉ nạp tuyến ngắn hơn vào `knownRoutes` cho bước kế tiếp — nên `maxDeltaVsReplan` vẫn còn `+3` (`f2l-four`) và `+9` (`cfop`, trên tập mở rộng 40 seeds).
- Trên 1/120 tình huống rẽ của `cfop`, do lời giải ban đầu của bản mới ngắn hơn 1 nước (`initBetter = 1`), ngưỡng `tailLen <= curLen` tự nhiên chặt hơn 1 nước nên số ca hit tự động từ pool là `8 / 120` so với `9 / 120` ở baseline (ca đó rơi an toàn về Worker tính lại tuyến tối ưu mới).
- Thời gian hiển thị trực tiếp trên luồng UI chưa đo riêng trên Chrome trong phép đo A/B này (chỉ đo thời gian bộ giải trong Node/Vite SSR trên máy phát triển Windows, chưa đo trên điện thoại cấu hình thấp).

### 5.8. Đã làm (Đợt 9 — Chủ động chọn đường giải ngắn hơn từ kết quả `refine` sẵn có, nhánh `feat/coach-shorter-choice`)
Ở Đợt 8, khi `refine` nền tìm thấy tuyến ngắn hơn thực sự nhưng bắt đầu bằng nước **khác** nước người học sắp xoay (ví dụ ca `+9` nước trên CFOP seed `2033` hay `+3` nước trên F2L 4 cặp seed `3010`), Coach giữ nguyên tuyến đang xoay để không làm giật tay và chỉ cất tuyến ngắn hơn vào `knownRoutes`. Đợt 9 bổ sung quyền **chủ động chọn** đường giải ngắn hơn đó ngay trên giao diện học với **0 Worker job phát sinh**:

1. **Lọc và xác minh replay cho đề xuất đường ngắn hơn ([`live-route.ts`](../apps/web/src/coach/live-route.ts), [`live-guide.ts`](../apps/web/src/coach/live-guide.ts)):**
   - Thêm kiểu `ShorterChoice` và hàm thuần `pickShorterChoice(state, request, currentRows, candidates)` trong `live-route.ts`: tái dùng trực tiếp `[refinedDisp, ...refinedPoolDisp]` mà job `refine` Đợt 8 đã trả về, chỉ chọn ứng viên **ngắn hơn thực sự** về số nước hiển thị (`saved >= 1`), không phải `recovery`, đã được xác minh bằng replay `Cube` thật đạt trọn đích bài học (`f2lSolved` 4/4 cho `f2l-four`, `isSolved` cho `cfop`, giữ đúng `explicitSlot` và không làm vỡ bất kỳ khe `solvedBefore` nào).
   - Trong `LiveGuide` (`live-guide.ts`): giữ nguyên tuyến hiện tại cho tới khi người học bấm chọn; bổ sung `shorterOffer`, `toggleShorterChoice()` (đổi qua lại giữa tuyến ngắn hơn và đúng `previousRows` + `previousPlayed` ban đầu với 0 Worker job) và `clearShorterChoice()` tự dọn sạch mọi đề xuất lỗi thời ngay khi người học đi tiếp (`advance`), `Undo`, `reset`, đổi bài/mục tiêu, bấm `Cách khác` hay chạy `Làm mẫu (Demo)`.
2. **UI VI/EN gọn, đồng bộ hiển thị 3D và giữ kín theo mức trợ giúp ([`copy.ts`](../apps/web/src/coach/copy.ts), [`learn.html`](../apps/web/learn.html), [`learn.css`](../apps/web/src/learn.css), [`learn.ts`](../apps/web/src/learn.ts)):**
   - Thêm nút `#coach-shorter` trong `.assist-tools` cạnh `#coach-alt` (`Cách khác`), hiển thị nhãn VI/EN gọn: `Ngắn hơn N nước` ↔ `Quay lại đường trước` (`N moves shorter` / `1 move shorter` ↔ `Back to previous`).
   - **Chỉ hiện khi đang ở `2. Chỉ nước` (`showPlan === true`)**, không xong bài, không ở `Demo` và không ở luyện tầng cuối; luôn ẩn kín hoàn toàn trong `Tự thử (level-0)` và `1. Tìm viên (level-1)` để không rò hướng dẫn.
   - Bố cục `.assist-tools` trên desktop đặt `width: auto; flex-wrap: nowrap; min-height: 36px` giúp cả ba nút (`Nhìn gần viên khuất`, `Cách khác`, `Ngắn hơn N nước` / `Quay lại đường trước`) nằm gọn trên đúng một hàng `36 px`, không cắt chữ, không đẩy vị trí dọc của các nút đang thao tác (`#level-0..2`, `#coach-demo`, `#undo`, `#restart`); trên màn hẹp `≤ 440 px` tự xuống dòng gọn không tràn ngang.
   - Sau khi chọn hoặc quay lại đường trước, toàn bộ mũi tên 3D, phím gợi ý, danh sách nước, trạng thái giải thích, khung nổi bật F2L và nút `Làm mẫu (Demo)` đều tự đồng bộ theo tuyến đang chọn.
3. **Kiểm thử hồi quy & E2E trên Chrome thật:**
   - Thêm [`apps/web/test/coach-shorter-choice.test.ts`](../apps/web/test/coach-shorter-choice.test.ts) (4 bộ test hồi quy dùng `Cube` thật: lọc & replay xác minh mục tiêu/bảo vệ khe, nhãn VI/EN, ca CFOP thật seed `2033` tiết kiệm `9` nước từ `44 → 35` kèm chọn/quay lại/đồng bộ hiển thị/giữ kín ở `Tự thử`/dọn sau nước mới & `Undo`, và hủy đề xuất khi `Demo` / `Cách khác` / `reset` / đổi mục tiêu).
   - Bổ sung ca E2E trên Chrome thật trong [`apps/web/e2e/coach-session.spec.ts`](../apps/web/e2e/coach-session.spec.ts) (ca F2L 4 cặp thật seed `3010` tiết kiệm `3` nước từ `23 → 20`: kiểm tra hiện nút mà không đổi nước sắp bấm, không xô vị trí `#undo`/`#level-2`, ẩn ở `Tự thử`/`Tìm viên`, chọn & quay lại đường trước, đổi EN, kiểm tra mobile `390×844` không tràn ngang, và chạy/dừng `Demo` giữ tuyến đã chọn + xóa đề xuất cũ).
   - Kết quả xác minh: `git diff --check`, `npm.cmd run check:ui` (19 paths, 0 warnings), `lint`, `build`, `VITEST_MAX_WORKERS=2 npm.cmd test --workspace=@rubik/web` (**40/40 file, 246/246 tests PASS**), `PLAYWRIGHT_CHANNEL=chrome npm.cmd run test:e2e --workspace=@rubik/web -- e2e/coach-session.spec.ts --repeat-each=2` (**10/10 lượt PASS trong 44.9s, 0 flake**, kiểm tra trực quan desktop `1280×800` & mobile `390×844`).

#### Số liệu đo trước / sau trên tập cố định Đợt 8 (`f2l-four` 30 seeds / 90 tình huống & `cfop` 40 seeds / 120 tình huống)
*(Chạy cùng tập seed cố định Đợt 8 với `performance.now = 0`; mọi đề xuất được kiểm chứng replay `Cube` thật đạt trọn `f2lSolved` 4/4 hoặc `isSolved`, và phát sinh **0** Worker job bổ sung so với Đợt 8.)*

| Chế độ | Số ca tự chuyển từ `pool` | Đợt 8 *(chỉ auto-refine cùng nước kế)* | Đợt 9 *(sau khi chọn đường ngắn hơn nếu có)* | Số đề xuất hợp lệ (`Cube` replay) | Tổng số nước tiết kiệm thêm | Ca tiêu biểu đã xác minh |
|---|---:|---|---|---:|---:|---|
| `f2l-four` *(30 seeds `3001..3030` / 90 thử)* | 16 hits | 2 ca auto-refine · TB `21.56` moves · delta `-0.19` · max `+3` | TB **`21.13`** moves · delta **`-0.63`** · max **`0`** | **3 / 3 (100%)** | **7 nước** | `seed 3010 / U` (`23 → 20`, `-3`), `seed 3010 / U'` (`23 → 21`, `-2`), `seed 3012 / U'` (`20 → 18`, `-2`) |
| `cfop` *(40 seeds `2001..2040` / 120 thử)* | 9 hits | 4 ca auto-refine · TB `39.56` moves · delta `+1.89` · max `+9` | TB **`37.67`** moves · delta **`0.00`** · max **`0`** | **3 / 3 thử (2 ca duy nhất, 100%)** | **17 nước** *(13 nước theo ca duy nhất)* | **`seed 2033 / F` (`44 → 35`, `-9`)**, `seed 2018 / D` (`45 → 41`, `-4`) |

#### Giới hạn thực tế của Đợt 9
- Nút chọn đường ngắn hơn chỉ xuất hiện trong tình huống `refine` nền Đợt 8 đã chạy xong trên `cfop`/`f2l-four` (sau khi người học tự chuyển sang tuyến dự phòng từ `pool`, không bấm tiếp trong `50 ms`) và tìm thấy tuyến ngắn hơn bắt đầu bằng nước khác nước sắp bấm; các tình huống thông thường không có đề xuất nên giao diện giữ nguyên gọn gàng.
- Trên `cfop` khi chạy lần đầu (cold JIT trên máy chậm), nếu ngân sách `6 ms` của `extendedCrossPlans` chưa kịp đưa nhánh dự phòng vào `pool` ban đầu thì bước rẽ sẽ gọi `plan` trực tiếp ra tuyến ngắn nhất ngay từ đầu (không qua auto-switch + `refine`), nên nút đề xuất ngắn hơn không cần xuất hiện trong trường hợp đó.
- Chức năng hoàn toàn tôn trọng quyết định người học: nếu người học không bấm nút mà xoay tiếp, Coach giữ nguyên đường hiện tại và bỏ qua đề xuất cũ.

### 5.9. Đã làm (Đợt 10 — Ba chế độ CFOP độc lập: Thường, X-Cross + 2LLL, XX-Cross + 1LLL, nhánh `feat/coach-cfop-profiles`)
Theo yêu cầu tách bạch rõ lộ trình luyện tập CFOP của chủ dự án, Đợt 10 đưa **3 lựa chọn CFOP kề nhau** vào nhóm `Luyện tập` trong `Lộ trình học` (VI/EN), với giải thích chuẩn `2LLL` (Two-Look Last Layer = OLL một lượt rồi PLL một lượt) và `1LLL` (cả tầng cuối một công thức nếu có thể) hiển thị ngay dưới tên chế độ khi đã chọn:

1. **Ba chế độ CFOP tách biệt ở mọi đường xử lý ([`cfop-run.ts`](../apps/web/src/coach/cfop-run.ts), [`live-route.ts`](../apps/web/src/coach/live-route.ts), [`live-plan.ts`](../apps/web/src/coach/live-plan.ts), [`cross-solver.ts`](../apps/web/src/coach/cross-solver.ts), [`ll-advanced.ts`](../apps/web/src/coach/ll-advanced.ts), [`live-alternatives.ts`](../apps/web/src/coach/live-alternatives.ts), [`live-guide.ts`](../apps/web/src/coach/live-guide.ts)):**
   - **`standard` — CFOP · Thường (`cfop-run`, `?lesson=cfop`, mặc định kể cả link cũ & phiên đã lưu cũ):** lập kế hoạch từng chặng `Cross → F2L → 2-look OLL → 2-look PLL`, tối ưu số nước nội chặng F2L; **không** săn hay gắn nhãn X/XX-Cross, **không** dùng WV/VLS/OLL-Skip, **không** dùng 1-look LL hay 1LLL, và **không** ghép nước ranh giới chặng (`shouldJoinFullRunTurns === false`), đồng thời vẫn tôn trọng tiến độ thực và bỏ qua bước đã tự xong.
   - **`xcross-2lll` — CFOP Nâng cao · X-Cross + 2LLL (`cfop-run-xcross`, `?lesson=cfop-xcross`):** tìm Cross kèm 1 cặp (`extendedCrossPlans` với `maxPairs: 1`, tuyệt đối không săn `XX-Cross`), tối ưu F2L nâng cao (không WV/OLL-Skip), và tầng cuối **2LLL** chuẩn qua `findStandardOLLVariants()` (57 OLL chuẩn, không săn COLL/ZBLL/mirror 1LLL) rồi **PLL một lượt** (`bestOneLookPLLRow` / `oneLook: true` ở `pll`) nhất quán ở cả `planFrom`/`nextRow`, nhánh khóa khe (`explicitSlot`), khôi phục (`restoreSlots`), `prefix` giữa chừng và `buildFocusedPool`. Nếu scramble không có X-Cross hợp lý thì hạ trung thực về Cross thường; nếu OLL chuẩn tình cờ PLL-skip tự nhiên thì vẫn tôn trọng không phá.
   - **`xxcross-1lll` — CFOP Nâng cao · XX-Cross + 1LLL (`cfop-run-xxcross`, `?lesson=cfop-xxcross`):** ưu tiên Cross kèm 2 cặp (`extendedCrossPlans` với `preferMinPairs: 2`, ngân sách `10 ms`), F2L nâng cao đầy đủ (gồm WV/OLL-Skip), và quét **1LLL** (`findOLLVariants` gồm COLL/OLLCP/ZBLL-lite + mirror) khi nhận diện được ở cả beam search lẫn `planFrom`/`nextRow` và `buildFocusedPool`; khi không khả thi thì hạ dần trung thực về `X-Cross`/`Cross` hoặc `OLL một lượt → PLL một lượt` mà không gắn nhãn suông.
2. **Cách ly tuyệt đối qua `LiveRequest`, Worker cache, `Cách khác`, `refine`, `Ngắn hơn` và lưu phiên ([`live-route.ts`](../apps/web/src/coach/live-route.ts), [`live-guide.ts`](../apps/web/src/coach/live-guide.ts), [`copy.ts`](../apps/web/src/coach/copy.ts), [`learn.html`](../apps/web/learn.html), [`learn.css`](../apps/web/src/learn.css), [`learn.ts`](../apps/web/src/learn.ts)):**
   - Thêm `cfopProfile?: CFOPProfile` vào `LiveRequest` và đưa vào `scopeKey`/`goalKey` (cùng khóa `JSON.stringify(request)` trong `live-worker.ts`) để tách sạch cache Worker, `knownRoutes`, `altRing`, `anchors` và `shorterChoice` khi đổi chế độ; phản hồi Worker muộn từ chế độ cũ bị loại bỏ hoàn toàn.
   - Thêm hàm thuần `matchesCFOPProfile(rows, request)` áp chung trong `buildLivePlanWithAlts`, `buildLiveAlternatives`, `storeKnownPool`/`mergeKnownPool`, `canApplyRefinedRoute`, `pickBestRefinedRoute` và `pickShorterChoice` để luồng `Ngắn hơn`, `refine`, tự rẽ và `Cách khác` không bao giờ rò kỹ thuật vượt cấp sang `standard` cũng như không hạ 2LLL/1LLL về 2-look OLL/PLL khi có đường hợp lệ đúng chế độ (trong `live-alternatives.ts`, chỉ fallback 2-look khi hoàn toàn không có ứng viên hợp lệ đúng mode).
   - Tách 3 `lessonId` (`cfop-run`, `cfop-run-xcross`, `cfop-run-xxcross`) và deep link (`?lesson=cfop`, `?lesson=cfop-xcross`, `?lesson=cfop-xxcross`) tương thích hoàn toàn `ProgressRecord v1`; `Làm lại`, `Đề mới`, `Undo`, `Demo`, `Tự thử` và `reload` giữ đúng chế độ hiện tại, giữ nguyên các bài học đơn lẻ (`Cross`, `F2L`, `OLL`, `PLL`), tiêu đề giữ trọn cụm `X-Cross + 2LLL` / `XX-Cross + 1LLL` không ngắt dấu gạch ngang trên cả desktop và mobile.
3. **Kiểm thử hồi quy & E2E trên Chrome thật:**
   - Thêm [`apps/web/test/coach-cfop-profiles.test.ts`](../apps/web/test/coach-cfop-profiles.test.ts) (8 test hồi quy dùng `Cube` thật: danh sách 3 chế độ + copy VI/EN `2LLL`/`1LLL` + map `lessonId`/URL, mặc định `full: true` = `standard`, đối chứng 3 chế độ trên cùng thế khối có X/XX-Cross và trên cùng thế tầng cuối có COLL 1LLL, tôn trọng skip tự nhiên & khe đã giải, cách ly `Cách khác`/`refine`/`pickShorterChoice` và `LiveGuide` khi đổi mode nhanh + Worker trả lời muộn, cùng ca khóa khe `explicitSlot` + `buildFocusedPool`, khôi phục `restoreSlots`, `prefix` giữa chừng và `Cách khác` trên OLL/PLL giữ chặt 2LLL/1LLL). Cập nhật các fixture nâng cao cũ (`coach-cfop-advanced.test.ts`, `coach-live-plan.test.ts`, `coach-shorter-choice.test.ts`) truyền tường minh `cfopProfile: 'xxcross-1lll'` và cập nhật danh sách track trong `coach-f2l-ui.test.ts`, `coach-pll-ui.test.ts`.
   - Bổ sung ca E2E Chrome thật trong [`apps/web/e2e/coach-session.spec.ts`](../apps/web/e2e/coach-session.spec.ts) xác minh link cũ `?lesson=cfop` mở `CFOP · Thường`, chuyển qua lại cả 3 chế độ trên cùng thế khối COLL 1LLL (`2-look` → `OLL một lượt + PLL một lượt` → `1LLL`), `reload` giữ đúng `cfop-xcross`, `Tự thử` ẩn hướng dẫn, `Đề mới` giữ đúng mode, chuyển EN và kiểm tra desktop `1280×800` + mobile `390×844` không tràn ngang.
   - Kết quả xác minh: `git diff --check`, `npm.cmd run check:ui` (29 paths, 0 warnings), `lint`, `build`, `VITEST_MAX_WORKERS=2 npm.cmd test --workspace=@rubik/web` (**41/41 file, 254/254 tests PASS**), `PLAYWRIGHT_CHANNEL=chrome npm.cmd run test:e2e --workspace=@rubik/web -- e2e/coach-session.spec.ts --repeat-each=2` (**12/12 lượt PASS trong 3.0m, 0 flake**, đã chụp và kiểm tra trực quan desktop `1280×800` & mobile `390×844`).

#### Benchmark 3 chế độ CFOP trên cùng tập 40 seeds cố định (`2001..2040`, 18 nước + `z2`)
*(Đo trên máy phát triển Windows sau khi làm ấm bảng tra cứu; 100% đường giải được replay kiểm chứng `Cube.isSolved()` và kiểm tra `matchesCFOPProfile` = **0 rò chế độ**.)*

| Chế độ CFOP | Hợp lệ / Rò chế độ | Số nước TB *(hiển thị)* | `planMs` TB / p95 | Tỉ lệ Cross thực tế *(Thường / X / XX)* | WV / OLL-Skip | Tầng cuối thực tế *(2-look / 2LLL / 1LLL / Skip-AUF)* |
|---|---:|---:|---:|---|---:|---|
| `standard` *(mặc định)* | **40/40 · 0** | **68.63** | `82.68 / 155.52 ms` | **40** / 0 / 0 *(100% Cross thường)* | 0 | **40** / 0 / 0 / 0 *(100% 2-look)* |
| `xcross-2lll` *(X-Cross + 2LLL)* | **40/40 · 0** | **39.42** | `235.94 / 386.82 ms` | 9 *(22.5% hạ Cross)* / **31 *(77.5% X-Cross)*** / 0 | 0 | 0 / **40 *(100% 2LLL)*** / 0 / 0 |
| `xxcross-1lll` *(XX-Cross + 1LLL)* | **40/40 · 0** | **37.50** | `340.13 / 519.31 ms` | 7 *(17.5% hạ Cross)* / 31 *(77.5% hạ X-Cross)* / **2 *(5% XX-Cross)*** | 4 *(10%)* | 0 / 5 *(12.5% hạ 2LLL)* / **34 *(85% 1LLL)*** / 1 *(skip tự nhiên)* |

#### Giới hạn thực tế của Đợt 10
- **Tỉ lệ `XX-Cross` trung thực (`2/40 = 5%` trên scramble 18 nước ngẫu nhiên):** tìm `XX-Cross` trực tiếp trong giới hạn `≤ 8` nước và ngân sách thời gian thực `10 ms` chỉ gặp ở các thế khối có cặp thuận lợi; phần lớn scramble hạ dần về `X-Cross` (`77.5%`) hoặc `Cross` (`17.5%`) và hiển thị đúng nhãn thực tế thay vì gắn nhãn `XX-Cross` suông.
- **Kho `1LLL` dựa trên 57 OLL + L/R mirror + COLL/OLLCP/ZBLL-lite (không phải bảng 3.915 công thức 1LLL đầy đủ):** trên 40 seeds, nhờ beam search F2L có thể chọn nhánh rơi vào thế `1LLL` nhận diện được nên tỉ lệ đạt `1LLL` là `34/40 (85%)`, còn `5/40 (12.5%)` hạ trung thực về `2LLL` (và khi vào trực tiếp một thế OLL cố định ngoài kho COLL/OLLCP/ZBLL-lite thì cũng hạ trung thực về `2LLL`).
- Thời gian `planMs` đo trong Node/Vite SSR trên máy phát triển Windows, chưa đo trên điện thoại cấu hình thấp.

### 5.10. Đã làm (Đợt 11 — Tối ưu tìm kiếm XX-Cross đồng thời có định hướng & tra cứu 1LLL O(1) riêng cho `xxcross-1lll`, nhánh `feat/coach-xxcross-search`)
Đợt 11 tập trung giải quyết trực tiếp hai nút thắt lớn nhất của riêng chế độ **`xxcross-1lll`** từ Đợt 10 (tỉ lệ `XX-Cross` thật chỉ đạt `2/40 = 5%`, tỉ lệ đạt đồng thời `XX-Cross + 1LLL` chỉ `1/40 = 2.5%` trên `2001..2040` và `0/50 = 0%` trên tập mới `5001..5050`, độ trễ ~353 ms) mà **giữ nguyên hoàn toàn** hành vi, chất lượng và tính cách ly của `standard`, `xcross-2lll` cùng các bài học đơn lẻ:

1. **Tìm kiếm XX-Cross đồng thời thật có định hướng + rào chắn chống nối giả ([`cross-solver.ts`](../apps/web/src/coach/cross-solver.ts)):**
   - Thêm hàm kiểm chứng thuần **`isGenuineSimultaneousXXCross(cube, moves)`** trên `Cube` thật: kiểm tra `crossSolved === false` ở **mọi tiền tố thực sự** `0..moves.length - 2` và chỉ đồng thời chốt `crossSolved === true` kèm `solvedCount >= 2` ở đúng nước cuối cùng — tuyệt đối không bao giờ chấp nhận hay đổi nhãn các chuỗi nối `Cross + F2L1 + F2L2` hoặc `X-Cross + F2L2`.
   - Xây dựng **`findXXCrossPlans(cube, { maxMoves, budgetMs, maxResults })`** (chỉ gọi từ `profile === 'xxcross-1lll'`):
     - Khởi tạo lười và cache theo từng mặt cầm (`xxTablesCache`, tối đa 6 mặt trên 3×3) bảng khoảng cách chính xác `O(1)` cho 4 cạnh Cross (`crossDists[4][54]`) + 4 cặp F2L (`pairDists[4][54×54]`), cùng hai bảng gặp giữa độ sâu 3 ngược: **`rev3E1P`** (3 cạnh Cross + 1 cặp F2L, giữ mở cạnh Cross thứ 4) và **`revXX3`** (chốt đồng thời 4 cạnh Cross + 2 cặp F2L mà không hoàn thành Cross sớm).
     - **Chặng 1 (Open-Edge Blockbuilding):** dựng khối mở cạnh (3 cạnh Cross + 1 cặp F2L, chưa chốt cạnh thứ 4) từ trạng thái scramble.
     - **Chặng 2 (Directed Meet-in-the-Middle):** mở rộng chùm có định hướng từ các khối mở cạnh đa dạng qua các nhóm `(openEdge, slotA)` gặp bảng `revXX3` để chèn cặp thứ 2 đồng thời chốt Cross trong `≤ 12` nước, sau đó kiểm chứng lại từng ứng viên trên `Cube` thật bằng `isGenuineSimultaneousXXCross`.
2. **Bảo vệ ranh giới mốc hiển thị sau ghép, đa dạng chèn F2L cô lập & kho `1LLL` O(1) ([`live-route.ts`](../apps/web/src/coach/live-route.ts), [`f2l-solver.ts`](../apps/web/src/coach/f2l-solver.ts), [`ll-advanced.ts`](../apps/web/src/coach/ll-advanced.ts), [`live-plan.ts`](../apps/web/src/coach/live-plan.ts), [`live-alternatives.ts`](../apps/web/src/coach/live-alternatives.ts)):**
   - **Bảo toàn mốc hiển thị sau `joinFullRunTurns`:** chặn ghép nước qua ranh giới ngay sau dòng `xxCross` và ngay trước dòng `1LLL` (`row.stage === 'oll' && row.oneLook`) trong `joinFullRunTurns` (chỉ tác động tới `xxcross-1lll`, giữ nguyên 100% `standard` và `xcross-2lll`), đồng thời áp kiểm chứng `isGenuineSimultaneousXXCross` ở mọi đường fallback (`shortestCross`, `extendedCrossPlans`) và kiểm chứng sau ghép trong `verifyCandidateRoute` của `Cách khác` / `pool` — loại bỏ hoàn toàn tình trạng gộp nước làm mất mốc thực tế khi phát lại dòng hiển thị (`0/90` ca mất mốc).
   - **Phá vỡ nút thắt đa dạng trạng thái LL ở nhánh XX-Cross:** phát hiện `searchFlat` trong `f2l-solver.ts` trước đây giới hạn mỗi khe F2L tối đa 2 mặt chèn khác nhau (`usedInsertFaces`), khiến nhánh XX-Cross (chỉ còn 2 khe F2L) chỉ quét được ~8–16 trạng thái LL so với ~120+ trạng thái của nhánh X-Cross. Đợt 11 thêm cờ tường minh `wideDiversity?: boolean` (mặc định `false`, tách khóa `memoKey` trong `f2lCandMemo`) chỉ bật cho 2 khe cuối của nhánh `isXXBranch` trong `xxcross-1lll` (`perSlotMax = 8` ở khe cuối, `5` ở khe kế cuối), giúp thu nhiều cách chèn hợp lệ khác góc / Sledgehammer / Hedgeslammer trong phạm vi `+3` nước mà **không làm đổi** `standard`, `xcross-2lll` hay các bài F2L riêng.
   - **Mở rộng kho `1LLL` đơn thuật toán + tra cứu `O(1)` đa góc cầm:** bổ sung đối xứng `mirrorMoveFB` (`id`, `LR`, `FB`, `180°` × thuận/nghịch) và bộ thuật toán đơn chuẩn COLL / OLLCP / 2GLL / ZBLL-lite (`≤ 15` moves, tuyệt đối không ghép OLL+PLL, tự kiểm chứng 100% trên `Cube` thật khi dựng bảng) đưa `oneLLLBank` lên **2.316 trạng thái kiểm chứng** (từ 632 thuật toán đơn + 4 post-AUF) với hàm **`findOneLLL(cube)`** tra cứu `O(1)` bất biến theo cả 24 góc cầm (`~0.02 ms/lần`).
   - **Loại bỏ gọi thừa `planFrom` khi nhánh bị cắt ngân sách trong `bestLLSuffix`:** chỉ gọi fallback `planFrom` khi thực sự không nhận diện được biến thể OLL nào (`variants.length === 0` / `stdVariants.length === 0`) và trả về ngay khi `findOneLLL` trúng — giúp **giảm 35–41% độ trễ `xxcross-1lll`** và **54–55% độ trễ `xcross-2lll`**.
3. **Kiểm thử hồi quy xác định, Chrome E2E & Preview thực tế:**
   - Thêm [`apps/web/test/coach-xxcross-search.test.ts`](../apps/web/test/coach-xxcross-search.test.ts) (7 bộ test xác định bằng đồng hồ giả cục bộ trong `try/finally`: rào chắn `isGenuineSimultaneousXXCross` từ chối nối giả `Cross + F2L1 + F2L2` & Cross đã giải sẵn; `findXXCrossPlans` đa góc cầm `z2`/`x`/`y`; hồi quy `joinFullRunTurns` không gộp qua ranh giới `XX-Cross → F2L` và `F2L → 1LLL`; kiểm chứng mốc hiển thị **sau ghép** cho `best`, `pool` và `Cách khác` trên các seed từng bị gộp mất mốc `2003, 2010, 2022, 2029, 5015, 5050`; kích thước & độ đúng `findOneLLL` đa góc cầm `z2`/`x`/`y`; đạt đồng thời XX-Cross thật + 1LLL đơn thuật toán sau ghép trong `xxcross-1lll` với 0 rò rỉ sang `standard` & `xcross-2lll`; kiểm chứng `Cách khác`, `Ngắn hơn` và khôi phục `restoreSlots`). Cập nhật giới hạn độ dài XX-Cross thật (`xxCross ? 12 : 8` kèm kiểm chứng `isGenuineSimultaneousXXCross`) trong [`apps/web/test/coach-cfop-advanced.test.ts`](../apps/web/test/coach-cfop-advanced.test.ts) và [`apps/web/test/coach-live-plan.test.ts`](../apps/web/test/coach-live-plan.test.ts); cập nhật nước rẽ nhánh `"D'"` (+10 nước tiết kiệm sau khi giữ nguyên ranh giới XX-Cross/1LLL) trên `seed 2033` trong [`apps/web/test/coach-shorter-choice.test.ts`](../apps/web/test/coach-shorter-choice.test.ts).
   - Kết quả xác minh: `git diff --check`, `npm.cmd run check:ui` (21 paths, 0 warnings), `lint`, `build`, `VITEST_MAX_WORKERS=2 npm.cmd test --workspace=@rubik/web` (**42/42 file, 261/261 tests PASS trong 42.44s**), `PLAYWRIGHT_CHANNEL=chrome npm.cmd run test:e2e --workspace=@rubik/web -- e2e/coach-session.spec.ts --repeat-each=2` (**12/12 lượt PASS trong 3.3m, 0 flake**). Đã chụp và kiểm tra trực quan bản Preview thực tế trên bản build mới (`learn.html?lesson=cfop-xxcross&lang=vi`) ở cả desktop `1280×800` và mobile `390×844` (đạt đồng thời `XX-Cross` 12 nước + `F2L BL` + `F2L FR Sledgehammer` + `OLL 39 · 1LLL` 10 nước, 0 lỗi console, 0 tràn ngang).

#### Benchmark A/B cùng máy (kiểm chứng mốc hiển thị sau `joinFullRunTurns`): Baseline `f3ccf3e` vs Đợt 11 (`feat/coach-xxcross-search`)
*(Cách tái lập: tạo worktree tạm tại commit `f3ccf3e` và chạy cùng harness Vite SSR trên `apps/web` bằng `buildLivePlanWithAlts` dưới ngân sách wall-clock thực sau 1 lần làm ấm bảng cho cả 3 profile `standard`, `xcross-2lll`, `xxcross-1lll`; kiểm chứng độc lập `Cube.isSolved()` cả trước và sau `joinFullRunTurns`, `matchesCFOPProfile` = 0 rò chế độ, và **kiểm chứng trực tiếp trên dòng hiển thị sau ghép (`disp`)**: mọi dòng `XX-Cross` hiển thị phải qua `isGenuineSimultaneousXXCross` + `crossSolved && solvedCount >= 2`, mọi dòng `1LLL` hiển thị phải có prefix đạt `f2lSolved === true`, không có `pll` sau đó, `moves.length <= 16` và giải trọn khối. Tập 1 dùng cùng 40 seeds `2001..2040` với Đợt 10; Tập 2 dùng 50 seeds độc lập mới hoàn toàn `5001..5050`, đều sinh bằng PRNG `mulberry32` 18 nước không trùng trục liên tiếp + `z2`.)*

**Tập 1 — `2001..2040` (40 seeds, 18 nước + `z2`):**

| Profile | Phiên bản | Hợp lệ *(raw / disp)* | Rò chế độ | `avgHTM` *(hiển thị)* | `planMs` TB / p95 | XX-Cross thật *(raw → hiển thị sau ghép)* | 1LLL đơn thuật toán *(raw → hiển thị sau ghép, + skip)* | **Đồng thời XX-Cross + 1LLL *(mốc hiển thị thật)*** |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| `standard` | Baseline `f3ccf3e` | 40/40 · 40/40 | 0 | 68.63 | `80.7 / 133.4 ms` | 0 → 0/40 | 0 → 0/40 | 0/40 |
| `standard` | **Đợt 11** | **40/40 · 40/40** | **0** | **68.63** | `95.3 / 201.1 ms` | 0 → 0/40 | 0 → 0/40 | 0/40 |
| `xcross-2lll` | Baseline `f3ccf3e` | 40/40 · 40/40 | 0 | 39.17 | `224.1 / 451.9 ms` | 0 → 0/40 *(28 X)* | 0 → 0/40 *(38 2LLL, +2 skip)* | 0/40 |
| `xcross-2lll` | **Đợt 11** | **40/40 · 40/40** | **0** | **39.55** | **`103.3 / 172.6 ms`** *(-54%)* | 0 → 0/40 *(25 X)* | 0 → 0/40 *(40 2LLL)* | 0/40 |
| `xxcross-1lll` | Baseline `f3ccf3e` | 40/40 · 40/40 | 0 | 37.50 | `348.6 / 591.2 ms` | 2 → **0/40** *(2 mất mốc)* | 35 → **29/40** *(6 mất mốc, +1 skip)* | **0/40 *(0.0%)*** |
| `xxcross-1lll` | **Đợt 11** | **40/40 · 40/40** | **0** | **37.15** *(-0.35)* | **`204.0 / 286.8 ms`** *(-41%)* | **18 → 18/40 *(45.0%, 0 mất mốc)*** | **37 → 37/40 *(92.5%, 0 mất mốc, +1 skip)*** | **17/40 *(42.5%)*** |

**Tập 2 — `5001..5050` (50 seeds độc lập mới hoàn toàn, 18 nước + `z2`):**

| Profile | Phiên bản | Hợp lệ *(raw / disp)* | Rò chế độ | `avgHTM` *(hiển thị)* | `planMs` TB / p95 | XX-Cross thật *(raw → hiển thị sau ghép)* | 1LLL đơn thuật toán *(raw → hiển thị sau ghép, + skip)* | **Đồng thời XX-Cross + 1LLL *(mốc hiển thị thật)*** |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| `standard` | Baseline `f3ccf3e` | 50/50 · 50/50 | 0 | 68.30 | `95.1 / 223.5 ms` | 0 → 0/50 | 0 → 0/50 | 0/50 |
| `standard` | **Đợt 11** | **50/50 · 50/50** | **0** | **68.30** | `84.5 / 133.6 ms` | 0 → 0/50 | 0 → 0/50 | 0/50 |
| `xcross-2lll` | Baseline `f3ccf3e` | 50/50 · 50/50 | 0 | 40.60 | `234.0 / 375.9 ms` | 0 → 0/50 *(40 X)* | 0 → 0/50 *(50 2LLL)* | 0/50 |
| `xcross-2lll` | **Đợt 11** | **50/50 · 50/50** | **0** | **41.08** | **`106.0 / 150.5 ms`** *(-55%)* | 0 → 0/50 *(36 X)* | 0 → 0/50 *(50 2LLL)* | 0/50 |
| `xxcross-1lll` | Baseline `f3ccf3e` | 50/50 · 50/50 | 0 | 38.82 | `317.2 / 438.8 ms` | 1 → **1/50** *(2.0%)* | 43 → **41/50** *(2 mất mốc)* | **0/50 *(0.0%)*** |
| `xxcross-1lll` | **Đợt 11** | **50/50 · 50/50** | **0** | **36.82** *(-2.00)* | **`205.5 / 339.1 ms`** *(-35%)* | **30 → 30/50 *(60.0%, 0 mất mốc)*** | **46 → 46/50 *(92.0%, 0 mất mốc, +1 skip)*** | **28/50 *(56.0%)*** |

#### Giới hạn thực tế của Đợt 11
- **Lần chạy lạnh đầu tiên (cold init):** lần gọi `findXXCrossPlans` đầu tiên cho một mặt cầm mới tốn thêm ~40–50 ms để dựng bảng `revXX3`/`rev3E1P` (sau đó cache riêng theo từng mặt trong `xxTablesCache`, truy cập lại 0 ms).
- **XX-Cross vẫn bị giới hạn bởi ngân sách thời gian thực `36 ms` và độ dài `≤ 12` nước:** những scramble có 2 cặp phân tán sâu hơn hoặc cần chuỗi > 12 nước sẽ hạ trung thực về `X-Cross` hoặc `Cross` (tổng 48/90 = 53.3% đạt XX-Cross hiển thị thật trên cả hai tập; 0 ca mất mốc sau ghép). Thứ tự duyệt mặt cố định `U..B` trong beam có thể tạo chênh lệch nhỏ khi đổi góc cầm `y` dưới ngân sách eo hẹp.
- **Kho `1LLL` (`2.316` trạng thái đã kiểm chứng) vẫn là tập con chọn lọc của 3.915 thế 1LLL đầy đủ:** trên toàn khối CFOP nhờ đa dạng hóa chèn F2L ở 2 khe cuối, `1LLL` hiển thị thật đạt `92.0–92.5%` (và đồng thời `XX-Cross + 1LLL` hiển thị thật đạt `42.5%` ở tập 1, `56.0%` ở tập 2); nhưng khi vào thẳng một thế OLL cố định ngoài kho COLL/OLLCP/ZBLL-lite (không có bước F2L trước đó để điều hướng), hệ thống vẫn hạ trung thực về `2LLL`.
- **Giữ nguyên ranh giới mốc hiển thị tăng nhẹ ~0.5–0.7 HTM** so với việc gộp xuyên ranh giới `XX-Cross → F2L` và `F2L → 1LLL`, đổi lại 100% dòng hiển thị phản ánh đúng mốc hoàn tất thực tế trên `Cube`.
- Số liệu `planMs` đo trên máy phát triển Windows (Node/Vite SSR), chưa đo trực tiếp trên điện thoại cấu hình thấp.

### 5.11. Đã làm (Đợt 12 — Thay `X-Cross + 2LLL` bằng `CFOP Nâng cao · X-Cross + ZBLL`, nhánh `feat/coach-xcross-zbll`)
Theo xác nhận của chủ dự án, Đợt 12 nâng cấp chế độ nâng cao bậc giữa từ `X-Cross + 2LLL` thành **`CFOP Nâng cao · X-Cross + ZBLL`** (`xcross-zbll`), giữ nguyên 3 lựa chọn kề nhau trong `Lộ trình học`, giữ nguyên deep link `?lesson=cfop-xcross` / `lessonId: cfop-run-xcross` cùng tiến độ cũ (và ánh xạ tương thích ngược `'xcross-2lll' → 'xcross-zbll'` trong `normalizeCFOPProfile`), **không đụng** tới hành vi của `standard`, `xxcross-1lll` và các bài học đơn lẻ:

1. **Kho ZBLL đơn thuật toán chuẩn SpeedSolving Wiki, đủ 16 căn mặt U (`D4`) & chốt chống ghép OLL+PLL ([`zbll-bank.ts`](../apps/web/src/coach/zbll-bank.ts)):**
   - Tách riêng hoàn toàn khỏi `oneLLLBank` của `xxcross-1lll`. Xây dựng từ **70 công thức gốc tối giản** (`7–15` HTM mỗi công thức) mở rộng đủ nhóm đối xứng `D4` (`4` góc xoay `y` × gương `LR/FB` × nghịch đảo + `4` post-AUF) và dò đủ `4` pre-AUF theo khung tâm cố định (`fixedFrameLLKey`, không xoay tâm cùng cạnh trên). Trần tổng riêng của ZBLL là **`≤ 17` HTM** (`MAX_ZBLL_CORE_MOVES = 15` + tối đa `2` nước AUF đầu/cuối; không đụng trần `16` HTM của `1LLL`).
   - Kiểm chứng BFS toàn bộ **7.776 trạng thái EO-solved** (gồm `288` trạng thái PLL thuần/AUF/skip bị loại tuyệt đối và `7.488` trạng thái ZBLL non-PLL): nâng từ **`1.872 / 7.488` (`25.00%`, chỉ `21/217` thế khớp đủ AUF)** lên **`3.432 / 7.488` (`45.83%`, `217 / 217` = 100% thế trong kho khớp trọn vẹn cả 16 tổ hợp pre×post AUF, 0 lỗi `brokenPreAuf`/`brokenYRot`)**, trải đều cả 7 tập góc OLL Cross (`T: 33, U: 31, L: 29, Pi: 30, H: 20, Sune: 37, Anti-Sune: 37`), tách riêng **21 PLL thuần**, **AUF** và **skip tự nhiên** (tuyệt đối không gắn nhãn `ZBLL` cho PLL thuần hay AUF, và **không nhận đủ 472/493 case**).
   - Mọi công thức đều qua kiểm chứng `isGenuineSingleZBLL(cube, moves)` trên `Cube` thật: `f2lSolved === true`, cả 4 cạnh tầng trên đã đúng hướng (chưa cần đúng vị trí, `areLastLayerEdgesOriented === true`), `ollSolved === false`, **không có tiền tố lõi nào giải xong OLL trong khi giữ F2L** (chặn tuyệt đối nối OLL+PLL thành ZBLL giả), và áp 1 công thức duy nhất (+ pre/post AUF nếu cần, `≤ 17` HTM) giải trọn `Cube.isSolved()`.
2. **X-Cross thật, Edge Control chuẩn xác, bảo vệ đủ ranh giới sau gộp & fallback trung thực ([`cross-solver.ts`](../apps/web/src/coach/cross-solver.ts), [`live-route.ts`](../apps/web/src/coach/live-route.ts), [`live-plan.ts`](../apps/web/src/coach/live-plan.ts), [`live-alternatives.ts`](../apps/web/src/coach/live-alternatives.ts), [`copy.ts`](../apps/web/src/coach/copy.ts), [`live-guide.ts`](../apps/web/src/coach/live-guide.ts), [`guidance-sync.ts`](../apps/web/src/coach/guidance-sync.ts)):**
   - Thêm `isGenuineSimultaneousXCross(cube, moves)` kiểm chứng Cross kèm đúng 1 cặp đồng thời (không nối giả Cross + F2L1), gắn `preserveBoundary: true` sau `X-Cross` và `preserveStart: true` trước mọi dòng **OLL dự phòng (`oll1`)** và **PLL** của riêng `xcross-zbll` (cùng ranh giới trước `ZBLL`) để `joinFullRunTurns` bảo toàn 100% các mốc hoàn tất hiển thị trên cả `best`, `pool` lẫn `Cách khác` mà không chạm `xxcross-1lll` hay `standard`.
   - Ở khe F2L cuối (`open.length === 1`) của riêng `xcross-zbll`, bật `wideDiversity: true` (`maxCandidates: 8`, kèm Sledgehammer/Hedgeslammer) để chủ động thực hiện **Edge Control (EO)** đưa 4 cạnh tầng trên về đúng hướng khi hợp lý; chỉ giữ nhãn `Hướng cạnh (EO)` / `Edge Control` khi dòng kế tiếp thực sự là **`ZBLL`** (tự gỡ nhãn nếu sau F2L chỉ còn `AUF`, skip tự nhiên, PLL thuần hay OLL dự phòng), đồng thời giữ nguyên lời giải thích `Sledgehammer` gốc cho các chế độ khác.
   - Khi thiếu EO hoặc gặp thế EO-solved ngoài 217 mẫu ZBLL hiện tại, hệ thống hạ trung thực về **OLL một lượt → PLL một lượt** kèm `zbllFallback: 'no_eo' | 'unmapped'` để `explainPlanRow` (VI/EN) giải thích đúng lý do; khi đã có ZBLL trực tiếp và người học xem `Cách khác` dạng OLL→PLL thì không gắn nhầm `zbllFallback: 'unmapped'`. Mô tả VI/EN ghi rõ điều kiện dùng ZBLL là **4 cạnh tầng trên đúng hướng (chưa/không cần đúng vị trí) và có mẫu trong kho**; tuyệt đối không dùng `2LLL` làm tên chế độ và không gắn nhãn `1LLL` hay `XX-Cross` ở chế độ này.
3. **Kiểm thử dương/âm, Chrome E2E & Preview thực tế:**
   - Thêm [`apps/web/test/coach-xcross-zbll.test.ts`](../apps/web/test/coach-xcross-zbll.test.ts) (6 bộ test xác định: độ phủ trung thực `217/472` (`3.432` mục) trên đủ 7 nhóm T/U/L/Pi/H/Sune/Anti-Sune × đủ `4` pre-U × `4` góc `y` × đa góc cầm + mẫu lõi 15 nước kèm 2 AUF `≤ 17` HTM; từ chối nối OLL+PLL, thiếu EO, PLL thuần, AUF và khối đã giải; fallback trung thực + giải thích VI/EN cho `no_eo` và `unmapped`; tương thích ngược `normalizeCFOPProfile('xcross-2lll') === 'xcross-zbll'` và bảo vệ đủ ranh giới `X-Cross` / `ZBLL` / OLL dự phòng / PLL sau `joinFullRunTurns`; không gắn nhầm `unmapped` trong `Cách khác` khi đã có ZBLL + giữ nguyên câu `Sledgehammer` gốc + câu mô tả ZBLL chính xác VI/EN; kiểm chứng toàn bộ mốc hiển thị trên `best`, `pool` và `Cách khác` gồm các seed `2001..2006, 2010`). Cập nhật [`apps/web/test/coach-cfop-profiles.test.ts`](../apps/web/test/coach-cfop-profiles.test.ts), [`apps/web/test/coach-xxcross-search.test.ts`](../apps/web/test/coach-xxcross-search.test.ts) và [`apps/web/e2e/coach-session.spec.ts`](../apps/web/e2e/coach-session.spec.ts).
   - Kết quả xác minh: `git diff --check`, `npm.cmd run check:ui` (24 paths, 0 warnings), `lint`, `build`, `VITEST_MAX_WORKERS=2 npm.cmd test --workspace=@rubik/web` (**43/43 file, 267/267 tests PASS trong 21.83s**), `PLAYWRIGHT_CHANNEL=chrome npm.cmd run test:e2e --workspace=@rubik/web -- e2e/coach-session.spec.ts --repeat-each=2` (**12/12 lượt PASS trong 2.0m, 0 flake**). Đã chụp và kiểm tra trực quan bản Preview thực tế (`learn.html?lesson=cfop-xcross&lang=vi`) trên desktop `1280×800` và mobile `390×844` (hiện rõ mô tả ZBLL mới cùng lộ trình `X-Cross → F2L → F2L Sledgehammer → F2L Hướng cạnh (EO) → ZBLL Pi`, 0 lỗi console, 0 tràn ngang).

#### Benchmark trên cùng 2 tập 40 + 50 seeds của Đợt 11 (kiểm chứng toàn bộ mốc hiển thị sau `joinFullRunTurns` trên cả `best` lẫn `pool`)
*(Chạy trên cùng máy phát triển Windows bằng `buildLivePlanWithAlts` dưới ngân sách wall-clock thực sau 1 lần làm ấm bảng; kiểm chứng độc lập `Cube.isSolved()` cả trước và sau ghép, `matchesCFOPProfile` = 0 rò chế độ, và kiểm chứng trực tiếp trên dòng hiển thị `disp` của **90 tuyến `best` + 368 tuyến `pool` = 458 lộ trình `xcross-zbll`**: `X-Cross`, `ZBLL`, OLL dự phòng (`f2lSolved` + `no_eo`/`unmapped` khớp thực tế), PLL (`f2lSolved && ollSolved`) và `Hướng cạnh (EO)` chỉ đi liền trước `ZBLL` — **0 lỗi mốc trên toàn bộ 458 lộ trình**.)*

| Tập đo | Profile | Hợp lệ *(raw / disp)* | Rò chế độ | `avgHTM` *(hiển thị)* | `planMs` TB / p95 | X-Cross hiển thị thật *(mất mốc)* | ZBLL hiển thị thật *(mất mốc)* | **Đồng thời X-Cross + ZBLL** | Fallback OLL→PLL *(no_eo / unmapped)* | Lỗi mốc `best / pool` |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `2001..2040` *(40 seeds)* | `standard` | 40/40 · 40/40 | 0 | **68.63** | `53.6 / 80.5 ms` | 0 *(0)* | 0 *(0)* | 0 | — *(40 2-look)* | — |
| `2001..2040` *(40 seeds)* | **`xcross-zbll`** | **40/40 · 40/40** | **0** | **37.38** | **`101.0 / 146.6 ms`** | **36/40 *(90.0%, 0 mất)*** | **37/40 *(92.5%, 0 mất)*** | **34/40 *(85.0%)*** | **3/40 *(7.5%: 3 / 0)*** | **0/40 · 0/170** |
| `2001..2040` *(40 seeds)* | `xxcross-1lll` | 40/40 · 40/40 | 0 | **36.52** | `126.4 / 207.3 ms` | 14 *(21/40 XX, 0 mất)* | 0 *(37/40 1LLL, 19 cả hai)* | 0 | 0 | — |
| `5001..5050` *(50 seeds)* | `standard` | 50/50 · 50/50 | 0 | **68.30** | `44.7 / 65.6 ms` | 0 *(0)* | 0 *(0)* | 0 | — *(50 2-look)* | — |
| `5001..5050` *(50 seeds)* | **`xcross-zbll`** | **50/50 · 50/50** | **0** | **38.00** | **`94.2 / 140.6 ms`** | **42/50 *(84.0%, 0 mất)*** | **48/50 *(96.0%, 0 mất)*** | **40/50 *(80.0%)*** | **2/50 *(4.0%: 2 / 0)*** | **0/50 · 0/198** |
| `5001..5050` *(50 seeds)* | `xxcross-1lll` | 50/50 · 50/50 | 0 | **36.24** | `101.6 / 159.4 ms` | 12 *(33/50 XX, 0 mất)* | 0 *(47/50 1LLL, 31 cả hai)* | 0 | 0 | — |

#### Giới hạn thực tế của Đợt 12
- **Độ phủ kho ZBLL hiện tại là `217 / 472` thế ZBLL non-PLL (`46.0%`, `3.432 / 7.488` trạng thái EO-solved sau khi phủ trọn 16 tổ hợp AUF cho từng thế), chưa phải đầy đủ 472 thế (hay 493 gồm 21 PLL):** khi giải trọn khối từ Cross/F2L, nhờ Edge Control ở khe cuối thử nhiều hướng chèn EO kết hợp tra đủ 16 căn mặt U nên tỉ lệ đạt ZBLL hiển thị thật đạt `92.5%` và `96.0%` (đồng thời `X-Cross + ZBLL` đạt `85.0%` và `80.0%`); tuy nhiên khi vào trực tiếp một thế tầng cuối cố định đã xong EO nhưng rơi vào `255` thế chưa có trong kho, hệ thống vẫn hạ trung thực về OLL→PLL kèm giải thích `unmapped`.
- **Chi phí mở rộng khe cuối & thời gian khởi tạo:** sau khi sửa đủ 16 căn mặt U, tốc độ `xcross-zbll` giảm mạnh xuống **`94–101 ms` TB (`p95 ~141–147 ms`)** (ngang `2LLL` cũ nhưng giảm HTM xuống `37.38 / 38.00`); số liệu đo trên máy phát triển Windows, chưa đo trực tiếp trên điện thoại cấu hình thấp.
- **Lần chạy lạnh đầu tiên (cold init):** khởi tạo bảng `zbllBank` đủ `D4` (`3.432` mục) lần đầu tốn thêm ~40–60 ms trong Worker (chỉ 1 lần duy nhất cho cả phiên).

### 5.12. Đang làm & Đang theo dõi
- Theo dõi độ ổn định của cả 3 chế độ CFOP (`standard`, `xcross-zbll`, `xxcross-1lll`), tinh chỉnh ngầm và nút chọn đường ngắn hơn trên phiên học thật.
- Theo dõi độ trễ thực tế (đặc biệt lần dựng bảng đầu tiên của `zbllBank` và `xxTablesCache`) trên điện thoại cấu hình thấp / máy CPU chậm và thao tác gõ nhanh liên tiếp.
- Theo dõi sự cân bằng giữa số nước tối ưu (HTM) và độ dễ bấm công thái học (`<R, U, F, L>`) trong các lộ trình X-Cross + ZBLL, XX-Cross + 1LLL và `Cách khác`.

### 5.13. Sẽ làm (các đợt tiếp theo)
1. **Mở rộng kho ZBLL hướng tới phủ đầy đủ 472 / 472 thế non-PLL:** Bổ sung dần 255 thế ZBLL còn lại (ưu tiên các nhóm chuẩn SpeedSolving Wiki theo từng tập `T / U / L / Pi / H / Sune / Anti-Sune`, mọi công thức đều qua `isGenuineSingleZBLL` và giữ gọn kích thước bundle) để loại bỏ hoàn toàn trường hợp `unmapped` khi vào thẳng thế EO-solved bất kỳ.
2. **Mở rộng Edge Control / ZBLS-lite nhiều khe hơn & nhận diện đường giải tự do:** Mở rộng ZBLS cho các thế cạnh xấu (4 cạnh sai hướng ở F2L #4) và phát hiện chuyển đổi giữa các công thức F2L/LL cùng độ dài khi người học đi nước thiết lập `U/U'/U2`.
3. **Chế độ luyện chuyên đề & mô hình công thái học (Speed-Optimal vs Move-Optimal):** Bổ sung drill cho ZBLL theo nhóm T/U/L/Pi/H/Sune/AS, Keyhole / Pseudoslot / Backslot / X-Cross / XX-Cross / WV và điểm công thái học ưu tiên `<R, U, F, L>`.
4. **Tối ưu thêm cold start nếu cần trên thiết bị yếu:** Đánh giá khởi tạo lười/nền trong Web Worker rảnh khi có số liệu đo thực tế trên phần cứng di động yếu.


### 5.14. Đã làm (Đợt 13 — Mở rộng phủ trọn 472/472 thế ZBLL non-PLL, nhánh `feat/coach-zbll-coverage`)
Khắc phục triệt để giới hạn `255/472` thế ZBLL chưa có trong kho ở Đợt 12 khi người học tự chèn cặp F2L cuối:

1. **Tìm kiếm MITM ngoại tuyến từ vật liệu trong repo & bộ 163 generator liền khối ([`zbll-bank.ts`](../apps/web/src/coach/zbll-bank.ts)):**
   - Dùng bộ tìm kiếm ngoại tuyến meet-in-the-middle trên chính nhóm khối 3×3 của `@rubik/engine` theo khóa 12 mảnh F2L (không chép kho ngoài, không thêm dependency), rút gọn theo đối xứng gương `LR` × nghịch đảo thành **163 công thức gốc thuần mặt ngoài `<R, U, L, F, D>`** (`7–15` HTM, trung bình lõi **`12.49` HTM**, **`0` nước `B`**, **`0` nước rộng/xoay khối**, **`0` công thức dài quá 15 HTM** — giữ nguyên trần `MAX_ZBLL_CORE_MOVES = 15`, `MAX_ZBLL_TOTAL_MOVES = 17`, không đụng `1LLL <= 16`).
   - Nâng cấp chốt `isGenuineSingleZBLL(cube, moves)` lên mức chặn tuyệt đối **mọi tiền tố giữa lõi giải lại F2L (`f2lSolved`)** — loại 100% cả OLL+PLL lẫn mọi phép ghép hai công thức LL bất kỳ (kể cả `Niklas + Niklas` hay `Sune + Sune`), đảm bảo 100% công thức trong kho là một thuật toán ZBLL đơn liền khối.
   - Tối ưu khởi tạo `getZBLLBank()` bằng bảng hoán vị 18 nước mặt ngoài + dịch màu `post-AUF` `O(1)` và dò `4` hướng `y` × `4` `pre-AUF` trong `findZBLL`: chỉ tăng `live-worker` **`+3.25 kB`** (`112.09 → 115.34 kB`), cold start **`40.59 ms`** (Vite SSR; nhanh hơn bản 217 mẫu trước đó), tra cứu TB **`0.077 ms/lần`**.
2. **Kiểm chứng BFS 7.776 trạng thái, 24 góc cầm, Benchmark 40+50 seeds & Preview:**
   - **BFS toàn bộ 7.776 trạng thái EO-solved:** phủ **`7.488 / 7.488` (`100.00%`)** trạng thái non-PLL (**`472 / 472`** thế chuẩn: `T: 72, U: 72, L: 72, Pi: 72, H: 40, Sune: 72, Anti-Sune: 72`), **`7.488 / 7.488`** đạt `isGenuineSingleZBLL` mới (`0` lỗi mid-core F2L), **`288 / 288`** trạng thái PLL/AUF/skip bị loại (`0` rò nhãn), độ dài tổng tối đa kèm AUF **`16` HTM** (TB **`13.23` HTM**), **`504 / 504`** kiểm chứng trên đủ **24 góc cầm** đạt 100%.
   - **Benchmark trên cùng 40 + 50 seeds (kiểm chứng toàn bộ `90` tuyến `best` + `383` tuyến `pool` = `473` lộ trình `xcross-zbll` sau `joinFullRunTurns`, `0` lỗi mốc, `0` rò chế độ):**
     - `2001..2040` (40 seeds): `xcross-zbll` đạt X-Cross **`37/40 (92.5%)`**, ZBLL **`39/40 (97.5%)`**, đồng thời **X-Cross + ZBLL `36/40 (90.0%)`**, fallback `1/40` (`1 no_eo / 0 unmapped`), **`36.75 HTM`** *(giảm từ `37.38`)*, `130.7 / 204.2 ms`, lỗi mốc **`0/40 best · 0/173 pool`**. `standard` (`68.63 HTM`) và `xxcross-1lll` (`36.52 HTM`) giữ nguyên.
     - `5001..5050` (50 seeds): `xcross-zbll` đạt X-Cross **`43/50 (86.0%)`**, ZBLL **`49/50 (98.0%)`**, đồng thời **X-Cross + ZBLL `42/50 (84.0%)`**, fallback `1/50` (`1 no_eo / 0 unmapped`), **`37.20 HTM`** *(giảm từ `38.00`)*, **`90.9 / 129.4 ms`**, lỗi mốc **`0/50 best · 0/210 pool`**. `standard` (`68.30 HTM`) và `xxcross-1lll` (`36.34 HTM`) giữ nguyên.
   - **Kiểm thử & Preview:** cập nhật [`apps/web/test/coach-xcross-zbll.test.ts`](../apps/web/test/coach-xcross-zbll.test.ts) (thay test thiếu mẫu bằng test phủ đủ 472/472 + BFS 7.776 + 24 góc cầm + chặn nối `Niklas+Niklas` + 4 ca từng bị bỏ sót nay giải 1 lượt) và mô tả [`apps/web/src/coach/copy.ts`](../apps/web/src/coach/copy.ts). `git diff --check`, `check:ui`, `lint`, `typecheck` (5 workspace), `build`, Vitest (`VITEST_MAX_WORKERS=2`, **43/43 files, 267/267 tests PASS**), Chrome E2E `--repeat-each=2` (**12/12 PASS, 0 flake**). Đã chụp và kiểm tra trực quan Preview trên đúng ca trước đây bỏ sót (`Sune + U + T-perm` → `ZBLL Sune` 13 HTM, 1 dòng duy nhất) trên desktop `1280×800` và mobile `390×844` (0 lỗi console, 0 tràn ngang).

#### Giới hạn còn lại & kế hoạch tiếp theo sau Đợt 13
- **Tối ưu công thái học tốc độ (speed-optimal vs move-optimal):** 163 generator hiện đạt 100% `<R, U, L, F, D>` không nước `B` và lõi `≤ 15` HTM (TB `12.49`), nhưng một số ca ngắn nhất còn dùng cụm `F2` / `D2` nhiều lượt; đợt sau có thể bổ sung điểm công thái học ưu tiên biến thể `<R, U, D>` / `<R, U, L>` mượt tay hơn khi chênh lệch ≤ 1 HTM.
- **Tỷ lệ thiếu EO ở khe F2L cuối (`2/90 = 2.2%`):** vẫn còn 2/90 seed rơi vào thế thiếu EO do 4 cạnh sai hướng ở F2L #4 cần chuỗi ZBLS sâu hơn; đợt kế tiếp có thể mở rộng ZBLS-lite cho thế 4 cạnh lật và bài luyện chuyên đề ZBLL theo từng nhóm `T / U / L / Pi / H / Sune / Anti-Sune`.
- **Đo thiết bị yếu:** `coldStartMs` (`40.59 ms`) và `planMs` (`91–131 ms`) đo trên máy phát triển Windows, chưa đo trực tiếp trên điện thoại cấu hình thấp.


### 5.15. Đã làm (Đợt 14 — Tăng tỷ lệ XX-Cross + 1LLL và giảm số nước, nhánh `feat/coach-xx-efficiency`)
Chẩn đoán trên baseline `8367597` (`140` seeds thuộc 3 tập `2001..2040`, `5001..5050`, và tập độc lập `7001..7050`) cho thấy tổng tỷ lệ XX-Cross hiển thị thật chỉ đạt **`77/140 (55.0%)`** và đồng thời XX-Cross + 1LLL chỉ đạt **`71/140 (50.7%)`** (`moveCount` TB `36.93`) do 2 nguyên nhân cấu trúc chính:
- **`missNoXXFound = 35/140` (`32` ca không tìm thấy kể cả ở `200 ms`, `3` ca hết `36 ms`):** Stage 1 cắt bỏ `~91%` trạng thái depth-3 (`slice(0, 320)`) trước khi tra `revXX3`/`rev3E1P`, chỉ tìm khối `3E1P` (bỏ qua khối `2×2×2` ngắn), và Stage 2 loại bỏ toàn bộ XX-Cross dùng nước lệch mặt đáy `D/D'/D2` (Keyhole/pseudo-Cross) vì điều kiện cứng `keptEdges < 2`.
- **`missXXBeaten = 28/140`:** đa số chỉ tìm được `1` ứng viên XX-Cross dài `11–12` nước trên một tổ hợp khe duy nhất, không đủ đa dạng để nhánh F2L #3–#4 + 1LLL thắng tuyến X-Cross/Cross ngắn hơn.

#### Cải tiến triển khai ([`cross-solver.ts`](../apps/web/src/coach/cross-solver.ts), [`live-plan.ts`](../apps/web/src/coach/live-plan.ts), [`live-alternatives.ts`](../apps/web/src/coach/live-alternatives.ts))
1. **Duyệt trọn Stage 1 + bảng `rev2E1P` (`2×2×2`) + khóa số nguyên không cấp phát chuỗi:**
   - Gộp bảng tra cứu ngược depth-3 theo `edgeKey4` (`revXX3ByEk` cho cả 6 tổ hợp khe) và `edgeKey3` (`rev3E1PBySkip`), bổ sung bảng `rev2E1P` cho 4 khối `2×2×2` cạnh kề (hoạt động trên đủ 24 góc cầm).
   - Duyệt **đủ 100% 3.502 trạng thái depth 0..3** (không cắt mất 91% trước khi tra bảng) cộng thêm dò lá depth-4 không cấp phát (`~4.500` lá) và dùng khóa số nguyên 40-bit thay chuỗi trong vòng lặp nóng.
2. **Stage 2 thống nhất theo độ dài có nhận biết lệch mặt Cross `D/D'/D2`, bảo toàn XX-Cross ngắn & sàn node máy chậm:**
   - Tách hạn ngạch hạt giống `3E1P` (`120`, sắp theo `score` ưu tiên khối chỉ cách XX-Cross 1 nước thay vì chỉ theo độ dài thô) và `2×2×2 ≤ 5` (`60`), dò thẳng `revXX3ByEk` ngay trong `pushBlockSeed` trước khi cắt hạn ngạch để không làm rớt các XX-Cross ngắn `7–10` nước (như XX-Cross 8 nước `F' R' F' L B U2 B F'` ở seed `5008`).
   - Mở rộng theo đúng thứ tự tổng độ dài `len = 1..maxMoves - 3` (`≤ 9`, vì `revXX3` phủ 3 nước cuối) với đánh giá `evalOffsetBlock` xét cả 4 độ lệch `D^0..D^3` để không còn loại XX-Cross Keyhole/pseudo-Cross; giữ sàn số nút xác định **`minNodes = 18.000`** song song ngân sách thời gian (`40 ms`, `fastBeam: 8.000 / 16 ms`).
   - Chọn tối đa `12` ứng viên đa dạng phủ đủ **6 tổ hợp khe** (`Pass 0` khóa 2 ứng viên ngắn nhất, `Pass 1` theo `moves.length + 0.35 * remDist` cho từng tổ hợp khe chưa phủ, `Pass 2` điền phụ); ở beam F2L+LL của riêng `xxcross-1lll`, giữ `perHeadCap = 2` tại `solved = 2` để bảo toàn đa dạng đầu XX-Cross và nới `perHeadCap = ceil(xxCap * 0.45)` tại `solved = 3` để đầu XX-Cross ngắn không bị cắt mất nhánh F2L #3 + skip tự nhiên ngắn hơn (khôi phục đường **26 nước** trên seed `5008` mà không hardcode).
3. **Bảo vệ trọn vẹn mốc dự phòng sau `joinFullRunTurns` trong riêng `xxcross-1lll` (Vòng sửa 1):**
   - Gắn `preserveBoundary: true` cùng kiểm chứng `isGenuineSimultaneousXCross` cho mọi dòng Cross/X-Cross dự phòng và gắn `preserveStart: true` cho mọi dòng OLL dự phòng (`oll1`) lẫn PLL ở cả `best`, `pool` (`live-plan.ts`) và `Cách khác` (`live-alternatives.ts`), ngăn hoàn toàn việc gộp nước làm mất mốc Cross/X-Cross/OLL/PLL (đã tái hiện trên `seed 2005`, `x-check-736207 + z2`, `x-check-736230 + z2`) trong khi vẫn giữ gộp mượt `F2L → F2L` (`joinsNext`). Không chạm `standard`, `xcross-zbll` hay bài lẻ.

#### Thước đo số nước & kết quả A/B ghép cặp cùng máy so với baseline `8367597`
- **Phân biệt rõ 2 thước đo:** **`moveCount`** là tổng số ký hiệu hiển thị sau `joinFullRunTurns` (mỗi ký hiệu tính 1 nước, khớp cách đo baseline `8367597` và giao diện người học thấy); **`countPressMoves`** là HTM chuẩn từ `@rubik/engine` (mỗi nước lát `M/E/S` tính 2 HTM, chênh TB `+0.13` nước trên 140 seeds Đợt 14 do vài công thức 1LLL có nước lát).
- *(Kiểm chứng toàn bộ mốc hiển thị sau `joinFullRunTurns` kể cả nhánh dự phòng Cross/X-Cross/OLL/PLL trên **`140 best + 747 pool = 887`** lộ trình: **`0/887` lỗi mốc**, `0` rò chế độ; cold start Vite SSR `1.263.8 ms → 388.0 ms` trên máy rỗi; mô phỏng máy chậm `budgetMs = 0, minNodes = 18.000` trên `2001..2040` vẫn tìm được **`36/40 (90.0%)`** XX-Cross thật với TB **`3.11`** tổ hợp khe khác nhau/đề; cô lập 20 seeds: `standard` `20/20 valid, 0 leaks, 0 XX, moveCount 68.10 / pressHTM 70.00`, `xcross-zbll` `20/20 valid, 0 leaks, 0 XX, moveCount 36.20 / pressHTM 36.20`.)*

| Tập đo | Phiên bản | XX-Cross thật *(mất mốc)* | 1LLL thật *(+ PLL thuần / skip / 2LLL)* | **Đồng thời XX + 1LLL** | `moveCount` *(chênh)* | `countPressMoves` | `planMs` TB / p95 | Ghép cặp *(ngắn / bằng / dài, max dài)* | Lỗi mốc `best / pool` |
|---|---|---:|---:|---:|---:|---:|---:|---|---:|
| `2001..2040` *(40)* | Baseline `8367597` | 17/40 *(42.5%, 0)* | 36/40 *(2 / 1 / 1)* | 15/40 *(37.5%)* | 36.88 | — | `230.6 / 335.5 ms` | — | — |
| `2001..2040` *(40)* | **Đợt 14 (R1)** | **35/40 *(87.5%, 0)*** | **40/40 *(0 / 0 / 0)*** | **35/40 *(87.5%)*** | **34.67 *(-2.21)*** | **34.77** | `66.4 / 91.1 ms` | `22 / 13 / 5` *(+5)* | **0/40 · 0/218** |
| `5001..5050` *(50)* | Baseline `8367597` | 31/50 *(62.0%, 0)* | 45/50 *(3 / 1 / 1)* | 28/50 *(56.0%)* | 37.06 | — | `254.1 / 471.7 ms` | — | — |
| `5001..5050` *(50)* | **Đợt 14 (R1)** | **47/50 *(94.0%, 0)*** | **47/50 *(0 / 2 / 1)*** | **44/50 *(88.0%)*** | **34.72 *(-2.34)*** | **34.84** | `66.3 / 94.3 ms` | `28 / 10 / 12` *(+2)* | **0/50 · 0/267** |
| `7001..7050` *(50 mới)* | Baseline `8367597` | 29/50 *(58.0%, 0)* | 48/50 *(1 / 0 / 1)* | 28/50 *(56.0%)* | 36.84 | — | `243.0 / 406.0 ms` | — | — |
| `7001..7050` *(50 mới)* | **Đợt 14 (R1)** | **39/50 *(78.0%, 0)*** | **47/50 *(2 / 1 / 0)*** | **37/50 *(74.0%)*** | **34.94 *(-1.90)*** | **35.12** | `63.5 / 107.5 ms` | `26 / 15 / 9` *(+4)* | **0/50 · 0/262** |
| **Tổng 140 seeds** | **Đợt 14 (R1)** | **121/140 *(86.4%, +31.4 pp)*** | **134/140 *(+2 / 3 / 1)*** | **116/140 *(82.9%, +32.1 pp)*** | **34.79 *(-2.14)*** | **34.92** | `65.3 / ~98 ms` | `76 / 38 / 26` *(+5)* | **0/140 · 0/747** |

- **Kiểm thử & Preview:** mở rộng test hồi quy xác định trong [`apps/web/test/coach-xxcross-search.test.ts`](../apps/web/test/coach-xxcross-search.test.ts) (bảo vệ mốc dự phòng Cross/X-Cross/OLL/PLL trên `seed 2005`, `x-check-736207 + z2`, `x-check-736230 + z2` cho cả `best`, `pool`, `Cách khác` trong khi giữ gộp `F2L → F2L`; khôi phục XX-Cross 8 nước & đường skip tự nhiên 26 nước trên `seed 5008`; ổn định máy chậm `budgetMs = 0`, Keyhole lệch `D` qua `z2/x/y`) và fixture chọn động trên seed `2039` trong [`apps/web/test/coach-shorter-choice.test.ts`](../apps/web/test/coach-shorter-choice.test.ts). `git diff --check`, `check:ui` (16 paths, 0 warnings), `lint`, `typecheck` (5 workspaces), `build`, Vitest (`VITEST_MAX_WORKERS=2`, **43/43 files, 270/270 tests PASS**), Chrome E2E `--repeat-each=2` (**12/12 PASS, 0 flake**). Ảnh Preview trực quan trên seed `2001` (desktop `1280×800` & mobile `390×844`, 0 lỗi console, 0 tràn ngang) hiện rõ 4 dòng gọn `XX-Cross (9) → F2L 4 (4) → F2L 20 (10) → OLL 40 · 1LLL (14)`.

#### Giới hạn còn lại & kế hoạch tiếp theo sau Đợt 14
- **Các ca chưa tìm thấy XX-Cross ≤12 nước (`19/140 = 13.6%`) và một số ca dài nhẹ hơn baseline (`26/140`, max `+5`):** sau vòng sửa 1 đã giảm mạnh đuôi dài từ `max +11` (seed `5008` về đúng `26` nước với XX-Cross 8 nước + skip tự nhiên) xuống `max +5`; vẫn còn `19/140` đề chưa có XX-Cross ≤12 nước trong ngân sách thực (hoặc gặp tuyến non-XX ngắn hơn) và `1/140` ca fallback 2LLL. Mở rộng độ sâu tra ngược `revXX` hoặc kho `1LLL` (hiện `2.316` trạng thái trong `ll-advanced.ts`) sẽ tiếp tục giảm số nước ở Đợt 15.
- **Đo trên điện thoại yếu:** `planMs` (`63–108 ms` trên máy phát triển rỗi, trước đó có thể lên `355–720 ms` khi CPU bận nặng) và `coldStartMs` chưa đo trực tiếp trên điện thoại cấu hình thấp.


### 5.16. Đã làm (Đợt 15 — Phủ trọn 100% 3.894 thế 1LLL thật (61.920 trạng thái) cho `xxcross-1lll`, nhánh `feat/coach-onelll-coverage`)
Kiểm tra độc lập toàn bộ không gian **62.208 trạng thái LL sau F2L** (sinh BFS bằng `{U, Sune, F R U R' U' F', T-perm, Ua}`: `288` trạng thái PLL/AUF/skip + **`61.920`** trạng thái non-PLL chia thành **`3.894`** nhóm chuẩn ngoài PLL) trên `main @ 352d8d5` phát hiện 3 lỗ hổng cấu trúc trong `ll-advanced.ts`:
- `findOneLLL` cũ chỉ khớp **`2.316 / 61.920` (`3,74%`)**, trong đó có **`544`** trạng thái chứa tiền tố giải lại F2L giữa lõi (`mid-core F2L`, nối 2 công thức) và **`4`** trạng thái từng xong OLL trước khi hết lõi (`mid-core OLL`).
- `fullLLKey(cube, ring, turn)` vừa xoay màu tâm bên vừa dịch vị trí hàng theo `turn` (nhầm phép xoay `y` với `pre-AUF` giống lỗi cũ ZBLL).
- `fullLLKey` cũ chỉ mã hóa 12 sticker vòng bên nên làm trùng 12 hoán vị cạnh ở nhóm **Dot OLL** (4 cạnh lật ngược màu, rút 62.208 trạng thái xuống còn 55.080 khóa).

#### Cải tiến triển khai ([`onelll-bank.ts`](../apps/web/src/coach/onelll-bank.ts), [`ll-advanced.ts`](../apps/web/src/coach/ll-advanced.ts), [`live-plan.ts`](../apps/web/src/coach/live-plan.ts), [`live-alternatives.ts`](../apps/web/src/coach/live-alternatives.ts))
1. **Bộ tìm kiếm MITM ngoại tuyến trên khóa F2L 60-bit & kho 1.198 generator liền khối ([`onelll-bank.ts`](../apps/web/src/coach/onelll-bank.ts)):**
   - Tự sinh hoàn toàn ngoại tuyến bằng `@rubik/engine` (không chép kho ngoài, không thêm dependency hay backend) qua meet-in-the-middle trên 12 mảnh F2L (mọi đường đi đều bỏ tiền tố `U` và cấm quay lại trạng thái F2L-solved ở giữa, chứng minh tuyệt đối 0 `mid-core F2L` và 0 `mid-core OLL`).
   - Nén theo đối xứng `{id, LR-mirror, inverse, LR-inverse}` thành **1.198 generator thuần mặt ngoài `<R, U, F, L, D, B>`** (`16,05 KiB` mã hóa 1 byte/nước, chỉ có trong Web Worker): lõi **`6–17` HTM**, trung bình lõi **`12,622` HTM** (`3.880/3.894 = 99,64%` lõi `≤ 15`, `3.889/3.894 = 99,87%` lõi `≤ 16`, chỉ 5 thế Dot/lật 2 cạnh khó nhất cần lõi `17` thuần `<R, U, F>`), **`0` nước lát/rộng/xoay khối** (`moveCount === countPressMoves` 100%, hỗ trợ mũi tên 3D ở mọi nước đi).
   - Giải quyết dứt điểm lỗi khóa Dot OLL và `fullLLKey/turn`: mã hóa 12 byte gồm 8 góc vòng bên (`0..4`) + 4 cạnh kết hợp mặt trên (`0..3` đúng chiều, `4..7` lật ngược mang màu trên mặt `U`) nén thành **số nguyên SMI 31-bit không cấp phát chuỗi** (`[0, 1.599.999.999]`), tách bạch hoàn toàn `rot` (`y`), `pre` (`pre-AUF`) và `post` (`post-AUF`), tra `64` căn `(rot × pre × post)` và xác minh trực tiếp trên bảng hoán vị kéo 54 sticker + gán đúng ID OLL thực (`OLL 1`..`OLL 57` theo 12-bit mask từ `LL_CASES`, tuyệt đối không gắn nhãn `ZBLL`).
2. **Thống nhất chốt `isGenuineSingleOneLLL` & bảo vệ skip tự nhiên ([`onelll-bank.ts`](../apps/web/src/coach/onelll-bank.ts), [`ll-advanced.ts`](../apps/web/src/coach/ll-advanced.ts), [`live-plan.ts`](../apps/web/src/coach/live-plan.ts), [`live-alternatives.ts`](../apps/web/src/coach/live-alternatives.ts)):**
   - Cập nhật guard riêng của chế độ `xxcross-1lll` từ trần cứng `<= 16` sang **`isGenuineSingleOneLLL(cube, moves)`** với **`MAX_ONELLL_CORE_MOVES = 17`**, **`MAX_ONELLL_TOTAL_MOVES = 19`** (`17 + 2 AUF`, trong ngưỡng `<= 18 + 2 AUF` cho thế khó; thực tế toàn bộ `61.920` trạng thái đạt tối đa **`18` HTM** tổng gồm AUF, TB **`13,364` HTM**): bắt buộc `f2lSolved && !ollSolved` ở đầu, cấm tuyệt đối mọi tiền tố giữa lõi giải lại `f2lSolved` hoặc `ollSolved`, và giải trọn `Cube.isSolved()`. Áp dụng đồng nhất trong `verifyCandidateRoute`, `nextRow`, `buildFocusedPool`, `buildLiveAlternatives` và test hồi quy.
   - Bỏ vòng dựng `oneLLLBank` chậm cũ trong `getOLLBank()` của `ll-advanced.ts` (ủy quyền sang `onelll-bank.ts`, giữ nguyên `findOLLVariants` / `findStandardOLLVariants` / `findPLLVariants` cho các chế độ khác). Trong `scoreRoute` của riêng `xxcross-1lll`, cho **skip tự nhiên / AUF thuần** cùng mức ưu tiên với 1LLL để một đường 1LLL dài hơn không bao giờ đè đường skip tự nhiên ngắn hơn.

#### Kiểm chứng vét cạn 62.208 trạng thái LL & 24 góc cầm
- **BFS toàn bộ `62.208` trạng thái LL:** loại **`288 / 288`** trạng thái PLL/AUF/skip (`0` rò nhãn), giải trọn **`61.920 / 61.920` (`100,0000%`)** trạng thái non-PLL (**`3.894 / 3.894`** nhóm chuẩn, đủ cả **`57 / 57`** ID `OLL 1..57`, `0` sai ID, `0` nhãn ZBLL), **`61.920 / 61.920`** vượt qua `isGenuineSingleOneLLL` (`0` mid-core F2L, `0` mid-core OLL, `0` sai HTM), lõi TB `12,622` / max `17`, tổng kèm AUF TB `13,364` / max `18`, cold start `findOneLLL` `34,43 ms`, truy vấn TB `0,077 ms`, kiểm chứng đủ **24 góc cầm** trên cả 57 OLL đạt **`1.368 / 1.368` (`100%`)**.

#### Kết quả A/B ghép cặp cùng máy so với `main @ 352d8d5` (190 seeds: 3 tập cũ + 50 seeds mới `9001..9050`)
*(Đo cùng máy phát triển Windows bằng cùng harness Vite SSR trên worktree `main @ 352d8d5` và `feat/coach-onelll-coverage`, kiểm chứng sau `joinFullRunTurns` trên toàn bộ `190` tuyến `best` + `1.128` tuyến `pool` = `1.318` lộ trình: **`0 / 1.318` lỗi mốc**, `0` rò chế độ. Kích thước bundle `live-worker`: bản nén thư viện `156,66 → 175,79 KiB` (`+19,13 KiB` thô / `+10,60 KiB` gzip); file dist thực tế `dist/assets/live-worker-C5OHzpFt.js` = **`140,69 kB`** (`137,39 KiB` / `~45,4 KiB` gzip), `learn.js` giữ nguyên `153,63 kB`. Cold start `buildLivePlanWithAlts` giảm mạnh từ **`1.088,4 ms` → `397,7 ms`** (`-63,5%`). Cô lập chế độ trên 20 seeds: `standard` giữ nguyên `20/20 valid, 0 leaks, 0 XX, moveCount 68,10 / HTM 70,00`; `xcross-zbll` giữ nguyên `20/20 valid, 0 leaks, 0 XX, moveCount 36,20 / HTM 36,20`.)*

| Tập đo | Phiên bản | XX-Cross thật *(mất mốc)* | 1LLL thật *(khai báo → đạt genuine, + PLL / skip / 2LLL)* | **Đồng thời XX + 1LLL thật** | `moveCount` *(chênh)* | `countPressMoves` HTM *(chênh)* | Warm `planMs` TB / p95 | Ghép cặp `mc` *(ngắn / bằng / dài, max)* | Ghép cặp HTM *(ngắn / bằng / dài, max)* | Lỗi mốc `best / pool` |
|---|---|---:|---:|---:|---:|---:|---:|---|---|---:|
| `2001..2040` *(40)* | `main @ 352d8d5` | 35/40 *(0)* | 40 → 38 *(+0 / 0 / 0)* | 33/40 *(82,5%)* | 34,67 | 34,77 | `201,8 / 268,9 ms` | — | — | 0/40 · 0/217 |
| `2001..2040` *(40)* | **Đợt 15** | **35/40 *(0)*** | **40 → 40 *(+0 / 0 / 0)*** | **35/40 *(87,5%)*** | **32,40 *(-2,27)*** | **32,40 *(-2,38)*** | `160,9 / 336,8 ms` | `30 / 9 / 1` *(+1)* | **`30 / 10 / 0` *(+0)*** | **0/40 · 0/232** |
| `5001..5050` *(50)* | `main @ 352d8d5` | 47/50 *(0)* | 47 → 42 *(+0 / 2 / 1)* | 40/50 *(80,0%)* | 34,72 | 34,84 | `188,9 / 240,1 ms` | — | — | 0/50 · 0/265 |
| `5001..5050` *(50)* | **Đợt 15** | **47/50 *(0)*** | **48 → 48 *(+0 / 2 / 0)*** | **45/50 *(90,0%)*** | **32,52 *(-2,20)*** | **32,52 *(-2,32)*** | `148,1 / 223,2 ms` | **`33 / 17 / 0` *(+0)*** | **`33 / 17 / 0` *(+0)*** | **0/50 · 0/309** |
| `7001..7050` *(50)* | `main @ 352d8d5` | 39/50 *(0)* | 47 → 43 *(+2 / 1 / 0)* | 33/50 *(66,0%)* | 35,12 | 35,30 | `191,5 / 256,4 ms` | — | — | 0/50 · 0/256 |
| `7001..7050` *(50)* | **Đợt 15** | **41/50 *(0)*** | **49 → 49 *(+0 / 1 / 0)*** | **41/50 *(82,0%)*** | **32,58 *(-2,54)*** | **32,58 *(-2,72)*** | `149,0 / 222,8 ms` | `36 / 12 / 2` *(+4)* | `36 / 12 / 2` *(+4)* | **0/50 · 0/279** |
| `9001..9050` *(50 mới)* | `main @ 352d8d5` | 42/50 *(0)* | 48 → 46 *(+0 / 0 / 2)* | 40/50 *(80,0%)* | 35,02 | 35,34 | `175,6 / 234,1 ms` | — | — | 0/50 · 0/267 |
| `9001..9050` *(50 mới)* | **Đợt 15** | **44/50 *(0)*** | **50 → 50 *(+0 / 0 / 0)*** | **44/50 *(88,0%)*** | **32,50 *(-2,52)*** | **32,50 *(-2,84)*** | `153,4 / 279,7 ms` | `31 / 16 / 3` *(+2)* | `31 / 18 / 1` *(+1)* | **0/50 · 0/308** |
| **Tổng 190 seeds** | **`main @ 352d8d5`** | **163/190 *(85,8%)*** | **182 → 169 *(+2 / 3 / 3)*** | **146/190 *(76,8%)*** | **34,89** | **35,08** | **`189,0 / ~250 ms`** | — | — | **0/190 · 0/1.005** |
| **Tổng 190 seeds** | **Đợt 15** | **167/190 *(87,9%, +2,1 pp)*** | **187 → 187 *(+0 / 3 / 0 = 100% thật + skip)*** | **165/190 *(86,8%, +10,0 pp)*** | **32,51 *(-2,39)*** | **32,51 *(-2,57)*** | **`152,4 / ~266 ms`** | **`130 / 54 / 6` *(+4)*** | **`130 / 57 / 3` *(+4)*** | **0/190 · 0/1.128** |

- *(Ghi chú 6 ca `mc` dài hơn nhẹ trên 190 seeds: 3 ca `2016, 9016, 9050` có `dHtm = 0` vì `main` dùng công thức lát `M` tính 2 HTM/nước; 2 ca `7040, 9029` tăng `+1` do nâng từ X-Cross lên XX-Cross + 1LLL; 1 ca `7009` dao động biên ngân sách wall-clock 40 ms của `findXXCrossPlans`.)*
- **Kiểm thử & Preview:** mở rộng [`apps/web/test/coach-xxcross-search.test.ts`](../apps/web/test/coach-xxcross-search.test.ts) (BFS đủ 62.208 trạng thái LL kiểm 61.920 non-PLL + 288 PLL/skip + 57/57 ID OLL + 24 góc cầm + test âm chặn OLL+PLL, Sledgehammer+Sune mid-core F2L, Niklas+Niklas, PLL/AUF/solved + siết `verifyDisplayedMilestones` bằng `isGenuineSingleOneLLL`) và bổ sung seed `2027, 2009` trong [`apps/web/test/coach-shorter-choice.test.ts`](../apps/web/test/coach-shorter-choice.test.ts). Đã chạy `git diff --check`, `npm run check:ui` (16 paths, 0 warnings), `npm run lint` (5 workspace), `npm run typecheck` (5 workspace), `npm run build` (5 workspace), `npm test` (toàn bộ workspace, `@rubik/web` đạt **43/43 files, 271/271 tests PASS**), Chrome E2E `e2e/coach-session.spec.ts --repeat-each=2` (**12/12 PASS, 0 flake**). Đã chụp và kiểm tra trực quan ảnh Preview thật ngoài git từ bản production build (`learn.html?lesson=cfop-xxcross&lang=vi`) trên desktop `1280×800` (`XX-Cross 11 → F2L Multislot 8 → OLL 28 · 1LLL 12 = 31 nước`, 0 lỗi console, 0 tràn ngang) và mobile `390×844` (`XX-Cross 9 → F2L 31 → F2L 19 Sledgehammer → OLL 25 · 1LLL 10 = 32 nước`, 0 lỗi console, 0 tràn ngang).

#### Giới hạn còn lại sau Đợt 15
- **Tối ưu công thái học tốc độ (fingertrick `<R, U, F, L, D>` vs `B`):** 509/3.894 thế 1LLL (13,1%) còn dùng ít nhất 1 nước `B` (đổi lại đạt 100% độ phủ lõi TB `12,62` HTM và 0 nước lát `M/S`); có thể cải thiện dần thành bộ không nước `B` khi cần ưu tiên tốc độ bấm tay hơn HTM tuyệt đối.
- **Độ trễ trên thiết bị di động yếu:** `coldMs` (`397,7 ms`) và warm `planMs` (`148–161 ms` TB, `p95 ~223–337 ms` tùy dao động CPU máy phát triển Windows) chưa đo trực tiếp trên điện thoại cấu hình thấp.


### 5.17. Đã làm (Đợt 16 — Nâng tỷ lệ XX-Cross thật lên 99,3%, bất biến 24 góc cầm và kéo HTM toàn lượt về 31,41 nước, nhánh `feat/coach-xxcross-reach`)
Chẩn đoán độc lập trên **290 scramble phân biệt** (`2001..2040`, `5001..5050`, `7001..7050`, `9001..9050`, `11001..11050` và `50` đề sinh thật từ `generateCFOPRunScramble`) cộng **24 góc cầm** trên `main @ 99ffa59` cho thấy 4 nút thắt cấu trúc làm hụt **`27 / 290` ca `noXX`** và gây lệch kết quả giữa các góc cầm:
- Bảng tra ngược `revXX3` chỉ sâu `3` nước (`3.502` trạng thái), buộc Stage 2 bắc cầu tận `9` nước (`12 - 3`), đồng thời `rev2E1P` dừng ở `d <= 2` (`≤ 5` nước, bỏ lỡ khối `2×2×2` 6 nước).
- Stage 1d chỉ quét `340 / 3.240` trạng thái depth-3 theo điểm `eSum` ở đúng `D^0` (loại các thế lệch `D` / Pseudo-X-Cross), bỏ sót phần lớn XX-Cross `7–8` nước.
- Stage 2 khóa cứng cặp `slotA` từ Stage 1 và cắt nhánh `maxKept < 2 || minADist > 3`, ngăn lối blockbuilding tự do hoặc chuyển cặp slot giữa chừng.
- `getXXCrossTables(crossFace)` dựng riêng 6 bảng theo `crossFace` và phá hòa theo thứ tự mặt `U..B`, làm lạnh khởi tạo lâu hơn (`706,4 ms`) và thiếu bất biến khi xoay khối.

#### Cải tiến triển khai ([`cross-solver.ts`](../apps/web/src/coach/cross-solver.ts), [`live-plan.ts`](../apps/web/src/coach/live-plan.ts))
1. **Chuẩn hóa bất biến 24 góc cầm neo theo màu & bảng tra ngược phẳng độ sâu 4 `revXX4` ([`cross-solver.ts`](../apps/web/src/coach/cross-solver.ts)):**
   - Thêm `buildHoldCanonicalMaps()` ánh xạ mọi góc cầm `(whiteFace, greenFace)` về duy nhất khung chuẩn `z2` (`D = trắng`, `F = lục`), khớp chính xác từng sticker góc/cạnh theo sticker đích canonical rồi ánh xạ chuỗi nước kết quả ngược lại góc cầm người học và xác minh lại trên `Cube` thật qua `isGenuineSimultaneousXXCross(cube, moves)`. Nhờ đó chỉ cần dựng **1 bộ bảng duy nhất** cho cả 24 góc cầm (giảm cold start từ `706,4 ms → 578,5 ms`) và đạt **bất biến 24/24 tuyệt đối** (cùng độ dài XX-Cross ngắn nhất trên cả 24 góc cầm).
   - Nâng bảng tra ngược lên **độ sâu 4 phẳng mở địa chỉ `revXX4`** (`CAP = 524.288`, `186.554` mục, hệ số tải `35,6%`) kèm **bitset lọc sơ bộ `ekBits` `1,06 MB`** (loại `99,6%` trạng thái không khớp chỉ bằng 1 phép kiểm tra bit), mở rộng `rev2E1P` lên đến `6` nước, thay toàn bộ `simplify(string[])` trong vòng lặp nóng bằng rút gọn số nguyên `combineSimplifyIdx()` và nén đường đi beam `pLo/pHi` (không cấp phát mảng nhỏ).
   - Stage 1b quét lá depth-4 trực tiếp qua `ekBits → revXX4` (tìm kiếm gặp nhau ở độ sâu `4 + 4 = 8`, không khẳng định chứng minh tối ưu toàn cục), còn khi `maxMoves ≥ 7` (`maxPrefixLen ≥ 3`) mới chấm điểm các trạng thái depth-3 theo heuristic 2-cặp tốt nhất qua đủ **4 độ lệch `D^0..D^3`** cùng cận dưới hợp lệ `evLB = max(e0d..e3d, b2)` (không cắt nhầm XX-Cross `≤ 12` nước), gieo top `210` hạt giống blockbuilding tự do vào `layers[3]` và dò depth-4 vào `rev3E1P` (mở khóa khối `3E1P` 7 nước khi `maxPrefixLen ≥ 7`). Khi `maxMoves = 6` (`maxPrefixLen = 2`), bỏ qua an toàn bước gieo `layers[3]` để không truy cập ngoài biên mảng.
   - Stage 2 chạy beam thống nhất không khóa `slotA` tới `maxMoves - 4 = 8` nước gặp `revXX4` (`8 + 4 = 12`), nâng sàn máy chậm `minNodes = 26.000` (và `layerWidth = 270` khi chưa có XX-Cross, thu về `190` ngay khi đã tìm thấy) để ngay cả khi `budgetMs = 0` vẫn duyệt trọn tới tầng 12 nước.
2. **Bảo toàn đa dạng tầng F2L cuối cho riêng `xxcross-1lll` ([`live-plan.ts`](../apps/web/src/coach/live-plan.ts)):**
   - Khi `findXXCrossPlans` tìm được nhiều đầu XX-Cross ngắn đồng thời, tầng `solved = 3` cũ (`capWidth = 60, xxCap = 38`) dễ làm mất nhánh dẫn tới LL-skip hoặc 1LLL ngắn hơn (như đường 26 nước LL-skip của seed `5008`). Riêng khi `profile === 'xxcross-1lll' && request.full && !options?.fastBeam`, nâng `capWidth` tại `solved = 3` lên `80`, đặt `xxCap = ceil(capWidth * 0,72)` với `perHeadCap = ceil(xxCap * 0,35)` tại `solved = 3` và giữ nguyên hoàn toàn `scoreRoute` (không ép XX-Cross khi X-Cross/Cross ngắn hơn hẳn, ví dụ seed `2008` vẫn giữ X-Cross `29` nước). **Không chạm 1 dòng nào tới `standard`, `xcross-zbll`, `packages/engine` hay backend.**

#### Kết quả A/B ghép cặp cùng máy so với `main @ 99ffa59` (290 scramble phân biệt + 24 góc cầm = 314 lượt)
*(Đo cùng máy phát triển Windows bằng cùng harness Vite SSR trên `main @ 99ffa59` và `feat/coach-xxcross-reach`, xác minh toàn bộ mốc hiển thị sau `joinFullRunTurns` trên **`314` tuyến `best` + `2.088` tuyến `pool` = `2.402` lộ trình**: **`0 / 2.402` lỗi mốc**, `0` rò chế độ. Kích thước dist cuối sau vòng sửa 1: `dist/assets/live-worker-FOzcdDX5.js` = **`144,00 kB`** (`144.009 B`, gzip **`47,16 KiB`**, tăng **`+3,31 kB` thô / `+1,8 KiB` gzip** so với `140,69 kB` ở Đợt 15); `learn.js` giữ nguyên **`153,63 kB`**. Cold start giảm **`706,4 ms → 578,5 ms`** (`-18,1%`). Mô phỏng máy chậm `budgetMs = 0, minNodes = 18.000` trên `2001..2040`: tăng từ **`36/40` (`avgMasks 3,11`) → `40/40` (`avgMasks 3,85`)**. Cô lập chế độ trên 20 seeds: `standard` giữ nguyên `20/20 valid, 0 leaks, 0 XX, moveCount 68,10 / HTM 70,00`; `xcross-zbll` giữ nguyên `20/20 valid, 0 leaks, 0 XX, moveCount 36,15 / HTM 36,15`.)*

| Tập đo | Phiên bản | XX-Cross thật `≤12` *(noXX / beaten)* | 1LLL thật *(+ skip tự nhiên)* | **Đồng thời XX + 1LLL** | `moveCount` = `countPressMoves` HTM *(chênh)* | Warm `planMs` TB / p95 | Ghép cặp HTM *(ngắn / bằng / dài)* | Lỗi mốc `best / pool` |
|---|---|---:|---:|---:|---:|---:|---|---:|
| `2001..2040` *(40)* | `main @ 99ffa59` | 35/40 *(87,5% · 4 / 1)* | 40 *(0)* | 35/40 *(87,5%)* | 32,42 | `236,8 / 449,2 ms` | — | 0/40 · 0/229 |
| `2001..2040` *(40)* | **Đợt 16** | **39/40 *(97,5% · 0 / 1)*** | **40 *(0)*** | **39/40 *(97,5%)*** | **31,52 *(-0,90)*** | **`187,1 / 260,6 ms`** | **`20 / 13 / 7`** | **0/40 · 0/268** |
| `5001..5050` *(50)* | `main @ 99ffa59` | 47/50 *(94,0% · 3 / 0)* | 48 *(2)* | 45/50 *(90,0%)* | 32,64 | `191,3 / 397,5 ms` | — | 0/50 · 0/309 |
| `5001..5050` *(50)* | **Đợt 16** | **50/50 *(100,0% · 0 / 0)*** | **48 *(2)*** | **48/50 *(96,0%)*** | **31,24 *(-1,40)*** | **`180,8 / 272,6 ms`** | **`29 / 15 / 6`** | **0/50 · 0/344** |
| `7001..7050` *(50)* | `main @ 99ffa59` | 41/50 *(82,0% · 8 / 1)* | 49 *(1)* | 41/50 *(82,0%)* | 32,40 | `164,9 / 319,8 ms` | — | 0/50 · 0/280 |
| `7001..7050` *(50)* | **Đợt 16** | **50/50 *(100,0% · 0 / 0)*** | **47 *(3)*** | **47/50 *(94,0%)*** | **31,28 *(-1,12)*** | **`196,1 / 316,4 ms`** | **`25 / 16 / 9`** | **0/50 · 0/332** |
| `9001..9050` *(50)* | `main @ 99ffa59` | 44/50 *(88,0% · 5 / 1)* | 50 *(0)* | 44/50 *(88,0%)* | 32,52 | `153,2 / 247,9 ms` | — | 0/50 · 0/305 |
| `9001..9050` *(50)* | **Đợt 16** | **49/50 *(98,0% · 1 / 0)*** | **49 *(1)*** | **48/50 *(96,0%)*** | **31,36 *(-1,16)*** | `179,7 / 293,6 ms` | **`25 / 18 / 7`** | **0/50 · 0/344** |
| `11001..11050` *(50 mới)* | `main @ 99ffa59` | 46/50 *(92,0% · 3 / 1)* | 49 *(1)* | 45/50 *(90,0%)* | 32,68 | `153,1 / 231,6 ms` | — | 0/50 · 0/311 |
| `11001..11050` *(50 mới)* | **Đợt 16** | **50/50 *(100,0% · 0 / 0)*** | **49 *(1)*** | **49/50 *(98,0%)*** | **31,54 *(-1,14)*** | `174,2 / 248,6 ms` | **`24 / 13 / 13`** | **0/50 · 0/349** |
| `app-cfop-50` *(50 đề app)* | `main @ 99ffa59` | 45/50 *(90,0% · 4 / 1)* | 49 *(1)* | 44/50 *(88,0%)* | 33,00 | `138,7 / 204,5 ms` | — | 0/50 · 0/301 |
| `app-cfop-50` *(50 đề app)* | **Đợt 16** | **50/50 *(100,0% · 0 / 0)*** | **50 *(0)*** | **50/50 *(100,0%)*** | **31,54 *(-1,46)*** | `188,8 / 272,2 ms` | **`31 / 10 / 9`** | **0/50 · 0/349** |
| **Tổng 290 đề phân biệt** | **`main @ 99ffa59`** | **258/290 *(89,0% · 27 / 5)*** | **285 *(+5 skip)*** | **254/290 *(87,6%)*** | **32,62** | **p95 gộp `312,0 ms`** | — | **0/290 · 0/1.735** |
| **Tổng 290 đề phân biệt** | **Đợt 16** | **288/290 *(99,3% · 1 / 1, +10,3 pp)*** | **283 *(+7 skip = 100%)*** | **281/290 *(96,9%, +9,3 pp)*** | **31,41 *(-1,21)*** | **p95 gộp `277,2 ms` *(-11,2%)*** | **`154 / 85 / 51`** | **0/290 · 0/1.986** |
| `holds-24` *(`cfop-hold-1`)* | `main @ 99ffa59` | 24/24 *(100%)* | 24 *(0)* | 24/24 *(100%)* | 33,00 | `191,7 / 263,2 ms` | — | 0/24 · 0/137 |
| `holds-24` *(`cfop-hold-1`)* | **Đợt 16** | **24/24 *(100%)*** | **24 *(0)*** | **24/24 *(100%)*** | **32,00 *(-1,00)*** *(đồng nhất 24/24)* | `226,4 / 301,2 ms` | **`24 / 0 / 0`** | **0/24 · 0/102** |

- *(Ghi chú 2 ca không dùng XX-Cross trên toàn bộ 290 scramble: `seed 2008` có 5 XX-Cross thật `≥ 9` nước nhưng nhánh X-Cross 8 nước thắng tự nhiên với tổng `29` nước nên không ép XX-Cross; `seed 9014` là ca `noXX` duy nhất còn lại không có XX-Cross trong ngân sách tìm `≤ 12` nước. Kiểm tra bất biến 24 góc cầm trên cả 5 scramble biên từng thiếu XX ở `main` gồm `2011, 2012, 2014, 2032, 7038` đều đạt **24/24** với cùng đúng 1 độ dài ngắn nhất.)*
- **Kiểm thử & Preview:** bổ sung test hồi quy xác định trong [`apps/web/test/coach-xxcross-search.test.ts`](../apps/web/test/coach-xxcross-search.test.ts) (bất biến 24 góc cầm trên `2014, 2032`, cứu đủ 4 ca `noXX` cũ `2011, 2012, 2014, 2032` dưới sàn máy chậm `budgetMs = 0`, bảo toàn mốc `best`/`pool`/`Cách khác`, xác minh `seed 2008` không bị ép XX-Cross khi X-Cross `≤ 29` nước ngắn hơn hẳn, và vòng sửa 1: kiểm đủ giới hạn `maxMoves = 6..12`, chặn lỗi `layers[3]` trên state `D R`, kiểm tra `budgetMs = 0 / minNodes = 0` qua đủ 24 góc cầm); cập nhật kiểm tra biên bảo vệ mốc `joinFullRunTurns` trong [`apps/web/test/coach-live-plan.test.ts`](../apps/web/test/coach-live-plan.test.ts) cho khớp hợp đồng bảo vệ `XX-Cross`/`1LLL`. Xác minh đủ sau vòng sửa 1: `git diff --check`, `npm run check:ui` (15 paths, 0 warnings), `npm run lint` (5 workspace), `npm run typecheck` (5 workspace), `npm run build` (5 workspace), `VITEST_MAX_WORKERS=2 npm test` (toàn bộ 5 workspace + `pack-vercel.test.mjs`, `@rubik/web` đạt **43/43 files, 274/274 tests PASS**), Chrome E2E `e2e/coach-session.spec.ts --repeat-each=2` (**12/12 PASS trong 51,2 s, 0 flake**). Ảnh Preview thực tế chụp ngoài git trên production build (`learn.html?lesson=cfop-xxcross&lang=vi`, `scrollY = 0` không cuộn, 0 lỗi console/page, 0 tràn ngang): desktop `1280×800` hiển thị `XX-Cross (9) → F2L 4 · BR (4) → F2L 10 · FL (7) → OLL 30 · Bất đối xứng · 1LLL (11) = 31 nước`; mobile `390×844` hiển thị `XX-Cross (11) → F2L 34 · FL · Keyhole (6) → F2L 2 · BR (3) → OLL 12 · Tia chớp · 1LLL (12) = 32 nước`.

#### Giới hạn còn lại sau Đợt 16
- **Ca hiếm `noXX` (`1 / 290 = 0,3%`, seed `9014`):** vẫn tồn tại rất ít scramble cần độ sâu `> 12` nước hoặc không lọt ngưỡng beam `≤ 12` trong ngân sách thời gian thực; những ca này hạ về X-Cross/Cross + 1LLL hợp lệ, không bao giờ nối giả Cross tuần tự.
- **Một vài ca heuristic dài hơn nhẹ so với baseline (`51 / 290`, trong đó `5` ca `+4..+6` HTM như `2017: 27 → 33`):** do beam F2L+LL mang tính heuristic khi chọn giữa nhiều đầu XX-Cross mới và các tổ hợp khe khác nhau (đổi lại `154 / 290` ngắn hơn, tổng trung bình giảm `-1,21` HTM).
- **Thiết bị di động cấu hình thấp:** bảng `revXX4` + `ekBits` dùng thêm ~`7,4 MB` RAM trong Web Worker (1 lần duy nhất cho cả 24 góc cầm) và `coldMs` (`578,5 ms`) / warm p95 (`277,2 ms` gộp) mới đo trên máy phát triển Windows, chưa đo thực tế trên điện thoại RAM/CPU thấp.


### 5.18. Đã làm (Đợt 17 — Khôi phục các đường XX-Cross ngắn, kéo HTM toàn lượt dưới 31 nước và cắt mạnh độ trễ warm/p95, nhánh `feat/coach-xxcross-compact`)
Chẩn đoán độc lập trên `main @ 5a359fa` cùng V8 CPU profiler chỉ ra 3 nguyên nhân gốc của cả các đường ngắn bị rơi (`2017: 27 → 33`, `2018: 30 → 33`, `x-check-736271: 29 → 35`, `x-check-942166: 29 skip → 34`), 3 ca `noXX` hiếm (`9014`, `x-check-736246`, `x-check-968416`), lẫn độ trễ warm/p95 tăng ở Đợt 16:
- Stage 1b chỉ dò `rev3E1P` trên `topD3 = 210` nút (~6,5% lá depth-4), bỏ sót nhiều khối `3E1P` 7 nước (trong đó có `U' B' L F' L D' R2` dẫn tới đường 10 nước `27` HTM của `2017` và `R2 F' L' F2 U' L F2` dẫn tới đường 12 nước `29` skip của `x-check-942166`).
- Khóa chống trùng `dKey = (ek * 2916 + pkA) * 6 + evBucket` chỉ dựa trên cặp đầu `slotA` làm ghi đè trạng thái của cặp `slotB`; tầng lá `len = 7` dùng chung chiều rộng nhỏ với các tầng nội dù không cần `evalState` hay ghi `nextLayer`; phạt lệch `D` cố định `0,75` đẩy rớt các thế Keyhole lệch `D`.
- V8 CPU profiler cho thấy `recognizeF2L` (tạo chuỗi `colorKey(sort().join(''))` và `Map<string>` mỗi lần gọi) chiếm tới **`16,1%` tổng CPU**, `composeMoves` trong `pushVerified` của `f2l-solver.ts` cấp phát mảng 54 phần tử cho từng ứng viên, `winter-variation.ts` clone khối 3 lần và tính `recognizeOLL` kể cả khi không khớp bảng, còn `live-plan.ts` vẫn bung rộng `layers[0..1]` (`7 + 28` trạng thái Cross/X-Cross) dù đã có nhiều đầu XX-Cross mạnh.

#### Cải tiến triển khai ([`cross-solver.ts`](../apps/web/src/coach/cross-solver.ts), [`live-plan.ts`](../apps/web/src/coach/live-plan.ts), [`f2l-recognition.ts`](../apps/web/src/coach/f2l-recognition.ts), [`f2l-solver.ts`](../apps/web/src/coach/f2l-solver.ts), [`winter-variation.ts`](../apps/web/src/coach/winter-variation.ts))
1. **Bitset `e3Bits` `77 KB` quét đủ depth-4 `rev3E1P`, khóa 49-bit đủ 2 slot, tầng lá rộng & tìm sâu có điều kiện ([`cross-solver.ts`](../apps/web/src/coach/cross-solver.ts)):**
   - Thêm bitset phẳng `e3Bits` (`4 × 19.683 B ≈ 77 KB`, nằm gọn trong L2 cache) lọc sơ bộ `O(1)` cho `rev3E1P` ngay trong vòng quét depth-4 của Stage 1b (bỏ vòng lặp `topD3` thứ hai, mở khóa toàn bộ khối `3E1P` 7 nước khi `maxPrefixLen ≥ 7`).
   - Nâng khóa chống trùng beam lên số nguyên **49-bit không va chạm cho đủ cả 2 slot**: `((ek * 2916 + pkA) * 2916 + pkB) * 6 + bk` (`≤ 4,34 × 10^14 ≪ Number.MAX_SAFE_INTEGER`), giảm phạt lệch `D` cho thế Keyhole đang giữ 1 cặp (`0,75 → 0,35` khi `b1 === 0`, `0,65` khi khác), và tận dụng tầng lá `nextLen === maxPrefixLen` không cần `evalState`/`nextLayer` để nới riêng chiều rộng tầng lá lên `380–440` (đồng thời thu gọn `wEmpty = 225, wFound = 175` ở các tầng nội để giữ `slowCpu` đạt `40/40`).
   - Thêm lượt tìm sâu có điều kiện **chỉ khi `foundXX.size === 0`** (`0 ms` chi phí trên >99% đề thường) trên tập nút chưa bung (`expandedNodes`) trong phạm vi `deadline`, và nới trọng số `remDist` (`0,35 → 0,42`) + `Pass 0` (`3` ứng viên ngắn nhất) / `Pass 2` (`≤ 4/mask`) khi chọn ứng viên XX-Cross.
2. **Tối ưu tốc độ thuần không cấp phát & tinh gọn beam riêng cho `xxcross-1lll` ([`f2l-recognition.ts`](../apps/web/src/coach/f2l-recognition.ts), [`f2l-solver.ts`](../apps/web/src/coach/f2l-solver.ts), [`winter-variation.ts`](../apps/web/src/coach/winter-variation.ts), [`live-plan.ts`](../apps/web/src/coach/live-plan.ts)):**
   - [`f2l-recognition.ts`](../apps/web/src/coach/f2l-recognition.ts): thay `colorKey(sort().join(''))`, `new Map<string>`, `new Set(centers)` bằng bảng đánh dấu tĩnh `Uint32Array`/`Uint8Array` khóa nguyên `0..215` (góc) và `0..35` (cạnh), giữ nguyên 100% chữ ký API, định dạng `id` và mọi kiểm tra `RangeError`.
   - [`f2l-solver.ts`](../apps/web/src/coach/f2l-solver.ts): thay `composeMoves(54)` trong `pushVerified` bằng dò trực tiếp 2 sticker mục tiêu + 8..14 sticker cần giữ (không cấp phát `Uint16Array(54)`).
   - [`winter-variation.ts`](../apps/web/src/coach/winter-variation.ts): tái dùng 1 bản `cube.clone()` xoay `topName` cho `u = 1..3` và chỉ gọi `recognizeOLL` cho cờ `isTrueWV` khi có mục khớp bảng.
   - [`live-plan.ts`](../apps/web/src/coach/live-plan.ts) *(chỉ nhánh `profile === 'xxcross-1lll'`, không thay đổi hành vi `standard` hay `xcross-zbll`)*: khi đã có `≥ 3` đầu XX-Cross thật (`hasStrongXX`), thu gọn tầng thừa `solved = 0` (`7 → 2`), `solved = 1` (`28 → 8`, vẫn giữ trọn X-Cross mạnh như `seed 2008`), `solved = 2` (`38 → 32`, `xxCap = 24`) và `solved = 3` (`80 → 64`, `xxCap = 54`, `perHeadCap = ceil(xxCap * 0,44)`), đồng thời ưu tiên nhẹ nhánh đi từ đầu XX-Cross ngắn hơn (`+0,35 × headLen`) tại `solved = 3` để bảo toàn nhánh LL-skip ngắn (như `5008 = 26` nước trên mọi góc cầm).

#### Kết quả A/B ghép cặp xen kẽ cùng tiến trình (`git show 5a359fa` + Vite in-memory, 377 lượt)
*(Đo xen kẽ A-B / B-A từng scramble trong cùng tiến trình để triệt tiêu nhiễu xung CPU trên **340 đề phân biệt** gồm 5 bộ cũ, bộ app và bộ kín mới `13001..13050`, cộng `24` góc cầm `cfop-hold-1` và `13` ca trọng điểm `spotlight`. Xác minh mốc sau `joinFullRunTurns` trên **`377` tuyến `best` + `2.665` tuyến `pool` = `3.042` lộ trình**: **`0 / 3.042` lỗi mốc**, `0` rò chế độ. Kích thước dist: `live-worker--36e6rY3.js` = **`146,06 kB`** (`146.068 B`, gzip **`47,84 KiB`**, `+2,06 kB` thô / `+0,68 KiB` gzip so với Đợt 16), `learn.js` = `154,80 kB` (`+0,53 kB` gzip). Bộ nhớ `arrayBuffers`: `7,00 → 7,07 MB` (`+0,07 MB` cho `e3Bits`). Cold start tiến trình độc lập giảm `214,7 → 196,1 ms` (`-8,7%`). Máy chậm `budgetMs = 0, minNodes = 18.000` trên `2001..2040`: giữ **`40/40`** và tăng độ đa dạng tổ hợp khe **`3,85 → 4,55`** (`+18,2%`). Cô lập 20 seeds: `standard` giữ nguyên `20/20 valid, 0 leaks, 0 XX, 68,10 / 70,00`; `xcross-zbll` giữ nguyên `20/20 valid, 0 leaks, 0 XX, 36,20 / 36,20`.)*

| Tập đo | XX-Cross thật `≤12` *(5a359fa → Đợt 17)* | Đồng thời XX + 1LLL *(+ skip)* | `moveCount` = `countPressMoves` HTM *(chênh)* | Ghép cặp HTM *(ngắn / bằng / dài, max)* | Warm `planMs` TB *(5a359fa → Đợt 17)* | Warm `p95` *(5a359fa → Đợt 17)* | Lỗi mốc `best / pool` |
|---|---:|---:|---:|---|---:|---:|---:|
| `2001..2040` *(40)* | 39/40 → **39/40** *(97,5%)* | 39 *(0)* | 31,52 → **31,27 *(-0,25)*** | `8 / 26 / 6` *(+2)* | 221,7 → **167,0 ms** | 378,0 → 407,7 ms | **0/40 · 0/282** |
| `5001..5050` *(50)* | 50/50 → **50/50** *(100%)* | 49 *(+1)* | 31,24 → **30,70 *(-0,54)*** | `17 / 29 / 4` *(+5)* | 193,5 → **141,6 ms** | 305,3 → **227,3 ms** | **0/50 · 0/358** |
| `7001..7050` *(50)* | 50/50 → **50/50** *(100%)* | 49 *(+1)* | 31,28 → **30,66 *(-0,62)*** | `18 / 29 / 3` *(+2)* | 204,4 → **137,6 ms** | 312,0 → **206,2 ms** | **0/50 · 0/353** |
| `9001..9050` *(50)* | 49/50 → **50/50** *(100%)* | 50 *(0)* | 31,36 → **30,84 *(-0,52)*** | `14 / 32 / 4` *(+4)* | 177,6 → **137,4 ms** | 284,4 → **259,9 ms** | **0/50 · 0/358** |
| `11001..11050` *(50)* | 50/50 → **50/50** *(100%)* | 49 *(+1)* | 31,54 → **31,12 *(-0,42)*** | `16 / 30 / 4` *(+4)* | 183,5 → **127,5 ms** | 250,6 → **177,5 ms** | **0/50 · 0/375** |
| `13001..13050` *(50 kín mới)* | 50/50 → **50/50** *(100%)* | 50 *(0)* | 31,08 → **30,96 *(-0,12)*** | `10 / 34 / 6` *(+5)* | 193,1 → **130,2 ms** | 263,3 → **174,8 ms** | **0/50 · 0/349** |
| `app-cfop-50` *(50 đề app)* | 50/50 → **50/50** *(100%)* | 49 *(+1)* | 31,54 → **30,94 *(-0,60)*** | `13 / 29 / 8` *(+4)* | 180,8 → **125,2 ms** | 235,5 → **185,6 ms** | **0/50 · 0/347** |
| **Tổng 340 đề phân biệt** | **338/340 → 339/340 *(99,7%, 0 noXX)*** | **335 *(+4 skip)*** | **31,36 → 30,92 *(-0,44)*** | **`96 / 209 / 35` *(5 ca ≥+4, max +5)*** | **192,7 → 137,2 ms *(-28,8%)*** | **297,9 → 225,6 ms *(-24,3%)*** | **0/340 · 0/2.422** |
| `holds-24` *(`cfop-hold-1`)* | 24/24 → **24/24** *(100%)* | 24 *(0)* | 32,00 → **30,00 *(-2,00)*** | **`24 / 0 / 0`** *(đồng nhất 24/24)* | 224,6 → **164,7 ms** | 306,9 → **225,5 ms** | **0/24 · 0/155** |
| `spotlight` *(13 ca trọng điểm)* | 7/13 → **10/13** *(0 noXX)* | 6 *(+4 skip)* | 32,31 → **29,92 *(-2,38)*** | **`7 / 6 / 0` *(max +0)*** | 185,7 → **123,5 ms** | 267,6 → **169,3 ms** | **0/13 · 0/88** |

- **Chi tiết 13 ca trọng điểm (`spotlight`):** `2008` / `2008+x` / `2008+y` giữ `29 (X:8)` trên cả 3 góc (không ép XX); `5008` / `5008+x` / `5008+y` giữ `26 (XX:8, skip)` trên cả 3 góc; `2017`: `33 → 27 (XX:10)`; `2018`: `33 → 30 (XX:11)`; `x-check-942166`: `34 → 29 (XX:12, skip)`; `x-check-736271`: `35 → 33 (XX:12)`; 3 ca từng `noXX` ở `5a359fa` đều cứu được XX-Cross thật `12` nước bất biến **24/24 góc cầm**: `9014` (`44 → 35`), `x-check-736246` (`38 → 34`), `x-check-968416` (`38 → 36`).
- **Kiểm thử & Preview:** bổ sung test hồi quy xác định trong [`apps/web/test/coach-xxcross-search.test.ts`](../apps/web/test/coach-xxcross-search.test.ts) (khôi phục `2017 ≤ 27`, `2018 ≤ 30`, `x-check-942166 ≤ 29 skip`, giữ `5008 ≤ 26` và `2008 ≤ 29` qua `z2/x/y`, cứu `9014`, `x-check-736246`, `x-check-968416` đạt bất biến `24/24` góc cầm). Xác minh đủ: `git diff --check`, `npm run check:ui` (16 paths, 0 warnings), `npm run lint` (5 workspace), `npm run typecheck` (5 workspace), `npm run build` (5 workspace), `VITEST_MAX_WORKERS=2 npm test` (toàn bộ 5 workspace + `pack-vercel.test.mjs`, `@rubik/web` **43/43 files, 275/275 tests PASS**), Chrome E2E `e2e/coach-session.spec.ts --repeat-each=2` (**12/12 PASS, 0 flake**). Ảnh Preview thực tế chụp ngoài git trên production build (`learn.html?lesson=cfop-xxcross&lang=vi`, `scrollY = 0` không cuộn, 0 lỗi console/page, 0 tràn ngang, đã tắt server): desktop `1280×800` hiển thị `XX-Cross (10) → F2L 4 · FL (6) → F2L 7 · FR (8) → OLL 44 · Chữ P · 1LLL (6) = 30 nước`; mobile `390×844` hiển thị `XX-Cross (10) → F2L 22 · BR · Sledgehammer (5) → F2L 27 · FR (6) → OLL 26 · Anti-Sune · 1LLL (11) = 32 nước`.

#### Giới hạn còn lại sau Đợt 17
- **Một vài ca heuristic dài hơn `≥ +4` HTM so với `5a359fa` (`5 / 340 = 1,5%`, `max +5`: `5034`, `9032`, `11021`, `13027`, `cfop-d16-48`) và `x-check-736271` còn `33` (giảm từ `35`, chưa chạm lại `29` của đầu Keyhole 12 nước `R' B D' F' R2 D F D' F2 L' F L`):** đổi lại giảm mạnh trung bình toàn cục (`31,36 → 30,92`, `96` ngắn hơn vs `35` dài hơn, `holds-24: 32 → 30`) và rút ngắn warm TB `-28,8%` / p95 `-24,3%`.
- **Thiết bị di động yếu:** tổng `arrayBuffers` bảng `revXX4 + ekBits + e3Bits` là `~7,07 MB` trong Web Worker; các số liệu warm/p95 (`-28,8% / -24,3%`) mới đo trên máy phát triển Windows, chưa đo trên điện thoại RAM/CPU thấp thật.
