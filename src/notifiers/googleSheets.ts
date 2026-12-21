import '../env.js';
import { isConfiguredSecret } from '../config.js';
import type { AiInsightRecord, AnalyzedAppMetric, ReportSummary } from '../types.js';

export interface TopNewSheetRow {
  Date: string;
  Store: string;
  Country: string;
  Title: string;
  Developer: string;
  'Sub-Genre': string;
  'Release Date': string;
  'Days Old': number | string;
  'Daily Downloads': number | string;
  Rank: number | string;
  'Rank Change': number | string;
  'Release Note': string;
  URL: string;
}

export interface TrendingSheetRow {
  Date: string;
  Store: string;
  Country: string;
  Title: string;
  'Sub-Genre': string;
  'Release Date': string;
  'Rising Score': number;
  'Daily Downloads': number | string;
  'Ratings Delta': number;
  Rank: number | string;
  'Rank Change': number | string;
  'Release Note': string;
  URL: string;
}

export interface AiInsightSheetRow {
  Date: string;
  Store: string;
  Title: string;
  'Sub-Genre': string;
  'Core Mechanic': string;
  'Top Praise': string;
  'Ads Pain': string;
  'Difficulty Pain': string;
  'Bugs Pain': string;
  'UX Pain': string;
  Opportunity: string;
}

export interface GoogleSheetsPayload {
  snapshot_date: string;
  summary: {
    countries: string[];
    total_apps: number;
    google_play_count: number;
    app_store_count: number;
    new_7d_count: number;
    new_30d_count: number;
    is_estimated_baseline: boolean;
  };
  top_new_7d: TopNewSheetRow[];
  top_new: TopNewSheetRow[];
  trending: TrendingSheetRow[];
  ai_insights: AiInsightSheetRow[];
}

export interface GoogleSheetsNotifyResult {
  sent: boolean;
  skippedReason?: string;
  counts: {
    top_new_7d: number;
    top_new: number;
    trending: number;
    ai_insights: number;
  };
}

function formatStoreName(store: AnalyzedAppMetric['store']): string {
  return store === 'google_play' ? 'Google Play' : 'App Store';
}

function formatCountries(m: AnalyzedAppMetric): string {
  const list = m.active_countries?.length ? m.active_countries : [m.country];
  return list.map((c) => c.toUpperCase()).join(', ');
}

function formatReleaseNote(m: AnalyzedAppMetric): string {
  return [m.signal_tier, m.release_flag].filter(Boolean).join(' | ');
}

function serializeTopNewRow(
  m: AnalyzedAppMetric,
  insightsMap: Map<string, AiInsightRecord>,
): TopNewSheetRow {
  const insight = insightsMap.get(`${m.store}::${m.app_id}`);
  return {
    Date: m.snapshot_date,
    Store: formatStoreName(m.store),
    Country: formatCountries(m),
    Title: m.title,
    Developer: m.developer,
    'Sub-Genre': insight?.sub_genre ?? '',
    'Release Date': m.effective_release_date ?? m.release_date ?? '',
    'Days Old': m.days_since_release ?? '',
    'Daily Downloads': m.daily_downloads ?? '',
    Rank: m.best_rank ?? '',
    'Rank Change': m.is_estimated_baseline ? 0 : m.rank_change,
    'Release Note': formatReleaseNote(m),
    URL: m.url,
  };
}

function serializeTrendingRow(
  m: AnalyzedAppMetric,
  insightsMap: Map<string, AiInsightRecord>,
): TrendingSheetRow {
  const insight = insightsMap.get(`${m.store}::${m.app_id}`);
  return {
    Date: m.snapshot_date,
    Store: formatStoreName(m.store),
    Country: formatCountries(m),
    Title: m.title,
    'Sub-Genre': insight?.sub_genre ?? '',
    'Release Date': m.effective_release_date ?? m.release_date ?? '',
    'Rising Score': m.rising_score,
    'Daily Downloads': m.daily_downloads ?? '',
    'Ratings Delta': m.daily_ratings_delta,
    Rank: m.best_rank ?? '',
    'Rank Change': m.is_estimated_baseline ? 0 : m.rank_change,
    'Release Note': formatReleaseNote(m),
    URL: m.url,
  };
}

export function buildGoogleSheetsPayload(
  summary: ReportSummary,
  metrics: AnalyzedAppMetric[],
  insightsMap: Map<string, AiInsightRecord>,
): GoogleSheetsPayload {
  const topNew7d = [...summary.top_new_7d_gp, ...summary.top_new_7d_ios]
    .sort((a, b) => b.rising_score - a.rising_score)
    .slice(0, 20)
    .map((m) => serializeTopNewRow(m, insightsMap));

  const topNew = [...summary.top_new_30d_gp, ...summary.top_new_30d_ios]
    .sort((a, b) => b.rising_score - a.rising_score)
    .slice(0, 40)
    .map((m) => serializeTopNewRow(m, insightsMap));

  const trending = summary.top_breakout
    .slice(0, 30)
    .map((m) => serializeTrendingRow(m, insightsMap));

  const metricLookup = new Map<string, AnalyzedAppMetric>();
  for (const m of metrics) {
    const key = `${m.store}::${m.app_id}`;
    if (!metricLookup.has(key)) {
      metricLookup.set(key, m);
    }
  }

  const aiInsightsRows: AiInsightSheetRow[] = [];
  for (const ins of insightsMap.values()) {
    const m = metricLookup.get(`${ins.store}::${ins.app_id}`);
    if (!m) continue;
    aiInsightsRows.push({
      Date: ins.analyzed_date,
      Store: formatStoreName(ins.store),
      Title: m.title,
      'Sub-Genre': ins.sub_genre,
      'Core Mechanic': ins.core_mechanic,
      'Top Praise': ins.top_praise.join(' | '),
      'Ads Pain': ins.pain_points.ads_monetization,
      'Difficulty Pain': ins.pain_points.difficulty_paywall,
      'Bugs Pain': ins.pain_points.bugs_performance,
      'UX Pain': ins.pain_points.gameplay_ux,
      Opportunity: ins.opportunity,
    });
  }

  return {
    snapshot_date: summary.snapshot_date,
    summary: {
      countries: summary.countries.map((c) => c.toUpperCase()),
      total_apps: summary.total_apps_analyzed,
      google_play_count: summary.google_play_count,
      app_store_count: summary.app_store_count,
      new_7d_count: summary.new_7d_count,
      new_30d_count: summary.new_30d_count,
      is_estimated_baseline: summary.is_estimated_baseline,
    },
    top_new_7d: topNew7d,
    top_new: topNew,
    trending: trending,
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
    top_new_7d: payload.top_new_7d.length,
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
  if (payload.top_new.length > 0) {
    console.log('[GoogleSheets] Sample top_new[0] JSON:', JSON.stringify(payload.top_new[0]));
  }
  const body = JSON.stringify(payload);
  let res = await fetch(webhookUrl, {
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

  const responseText = await res.text().catch(() => '');
  console.log('[GoogleSheets] Uploaded rows:', counts, responseText ? `| Response: ${responseText}` : '');
  return {
    sent: true,
    counts,
  };
}
