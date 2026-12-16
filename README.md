# Puzzle Market Agent

AI Agent tự động thu thập và phân tích thị trường game **Puzzle** trên **Google Play** & **Apple App Store** **100% miễn phí** (không dùng Sensor Tower, AppMagic, Apify).

---

## 1. Cấu trúc chính

- `src/config.ts`: Thị trường mặc định (`us`, `vn`, `gb`) & 11 từ khóa Puzzle (`block puzzle`, `screw puzzle`, `color sort`, `hexa sort`, `bus jam`, `tile match`, `match 3`, `merge puzzle`, `wool sort`, `thread puzzle`, `solitaire puzzle`).
- `src/scrapers/googlePlay.ts`: Top Charts `GAME_PUZZLE` (`TOP_FREE`, `GROSSING`), search theo từ khóa, mở rộng 1 tầng `similar()` cho game `<= 30` ngày, kèm parser HTML fallback (`cheerio`).
- `src/scrapers/appStore.ts`: Apple RSS (`genre=7012`), iTunes Search API & batch Lookup (`120` ID/request, rate limit chống 429).
- `src/scrapers/reviews.ts`: Cào tối đa 60 review mới nhất, giữ tỷ lệ cân bằng tối đa 35 review 1–3★ (điểm yếu) + 15 review 4–5★ (điểm hút).
- `src/db/database.ts`: Lưu SQLite tại `data/market.db` (`apps`, `daily_snapshots`, `ai_insights`).
- `src/analyzer/metrics.ts`: Tính `days_since_release`, `daily_downloads`, `daily_ratings_delta`, `rank_change`, `rising_score` và đối chiếu chéo Android/iOS.
- `src/ai/analyzer.ts`: Dùng `@google/genai` (`gemini-3.5-flash-lite`) phân loại `sub_genre`, `core_mechanic`, `top_praise`, `pain_points` và `opportunity` cho Top 12 game ưu tiên (cache 3 ngày).
- `src/report/generator.ts`: Xuất `reports/YYYY-MM-DD.md` (5 bảng) và `reports/YYYY-MM-DD.csv`.
- `src/notifiers/`: Gửi Telegram HTML + file CSV (`telegram.ts`) và đẩy JSON sang Google Sheets (`googleSheets.ts` + [`scripts/google-sheets-webhook.gs`](scripts/google-sheets-webhook.gs)).

---

## 2. Chạy nhanh trên máy (Zero-Config)

Yêu cầu **Node.js >= 22**.

```bash
cd puzzle-market-agent
npm install
```

Mở file `.env` (đã tạo sẵn) và dán key nếu muốn dùng tính năng tương ứng — **nếu để trống, hệ thống tự bỏ qua an toàn và vẫn xuất đủ báo cáo Markdown/CSV**:

```env
GEMINI_API_KEY=PASTE_YOUR_GEMINI_API_KEY_HERE
GEMINI_MODEL=gemini-3.5-flash-lite
TELEGRAM_BOT_TOKEN=
TELEGRAM_CHAT_ID=
GSHEET_WEBHOOK_URL=
```

### Lệnh sử dụng

```bash
# Chạy trọn bộ 4 bước: collect -> analyze-ai -> report -> notify
npm run daily

# Chạy thử riêng thị trường US
npm run daily -- --countries=us

# Chạy từng bước riêng lẻ
npm run collect -- --countries=us,vn,gb
npm run analyze-ai -- --countries=us --limit=12
npm run report
npm run notify
```

---

## 3. Tự động hóa 8h sáng mỗi ngày

### GitHub Actions (Miễn phí)
Workflow đã có sẵn tại [`.github/workflows/daily-puzzle-report.yml`](.github/workflows/daily-puzzle-report.yml) (`cron: '0 1 * * *'` = 08:00 sáng VN):
1. Push thư mục lên GitHub.
2. Vào **Settings → Secrets and variables → Actions** thêm các secrets: `GEMINI_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `GSHEET_WEBHOOK_URL`.
3. Workflow tự chạy hằng ngày và tự commit `data/market.db` + `reports/` vào repo.

### Google Sheets Webhook
Copy toàn bộ mã trong [`scripts/google-sheets-webhook.gs`](scripts/google-sheets-webhook.gs) vào **Google Sheet → Extensions → Apps Script**, chọn **Deploy → New deployment → Web app** (*Anyone*), rồi dán URL vào `GSHEET_WEBHOOK_URL` trong `.env`. Mỗi lần chạy sẽ tự tạo 1 tab riêng `Report (DD/MM/YYYY)` (không ghi đè tab cũ) gồm đủ 4 bảng tô màu riêng và ô dropdown `B2` để lọc bảng.
