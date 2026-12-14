import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { isConfiguredSecret } from '../config.js';
import type { AiInsightRecord, AnalyzedAppMetric, ReportSummary } from '../types.js';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function fmtNum(val: number | null | undefined): string {
  if (val == null || Number.isNaN(val)) return '-';
  return Math.round(val).toLocaleString('en-US');
}

function getInsightTag(
  m: AnalyzedAppMetric,
  insightsMap: Map<string, AiInsightRecord>,
): string {
  const ins = insightsMap.get(`${m.store}::${m.app_id}`);
  return ins ? `[${escapeHtml(ins.sub_genre)}]` : '';
}

function pickTopWeakness(ins: AiInsightRecord): string {
  const candidates = [
    { label: 'Ads', text: ins.pain_points.ads_monetization },
    { label: 'Paywall', text: ins.pain_points.difficulty_paywall },
    { label: 'UX', text: ins.pain_points.gameplay_ux },
    { label: 'Bugs', text: ins.pain_points.bugs_performance },
  ].filter((c) => c.text && !c.text.toLowerCase().includes('ít phàn nàn'));

  const chosen = candidates[0] ?? { label: 'Ads', text: ins.pain_points.ads_monetization };
  return `${chosen.label}: ${chosen.text}`;
}

export function buildTelegramHtmlMessage(
  summary: ReportSummary,
  insightsMap: Map<string, AiInsightRecord>,
): string {
  const lines: string[] = [];
  const markets = summary.countries.map((c) => c.toUpperCase()).join(', ');

  lines.push(`🧩 <b>PUZZLE MARKET BRIEF — ${escapeHtml(summary.snapshot_date)}</b>`);
  lines.push(
    `🌍 <b>Markets:</b> ${escapeHtml(markets)} | 🎮 <b>Apps:</b> ${summary.total_apps_analyzed} | 🆕 ≤30d: ${summary.new_30d_count}`,
  );
  if (summary.is_estimated_baseline) {
    lines.push('ℹ️ <i>Ngày baseline đầu tiên (daily_downloads ước lượng theo tuổi game)</i>');
  }
  lines.push('');

  // 1. Top 5 Game Mới <= 7 ngày
  lines.push('🔥 <b>1. TOP 5 GAME MỚI (≤ 7 NGÀY)</b>');
  const top7d = [...summary.top_new_7d_gp, ...summary.top_new_7d_ios]
    .sort((a, b) => b.rising_score - a.rising_score)
    .slice(0, 5);

  if (top7d.length === 0) {
    lines.push('• <i>Chưa phát hiện game nào ≤ 7 ngày trong lần quét này.</i>');
  } else {
    top7d.forEach((m, idx) => {
      const storeIcon = m.store === 'google_play' ? '🤖' : '🍎';
      const tag = getInsightTag(m, insightsMap);
      const metricPart =
        m.store === 'google_play'
          ? `DL/ngày: <b>${fmtNum(m.daily_downloads)}</b>`
          : `Ratings Δ: <b>${m.daily_ratings_delta.toFixed(1)}</b>`;
      const rankChg = m.is_estimated_baseline
        ? ''
        : m.rank_change > 0
          ? ` (▲${m.rank_change})`
          : '';
      lines.push(
        `${idx + 1}. ${storeIcon} <a href="${escapeHtml(m.url)}">${escapeHtml(m.title)}</a> ${tag ? `<code>${tag}</code>` : ''}\n   ${metricPart}${rankChg} | Tuổi: ${m.days_since_release ?? '-'}d`,
      );
    });
  }
  lines.push('');

  // 2. Top 5 Game Mới <= 30 ngày
  lines.push('🚀 <b>2. TOP 5 GAME MỚI (≤ 30 NGÀY) TĂNG TRƯỞNG MẠNH</b>');
  const top30d = [...summary.top_new_30d_gp, ...summary.top_new_30d_ios]
    .sort((a, b) => b.rising_score - a.rising_score)
    .slice(0, 5);

  if (top30d.length === 0) {
    lines.push('• <i>Không có dữ liệu ≤ 30 ngày.</i>');
  } else {
    top30d.forEach((m, idx) => {
      const storeIcon = m.store === 'google_play' ? '🤖' : '🍎';
      const tag = getInsightTag(m, insightsMap);
      const metricPart =
        m.store === 'google_play'
          ? `DL/ngày: <b>${fmtNum(m.daily_downloads)}</b>`
          : `Ratings Δ: <b>${m.daily_ratings_delta.toFixed(1)}</b>`;
      const rankStr = m.best_rank != null ? `#${m.best_rank}` : 'Unranked';
      lines.push(
        `${idx + 1}. ${storeIcon} <a href="${escapeHtml(m.url)}">${escapeHtml(m.title)}</a> ${tag ? `<code>${tag}</code>` : ''}\n   ${metricPart} | ${rankStr} | Tuổi: ${m.days_since_release ?? '-'}d | Rising: <b>${m.rising_score.toFixed(1)}</b>`,
      );
    });
  }
  lines.push('');

  // 3. Góc soi đối thủ AI (Top 3)
  lines.push('🧠 <b>3. GÓC SOI ĐỐI THỦ AI (TOP 3)</b>');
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

  const aiHighlighted: Array<{ metric: AnalyzedAppMetric; insight: AiInsightRecord }> = [];
  const seenAi = new Set<string>();
  const priorityCandidates = [
    ...top7d,
    ...top30d,
    ...summary.top_breakout,
  ];
  for (const m of priorityCandidates) {
    const key = `${m.store}::${m.app_id}`;
    if (seenAi.has(key)) continue;
    const ins = insightsMap.get(key);
    if (ins) {
      seenAi.add(key);
      aiHighlighted.push({ metric: m, insight: ins });
      if (aiHighlighted.length >= 3) break;
    }
  }

  if (aiHighlighted.length === 0) {
    lines.push('• <i>Chưa có dữ liệu AI Insight (kiểm tra GEMINI_API_KEY).</i>');
  } else {
    aiHighlighted.forEach(({ metric, insight }, idx) => {
      const storeIcon = metric.store === 'google_play' ? '🤖' : '🍎';
      const weakness = pickTopWeakness(insight);
      lines.push(
        `${idx + 1}. ${storeIcon} <b>${escapeHtml(metric.title)}</b> <code>[${escapeHtml(insight.sub_genre)}]</code>\n   ⚠️ <b>Điểm yếu:</b> ${escapeHtml(weakness)}\n   💡 <b>Cơ hội:</b> ${escapeHtml(insight.opportunity)}`,
      );
    });
  }

  return lines.join('\n');
}

