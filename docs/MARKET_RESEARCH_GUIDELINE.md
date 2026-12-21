# Mobile Puzzle Market Research Guideline

Tài liệu chuẩn hóa quy trình nghiên cứu thị trường game **Puzzle Mobile** (Google Play & Apple App Store) được tổng hợp từ 4 góc nhìn chuyên môn trong `claude-code-game-studios`: **Producer**, **Analytics Engineer**, **Game Designer**, và **Economy Designer**. Toàn bộ quy tắc định lượng dưới đây đã được tích hợp trực tiếp vào `puzzle-market-agent`.

---

## 1. Quy trình Research Hằng Ngày & Hằng Tuần (SOP — Producer)

### A. Daily 10-Minute Morning Triage (GD + Producer)
Thời điểm: Sau khi báo cáo `Report (DD/MM/YYYY)` và tin nhắn Telegram về mỗi sáng (08:00–09:00 GMT+7).

| Thời lượng | Bước | Hành động | Kết quả |
|---|---|---|---|
| **0:00–2:00** | **1. Pulse Scan** | Đọc bảng `Top Game Mới <= 7 Ngày` & `<= 30 Ngày`, lọc các dòng mang nhãn `🔥 Hot Signal` và `💎 Hybrid-Casual Hit`. Bỏ qua `⚠️ Noise/Cash-App` và `➖ Low Signal`. | Shortlist 1–3 game |
| **2:00–5:00** | **2. AI Triage** | Đọc mục `AI Phân Tích Đối Thủ` của shortlist: `sub_genre`, `core_mechanic`, `pain_points` (`ads_monetization`, `difficulty_paywall`), `opportunity`. | Keep / Kill từng game |
| **5:00–8:00** | **3. 3-Min Hands-On Check** | Với mọi `🔥 Hot Signal` / `💎 Hybrid-Casual Hit` mới xuất hiện: xem trailer/screenshots hoặc cài chơi thử 3 màn để kiểm chứng hook thật hay fake-ad UA bait. | Ghi nhận 1 dòng kết luận |
| **8:00–10:00** | **4. Route to Action** | Gắn quyết định: **Drop**, **Track (theo dõi độ bền 3 ngày)**, hoặc **Promote to Weekly Review**. | Cập nhật backlog |

### B. Weekly 45-Minute Deep-Dive (Thứ 6 hằng tuần)
1. **Persistence Audit (10 phút):** Lọc các game giữ `🔥 Hot Signal` / `💎 Hybrid-Casual Hit` / `🧪 Soft-Launch Watch` **≥ 3 ngày trong 7 ngày gần nhất** (loại bỏ đỉnh UA ảo 1 ngày).
2. **Sub-Genre Momentum (10 phút):** Nhóm game nổi theo `sub_genre`. Sub-genre nào có **≥ 2 game mới khác nhau** bứt phá trong 14 ngày → đánh dấu là làn sóng đang lên.
3. **Deconstruction & Gap Check (15 phút):** Chọn top 1–2 game, kết hợp AI `pain_points` + `opportunity` + playtest 15 phút để trả lời: *Core hook là gì? Kiếm tiền ra sao? Khe hở nào giúp mình làm tốt hơn?*
4. **Promotion Gate (10 phút):**
   - **Tạo ticket `/brainstorm`** khi sub-genre có đà tăng đa tựa game hoặc game `🧪 Soft-Launch Watch` có twist mới nhưng chưa rõ monetization.
   - **Tạo ticket `/prototype` (1–3 ngày)** khi thỏa cả 3 điều kiện:
     1. Giữ `🔥 Hot Signal` hoặc `💎 Hybrid-Casual Hit` ≥ 3 ngày (hoặc vào Top 100 Free + Top 200 Grossing).
     2. Core loop có thể dựng playable prototype 1 màn hình trong ≤ 3 ngày.
     3. AI `pain_points` chỉ ra khe hở rõ ràng có thể giải bằng thiết kế/kinh tế.
   - **Thông tin bắt buộc khi bàn giao ticket:** `Reference Game(s) & URL`, `Signal Tier & Days Sustained`, `Sub-Genre`, `Core Hook (1 câu)`, `Competitor Weakness`, `Target Action (/brainstorm | /prototype)`, `Owner`, `Timebox`.

---

## 2. Hệ Thống Phân Loại Tín Hiệu & Lọc Nhiễu (Analytics & Data Quality)

