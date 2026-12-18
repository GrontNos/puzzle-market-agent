import {
  APPLE_LOOKUP_BATCH_SIZE,
  APPLE_MIN_REQUEST_INTERVAL_MS,
  APPLE_PUZZLE_GENRE_ID,
  PUZZLE_KEYWORDS,
  SEARCH_LIMIT_IOS,
  TOP_CHART_LIMIT,
} from '../config.js';
import type { AppRecord, ChartType, ScrapeResult, SnapshotRecord } from '../types.js';

interface RssFeedResponse {
  feed?: {
    entry?: RssEntry | RssEntry[];
  };
}

interface RssEntry {
  id?: {
    label?: string;
    attributes?: {
      'im:id'?: string;
      'im:bundleId'?: string;
    };
  };
  'im:name'?: { label?: string };
  'im:artist'?: { label?: string };
  'im:image'?: Array<{ label?: string }>;
}

interface ItunesSearchResultItem {
  trackId?: number;
  trackName?: string;
  sellerName?: string;
  artistName?: string;
  releaseDate?: string;
  version?: string;
  description?: string;
  userRatingCount?: number;
  averageUserRating?: number;
  bundleId?: string;
  trackViewUrl?: string;
  artworkUrl100?: string;
  artworkUrl512?: string;
  primaryGenreId?: number;
  genreIds?: string[];
}

interface ItunesApiResponse {
  resultCount?: number;
  results?: ItunesSearchResultItem[];
}

interface DiscoveredIosEntry {
  appId: string;
  charts: Array<{ chartType: ChartType; rank: number | null }>;
  keywords: Set<string>;
  fallbackTitle?: string;
  fallbackDeveloper?: string;
  fallbackIcon?: string | null;
  fallbackUrl?: string;
  fallbackBundleId?: string | null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class AppleRateLimiter {
  private lastRequestAt = 0;

  constructor(private readonly minIntervalMs: number) {}

  async fetchJson<T>(url: string, label: string, maxRetries = 4): Promise<T> {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      const now = Date.now();
      const waitMs = Math.max(0, this.lastRequestAt + this.minIntervalMs - now);
      if (waitMs > 0) {
        await sleep(waitMs);
      }
      this.lastRequestAt = Date.now();

      try {
        const res = await fetch(url, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'PuzzleMarketAgent/1.0 (+https://github.com/puzzle-market-agent)',
          },
        });

        if (res.status === 429 || res.status === 403 || res.status >= 500) {
          const retryAfterHeader = res.headers.get('retry-after');
          const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
          const backoffMs = !Number.isNaN(retryAfterSec)
            ? retryAfterSec * 1000
            : Math.min(30000, 4000 * Math.pow(2, attempt - 1));
          if (attempt < maxRetries) {
            console.warn(
              `[AppStore] ${label} got HTTP ${res.status}, retrying in ${Math.round(backoffMs / 1000)}s (attempt ${attempt}/${maxRetries})`,
            );
            await sleep(backoffMs);
            continue;
          }
          throw new Error(`HTTP ${res.status} ${res.statusText}`);
        }

        if (!res.ok) {
          throw new Error(`HTTP ${res.status} ${res.statusText}`);
        }

        return (await res.json()) as T;
      } catch (err) {
        if (attempt >= maxRetries) {
          throw new Error(`${label} failed after ${maxRetries} attempts: ${String(err)}`);
        }
        const backoffMs = 3000 * attempt;
        await sleep(backoffMs);
      }
    }

    throw new Error(`${label} exhausted retries`);
  }
}

function isPuzzleGenre(item: ItunesSearchResultItem): boolean {
  if (item.primaryGenreId === Number(APPLE_PUZZLE_GENRE_ID)) return true;
  if (Array.isArray(item.genreIds) && item.genreIds.includes(APPLE_PUZZLE_GENRE_ID)) return true;
  return false;
}

