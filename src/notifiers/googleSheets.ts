import 'dotenv/config';
import { isConfiguredSecret } from '../config.js';
import type { AiInsightRecord, AnalyzedAppMetric, ReportSummary } from '../types.js';

export interface GoogleSheetsPayload {
  snapshot_date: string;
  top_new: Array<Record<string, string | number | boolean | null>>;
  trending: Array<Record<string, string | number | boolean | null>>;
  ai_insights: Array<Record<string, string | number | null>>;
}

export interface GoogleSheetsNotifyResult {
  sent: boolean;
  skippedReason?: string;
  counts: {
    top_new: number;
    trending: number;
    ai_insights: number;
  };
}

function serializeMetricRow(
  m: AnalyzedAppMetric,
  insightsMap: Map<string, AiInsightRecord>,
): Record<string, string | number | boolean | null> {
  const insight = insightsMap.get(`${m.store}::${m.app_id}`);
  return {
    snapshot_date: m.snapshot_date,
    store: m.store,
    country: m.country,
    app_id: m.app_id,
    title: m.title,
    developer: m.developer,
    sub_genre: insight?.sub_genre ?? '',
    release_date: m.release_date,
    days_since_release: m.days_since_release,
    top_free_rank: m.top_free_rank,
    top_grossing_rank: m.top_grossing_rank,
    best_rank: m.best_rank,
    rank_change: m.rank_change,
    real_installs: m.real_installs,
    daily_downloads: m.daily_downloads,
    ratings_count: m.ratings_count,
    daily_ratings_delta: m.daily_ratings_delta,
    score: m.score,
    rising_score: m.rising_score,
    is_estimated_baseline: m.is_estimated_baseline,
    url: m.url,
  };
}

export function buildGoogleSheetsPayload(
  summary: ReportSummary,
  metrics: AnalyzedAppMetric[],
  insightsMap: Map<string, AiInsightRecord>,
): GoogleSheetsPayload {
  const topNew = [...summary.top_new_30d_gp, ...summary.top_new_30d_ios]
    .sort((a, b) => b.rising_score - a.rising_score)
    .slice(0, 40)
    .map((m) => serializeMetricRow(m, insightsMap));

  const trending = summary.top_breakout
    .slice(0, 30)
    .map((m) => serializeMetricRow(m, insightsMap));

  const metricLookup = new Map<string, AnalyzedAppMetric>();
  for (const m of metrics) {
    const key = `${m.store}::${m.app_id}`;
    if (!metricLookup.has(key)) {
      metricLookup.set(key, m);
    }
  }

  const aiInsightsRows: Array<Record<string, string | number | null>> = [];
  for (const ins of insightsMap.values()) {
    const m = metricLookup.get(`${ins.store}::${ins.app_id}`);
    if (!m) continue;
    aiInsightsRows.push({
      analyzed_date: ins.analyzed_date,
      store: ins.store,
      app_id: ins.app_id,
      title: m.title,
      developer: m.developer,
      sub_genre: ins.sub_genre,
      core_mechanic: ins.core_mechanic,
      top_praise: ins.top_praise.join(' | '),
      ads_monetization: ins.pain_points.ads_monetization,
      difficulty_paywall: ins.pain_points.difficulty_paywall,
      bugs_performance: ins.pain_points.bugs_performance,
      gameplay_ux: ins.pain_points.gameplay_ux,
      opportunity: ins.opportunity,
      reviews_sampled: ins.reviews_sampled,
      url: m.url,
    });
  }

  return {
    snapshot_date: summary.snapshot_date,
    top_new: topNew,
    trending,
    ai_insights: aiInsightsRows,
  };
}

export async function sendGoogleSheetsReport(params: {
  summary: ReportSummary;
  metrics: AnalyzedAppMetric[];
  insightsMap: Map<string, AiInsightRecord>;
  dryRun?: boolean;
}): Promise<GoogleSheetsNotifyResult> {
  const payload = buildGoogleSheetsPayload(
    params.summary,
    params.metrics,
    params.insightsMap,
  );
  const counts = {
    top_new: payload.top_new.length,
    trending: payload.trending.length,
    ai_insights: payload.ai_insights.length,
  };

  if (params.dryRun) {
    console.log('[GoogleSheets][Dry-Run] Payload row counts:', counts);
    return {
      sent: false,
      skippedReason: 'dry-run',
      counts,
    };
  }

  const webhookUrl = process.env.GSHEET_WEBHOOK_URL?.trim();
  if (!isConfiguredSecret(webhookUrl)) {
    console.warn(
      '[GoogleSheets] Bỏ qua gửi Google Sheets (chưa cấu hình GSHEET_WEBHOOK_URL trong .env).',
    );
    return {
      sent: false,
      skippedReason: 'missing-webhook-url',
      counts,
    };
  }

  // Google Apps Script web apps frequently return a 302 redirect on POST before serving JSON.
  // Use manual redirect handling so POST body doesn't get lost or turned into unintended failure.
  const body = JSON.stringify(payload);
  let res = await fetch(webhookUrl!, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    redirect: 'manual',
  });

  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get('location');
    if (location) {
      res = await fetch(location, {
        method: 'GET',
        redirect: 'follow',
      });
    }
  }

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Google Sheets webhook failed (${res.status}): ${text.slice(0, 300)}`);
  }

  console.log('[GoogleSheets] Uploaded rows:', counts);
  return {
    sent: true,
    counts,
  };
}
