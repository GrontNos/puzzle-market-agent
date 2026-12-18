import gplay from 'google-play-scraper';
import * as cheerio from 'cheerio';
import {
  GP_CONCURRENCY,
  GP_MAX_SIMILAR_SEEDS,
  GP_REQUEST_DELAY_MS,
  NEW_GAME_30D,
  PUZZLE_KEYWORDS,
  SEARCH_LIMIT_GP,
  TOP_CHART_LIMIT,
  diffDaysIso,
} from '../config.js';
import type { AppRecord, ChartType, ScrapeResult, SnapshotRecord } from '../types.js';

interface DiscoveredEntry {
  appId: string;
  charts: Array<{ chartType: ChartType; rank: number | null }>;
  keywords: Set<string>;
}

interface RawAppDetail {
  appId: string;
  title?: string;
  developer?: string;
  summary?: string;
  description?: string;
  released?: string;
  version?: string;
  realInstalls?: number;
  maxInstalls?: number;
  minInstalls?: number;
  ratings?: number;
  score?: number;
  icon?: string;
  url?: string;
  genre?: string;
  genreId?: string;
  categories?: Array<{ name?: string; id?: string | null }>;
}

const PUZZLE_GENRE_HINTS = ['puzzle', 'board', 'card', 'casual', 'word', 'trivia', 'arcade'];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function parseGoogleReleaseDate(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;

  const parsed = new Date(`${trimmed} UTC`);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getUTCFullYear();
    const m = String(parsed.getUTCMonth() + 1).padStart(2, '0');
    const d = String(parsed.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return null;
}

function isPuzzleOrGameRelevant(detail: RawAppDetail, fromTopChart: boolean): boolean {
  if (fromTopChart) return true;
  const genreId = (detail.genreId ?? '').toUpperCase();
  const genre = (detail.genre ?? '').toLowerCase();
  const categories = (detail.categories ?? []).map((c) => `${c.id ?? ''} ${c.name ?? ''}`.toLowerCase());

  if (genreId === 'GAME_PUZZLE') return true;
  if (genreId.startsWith('GAME_')) {
    return PUZZLE_GENRE_HINTS.some((hint) => genre.includes(hint) || genreId.toLowerCase().includes(hint));
  }
  if (categories.some((c) => c.includes('game_puzzle') || c.includes('puzzle'))) return true;
  return genre.includes('puzzle');
}

async function withRetry<T>(fn: () => Promise<T>, label: string, retries = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const backoff = attempt * 1200 + Math.floor(Math.random() * 400);
      if (attempt < retries) {
        await sleep(backoff);
      }
    }
  }
  throw new Error(`${label} failed after ${retries} attempts: ${String(lastErr)}`);
}

/**
 * Fallback parser using cheerio + AF_initDataCallback HTML inspection
 * when google-play-scraper fails to extract installs or release date.
 */
