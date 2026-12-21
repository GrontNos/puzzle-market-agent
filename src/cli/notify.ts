import '../env.js';
import path from 'node:path';
import { analyzeSnapshotDate, buildReportSummary } from '../analyzer/metrics.js';
import { REPORTS_DIR } from '../config.js';
import { MarketDatabase } from '../db/database.js';
import { sendGoogleSheetsReport } from '../notifiers/googleSheets.js';
import { sendTelegramReport } from '../notifiers/telegram.js';

export interface NotifyCliOptions {
  snapshotDate?: string;
  countries?: string[];
  dryRun: boolean;
  sheetsOnly?: boolean;
}

export function parseNotifyArgs(argv: string[]): NotifyCliOptions {
  let snapshotDate: string | undefined;
  let countries: string[] | undefined;
  let dryRun = false;
  let sheetsOnly = false;

  for (const arg of argv) {
    if (arg.startsWith('--date=')) {
      snapshotDate = arg.slice('--date='.length).trim();
    } else if (arg.startsWith('--countries=')) {
      countries = arg
        .slice('--countries='.length)
        .split(',')
        .map((c) => c.trim().toLowerCase())
        .filter(Boolean);
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--sheets-only') {
      sheetsOnly = true;
    }
  }

  return { snapshotDate, countries, dryRun, sheetsOnly };
}

export async function runNotifyCli(options: NotifyCliOptions): Promise<void> {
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

    const summary = buildReportSummary(targetDate, metrics);
    const insightsMap = db.getLatestAiInsightsMap();
    const csvPath = path.join(REPORTS_DIR, `${targetDate}.csv`);

    if (!options.sheetsOnly) {
      try {
        const tgRes = await sendTelegramReport({
          summary,
          insightsMap,
          csvPath,
          dryRun: options.dryRun,
        });
        if (options.dryRun) {
          console.log('\n--- TELEGRAM HTML PREVIEW ---');
          console.log(tgRes.previewHtml);
          console.log('--- END TELEGRAM PREVIEW ---\n');
        }
      } catch (err) {
        console.error('[Notify][Telegram] Failed:', err);
      }
    }

    try {
      await sendGoogleSheetsReport({
        summary,
        metrics,
        insightsMap,
        dryRun: options.dryRun,
      });
    } catch (err) {
      console.error('[Notify][GoogleSheets] Failed:', err);
    }
  } finally {
    db.close();
  }
}

const isMain = process.argv[1]?.endsWith('notify.ts') || process.argv[1]?.endsWith('notify.js');
if (isMain) {
  const opts = parseNotifyArgs(process.argv.slice(2));
  runNotifyCli(opts).catch((err) => {
    console.error('[Notify] Fatal error:', err);
    process.exit(1);
  });
}
