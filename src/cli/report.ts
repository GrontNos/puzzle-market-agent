import { analyzeSnapshotDate, buildReportSummary } from '../analyzer/metrics.js';
import { REPORTS_DIR } from '../config.js';
import { MarketDatabase } from '../db/database.js';
import { printTerminalSummary, writeReportFiles } from '../report/generator.js';
import type { AiInsightRecord, AnalyzedAppMetric, ReportSummary } from '../types.js';

export interface ReportCliOptions {
  snapshotDate?: string;
  countries?: string[];
}

export function parseReportArgs(argv: string[]): ReportCliOptions {
  let snapshotDate: string | undefined;
  let countries: string[] | undefined;

  for (const arg of argv) {
    if (arg.startsWith('--date=')) {
      snapshotDate = arg.slice('--date='.length).trim();
    } else if (arg.startsWith('--countries=')) {
      countries = arg
        .slice('--countries='.length)
        .split(',')
        .map((c) => c.trim().toLowerCase())
        .filter(Boolean);
    }
  }

  return { snapshotDate, countries };
}

export function runReport(options: ReportCliOptions = {}): {
  mdPath: string;
  csvPath: string;
  summary: ReportSummary;
  metrics: AnalyzedAppMetric[];
  insightsMap: Map<string, AiInsightRecord>;
} {
  const db = new MarketDatabase();
  try {
    const dates = db.getAvailableDates();
    if (dates.length === 0) {
      throw new Error('No snapshot data found in SQLite database. Run "npm run collect" first.');
    }

    const targetDate = options.snapshotDate ?? dates[0];
    const metrics = analyzeSnapshotDate(db, targetDate, options.countries);
    if (metrics.length === 0) {
      throw new Error(`No metrics found for date ${targetDate}.`);
    }

    const insightsMap = db.getLatestAiInsightsMap();
    const summary = buildReportSummary(targetDate, metrics);
    const { mdPath, csvPath } = writeReportFiles(summary, metrics, REPORTS_DIR, insightsMap);
    printTerminalSummary(summary);
    console.log(`Report written to:\n  - Markdown: ${mdPath}\n  - CSV:      ${csvPath}`);
    return { mdPath, csvPath, summary, metrics, insightsMap };
  } finally {
    db.close();
  }
}

const isMain = process.argv[1]?.endsWith('report.ts') || process.argv[1]?.endsWith('report.js');
if (isMain) {
  const opts = parseReportArgs(process.argv.slice(2));
  try {
    runReport(opts);
  } catch (err) {
    console.error('[Report] Error:', err);
    process.exit(1);
  }
}
