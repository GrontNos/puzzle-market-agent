import 'dotenv/config';
import { GoogleGenAI, Type } from '@google/genai';
import { DEFAULT_GEMINI_MODEL, NEW_GAME_30D, NEW_GAME_7D, isConfiguredSecret } from '../config.js';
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

export function selectPriorityGames(
  metrics: AnalyzedAppMetric[],
  limit = 12,
): AnalyzedAppMetric[] {
  const seen = new Set<string>();
  const selected: AnalyzedAppMetric[] = [];

  const addIfUnique = (item: AnalyzedAppMetric) => {
    if (selected.length >= limit) return;
    const key = `${item.store}::${item.app_id}`;
    if (seen.has(key)) return;
    seen.add(key);
    selected.push(item);
  };

  // 1. Priority: New games <= 7 days sorted by daily downloads / rising score
  const sortByGrowth = (a: AnalyzedAppMetric, b: AnalyzedAppMetric) => {
    const dlDiff = (b.daily_downloads ?? 0) - (a.daily_downloads ?? 0);
    if (dlDiff !== 0) return dlDiff;
    return b.rising_score - a.rising_score;
  };

  const new7d = metrics
    .filter((m) => m.days_since_release != null && m.days_since_release <= NEW_GAME_7D)
    .sort(sortByGrowth);
  for (const m of new7d) addIfUnique(m);

  // 2. Priority: New games <= 30 days sorted by daily downloads / rising score
  const new30d = metrics
    .filter((m) => m.days_since_release != null && m.days_since_release <= NEW_GAME_30D)
    .sort(sortByGrowth);
  for (const m of new30d) addIfUnique(m);

  // 3. Fill remaining slots with Top Breakout games across both stores
  if (selected.length < limit) {
    const breakout = [...metrics].sort((a, b) => b.rising_score - a.rising_score);
    for (const m of breakout) addIfUnique(m);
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

  return `Bạn là Chuyên gia Phân tích Thị trường & Product Manager game Puzzle Mobile.
Hãy phân loại sub-genre và phân tích đánh giá người chơi cho đối thủ dưới đây bằng **tiếng Việt** ngắn gọn, sắc bén, thực tế.

THÔNG TIN GAME:
- Tên game: ${game.title}
- Store: ${game.store === 'google_play' ? 'Google Play' : 'Apple App Store'} (${game.country.toUpperCase()})
- Developer: ${game.developer}
- Tuổi game: ${game.days_since_release ?? 'Không rõ'} ngày | Best Rank: ${game.best_rank ?? 'Chưa vào Top 200'} | Điểm: ${game.score ?? 'N/A'}
- Mô tả cửa hàng (rút gọn): ${description || 'Không có mô tả'}

MẪU REVIEW NGƯỜI CHƠI (${reviews.length} review, ưu tiên 1-3★ để soi điểm yếu và 4-5★ để soi điểm hút):
${reviewLines}

YÊU CẦU ĐẦU RA JSON:
1. "sub_genre": chọn ĐÚNG 1 nhãn trong danh sách: ${JSON.stringify(SUB_GENRE_LABELS)}.
2. "core_mechanic": 1 câu ngắn gọn mô tả vòng lặp gameplay chính.
3. "top_praise": mảng tối đa 3 điểm người chơi khen nhiều nhất (hook, cảm giác chơi, đồ họa).
4. "pain_points": object 4 trường ngắn gọn tiếng Việt kèm mức độ/tỷ lệ ước lượng từ mẫu review:
   - "ads_monetization": phàn nàn về quảng cáo ép xem, banner, IAP
   - "difficulty_paywall": phàn nàn độ khó tăng đột ngột, ép mua booster/coins
   - "bugs_performance": crash, lag, nóng máy, mất tiến độ
   - "gameplay_ux": điều khiển khó, thiếu tính năng, UX gây ức chế
5. "opportunity": 1 đề xuất sản phẩm/tính năng cụ thể để team làm game mới vượt mặt đối thủ này.`;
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
