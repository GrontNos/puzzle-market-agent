import gplay from 'google-play-scraper';
import { diffDaysIso } from '../config.js';
import type { MarketDatabase } from '../db/database.js';
import type { AppRecord } from '../types.js';

interface AptoideMetaResponse {
  data?: {
    added?: string;
    modified?: string;
    file?: {
      vername?: string;
    };
  };
}

export interface ReleaseEnrichResult {
  checkedCount: number;
  updatedDatesCount: number;
  updatedVersionsCount: number;
  updates: Array<{
    app_id: string;
    title: string;
    old_date: string | null;
    new_date: string;
    source: string;
  }>;
}

function toIsoDateOnly(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  const y = parsed.getUTCFullYear();
  const m = String(parsed.getUTCMonth() + 1).padStart(2, '0');
  const d = String(parsed.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function fetchOldestGoogleReviewDate(appId: string, country = 'us'): Promise<string | null> {
  try {
    const gplaySort = gplay.sort as unknown as Record<string, never>;
    const res = await gplay.reviews({
      appId,
      lang: 'en',
      country,
      sort: gplaySort.NEWEST,
      num: 80,
    });
    const items = Array.isArray(res?.data) ? res.data : [];
    let oldest: string | null = null;
    for (const item of items) {
      const iso = toIsoDateOnly(item.date);
      if (!iso) continue;
      if (!oldest || iso < oldest) oldest = iso;
    }
    return oldest;
  } catch {
    return null;
  }
}

async function fetchAptoideReleaseMeta(
  appId: string,
): Promise<{ addedDate: string | null; version: string | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      `https://ws75.aptoide.com/api/7/app/getMeta?package_name=${encodeURIComponent(appId)}`,
      { signal: controller.signal },
    );
    if (!res.ok) return { addedDate: null, version: null };
    const json = (await res.json()) as AptoideMetaResponse;
    return {
      addedDate: toIsoDateOnly(json.data?.added),
      version: json.data?.file?.vername ?? null,
    };
  } catch {
    return { addedDate: null, version: null };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Enrich Google Play apps that report <= 14 days old (or lack release_date)
 * by checking:
 *  1) SQLite first_seen_at (captured during Early Access / Testing)
 *  2) Oldest review date (often predates Production push)
 *  3) Aptoide public metadata (added timestamp)
 *  4) App version backfill (to flag v1.0.3+ soft-launched apps)
 */
export async function enrichRecentGooglePlayReleases(
  db: MarketDatabase,
  snapshotDate: string,
  maxAgeDays = 14,
  maxAppsToProbe = 45,
): Promise<ReleaseEnrichResult> {
  const appsMap = db.getAllAppsMap();
  const recentDatedCandidates: AppRecord[] = [];
  let updatedDatesCount = 0;
  let updatedVersionsCount = 0;
  const updates: ReleaseEnrichResult['updates'] = [];

  for (const app of appsMap.values()) {
    if (app.store !== 'google_play') continue;
    const baseDate = app.effective_release_date ?? app.release_date;

    // Fast local pass (0 network calls): if missing release_date or first_seen_at is earlier, record first_seen
    const firstSeenIso = toIsoDateOnly(app.first_seen_at);
    if (firstSeenIso && (!baseDate || firstSeenIso < baseDate)) {
      if (db.updateEffectiveReleaseDate('google_play', app.app_id, firstSeenIso, 'first_seen')) {
        updatedDatesCount++;
        updates.push({
          app_id: app.app_id,
          title: app.title,
          old_date: baseDate,
          new_date: firstSeenIso,
          source: 'first_seen',
        });
      }
    }

    if (!app.release_date) continue;
    const age = diffDaysIso(snapshotDate, baseDate ?? app.release_date);
    if (age >= 0 && age <= maxAgeDays) {
      recentDatedCandidates.push(app);
    }
  }

  // Prioritize newest store-dated apps first so brand-new Production pushes (e.g. Link Loot) always get probed
  recentDatedCandidates.sort((a, b) => {
    const dA = a.effective_release_date ?? a.release_date ?? '0000-00-00';
    const dB = b.effective_release_date ?? b.release_date ?? '0000-00-00';
    return dB.localeCompare(dA);
  });

  const targetApps = recentDatedCandidates.slice(0, maxAppsToProbe);

  for (const app of targetApps) {
    let bestDate = app.effective_release_date ?? app.release_date ?? null;
    let bestSource = app.release_date_source ?? (app.release_date ? 'store' : '');

    // 1. Backfill version if missing on existing DB records
    if (!app.version) {
      try {
        const detail = await gplay.app({ appId: app.app_id, country: 'us', lang: 'en' });
        if (detail.version && detail.version !== 'VARY') {
          db.updateAppVersion('google_play', app.app_id, detail.version);
          updatedVersionsCount++;
        }
      } catch {
        // Ignore transient lookup failures
      }
    }

    // 2. Probe Google Play reviews (US & GB) for earlier review dates
    const [revUs, revGb, aptoide] = await Promise.all([
      fetchOldestGoogleReviewDate(app.app_id, 'us'),
      fetchOldestGoogleReviewDate(app.app_id, 'gb'),
      fetchAptoideReleaseMeta(app.app_id),
    ]);

    for (const revDate of [revUs, revGb]) {
      if (revDate && (!bestDate || revDate < bestDate)) {
        bestDate = revDate;
        bestSource = 'review';
      }
    }

    if (aptoide.addedDate && (!bestDate || aptoide.addedDate < bestDate)) {
      bestDate = aptoide.addedDate;
      bestSource = 'aptoide';
    }

    if (bestDate && bestSource) {
      const changed = db.updateEffectiveReleaseDate('google_play', app.app_id, bestDate, bestSource);
      if (changed) {
        updatedDatesCount++;
        updates.push({
          app_id: app.app_id,
          title: app.title,
          old_date: app.effective_release_date ?? app.release_date,
          new_date: bestDate,
          source: bestSource,
        });
      }
    }
  }

  return {
    checkedCount: targetApps.length,
    updatedDatesCount,
    updatedVersionsCount,
    updates,
  };
}
