import '../env.js';
import { GoogleGenAI, Type } from '@google/genai';
import {
  deduplicateByStoreApp,
  matchCrossPlatform,
  normalizeTitle,
} from '../analyzer/metrics.js';
import {
  classifyMonetizationTier,
  classifySignalTier,
  isFilteredSpamOrUtility,
} from '../analyzer/signals.js';
import { DEFAULT_GEMINI_MODEL, isConfiguredSecret } from '../config.js';
import type { MarketDatabase } from '../db/database.js';
import {
  fetchAppDescriptionIfMissing,
  fetchBalancedReviewsForApp,
} from '../scrapers/reviews.js';
import {
  SUB_GENRE_LABELS,
  type AiInsightRecord,
  type AnalyzedAppMetric,
  type NormalizedReview,
  type SubGenreLabel,
} from '../types.js';

export interface AnalyzeAiOptions {
  snapshotDate: string;
  limit?: number;
  force?: boolean;
}

export interface AnalyzeAiResult {
  insights: AiInsightRecord[];
  analyzedCount: number;
  cachedCount: number;
  skippedNoKey: boolean;
  errors: string[];
}

interface GeminiInsightJson {
  sub_genre?: string;
  core_mechanic?: string;
  top_praise?: string[];
  pain_points?: {
    ads_monetization?: string;
    difficulty_paywall?: string;
    bugs_performance?: string;
    gameplay_ux?: string;
  };
  opportunity?: string;
}

function normalizeSubGenre(raw?: string): SubGenreLabel {
  if (!raw) return 'Other';
  const exact = SUB_GENRE_LABELS.find((l) => l.toLowerCase() === raw.trim().toLowerCase());
  return exact ?? 'Other';
}

/**
 * 4-stage AI priority queue so daily Gemini quota is never wasted on 0-install or cash-app noise:
 * 1) Hard eligibility filter (drop Noise/Cash-App and Low Signal)
 * 2) Cross-platform deduplication by normalized title (prefer store with richer ratings_count)
 * 3) Quota-bucketed selection: Hot Signal (5), Hybrid-Casual Hit (3), Soft-Launch Watch (2), Watchlist (2)
 * 4) Overflow backfill in strict tier order up to `limit`
 */
