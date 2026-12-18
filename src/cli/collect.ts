import { DEFAULT_COUNTRIES, getTodayIsoDate } from '../config.js';
import { MarketDatabase } from '../db/database.js';
import { scrapeAppStore } from '../scrapers/appStore.js';
import { scrapeGooglePlay } from '../scrapers/googlePlay.js';
import { enrichRecentGooglePlayReleases } from '../scrapers/releaseDateEnricher.js';

export interface CollectCliOptions {
  countries: string[];
  snapshotDate: string;
  stores: Array<'google_play' | 'app_store'>;
}

export function parseCollectArgs(argv: string[]): CollectCliOptions {
  let countries: string[] = [...DEFAULT_COUNTRIES];
  let snapshotDate = getTodayIsoDate();
  let stores: Array<'google_play' | 'app_store'> = ['google_play', 'app_store'];

  for (const arg of argv) {
    if (arg.startsWith('--countries=')) {
      countries = arg
        .slice('--countries='.length)
        .split(',')
        .map((c) => c.trim().toLowerCase())
        .filter(Boolean);
    } else if (arg.startsWith('--date=')) {
      snapshotDate = arg.slice('--date='.length).trim();
    } else if (arg.startsWith('--stores=')) {
      const requested = arg
        .slice('--stores='.length)
        .split(',')
        .map((s) => s.trim().toLowerCase());
      stores = requested.filter(
        (s): s is 'google_play' | 'app_store' => s === 'google_play' || s === 'app_store',
      );
    }
  }

  return { countries, snapshotDate, stores };
}

export async function runCollect(options: CollectCliOptions): Promise<void> {
  const db = new MarketDatabase();
  console.log(
    `[Collect] Starting Puzzle Market crawl | Date: ${options.snapshotDate} | Countries: ${options.countries.join(', ')} | Stores: ${options.stores.join(', ')}`,
  );

  try {
    for (const country of options.countries) {
      if (options.stores.includes('google_play')) {
        console.log(`\n[Google Play] Crawling market=${country.toUpperCase()}...`);
        const gpResult = await scrapeGooglePlay(country, options.snapshotDate);
        db.upsertBatch(gpResult.apps, gpResult.snapshots);
        console.log(
          `[Google Play] Done (${country.toUpperCase()}): apps=${gpResult.apps.length}, snapshots=${gpResult.snapshots.length}, topFree=${gpResult.stats.topFreeCount}, topGross=${gpResult.stats.topGrossingCount}, searchHits=${gpResult.stats.searchHitsCount}, <=30dSeeds=${gpResult.stats.new30dSeedsCount}, similarHits=${gpResult.stats.similarHitsCount}, htmlFallbacks=${gpResult.stats.fallbackUsedCount}`,
        );
        if (gpResult.stats.errors.length > 0) {
          console.warn(`[Google Play] Warnings (${gpResult.stats.errors.length}):`);
          for (const err of gpResult.stats.errors.slice(0, 5)) {
            console.warn(`  - ${err}`);
          }
        }
      }

      if (options.stores.includes('app_store')) {
        console.log(`\n[App Store] Crawling market=${country.toUpperCase()} (rate-limited ~18 req/min)...`);
        const iosResult = await scrapeAppStore(country, options.snapshotDate);
        db.upsertBatch(iosResult.apps, iosResult.snapshots);
        console.log(
          `[App Store] Done (${country.toUpperCase()}): apps=${iosResult.apps.length}, snapshots=${iosResult.snapshots.length}, topFree=${iosResult.stats.topFreeCount}, topGross=${iosResult.stats.topGrossingCount}, searchHits=${iosResult.stats.searchHitsCount}, lookupMeta=${iosResult.stats.metadataFetchedCount}`,
        );
        if (iosResult.stats.errors.length > 0) {
          console.warn(`[App Store] Warnings (${iosResult.stats.errors.length}):`);
          for (const err of iosResult.stats.errors.slice(0, 5)) {
            console.warn(`  - ${err}`);
          }
        }
      }
    }

    if (options.stores.includes('google_play')) {
      console.log('\n[ReleaseEnricher] Checking <= 14d Google Play apps for earlier soft-launch dates & versions...');
      const enrich = await enrichRecentGooglePlayReleases(db, options.snapshotDate, 14, 45);
      console.log(
        `[ReleaseEnricher] Checked=${enrich.checkedCount}, earlierDatesFound=${enrich.updatedDatesCount}, versionsBackfilled=${enrich.updatedVersionsCount}`,
      );
    }
  } finally {
    db.close();
  }
}

const isMain = process.argv[1]?.endsWith('collect.ts') || process.argv[1]?.endsWith('collect.js');
if (isMain) {
  const opts = parseCollectArgs(process.argv.slice(2));
  runCollect(opts).catch((err) => {
    console.error('[Collect] Fatal error:', err);
    process.exit(1);
  });
}