export function splitTelegramMessage(message: string, maxLength = 3800): string[] {
  if (message.length <= maxLength) return [message];

  const chunks: string[] = [];
  const lines = message.split('\n');
  let current = '';

  for (const line of lines) {
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length <= maxLength) {
      current = candidate;
    } else {
      if (current) chunks.push(current);
      if (line.length <= maxLength) {
        current = line;
      } else {
        // Hard wrap extremely long single line
        for (let i = 0; i < line.length; i += maxLength) {
          chunks.push(line.slice(i, i + maxLength));
        }
        current = '';
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export interface TelegramNotifyResult {
  sent: boolean;
  skippedReason?: string;
  chunksCount: number;
  documentSent: boolean;
  previewHtml: string;
}

export async function sendTelegramReport(params: {
  summary: ReportSummary;
  insightsMap: Map<string, AiInsightRecord>;
  csvPath: string;
  dryRun?: boolean;
}): Promise<TelegramNotifyResult> {
  const previewHtml = buildTelegramHtmlMessage(params.summary, params.insightsMap);
  const chunks = splitTelegramMessage(previewHtml, 3800);

  if (params.dryRun) {
    console.log('[Telegram][Dry-Run] Preview message chunks:', chunks.length);
    return {
      sent: false,
      skippedReason: 'dry-run',
      chunksCount: chunks.length,
      documentSent: false,
      previewHtml,
    };
  }

  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!isConfiguredSecret(token) || !isConfiguredSecret(chatId)) {
    console.warn(
      '[Telegram] Bỏ qua gửi Telegram (chưa cấu hình TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID trong .env).',
    );
    return {
      sent: false,
      skippedReason: 'missing-credentials',
      chunksCount: chunks.length,
      documentSent: false,
      previewHtml,
    };
  }

  const baseUrl = `https://api.telegram.org/bot${token}`;

  for (let i = 0; i < chunks.length; i++) {
    const res = await fetch(`${baseUrl}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: chunks[i],
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Telegram sendMessage chunk ${i + 1} failed (${res.status}): ${errBody}`);
    }
  }

  let documentSent = false;
  if (fs.existsSync(params.csvPath)) {
    const csvBuffer = fs.readFileSync(params.csvPath);
    const form = new FormData();
    form.append('chat_id', chatId);
    form.append('caption', `📎 Full Puzzle Market CSV (${params.summary.snapshot_date})`);
    form.append(
      'document',
      new Blob([csvBuffer], { type: 'text/csv;charset=utf-8' }),
      path.basename(params.csvPath),
    );

    const docRes = await fetch(`${baseUrl}/sendDocument`, {
      method: 'POST',
      body: form,
    });
    if (!docRes.ok) {
      const errBody = await docRes.text();
      throw new Error(`Telegram sendDocument failed (${docRes.status}): ${errBody}`);
    }
    documentSent = true;
  }

  console.log(
    `[Telegram] Sent ${chunks.length} message chunk(s) and CSV document=${documentSent}.`,
  );
  return {
    sent: true,
    chunksCount: chunks.length,
    documentSent,
    previewHtml,
  };
}
