import 'dotenv/config';
import { runAnalyzeAiCli } from './analyzeAi.js';
import { parseCollectArgs, runCollect } from './collect.js';
import { runNotifyCli } from './notify.js';
import { runReport } from './report.js';

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const collectOpts = parseCollectArgs(argv);

  const skipCollect = argv.includes('--skip-collect');
  const dryRun = argv.includes('--dry-run');
  const forceAi = argv.includes('--force');

  let aiLimit = 12;
  for (const arg of argv) {
    if (arg.startsWith('--ai-limit=') || arg.startsWith('--limit=')) {
      const val = Number(arg.split('=')[1]);
      if (!Number.isNaN(val) && val > 0) aiLimit = val;
    }
  }

  const hasExplicitCountries = argv.some((a) => a.startsWith('--countries='));
  const reportCountries = hasExplicitCountries ? collectOpts.countries : undefined;
  const targetDate = argv.some((a) => a.startsWith('--date='))
    ? collectOpts.snapshotDate
    : undefined;

  if (!skipCollect) {
    await runCollect(collectOpts);
  } else {
    console.log('[Daily] --skip-collect enabled, using existing SQLite snapshots.');
  }

  await runAnalyzeAiCli({
    snapshotDate: targetDate,
    countries: reportCountries,
    limit: aiLimit,
    force: forceAi,
  });

  const reportOut = runReport({
    snapshotDate: targetDate,
    countries: reportCountries,
  });

  await runNotifyCli({
    snapshotDate: reportOut.summary.snapshot_date,
    countries: reportCountries,
    dryRun,
  });
}

main().catch((err) => {
  console.error('[Daily] Fatal error:', err);
  process.exit(1);
});
