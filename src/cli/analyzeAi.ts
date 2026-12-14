import 'dotenv/config';
import { analyzeSnapshotDate } from '../analyzer/metrics.js';
import { runAiMarketAnalysis } from '../ai/analyzer.js';
import { MarketDatabase } from '../db/database.js';

export interface AnalyzeAiCliOptions {
  snapshotDate?: string;
  countries?: string[];
  limit: number;
  force: boolean;
}

export function parseAnalyzeAiArgs(argv: string[]): AnalyzeAiCliOptions {
  let snapshotDate: string | undefined;
  let countries: string[] | undefined;
  let limit = 12;
  let force = false;

  for (const arg of argv) {
    if (arg.startsWith('--date=')) {
      snapshotDate = arg.slice('--date='.length).trim();
    } else if (arg.startsWith('--countries=')) {
      countries = arg
        .slice('--countries='.length)
        .split(',')
        .map((c) => c.trim().toLowerCase())
        .filter(Boolean);
    } else if (arg.startsWith('--limit=') || arg.startsWith('--ai-limit=')) {
      const val = Number(arg.split('=')[1]);
      if (!Number.isNaN(val) && val > 0) limit = val;
    } else if (arg === '--force') {
      force = true;
    }
  }

  return { snapshotDate, countries, limit, force };
}

export async function runAnalyzeAiCli(options: AnalyzeAiCliOptions): Promise<void> {
  const db = new MarketDatabase();
  try {
    const dates = db.getAvailableDates();
    if (dates.length === 0) {
      throw new Error('No snapshot data found in SQLite. Run "npm run collect" first.');
    }
    const targetDate = options.snapshotDate ?? dates[0];
    const metrics = analyzeSnapshotDate(db, targetDate, options.countries);
    if (metrics.length === 0) {
      throw new Error(`No metrics found for date ${targetDate}.`);
    }

    console.log(
      `[AI] Running Sub-genre & Review Analysis for ${targetDate} (limit=${options.limit}, force=${options.force})...`,
    );
    const result = await runAiMarketAnalysis(db, metrics, {
      snapshotDate: targetDate,
      limit: options.limit,
      force: options.force,
    });

    console.log(
      `[AI] Summary: analyzed=${result.analyzedCount}, cacheHits=${result.cachedCount}, totalInsights=${result.insights.length}, errors=${result.errors.length}`,
    );
  } finally {
    db.close();
  }
}

const isMain = process.argv[1]?.endsWith('analyzeAi.ts') || process.argv[1]?.endsWith('analyzeAi.js');
if (isMain) {
  const opts = parseAnalyzeAiArgs(process.argv.slice(2));
  runAnalyzeAiCli(opts).catch((err) => {
    console.error('[AI] Fatal error:', err);
    process.exit(1);
  });
}