export async function fetchGooglePlayHtmlFallback(
  appId: string,
  country: string,
): Promise<Partial<RawAppDetail> | null> {
  const url = `https://play.google.com/store/apps/details?id=${encodeURIComponent(appId)}&hl=en&gl=${encodeURIComponent(country)}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });
  if (!res.ok) return null;

  const html = await res.text();
  const $ = cheerio.load(html);

  let ds5Payload: unknown = null;
  $('script').each((_, el) => {
    const text = $(el).html() ?? '';
    if (!text.includes('AF_initDataCallback') || !text.includes("key: 'ds:5'")) return;
    const match = text.match(/data:([\s\S]*?),\s*sideChannel:/);
    if (match?.[1]) {
      try {
        ds5Payload = JSON.parse(match[1]);
      } catch {
        // Ignore parse failures on non-JSON blocks
      }
    }
  });

  const result: Partial<RawAppDetail> = { appId, url };
  if (Array.isArray(ds5Payload)) {
    const root = (ds5Payload as unknown[])[1] as unknown[] | undefined;
    const info = Array.isArray(root) ? (root[2] as unknown[] | undefined) : undefined;
    if (Array.isArray(info)) {
      const installsArr = info[13] as unknown[] | undefined;
      if (Array.isArray(installsArr)) {
        if (typeof installsArr[1] === 'number') result.minInstalls = installsArr[1];
        if (typeof installsArr[2] === 'number') {
          result.maxInstalls = installsArr[2];
          result.realInstalls = installsArr[2];
        }
      }
      const releasedArr = info[10] as unknown[] | undefined;
      if (Array.isArray(releasedArr) && typeof releasedArr[0] === 'string') {
        result.released = releasedArr[0];
      }
      const ratingArr = info[51] as unknown[] | undefined;
      if (Array.isArray(ratingArr)) {
        const scoreTuple = ratingArr[0] as unknown[] | undefined;
        const ratingsTuple = ratingArr[2] as unknown[] | undefined;
        if (Array.isArray(scoreTuple) && typeof scoreTuple[1] === 'number') {
          result.score = scoreTuple[1];
        }
        if (Array.isArray(ratingsTuple) && typeof ratingsTuple[1] === 'number') {
          result.ratings = ratingsTuple[1];
        }
      }
    }
  }

  // Fallback regex over HTML text for "Released on" if ds:5 structure changed
  if (!result.released) {
    const bodyText = $.text();
    const relMatch = bodyText.match(/Released on\s*([A-Z][a-z]{2}\s+\d{1,2},\s+\d{4})/);
    if (relMatch?.[1]) result.released = relMatch[1];
  }

  return result;
}

async function runPool<T, R>(
  items: T[],
  concurrency: number,
  delayMs: number,
  worker: (item: T, idx: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function next(): Promise<void> {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx], idx);
      if (delayMs > 0) await sleep(delayMs);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => next());
  await Promise.all(workers);
  return results;
}

export async function scrapeGooglePlay(
  country: string,
  snapshotDate: string,
): Promise<ScrapeResult> {
  const discovered = new Map<string, DiscoveredEntry>();
  const errors: string[] = [];
  let topFreeCount = 0;
  let topGrossingCount = 0;
  let searchHitsCount = 0;
  let similarHitsCount = 0;
  let fallbackUsedCount = 0;

  const registerApp = (appId: string, chartType: ChartType, rank: number | null, keyword?: string) => {
    if (!appId) return;
    let entry = discovered.get(appId);
    if (!entry) {
      entry = { appId, charts: [], keywords: new Set() };
      discovered.set(appId, entry);
    }
    if (!entry.charts.some((c) => c.chartType === chartType)) {
      entry.charts.push({ chartType, rank });
    }
    if (keyword) entry.keywords.add(keyword);
  };

  // 1. Top Charts: GAME_PUZZLE TOP_FREE & GROSSING (max 200 each)
  const gplayCategory = gplay.category as unknown as Record<string, never>;
  const gplayCollection = gplay.collection as unknown as Record<string, never>;

  try {
    const topFree = await withRetry(
      () =>
        gplay.list({
          category: gplayCategory.GAME_PUZZLE,
          collection: gplayCollection.TOP_FREE,
          num: TOP_CHART_LIMIT,
          country,
          lang: 'en',
        }),
      `GP TOP_FREE (${country})`,
    );
    topFreeCount = topFree.length;
    topFree.forEach((item, idx) => registerApp(item.appId, 'top_free', idx + 1));
  } catch (err) {
    errors.push(`GP TOP_FREE (${country}): ${String(err)}`);
  }

  try {
    const topGrossing = await withRetry(
      () =>
        gplay.list({
          category: gplayCategory.GAME_PUZZLE,
          collection: gplayCollection.GROSSING,
          num: TOP_CHART_LIMIT,
          country,
          lang: 'en',
        }),
      `GP GROSSING (${country})`,
    );
    topGrossingCount = topGrossing.length;
    topGrossing.forEach((item, idx) => registerApp(item.appId, 'top_grossing', idx + 1));
  } catch (err) {
    errors.push(`GP GROSSING (${country}): ${String(err)}`);
  }

  // 2. Search sub-genre Puzzle keywords
  for (const keyword of PUZZLE_KEYWORDS) {
    try {
      const results = await withRetry(
        () =>
          gplay.search({
            term: keyword,
            num: SEARCH_LIMIT_GP,
            country,
            lang: 'en',
            price: 'all',
          }),
        `GP search "${keyword}" (${country})`,
      );
      searchHitsCount += results.length;
      for (const item of results) {
        registerApp(item.appId, 'search', null, keyword);
      }
      await sleep(GP_REQUEST_DELAY_MS);
    } catch (err) {
      errors.push(`GP search "${keyword}" (${country}): ${String(err)}`);
    }
  }

  // 3. Fetch full metadata via app() for all discovered candidates
  const detailMap = new Map<string, RawAppDetail>();
  const initialIds = Array.from(discovered.keys());

  const fetchDetail = async (appId: string): Promise<RawAppDetail | null> => {
    try {
      const detail = (await withRetry(
        () => gplay.app({ appId, country, lang: 'en' }),
        `GP app(${appId})`,
        2,
      )) as unknown as RawAppDetail;

      const hasInstalls =
        detail.realInstalls != null || detail.maxInstalls != null || detail.minInstalls != null;
      if (!hasInstalls || !detail.released) {
        const fb = await fetchGooglePlayHtmlFallback(appId, country).catch(() => null);
        if (fb) {
          fallbackUsedCount++;
          detail.realInstalls = detail.realInstalls ?? fb.realInstalls;
          detail.maxInstalls = detail.maxInstalls ?? fb.maxInstalls;
          detail.minInstalls = detail.minInstalls ?? fb.minInstalls;
          detail.released = detail.released ?? fb.released;
          detail.ratings = detail.ratings ?? fb.ratings;
          detail.score = detail.score ?? fb.score;
        }
      }
      return detail;
    } catch {
      const fb = await fetchGooglePlayHtmlFallback(appId, country).catch(() => null);
      if (fb && fb.appId) {
        fallbackUsedCount++;
        return fb as RawAppDetail;
      }
      return null;
    }
  };

  const initialDetails = await runPool(initialIds, GP_CONCURRENCY, GP_REQUEST_DELAY_MS, fetchDetail);
  for (const d of initialDetails) {
    if (d?.appId) detailMap.set(d.appId, d);
  }

  // 4. Identify games <= 30 days old and expand 1 level via similar()
  const newSeeds: string[] = [];
  for (const [appId, detail] of detailMap.entries()) {
    const entry = discovered.get(appId);
    const fromTopChart = entry?.charts.some((c) => c.chartType === 'top_free' || c.chartType === 'top_grossing') ?? false;
    if (!isPuzzleOrGameRelevant(detail, fromTopChart)) continue;

    const releaseIso = parseGoogleReleaseDate(detail.released);
    if (!releaseIso) continue;
    const age = diffDaysIso(snapshotDate, releaseIso);
    if (age >= 0 && age <= NEW_GAME_30D) {
      newSeeds.push(appId);
    }
  }

  const cappedSeeds = newSeeds.slice(0, GP_MAX_SIMILAR_SEEDS);
  const similarNewIds: string[] = [];

  for (const seedId of cappedSeeds) {
    try {
      const simItems = await withRetry(
        () => gplay.similar({ appId: seedId, country, lang: 'en', fullDetail: false }),
        `GP similar(${seedId})`,
        2,
      );
      if (Array.isArray(simItems)) {
        for (const item of simItems) {
          if (!discovered.has(item.appId)) {
            similarNewIds.push(item.appId);
          }
          registerApp(item.appId, 'similar', null);
        }
        similarHitsCount += simItems.length;
      }
      await sleep(GP_REQUEST_DELAY_MS);
    } catch (err) {
      const msg = String(err);
      // google-play-scraper throws TypeError when a brand-new app has no Similar shelf yet
      if (!msg.includes("reading 'length'")) {
        errors.push(`GP similar(${seedId}): ${msg}`);
      }
    }
  }

  const uniqueSimilarToFetch = Array.from(new Set(similarNewIds));
  if (uniqueSimilarToFetch.length > 0) {
    const simDetails = await runPool(uniqueSimilarToFetch, GP_CONCURRENCY, GP_REQUEST_DELAY_MS, fetchDetail);
    for (const d of simDetails) {
      if (d?.appId) detailMap.set(d.appId, d);
    }
  }

  // Build final AppRecord[] and SnapshotRecord[]
  const apps: AppRecord[] = [];
  const snapshots: SnapshotRecord[] = [];

  for (const [appId, entry] of discovered.entries()) {
    const detail = detailMap.get(appId);
    if (!detail || !detail.title) continue;

    const fromTopChart = entry.charts.some((c) => c.chartType === 'top_free' || c.chartType === 'top_grossing');
    if (!isPuzzleOrGameRelevant(detail, fromTopChart)) continue;

    const releaseDate = parseGoogleReleaseDate(detail.released);
    const realInstalls =
      detail.realInstalls ?? detail.maxInstalls ?? detail.minInstalls ?? null;
    const ratingsCount = typeof detail.ratings === 'number' ? detail.ratings : null;
    const score = typeof detail.score === 'number' ? detail.score : null;

    apps.push({
      store: 'google_play',
      app_id: appId,
      title: detail.title,
      developer: detail.developer ?? 'Unknown',
      release_date: releaseDate,
      version: detail.version ?? null,
      description: (detail.description ?? detail.summary)?.slice(0, 1200) ?? null,
      icon_url: detail.icon ?? null,
      url: detail.url ?? `https://play.google.com/store/apps/details?id=${encodeURIComponent(appId)}`,
      bundle_id: appId,
      matched_keywords: Array.from(entry.keywords),
    });

    for (const chart of entry.charts) {
      snapshots.push({
        snapshot_date: snapshotDate,
        store: 'google_play',
        country,
        app_id: appId,
        chart_type: chart.chartType,
        rank: chart.rank,
        real_installs: realInstalls,
        ratings_count: ratingsCount,
        score,
      });
    }
  }

  return {
    store: 'google_play',
    country,
    apps,
    snapshots,
    stats: {
      topFreeCount,
      topGrossingCount,
      searchHitsCount,
      similarHitsCount,
      new30dSeedsCount: newSeeds.length,
      metadataFetchedCount: detailMap.size,
      fallbackUsedCount,
      errors,
    },
  };
}
