import { parseCollectArgs, runCollect } from './collect.js';
import { runReport } from './report.js';

async function main(): Promise<void> {
  const collectOpts = parseCollectArgs(process.argv.slice(2));
  await runCollect(collectOpts);
  runReport({
    snapshotDate: collectOpts.snapshotDate,
    countries: collectOpts.countries,
  });
}

main().catch((err) => {
  console.error('[Run] Fatal error:', err);
  process.exit(1);
});