function parseIsoReleaseDate(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export async function scrapeAppStore(
  country: string,
  snapshotDate: string,
): Promise<ScrapeResult> {
  const limiter = new AppleRateLimiter(APPLE_MIN_REQUEST_INTERVAL_MS);
  const discovered = new Map<string, DiscoveredIosEntry>();
  const lookupMetadata = new Map<string, ItunesSearchResultItem>();
  const errors: string[] = [];

  let topFreeCount = 0;
  let topGrossingCount = 0;
  let searchHitsCount = 0;

  const registerApp = (
    appId: string,
    chartType: ChartType,
    rank: number | null,
    opts?: {
      keyword?: string;
      title?: string;
      developer?: string;
      icon?: string | null;
      url?: string;
      bundleId?: string | null;
    },
  ) => {
    if (!appId) return;
    let entry = discovered.get(appId);
    if (!entry) {
      entry = {
        appId,
        charts: [],
        keywords: new Set(),
        fallbackTitle: opts?.title,
        fallbackDeveloper: opts?.developer,
        fallbackIcon: opts?.icon ?? null,
        fallbackUrl: opts?.url,
        fallbackBundleId: opts?.bundleId ?? null,
      };
      discovered.set(appId, entry);
    }
    if (!entry.charts.some((c) => c.chartType === chartType)) {
      entry.charts.push({ chartType, rank });
    }
    if (opts?.keyword) entry.keywords.add(opts.keyword);
  };

  // 1. RSS Feeds (Top Free & Top Grossing for Puzzle genre 7012)
  const rssCharts: Array<{ slug: string; chartType: ChartType }> = [
    { slug: 'topfreeapplications', chartType: 'top_free' },
    { slug: 'topgrossingapplications', chartType: 'top_grossing' },
  ];

  for (const chart of rssCharts) {
    const rssUrl = `https://itunes.apple.com/${encodeURIComponent(country)}/rss/${chart.slug}/limit=${TOP_CHART_LIMIT}/genre=${APPLE_PUZZLE_GENRE_ID}/json`;
    try {
      const data = await limiter.fetchJson<RssFeedResponse>(
        rssUrl,
        `iOS RSS ${chart.chartType} (${country})`,
      );
      const rawEntries = data.feed?.entry;
      const entries = Array.isArray(rawEntries) ? rawEntries : rawEntries ? [rawEntries] : [];

      if (chart.chartType === 'top_free') topFreeCount = entries.length;
      if (chart.chartType === 'top_grossing') topGrossingCount = entries.length;

      entries.forEach((item, idx) => {
        const appId = item.id?.attributes?.['im:id'];
        if (!appId) return;
        const images = item['im:image'] ?? [];
        const bestIcon = images.length > 0 ? images[images.length - 1]?.label ?? null : null;
        registerApp(appId, chart.chartType, idx + 1, {
          title: item['im:name']?.label,
          developer: item['im:artist']?.label,
          icon: bestIcon,
          url: item.id?.label,
          bundleId: item.id?.attributes?.['im:bundleId'] ?? null,
        });
      });
    } catch (err) {
      errors.push(`iOS RSS ${chart.chartType} (${country}): ${String(err)}`);
    }
  }

  // 2. iTunes Search API by Puzzle sub-genre keywords
  for (const keyword of PUZZLE_KEYWORDS) {
    const searchUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(
      keyword,
    )}&country=${encodeURIComponent(country)}&entity=software&genreId=${APPLE_PUZZLE_GENRE_ID}&limit=${SEARCH_LIMIT_IOS}`;
    try {
      const data = await limiter.fetchJson<ItunesApiResponse>(
        searchUrl,
        `iOS Search "${keyword}" (${country})`,
      );
      const items = (data.results ?? []).filter(isPuzzleGenre);
      searchHitsCount += items.length;
      for (const item of items) {
        if (!item.trackId) continue;
        const appId = String(item.trackId);
        lookupMetadata.set(appId, item);
        registerApp(appId, 'search', null, {
          keyword,
          title: item.trackName,
          developer: item.sellerName ?? item.artistName,
          icon: item.artworkUrl512 ?? item.artworkUrl100 ?? null,
          url: item.trackViewUrl,
          bundleId: item.bundleId ?? null,
        });
      }
    } catch (err) {
      errors.push(`iOS Search "${keyword}" (${country}): ${String(err)}`);
    }
  }

  // 3. Batch Lookup (100-150 IDs per request) for all discovered IDs
  const allIds = Array.from(discovered.keys());
  const batches = chunkArray(allIds, APPLE_LOOKUP_BATCH_SIZE);

  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i];
    const lookupUrl = `https://itunes.apple.com/lookup?id=${batch.join(',')}&country=${encodeURIComponent(country)}`;
    try {
      const data = await limiter.fetchJson<ItunesApiResponse>(
        lookupUrl,
        `iOS Lookup batch ${i + 1}/${batches.length} (${country})`,
      );
      for (const item of data.results ?? []) {
        if (!item.trackId) continue;
        lookupMetadata.set(String(item.trackId), item);
      }
    } catch (err) {
      errors.push(`iOS Lookup batch ${i + 1} (${country}): ${String(err)}`);
    }
  }

  const apps: AppRecord[] = [];
  const snapshots: SnapshotRecord[] = [];

  for (const [appId, entry] of discovered.entries()) {
    const meta = lookupMetadata.get(appId);
    const title = meta?.trackName ?? entry.fallbackTitle;
    if (!title) continue;

    const developer = meta?.sellerName ?? meta?.artistName ?? entry.fallbackDeveloper ?? 'Unknown';
    const releaseDate = parseIsoReleaseDate(meta?.releaseDate);
    const url =
      meta?.trackViewUrl ??
      entry.fallbackUrl ??
      `https://apps.apple.com/${country}/app/id${encodeURIComponent(appId)}`;
    const iconUrl = meta?.artworkUrl512 ?? meta?.artworkUrl100 ?? entry.fallbackIcon ?? null;
    const bundleId = meta?.bundleId ?? entry.fallbackBundleId ?? null;
    const ratingsCount = typeof meta?.userRatingCount === 'number' ? meta.userRatingCount : null;
    const score = typeof meta?.averageUserRating === 'number' ? meta.averageUserRating : null;

    apps.push({
      store: 'app_store',
      app_id: appId,
      title,
      developer,
      release_date: releaseDate,
      version: meta?.version ?? null,
      description: meta?.description ? meta.description.slice(0, 1200) : null,
      icon_url: iconUrl,
      url,
      bundle_id: bundleId,
      matched_keywords: Array.from(entry.keywords),
    });

    for (const chart of entry.charts) {
      snapshots.push({
        snapshot_date: snapshotDate,
        store: 'app_store',
        country,
        app_id: appId,
        chart_type: chart.chartType,
        rank: chart.rank,
        real_installs: null,
        ratings_count: ratingsCount,
        score,
      });
    }
  }

  return {
    store: 'app_store',
    country,
    apps,
    snapshots,
    stats: {
      topFreeCount,
      topGrossingCount,
      searchHitsCount,
      similarHitsCount: 0,
      new30dSeedsCount: 0,
      metadataFetchedCount: lookupMetadata.size,
      fallbackUsedCount: 0,
      errors,
    },
  };
}
