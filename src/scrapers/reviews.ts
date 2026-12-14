import gplay from 'google-play-scraper';
import { APPLE_MIN_REQUEST_INTERVAL_MS } from '../config.js';
import type { NormalizedReview, Store } from '../types.js';

interface AppStoreRssReviewEntry {
  title?: { label?: string };
  content?: { label?: string };
  updated?: { label?: string };
  'im:rating'?: { label?: string };
}

interface AppStoreRssReviewResponse {
  feed?: {
    entry?: AppStoreRssReviewEntry | AppStoreRssReviewEntry[];
  };
}

let lastAppleReviewRequestAt = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchAppleJsonWithRateLimit<T>(url: string, label: string, retries = 3): Promise<T | null> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    const now = Date.now();
    const waitMs = Math.max(0, lastAppleReviewRequestAt + APPLE_MIN_REQUEST_INTERVAL_MS - now);
    if (waitMs > 0) await sleep(waitMs);
    lastAppleReviewRequestAt = Date.now();

    try {
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'PuzzleMarketAgent/1.0',
        },
      });
      if (res.status === 429 || res.status === 403 || res.status >= 500) {
        if (attempt < retries) {
          await sleep(4000 * attempt);
          continue;
        }
        return null;
      }
      if (!res.ok) return null;
      return (await res.json()) as T;
    } catch {
      if (attempt < retries) await sleep(2000 * attempt);
    }
  }
  return null;
}

export async function fetchGooglePlayReviews(
  appId: string,
  country = 'us',
  num = 60,
): Promise<NormalizedReview[]> {
  try {
    const gplaySort = gplay.sort as unknown as Record<string, never>;
    const res = await gplay.reviews({
      appId,
      lang: 'en',
      country,
      sort: gplaySort.NEWEST,
      num,
    });

    const items = Array.isArray(res?.data) ? res.data : [];
    return items
      .filter((r) => typeof r.text === 'string' && r.text.trim().length > 0)
      .map((r) => ({
        rating: typeof r.score === 'number' ? r.score : 0,
        title: typeof r.title === 'string' ? r.title.trim() : '',
        text: r.text.trim(),
        date: typeof r.date === 'string' ? r.date.slice(0, 10) : '',
      }));
  } catch (err) {
    console.warn(`[Reviews] GP reviews failed for ${appId}: ${String(err)}`);
    return [];
  }
}

export async function fetchAppStoreReviews(
  appId: string,
  country = 'us',
  maxPages = 2,
): Promise<NormalizedReview[]> {
  const collected: NormalizedReview[] = [];

  for (let page = 1; page <= maxPages; page++) {
    const url = `https://itunes.apple.com/${encodeURIComponent(
      country,
    )}/rss/customerreviews/page=${page}/id=${encodeURIComponent(appId)}/sortby=mostrecent/json`;
    const data = await fetchAppleJsonWithRateLimit<AppStoreRssReviewResponse>(
      url,
      `iOS reviews ${appId} p${page}`,
    );
    const raw = data?.feed?.entry;
    const entries = Array.isArray(raw) ? raw : raw ? [raw] : [];
    if (entries.length === 0) break;

    let addedOnPage = 0;
    for (const entry of entries) {
      const ratingStr = entry['im:rating']?.label;
      if (!ratingStr) continue; // First entry in Apple RSS is sometimes app metadata without im:rating
      const rating = Number(ratingStr);
      const text = entry.content?.label?.trim() ?? '';
      if (!text || Number.isNaN(rating)) continue;

      collected.push({
        rating,
        title: entry.title?.label?.trim() ?? '',
        text,
        date: entry.updated?.label?.slice(0, 10) ?? '',
      });
      addedOnPage++;
    }

    if (addedOnPage === 0 || collected.length >= 60) break;
  }

  return collected;
}

/**
 * Keep a balanced sample prioritizing negative/critical reviews (1-3 stars, max 35)
 * plus positive reviews (4-5 stars, max 15) to uncover both weaknesses and hooks.
 */
export function balanceReviews(
  reviews: NormalizedReview[],
  maxNegative = 35,
  maxPositive = 15,
): NormalizedReview[] {
  const negative = reviews
    .filter((r) => r.rating >= 1 && r.rating <= 3)
    .slice(0, maxNegative)
    .map((r) => ({ ...r, text: r.text.slice(0, 350) }));

  const positive = reviews
    .filter((r) => r.rating >= 4)
    .slice(0, maxPositive)
    .map((r) => ({ ...r, text: r.text.slice(0, 350) }));

  return [...negative, ...positive];
}

export async function fetchBalancedReviewsForApp(
  store: Store,
  appId: string,
  country = 'us',
): Promise<NormalizedReview[]> {
  const raw =
    store === 'google_play'
      ? await fetchGooglePlayReviews(appId, country, 60)
      : await fetchAppStoreReviews(appId, country, 2);
  return balanceReviews(raw, 35, 15);
}

export async function fetchAppDescriptionIfMissing(
  store: Store,
  appId: string,
  country = 'us',
): Promise<string | null> {
  try {
    if (store === 'google_play') {
      const detail = await gplay.app({ appId, country, lang: 'en' });
      return detail.description ? detail.description.slice(0, 1200) : null;
    }

    const url = `https://itunes.apple.com/lookup?id=${encodeURIComponent(appId)}&country=${encodeURIComponent(country)}`;
    const res = await fetchAppleJsonWithRateLimit<{
      results?: Array<{ description?: string }>;
    }>(url, `iOS lookup desc ${appId}`);
    const desc = res?.results?.[0]?.description;
    return desc ? desc.slice(0, 1200) : null;
  } catch {
    return null;
  }
}