### A. Ngưỡng tối thiểu (Minimum Signal Thresholds)
Loại bỏ game 0-install gây loãng bảng và game lâu năm đứng yên trong bảng Breakout:

| Bảng | Store | Điều kiện tối thiểu (đạt ít nhất 1 nhánh) |
|---|---|---|
| **Top New ≤ 7d** | Google Play | `daily_downloads >= 50` OR `real_installs >= 200` OR `best_rank != null` |
| **Top New ≤ 7d** | App Store | `daily_ratings_delta >= 2` OR `ratings_count >= 5` OR `best_rank != null` |
| **Top New ≤ 30d** | Google Play | `daily_downloads >= 200` OR `real_installs >= 1,000` OR `best_rank != null` |
| **Top New ≤ 30d** | App Store | `daily_ratings_delta >= 3` OR `ratings_count >= 15` OR `best_rank != null` |
| **Top Breakout** | Cả 2 store | `rising_score >= 12` AND (`rank_change >= 3` OR `days_since_release <= 90` OR `top_grossing_rank != null`) |

### B. Gộp trùng đa thị trường (Multi-Country Deduplication)
SQLite vẫn lưu raw snapshot theo từng quốc gia (`US`, `GB`, `VN`), nhưng khi tính toán báo cáo, mọi app được gộp về duy nhất **`(store, app_id)`**:
- **Primary market (`country`)**: ưu tiên `rising_score` cao nhất, bản đo thật (`!is_estimated_baseline`), rồi thứ tự `US > GB > VN`.
- **`active_countries`**: ghi nhận toàn bộ thị trường game xuất hiện (vd: `US, GB, VN`).
- **Google Play**: `real_installs` & `daily_downloads` là số liệu toàn cầu → lấy **`max`** (ưu tiên bản đo thật), **tuyệt đối không cộng dồn**.
- **App Store**: ratings tính riêng từng storefront → **cộng dồn** `daily_ratings_delta` và `ratings_count` giữa các quốc gia theo dõi.
- **Ranks**: lấy **`min`** (hạng cao nhất) và **`max(rank_change)`** giữa các thị trường.

### C. Lọc rác Cash-Reward / Earn & Tiện ích giải đố
- Lọc bằng **intent-based compound regex** trên `title` và token trên `app_id` (chặn `Rotate & Earn`, `Cash Out`, `Real Money`, `Cube Solver`, v.v.).
- Không cấm đơn lẻ từ `"money"` / `"cash"` — bảo toàn các game puzzle chủ đề tiền hợp lệ qua `APP_ID_ALLOWLIST` (vd: `com.loop.moneysort`).
- Số lượng game bị lọc luôn được ghi minh bạch ở `filtered_spam_count`.

### D. Toàn vẹn ngày phát hành (Release-Date Integrity)
1. **Không bịa ngày từ `first_seen_at`:** Nếu `release_date` từ store là `NULL`, giữ `effective_release_date = NULL`. `first_seen_at` chỉ được kéo sớm một ngày phát hành *đã biết*.
2. **Đối chiếu chéo 2 chiều GP ↔ iOS:** Game phát hành sớm trên iOS hoặc GP đều được đồng bộ mốc ngày sớm hơn.
3. **Chặn ngày tương lai:** Nếu `effective_release_date > snapshot_date` thì gán `days_since_release = null`.
4. **Hạ nhiệt game nghi soft-launch:** Game bị gắn cờ `⚠️ Có thể đã test trước` hoặc `⚠️ Soft-launch` bị giới hạn hệ số `freshnessWeight = 1.1` (thay vì `1.5`).

### E. Công thức `rising_score` cân bằng GP / iOS
$$\text{RisingScore} = (\text{Velocity} + \text{Momentum} + \text{FreeChart} + \text{GrossingBonus} + \text{ValidationBonus}) \times \text{FreshnessWeight}$$

- **Velocity:**
  - GP: `log1p(dailyDownloads) * 1.0 + log1p(dailyRatingsDelta) * 1.4`
  - iOS: `log1p(dailyRatingsDelta_sum) * 3.2` *(cân bằng cấu trúc vì iOS không trả lượt tải)*