export function selectPriorityGames(
  metrics: AnalyzedAppMetric[],
  limit = 12,
): AnalyzedAppMetric[] {
  const cleanRaw = metrics.filter((m) => !isFilteredSpamOrUtility(m));
  const deduped = deduplicateByStoreApp(cleanRaw);
  const cpMatches = matchCrossPlatform(deduped);
  const cpKeys = new Set<string>();
  for (const match of cpMatches) {
    cpKeys.add(`${match.google_play.store}::${match.google_play.app_id}`);
    cpKeys.add(`${match.app_store.store}::${match.app_store.app_id}`);
  }

  for (const m of deduped) {
    const isCp = cpKeys.has(`${m.store}::${m.app_id}`);
    m.is_cross_platform = isCp;
    m.monetization_tier = classifyMonetizationTier(m);
    const sig = classifySignalTier(m, isCp);
    m.signal_tier = sig.tier;
    m.signal_reason = sig.reason;
  }

  // Stage 1: Drop Noise/Cash-App and Low Signal
  const eligible = deduped.filter(
    (m) => m.signal_tier !== '⚠️ Noise/Cash-App' && m.signal_tier !== '➖ Low Signal',
  );

  // Stage 2: Cross-platform dedupe by normalized title (keep store with richer review sample)
  const byTitle = new Map<string, AnalyzedAppMetric>();
  for (const m of eligible) {
    const key = normalizeTitle(m.title) || `${m.store}::${m.app_id}`;
    const existing = byTitle.get(key);
    if (!existing) {
      byTitle.set(key, m);
      continue;
    }
    const curRatings = m.ratings_count ?? 0;
    const prevRatings = existing.ratings_count ?? 0;
    if (curRatings > prevRatings || (curRatings === prevRatings && m.rising_score > existing.rising_score)) {
      byTitle.set(key, m);
    }
  }
  const uniqueGames = Array.from(byTitle.values());

  const sortStandard = (a: AnalyzedAppMetric, b: AnalyzedAppMetric) => {
    if (Boolean(b.is_cross_platform) !== Boolean(a.is_cross_platform)) {
      return b.is_cross_platform ? 1 : -1;
    }
    if (b.rising_score !== a.rising_score) return b.rising_score - a.rising_score;
    const dlDiff = (b.daily_downloads ?? 0) - (a.daily_downloads ?? 0);
    if (dlDiff !== 0) return dlDiff;
    return (b.ratings_count ?? 0) - (a.ratings_count ?? 0);
  };

  const sortHybrid = (a: AnalyzedAppMetric, b: AnalyzedAppMetric) => {
    const gA = a.top_grossing_rank ?? 9999;
    const gB = b.top_grossing_rank ?? 9999;
    if (gA !== gB) return gA - gB;
    return sortStandard(a, b);
  };

  // Stage 3: Quota buckets
  const buckets = {
    hot: uniqueGames.filter((m) => m.signal_tier === '🔥 Hot Signal').sort(sortStandard),
    hybrid: uniqueGames.filter((m) => m.signal_tier === '💎 Hybrid-Casual Hit').sort(sortHybrid),
    soft: uniqueGames.filter((m) => m.signal_tier === '🧪 Soft-Launch Watch').sort(sortStandard),
    watch: uniqueGames.filter((m) => m.signal_tier === '👀 Watchlist').sort(sortStandard),
  };

  const selected: AnalyzedAppMetric[] = [];
  const used = new Set<string>();
  const takeFrom = (list: AnalyzedAppMetric[], maxCount: number) => {
    let taken = 0;
    for (const item of list) {
      if (selected.length >= limit || taken >= maxCount) break;
      const key = `${item.store}::${item.app_id}`;
      if (used.has(key)) continue;
      used.add(key);
      selected.push(item);
      taken++;
    }
  };

  takeFrom(buckets.hot, 5);
  takeFrom(buckets.hybrid, 3);
  takeFrom(buckets.soft, 2);
  takeFrom(buckets.watch, 2);

  // Stage 4: Overflow backfill in strict tier priority
  if (selected.length < limit) {
    takeFrom(buckets.hot, limit);
    takeFrom(buckets.hybrid, limit);
    takeFrom(buckets.soft, limit);
    takeFrom(buckets.watch, limit);
  }

  return selected;
}

