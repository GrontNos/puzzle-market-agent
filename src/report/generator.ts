import fs from 'node:fs';
import path from 'node:path';
import { REPORTS_DIR } from '../config.js';
import type { AiInsightRecord, AnalyzedAppMetric, ReportSummary } from '../types.js';

function fmtNum(val: number | null | undefined): string {
  if (val == null || Number.isNaN(val)) return '-';
  return Math.round(val).toLocaleString('en-US');
}

function fmtFloat(val: number | null | undefined, digits = 2): string {
  if (val == null || Number.isNaN(val)) return '-';
  return val.toFixed(digits);
}

function fmtRankChange(val: number, isBaseline: boolean): string {
  if (isBaseline) return '0 (baseline)';
  if (val > 0) return `+${val}`;
  return String(val);
}

function escapeMd(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function escapeCsv(val: string | number | boolean | null | undefined): string {
  if (val == null) return '';
  const str = String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatMarkets(r: AnalyzedAppMetric): string {
  const list = r.active_countries?.length ? r.active_countries : [r.country];
  return list.map((c) => c.toUpperCase()).join(', ');
}

function getSubGenreTag(
  r: AnalyzedAppMetric,
  insightsMap?: Map<string, AiInsightRecord>,
): string {
  const insight = insightsMap?.get(`${r.store}::${r.app_id}`);
  const tierTag = r.signal_tier ? ` ${r.signal_tier}` : '';
  const subTag = insight ? ` \`[${insight.sub_genre}]\`` : '';
  const flagTag = r.release_flag ? ` _(${escapeMd(r.release_flag)})_` : '';
  return `${tierTag}${subTag}${flagTag}`;
}

function renderStoreTable(
  rows: AnalyzedAppMetric[],
  storeLabel: 'google_play' | 'app_store',
  insightsMap?: Map<string, AiInsightRecord>,
): string {
  if (rows.length === 0) {
    return '_Không phát hiện game nào đạt ngưỡng trong lần quét này._\n';
  }

  const lines: string[] = [];
  if (storeLabel === 'google_play') {
    lines.push(
      '| # | Market | Game | Developer | Tuổi (ngày) | Rank (Free/Gross) | Tổng Installs | Daily Downloads | Daily Ratings Δ | Score | Rising Score |',
    );
    lines.push('|---:|:---:|---|---|---:|:---:|---:|---:|---:|---:|---:|');
    rows.forEach((r, i) => {
      const rankStr = `${r.top_free_rank ?? '-'} / ${r.top_grossing_rank ?? '-'}`;
      const dlLabel = r.is_estimated_baseline
        ? `${fmtNum(r.daily_downloads)} (est)`
        : fmtNum(r.daily_downloads);
      lines.push(
        `| ${i + 1} | ${formatMarkets(r)} | [${escapeMd(r.title)}](${r.url})${getSubGenreTag(r, insightsMap)} | ${escapeMd(r.developer)} | ${r.days_since_release ?? '-'} | ${rankStr} | ${fmtNum(r.real_installs)} | ${dlLabel} | ${fmtFloat(r.daily_ratings_delta, 1)} | ${fmtFloat(r.score, 2)} | **${fmtFloat(r.rising_score, 2)}** |`,
      );
    });
  } else {
    lines.push(
      '| # | Market | Game | Developer | Tuổi (ngày) | Rank (Free/Gross) | Tổng Ratings | Daily Ratings Δ | Rank Change | Score | Rising Score |',
    );
    lines.push('|---:|:---:|---|---|---:|:---:|---:|---:|:---:|---:|---:|');
    rows.forEach((r, i) => {
      const rankStr = `${r.top_free_rank ?? '-'} / ${r.top_grossing_rank ?? '-'}`;
      lines.push(
        `| ${i + 1} | ${formatMarkets(r)} | [${escapeMd(r.title)}](${r.url})${getSubGenreTag(r, insightsMap)} | ${escapeMd(r.developer)} | ${r.days_since_release ?? '-'} | ${rankStr} | ${fmtNum(r.ratings_count)} | ${fmtFloat(r.daily_ratings_delta, 1)} | ${fmtRankChange(r.rank_change, r.is_estimated_baseline)} | ${fmtFloat(r.score, 2)} | **${fmtFloat(r.rising_score, 2)}** |`,
      );
    });
  }

  return `${lines.join('\n')}\n`;
}

export function generateMarkdownReport(
  summary: ReportSummary,
  insightsMap?: Map<string, AiInsightRecord>,
): string {
  const lines: string[] = [];

  lines.push(`# 📊 Puzzle Market Research Daily Report — ${summary.snapshot_date}`);
  lines.push('');
  lines.push(`- **Thị trường:** ${summary.countries.map((c) => c.toUpperCase()).join(', ')}`);
  lines.push(
    `- **Tổng số game phân tích (đã gộp trùng thị trường):** ${summary.total_apps_analyzed} (Google Play: ${summary.google_play_count} | App Store: ${summary.app_store_count}${summary.filtered_spam_count ? ` | Đã lọc spam/cash-app: ${summary.filtered_spam_count}` : ''})`,
  );
  lines.push(
    `- **Game mới phát hiện:** <= 7 ngày: **${summary.new_7d_count}** | <= 30 ngày: **${summary.new_30d_count}** | Cross-platform match: **${summary.cross_platform_count}**`,
  );
  if (summary.is_estimated_baseline) {
    lines.push(
      `- **Chế độ dữ liệu:** \`is_estimated_baseline = true\` (Ngày chạy đầu tiên — chưa có snapshot hôm qua; \`daily_downloads\` được ước lượng bằng \`real_installs / max(days_since_release, 1)\`).`,
    );
  } else {
    lines.push(
      `- **Chế độ dữ liệu:** \`is_estimated_baseline = false\` (So sánh trực tiếp với snapshot trước đó).`,
    );
  }
  lines.push('');

  if (summary.keyword_breakdown.length > 0) {
    lines.push('## 🔍 Sub-genre Puzzle Discovery (theo bộ từ khóa)');
    lines.push('');
    lines.push('| Sub-genre Keyword | Số game phát hiện |');
    lines.push('|---|---:|');
    for (const item of summary.keyword_breakdown) {
      lines.push(`| \`${item.keyword}\` | ${item.count} |`);
    }
    lines.push('');
  }

  lines.push('## 1. Top Game Mới <= 7 Ngày');
  lines.push('');
  lines.push('### Android (Google Play — xếp theo Daily Downloads)');
  lines.push('');
  lines.push(renderStoreTable(summary.top_new_7d_gp, 'google_play', insightsMap));
  lines.push('### iOS (App Store — xếp theo tốc độ tăng trưởng Ratings & Rising Score)');
  lines.push('');
  lines.push(renderStoreTable(summary.top_new_7d_ios, 'app_store', insightsMap));

  lines.push('## 2. Top Game Mới <= 30 Ngày');
  lines.push('');
  lines.push('### Android (Google Play — xếp theo Daily Downloads)');
  lines.push('');
  lines.push(renderStoreTable(summary.top_new_30d_gp, 'google_play', insightsMap));
  lines.push('### iOS (App Store — xếp theo tốc độ tăng trưởng Ratings & Rising Score)');
  lines.push('');
  lines.push(renderStoreTable(summary.top_new_30d_ios, 'app_store', insightsMap));

  lines.push('## 3. Top Game Puzzle Đang Nổi (Breakout / Trending — Cả 2 Store)');
  lines.push('');
  if (summary.top_breakout.length === 0) {
    lines.push('_Không có dữ liệu._\n');
  } else {
    lines.push(
      '| # | Store | Market | Game | Developer | Tuổi (ngày) | Best Rank | Rank Change | Daily Downloads | Daily Ratings Δ | Rising Score |',
    );
    lines.push('|---:|:---:|:---:|---|---|---:|---:|:---:|---:|---:|---:|');
    summary.top_breakout.forEach((r, i) => {
      const storeName = r.store === 'google_play' ? 'Google Play' : 'App Store';
      const dlText =
        r.store === 'google_play'
          ? r.is_estimated_baseline
            ? `${fmtNum(r.daily_downloads)} (est)`
            : fmtNum(r.daily_downloads)
          : 'N/A';
      lines.push(
        `| ${i + 1} | ${storeName} | ${formatMarkets(r)} | [${escapeMd(r.title)}](${r.url})${getSubGenreTag(r, insightsMap)} | ${escapeMd(r.developer)} | ${r.days_since_release ?? '-'} | ${r.best_rank ?? '-'} | ${fmtRankChange(r.rank_change, r.is_estimated_baseline)} | ${dlText} | ${fmtFloat(r.daily_ratings_delta, 1)} | **${fmtFloat(r.rising_score, 2)}** |`,
      );
    });
    lines.push('');
  }

  lines.push('## 4. Cross-Platform Match (Android & iOS)');
  lines.push('');
  if (summary.cross_platform_matches.length === 0) {
    lines.push('_Chưa tìm thấy game trùng khớp trên cả 2 nền tảng trong cùng market._\n');
  } else {
    lines.push(
      '| # | Market | Game (GP / iOS) | Developer (GP / iOS) | Độ khớp | GP Rank (Free/Gross) | GP Daily DL | iOS Rank (Free/Gross) | iOS Ratings Δ | Combined Rising |',
    );
    lines.push('|---:|:---:|---|---|---:|:---:|---:|:---:|---:|---:|');
    summary.cross_platform_matches.forEach((m, i) => {
      const gp = m.google_play;
      const ios = m.app_store;
      const gpRank = `${gp.top_free_rank ?? '-'}/${gp.top_grossing_rank ?? '-'}`;
      const iosRank = `${ios.top_free_rank ?? '-'}/${ios.top_grossing_rank ?? '-'}`;
      lines.push(
        `| ${i + 1} | ${m.country.toUpperCase()} | [${escapeMd(gp.title)}](${gp.url}) / [${escapeMd(ios.title)}](${ios.url}) | ${escapeMd(gp.developer)} / ${escapeMd(ios.developer)} | ${Math.round(m.match_confidence * 100)}% | ${gpRank} | ${fmtNum(gp.daily_downloads)} | ${iosRank} | ${fmtFloat(ios.daily_ratings_delta, 1)} | **${fmtFloat(m.combined_rising_score, 2)}** |`,
      );
    });
    lines.push('');
  }

  if (insightsMap && insightsMap.size > 0) {
    const insightEntries: Array<{ metric?: AnalyzedAppMetric; insight: AiInsightRecord }> = [];
    const metricLookup = new Map<string, AnalyzedAppMetric>();
    for (const m of [
      ...summary.top_new_7d_gp,
      ...summary.top_new_7d_ios,
      ...summary.top_new_30d_gp,
      ...summary.top_new_30d_ios,
      ...summary.top_breakout,
    ]) {
      metricLookup.set(`${m.store}::${m.app_id}`, m);
    }

    for (const insight of insightsMap.values()) {
      const m = metricLookup.get(`${insight.store}::${insight.app_id}`);
      if (m) {
        insightEntries.push({ metric: m, insight });
      }
    }

    if (insightEntries.length > 0) {
      lines.push('## 5. AI Phân Tích Sub-genre & Review Đối Thủ');
      lines.push('');
      for (const { metric, insight } of insightEntries) {
        if (!metric) continue;
        const storeLabel = metric.store === 'google_play' ? 'Google Play' : 'App Store';
        lines.push(
          `### [${escapeMd(metric.title)}](${metric.url}) — \`${insight.sub_genre}\` (${storeLabel} | ${insight.reviews_sampled} reviews)`,
        );
        lines.push(`- **Core Mechanic:** ${insight.core_mechanic}`);
        if (insight.top_praise.length > 0) {
          lines.push(`- **Điểm khen nổi bật:** ${insight.top_praise.join(' · ')}`);
        }
        lines.push(
          `- **Điểm yếu (Pain Points):** Ads/Monetization: _${insight.pain_points.ads_monetization}_ | Độ khó/Paywall: _${insight.pain_points.difficulty_paywall}_ | Bugs/Perf: _${insight.pain_points.bugs_performance}_ | UX: _${insight.pain_points.gameplay_ux}_`,
        );
        lines.push(`- **Cơ hội vượt mặt:** ${insight.opportunity}`);
        lines.push('');
      }
    }
  }

  return lines.join('\n');
}

export function generateCsvReport(
  metrics: AnalyzedAppMetric[],
  insightsMap?: Map<string, AiInsightRecord>,
): string {
  const headers = [
    'snapshot_date',
    'store',
    'country',
    'app_id',
    'title',
    'developer',
    'release_date',
    'effective_release_date',
    'release_date_source',
    'release_flag',
    'version',
    'days_since_release',
    'top_free_rank',
    'top_grossing_rank',
    'best_rank',
    'rank_change',
    'real_installs',
    'daily_downloads',
    'ratings_count',
    'daily_ratings_delta',
    'score',
    'rising_score',
    'is_estimated_baseline',
    'matched_keywords',
    'active_countries',
    'is_cross_platform',
    'monetization_tier',
    'signal_tier',
    'ai_sub_genre',
    'ai_core_mechanic',
    'ai_opportunity',
    'url',
  ];

  const sorted = [...metrics].sort((a, b) => b.rising_score - a.rising_score);
  const rows = [headers.join(',')];

  for (const m of sorted) {
    const insight = insightsMap?.get(`${m.store}::${m.app_id}`);
    rows.push(
      [
        escapeCsv(m.snapshot_date),
        escapeCsv(m.store),
        escapeCsv(m.country),
        escapeCsv(m.app_id),
        escapeCsv(m.title),
        escapeCsv(m.developer),
        escapeCsv(m.release_date),
        escapeCsv(m.effective_release_date),
        escapeCsv(m.release_date_source),
        escapeCsv(m.release_flag),
        escapeCsv(m.version),
        escapeCsv(m.days_since_release),
        escapeCsv(m.top_free_rank),
        escapeCsv(m.top_grossing_rank),
        escapeCsv(m.best_rank),
        escapeCsv(m.rank_change),
        escapeCsv(m.real_installs),
        escapeCsv(m.daily_downloads),
        escapeCsv(m.ratings_count),
        escapeCsv(m.daily_ratings_delta),
        escapeCsv(m.score),
        escapeCsv(m.rising_score),
        escapeCsv(m.is_estimated_baseline),
        escapeCsv(m.matched_keywords.join('; ')),
        escapeCsv((m.active_countries?.length ? m.active_countries : [m.country]).map((c) => c.toUpperCase()).join('; ')),
        escapeCsv(Boolean(m.is_cross_platform)),
        escapeCsv(m.monetization_tier ?? ''),
        escapeCsv(m.signal_tier ?? ''),
        escapeCsv(insight?.sub_genre ?? ''),
        escapeCsv(insight?.core_mechanic ?? ''),
        escapeCsv(insight?.opportunity ?? ''),
        escapeCsv(m.url),
      ].join(','),
    );
  }

  // UTF-8 BOM for Excel Vietnamese compatibility
  return `\uFEFF${rows.join('\n')}\n`;
}

export function writeReportFiles(
  summary: ReportSummary,
  metrics: AnalyzedAppMetric[],
  reportsDir: string = REPORTS_DIR,
  insightsMap?: Map<string, AiInsightRecord>,
): { mdPath: string; csvPath: string } {
  fs.mkdirSync(reportsDir, { recursive: true });
  const mdPath = path.join(reportsDir, `${summary.snapshot_date}.md`);
  const csvPath = path.join(reportsDir, `${summary.snapshot_date}.csv`);

  fs.writeFileSync(mdPath, generateMarkdownReport(summary, insightsMap), 'utf-8');
  fs.writeFileSync(csvPath, generateCsvReport(metrics, insightsMap), 'utf-8');

  return { mdPath, csvPath };
}

export function printTerminalSummary(summary: ReportSummary): void {
  console.log('\n============================================================');
  console.log(`PUZZLE MARKET AGENT REPORT — ${summary.snapshot_date}`);
  console.log(
    `Markets: ${summary.countries.map((c) => c.toUpperCase()).join(', ')} | Apps: ${summary.total_apps_analyzed} (GP: ${summary.google_play_count}, iOS: ${summary.app_store_count}) | <=7d: ${summary.new_7d_count} | <=30d: ${summary.new_30d_count} | Cross-platform: ${summary.cross_platform_count}`,
  );
  if (summary.is_estimated_baseline) {
    console.log('Note: Day-1 baseline (is_estimated_baseline=true).');
  }
  console.log('============================================================\n');

  console.log('TOP 10 BREAKOUT / TRENDING PUZZLE GAMES:');
  const top10 = summary.top_breakout.slice(0, 10).map((m, idx) => ({
    '#': idx + 1,
    Store: m.store === 'google_play' ? 'GP' : 'iOS',
    Mkt: m.country.toUpperCase(),
    Title: m.title.length > 28 ? `${m.title.slice(0, 25)}...` : m.title,
    Age_d: m.days_since_release ?? '-',
    Rank: m.best_rank ?? '-',
    RankChg: m.is_estimated_baseline ? 'base' : m.rank_change,
    DailyDL: m.store === 'google_play' ? fmtNum(m.daily_downloads) : 'N/A',
    RatDelta: fmtFloat(m.daily_ratings_delta, 1),
    Rising: fmtFloat(m.rising_score, 2),
  }));
  console.table(top10);
}