- **Momentum:** `max(0, min(rankChange, 100)) * 0.25`
- **Free Chart:** `topFreeRank != null ? max(0, 201 - topFreeRank) * 0.04 : 0`
- **Grossing Bonus:** `topGrossingRank != null ? 4.0 + max(0, 201 - topGrossingRank) * 0.08 : 0`
- **Validation Bonus:** `+6.0` nếu **Cross-Platform Match**; `+2.0` cho mỗi thị trường thêm ngoài thị trường đầu (tối đa `+4.0`).
- **Freshness Weight:** `≤ 7d` (sạch) = **`1.5`** | `≤ 7d` (nghi soft-launch) = **`1.1`** | `≤ 30d` = **`1.25`** | `≤ 90d` = **`1.1`** | khác = **`1.0`**.

---

## 3. Phân Loại Sub-Genre 2026 & Đánh Giá Core Loop (Game Design)

### A. Bộ 16 Từ Khóa Quét (`PUZZLE_KEYWORDS`)
- **Trụ cột cốt lõi (10):** `block puzzle`, `screw puzzle`, `color sort`, `hexa sort`, `bus jam`, `tile match`, `match 3`, `merge puzzle`, `wool sort`, `solitaire puzzle`.
- **Làn sóng bứt phá 2026 (6):** `tidy puzzle`, `arrow puzzle`, `rope puzzle`, `sand puzzle`, `grill sort`, `word puzzle`.

### B. 17 Nhãn Phân Loại (`SUB_GENRE_LABELS`)
Giữ nguyên 11 nhãn cũ để tương thích ngược SQLite/Sheets, bổ sung 6 nhãn mới cho xu hướng 2026:
- `Screw / Pin` · `Color / Hexa Sort` · **`Skewer / Food Sort`** *(mới)* · `Block / Wood` · `Bus / Traffic Jam` · `Tile / Triple Match` · `Match-3 / Blast` · `Thread / Knit / Wool` · **`Arrow / Tap Away`** *(mới)* · **`Rope / Ring Untangle`** *(mới)* · **`Sand / Physics Clear`** *(mới)* · **`Tidy / ASMR Organize`** *(mới)* · `Merge` · `Solitaire / Card` · **`Word / Trivia`** *(mới)* · `Hidden Object` · `Other` *(kiểm toán lại nếu > 10%/tuần)*.

### C. Bảng chấm điểm Prototype vs. Saturated (0–10 điểm)
Mỗi tiêu chí chấm `0` / `1` / `2` trong buổi họp Thứ 6:

| Tiêu chí | 2 điểm (Go mạnh) | 1 điểm (Điều kiện) | 0 điểm (Yếu / Bão hòa) |
|---|---|---|---|
| **1. Lifecycle & Saturation** | Mới nổi (<5 clone mạnh) hoặc hybrid mới | Đang tăng, đối thủ chưa hoàn thiện | Đại dương đỏ với ông lớn UA |
| **2. 3-Second Hook (MDA)** | Nhìn 3s hiểu verb & điều kiện thua; tactile/ASMR tốt | Cần hướng dẫn ngắn, đọc tốt | Trừu tượng, tải nhận thức cao |
| **3. Solvable Design Wedge** | Review 1–3★ chê lỗi *thiết kế/UX* sửa được | Chủ yếu phàn nàn quảng cáo | Dẫn đầu ≥ 4.6★, ít ma sát |
| **4. Content Scalability** | Sinh thủ tục / solver được 100+ màn | Template bán tự động | Tốn art thủ công từng màn |
| **5. Prototype Scope Fit** | Playable core + 10–20 màn trong ≤ 5 ngày | Vertical slice 1–2 tuần | > 2 tuần hoặc R&D vật lý nặng |

- **8–10 điểm:** **PROTOTYPE NGAY** — Bám sát Design Wedge từ AI `opportunity`.
- **5–7 điểm:** **HYBRIDIZE / PIVOT** — Không clone 1:1; phải ghép thêm 1 ràng buộc đã kiểm chứng.
- **0–4 điểm:** **SKIP / BENCHMARK** — Chỉ tham khảo monetization/live-ops.
- **Red flags hạ bậc ngay:** Toy ASMR không có trạng thái thua/tension; hạng tăng thuần do UA đẩy game cũ; cơ chế dễ deadlock mà không có solver đảm bảo giải được.

---

## 4. Phân Tầng Monetization, Signal Tier & Chọn Top 12 AI (Economy + Producer)