function buildAnalysisPrompt(
  game: AnalyzedAppMetric,
  description: string,
  reviews: NormalizedReview[],
): string {
  const reviewLines =
    reviews.length > 0
      ? reviews
          .map(
            (r, idx) =>
              `${idx + 1}. [${r.rating}★ | ${r.date || 'N/A'}] ${r.title ? `${r.title}: ` : ''}${r.text}`,
          )
          .join('\n')
      : '(Chưa có review tiếng Anh mẫu cho game này — hãy phân tích dựa trên tên game và mô tả cửa hàng.)';

  const markets = (game.active_countries?.length ? game.active_countries : [game.country])
    .map((c) => c.toUpperCase())
    .join(', ');
  const grossingEff =
    game.top_free_rank && game.top_grossing_rank
      ? (game.top_free_rank / game.top_grossing_rank).toFixed(2)
      : 'N/A';

  return `Bạn là Chuyên gia Phân tích Thị trường & Product Manager game Puzzle Mobile.
Hãy phân loại sub-genre và phân tích đánh giá người chơi cho đối thủ dưới đây bằng **tiếng Việt** ngắn gọn, sắc bén, thực tế.

THÔNG TIN GAME:
- Tên game: ${game.title}
- Store: ${game.store === 'google_play' ? 'Google Play' : 'Apple App Store'} (${markets})
- Developer: ${game.developer}
- Tuổi game: ${game.days_since_release ?? 'Không rõ'} ngày | Điểm: ${game.score ?? 'N/A'}
- Rank: Top Free #${game.top_free_rank ?? 'N/A'} | Top Grossing #${game.top_grossing_rank ?? 'N/A'} (Grossing Efficiency: ${grossingEff})
- Tốc độ tăng trưởng: ~${game.daily_downloads ?? 'N/A'} dl/ngày | +${game.daily_ratings_delta} ratings/ngày | Rising Score: ${game.rising_score}
- Phân loại sơ bộ (Store signals): ${game.monetization_tier ?? 'Unknown'} | Signal Tier: ${game.signal_tier ?? 'N/A'}
- Mô tả cửa hàng (rút gọn): ${description || 'Không có mô tả'}

MẪU REVIEW NGƯỜI CHƠI (${reviews.length} review, ưu tiên 1-3★ để soi điểm yếu và 4-5★ để soi điểm hút):
${reviewLines}

QUY TẮC PHÂN LOẠI NHANH (2026):
- Game xiên nướng/khay đồ ăn/cà phê xếp đơn (Sizzle Jam, Tap Grill, Coffee Pack) -> "Skewer / Food Sort".
- Game rút mũi tên/tap khối bay theo hướng (Arrow Out, Tap Away) -> "Arrow / Tap Away".
- Game gỡ dây/xoay vòng/gỡ nút (Rope Sort, Rotate Rings, Cat Tangle) -> "Rope / Ring Untangle".
- Game dọn phòng/sắp xếp ASMR (Tidy Room, Messy Room) -> "Tidy / ASMR Organize".
- Game cát chảy/quét cát vật lý (Sand Tap, Sand Sweep) -> "Sand / Physics Clear".
- Game xếp chữ/ghép từ (Word Spot, Hexa Word) -> "Word / Trivia".

YÊU CẦU ĐẦU RA JSON:
1. "sub_genre": chọn ĐÚNG 1 nhãn trong danh sách: ${JSON.stringify(SUB_GENRE_LABELS)}.
2. "core_mechanic": 1-2 câu theo cấu trúc "[Hành động chính] + [Điều kiện thua/ràng buộc: khay đầy, giới hạn lượt, timer...] + [Twist khác biệt so với game cùng thể loại]".
3. "top_praise": mảng tối đa 3 điểm hút rõ ràng nhất, nêu yếu tố cảm giác/hook (ASMR/tactile, visual dễ đọc, nhịp độ thư giãn hay căng thẳng, chiều sâu giải đố).
4. "pain_points": object 4 trường ngắn gọn tiếng Việt, BẮT BUỘC ghi tỷ lệ mẫu review nhắc tới nếu có (vd: "6/15 review"):
   - "ads_monetization": chỉ rõ LOẠI & TẦN SUẤT quảng cáo gây ức chế (interstitial cắt ngang, banner che nút, RV lỗi không trả thưởng, mua Remove Ads vẫn bị hiện ad). Nếu có dấu hiệu app kiếm tiền/cash-out lừa đảo, ghi rõ "SCAM CASH-OUT".
   - "difficulty_paywall": tách rõ lỗi thiết kế (RNG bế tắc/deadlock, timer gắt) với điểm gãy kinh tế/paywall (mốc level tắc, thiếu faucet coin/booster miễn phí, giá revive đắt, không có đường xem RV vượt màn).
   - "bugs_performance": crash, lag, nóng máy, mất tiến độ, treo màn.
   - "gameplay_ux": hitbox/bấm nhầm, màu khó phân biệt, luật chặn khó hiểu, thiếu nút Undo/Hint.
5. "opportunity": CẤM viết chung chung kiểu "giảm quảng cáo", "cân bằng độ khó", "sửa bug". BẮT BUỘC viết đúng cấu trúc 3 phần:
   "[Điểm gãy thiết kế/kinh tế của đối thủ] -> [Đòn bẩy cụ thể: sửa cơ chế nào / đặt RV ở đâu / gói IAP & sink booster nào] -> [Tác động kỳ vọng lên Retention hoặc LTV]".`;
}