### A. 5 Tầng Monetization (`MonetizationTier`)
| Tầng | Quy tắc nhận diện từ Store Signals | Ý nghĩa kinh tế |
|---|---|---|
| `NOISE_CASH_REWARD` | Trúng bộ lọc Cash/Reward/Earn/Utility | Loại khỏi nghiên cứu & AI |
| `HYBRID_CASUAL_PROVEN` | `top_grossing_rank <= 200` | Đã chứng minh IAP + Ads LTV (ưu tiên US/GB) |
| `HYBRID_CASUAL_EMERGING` | Chưa vào Grossing, `days_since_release <= 45`, traction tốt (`free <= 150` / `DL >= 2,000` / `ratings Δ >= 20`), `score >= 4.2` | Ứng viên hybrid-casual cần theo dõi 14–30 ngày |
| `PURE_AD_HYPERCASUAL` | Chưa vào Grossing, (`days_since_release > 45` hoặc `score < 4.2`), vẫn có volume free/DL | Chủ yếu ad-arbitrage — chỉ học mechanic, không sao chép economy |
| `UNPROVEN_EARLY` | `days_since_release <= 30`, chưa vào chart, ít ratings | Quá sớm — theo dõi tốc độ tăng trưởng |

*Chỉ số bổ sung:* `grossing_efficiency = top_free_rank / top_grossing_rank` (> 1.0 = độ sâu payer mạnh).

### B. 4 Cổng Khả Thi Kinh Tế (Go / No-Go trước khi đầu tư)
1. **Market Proof:** Có ≥ 1–2 game tham chiếu vào Top 200 Grossing US/GB (không chỉ thuần ad hay cash-app).
2. **Structural Sink Potential:** Trạng thái suýt thua tự nhiên gắn với ≥ 3 consumable sinks (Revive / Extra Slot / Shuffle / Undo...) + hỗ trợ cả **RV** lẫn **IAP ladder** (*Remove Ads*, *Starter Pack*, *Piggy Bank*, *Booster Bundles*).
3. **Actionable Competitor Wedge:** Review khen hook nhưng có ma sát monetization/UX sửa được (không đối đầu trực diện game Top 50 Grossing ≥ 4.7★).
4. **Soft-Launch Targets:** Đường tới **IAP chiếm 25–40% doanh thu tại D30**, **≥ 3–5 RV/DAU**, không bị tích trữ tiền mềm bất thường ở màn 20–60.

### C. Bảng phân loại `Signal Tier` (6 bậc — chạy theo thứ tự ưu tiên)
1. **`⚠️ Noise/Cash-App`**: Trúng regex Cash/Reward/Earn hoặc `ratings >= 30 && score < 2.8`.
2. **`💎 Hybrid-Casual Hit`**: `top_grossing_rank <= 150` AND (`days <= 180` OR `rank_change >= 10` OR `rising_score >= 16` OR `is_cross_platform`).
3. **`🔥 Hot Signal`**: (`days <= 30` AND có velocity mạnh / `top_free <= 100` / `is_cross_platform`) OR (`rising_score >= 25 && rank_change >= 20`).
4. **`🧪 Soft-Launch Watch`**: Có cờ soft-launch/pre-test kèm traction tối thiểu, HOẶC `days <= 14` kèm traction tối thiểu.
5. **`👀 Watchlist`**: Đạt traction tối thiểu AND (`rising_score >= 10` OR `top_free <= 200` OR `rank_change >= 10` OR `is_cross_platform`).
6. **`➖ Low Signal`**: Các game còn lại (0-install, chưa vào chart, tốc độ thấp).

### D. Quy tắc chọn Top 12 game ưu tiên cho AI (`selectPriorityGames`)
Thay vì lấy tràn game `<= 7d` có 0-install, pipeline áp dụng lọc 4 bước:
1. **Loại rác trước:** Bỏ toàn bộ `⚠️ Noise/Cash-App` và `➖ Low Signal` (không ép đủ 12 nếu hôm đó chỉ có ít game chất lượng).
2. **Gộp chéo GP/iOS:** Mỗi tựa game chỉ tốn **1 slot AI** (ưu tiên store có nhiều `ratings_count` hơn để lấy mẫu review dày hơn).
3. **Phân bổ quota cân bằng:** `🔥 Hot Signal` (**5**) · `💎 Hybrid-Casual Hit` (**3**) · `🧪 Soft-Launch Watch` (**2**) · `👀 Watchlist` (**2**).
4. **Overflow backfill:** Nếu nhóm nào thiếu quota, bù slot dư theo đúng thứ tự ưu tiên: `Hot → Hybrid-Casual → Soft-Launch → Watchlist`.