export async function runAiMarketAnalysis(
  db: MarketDatabase,
  metrics: AnalyzedAppMetric[],
  options: AnalyzeAiOptions,
): Promise<AnalyzeAiResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!isConfiguredSecret(apiKey)) {
    console.warn(
      '[AI] Bỏ qua phân tích AI (chưa cấu hình GEMINI_API_KEY). Hãy dán API key vào dòng 2 của file .env để bật tính năng này.',
    );
    return {
      insights: [],
      analyzedCount: 0,
      cachedCount: 0,
      skippedNoKey: true,
      errors: [],
    };
  }

  const limit = options.limit ?? 12;
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const ai = new GoogleGenAI({ apiKey: apiKey! });
  const appsMap = db.getAllAppsMap();
  const priorityGames = selectPriorityGames(metrics, limit);

  const insights: AiInsightRecord[] = [];
  const errors: string[] = [];
  let analyzedCount = 0;
  let cachedCount = 0;

  for (let i = 0; i < priorityGames.length; i++) {
    const game = priorityGames[i];
    const label = `[${i + 1}/${priorityGames.length}] ${game.title} (${game.store})`;

    if (!options.force) {
      const cached = db.getRecentAiInsight(game.store, game.app_id, options.snapshotDate, 3);
      if (cached) {
        console.log(`[AI][Cache Hit] ${label} -> [${cached.sub_genre}] (cached ${cached.analyzed_date})`);
        insights.push(cached);
        cachedCount++;
        continue;
      }
    }

    try {
      const appRecord = appsMap.get(`${game.store}::${game.app_id}`);
      let description = appRecord?.description?.trim() ?? '';
      if (!description) {
        const fetchedDesc = await fetchAppDescriptionIfMissing(
          game.store,
          game.app_id,
          game.country,
        );
        if (fetchedDesc) {
          description = fetchedDesc;
          db.updateAppDescription(game.store, game.app_id, fetchedDesc);
        }
      }
      const shortDesc = description.slice(0, 800);

      const reviews = await fetchBalancedReviewsForApp(game.store, game.app_id, game.country);
      const prompt = buildAnalysisPrompt(game, shortDesc, reviews);

      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          temperature: 0.2,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              sub_genre: {
                type: Type.STRING,
                enum: [...SUB_GENRE_LABELS],
              },
              core_mechanic: { type: Type.STRING },
              top_praise: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              pain_points: {
                type: Type.OBJECT,
                properties: {
                  ads_monetization: { type: Type.STRING },
                  difficulty_paywall: { type: Type.STRING },
                  bugs_performance: { type: Type.STRING },
                  gameplay_ux: { type: Type.STRING },
                },
                required: [
                  'ads_monetization',
                  'difficulty_paywall',
                  'bugs_performance',
                  'gameplay_ux',
                ],
              },
              opportunity: { type: Type.STRING },
            },
            required: [
              'sub_genre',
              'core_mechanic',
              'top_praise',
              'pain_points',
              'opportunity',
            ],
          },
        },
      });

      const rawText = response.text?.trim() ?? '';
      const parsed = JSON.parse(rawText) as GeminiInsightJson;

      const record: AiInsightRecord = {
        store: game.store,
        app_id: game.app_id,
        analyzed_date: options.snapshotDate,
        sub_genre: normalizeSubGenre(parsed.sub_genre),
        core_mechanic: parsed.core_mechanic?.trim() || 'Chưa xác định',
        top_praise: Array.isArray(parsed.top_praise)
          ? parsed.top_praise.slice(0, 3).map((s) => String(s).trim()).filter(Boolean)
          : [],
        pain_points: {
          ads_monetization: parsed.pain_points?.ads_monetization?.trim() || 'Ít phàn nàn',
          difficulty_paywall: parsed.pain_points?.difficulty_paywall?.trim() || 'Ít phàn nàn',
          bugs_performance: parsed.pain_points?.bugs_performance?.trim() || 'Ít phàn nàn',
          gameplay_ux: parsed.pain_points?.gameplay_ux?.trim() || 'Ít phàn nàn',
        },
        opportunity: parsed.opportunity?.trim() || 'Cần theo dõi thêm',
        reviews_sampled: reviews.length,
      };

      db.upsertAiInsight(record);
      insights.push(record);
      analyzedCount++;
      console.log(
        `[AI][Analyzed] ${label} -> [${record.sub_genre}] (${reviews.length} reviews)`,
      );
    } catch (err) {
      const msg = String(err);
      if (msg.includes('API_KEY_INVALID') || msg.includes('API key not valid')) {
        console.warn(
          '[AI] GEMINI_API_KEY hiện tại không hợp lệ — bỏ qua phân tích AI. Vui lòng cập nhật GEMINI_API_KEY trong file .env.',
        );
        errors.push('API_KEY_INVALID');
        break;
      }
      console.warn(`[AI][Error] ${label}: ${msg}`);
      errors.push(`${label}: ${msg}`);
    }
  }

  return {
    insights,
    analyzedCount,
    cachedCount,
    skippedNoKey: false,
    errors,
  };
}
