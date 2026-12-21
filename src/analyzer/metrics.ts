import {
  COUNTRY_PRIORITY,
  HYGIENE_THRESHOLDS,
  NEW_GAME_30D,
  NEW_GAME_7D,
  RISING_SCORE_WEIGHTS,
  diffDaysIso,
} from '../config.js';
import type { MarketDatabase } from '../db/database.js';
import type {
  AnalyzedAppMetric,
  CrossPlatformMatch,
  ReportSummary,
  Store,
} from '../types.js';
import {
  classifyMonetizationTier,
  classifySignalTier,
  isFilteredSpamOrUtility,
  isSoftLaunchFlagged,
} from './signals.js';

export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[:\-–—|!?,.'"`~@#$%^&*+=/\\]/g, ' ')
    .replace(/\b(game|games|puzzle|puzzles|free|offline|classic|master|pro|3d|2d|inc|ltd|llc|studio|studios|co|gmbh)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[:\-–—|].*$/, '') // Drop subtitle after ":" or "-" when matching
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenJaccard(a: string, b: string): number {
  const setA = new Set(a.split(' ').filter((w) => w.length >= 2));
  const setB = new Set(b.split(' ').filter((w) => w.length >= 2));
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const w of setA) {
    if (setB.has(w)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function computeRisingScore(params: {
  store?: Store;
  dailyDownloads: number | null;
  dailyRatingsDelta: number;
  rankChange: number;
  bestRank: number | null;
  topFreeRank?: number | null;
  topGrossingRank?: number | null;
  daysSinceRelease: number | null;
  isSoftLaunchSuspect?: boolean;
  isCrossPlatform?: boolean;
  activeCountryCount?: number;
}): number {
  const {
    store,
    dailyDownloads,
    dailyRatingsDelta,
    rankChange,
    bestRank,
    topFreeRank,
    topGrossingRank,
    daysSinceRelease,
    isSoftLaunchSuspect = false,
    isCrossPlatform = false,
    activeCountryCount = 1,
  } = params;

  const w = RISING_SCORE_WEIGHTS;

  const freshnessWeight =
    daysSinceRelease != null && daysSinceRelease <= NEW_GAME_7D
      ? isSoftLaunchSuspect
        ? w.freshness7dSoftLaunch
        : w.freshness7d
      : daysSinceRelease != null && daysSinceRelease <= NEW_GAME_30D
        ? w.freshness30d
        : daysSinceRelease != null && daysSinceRelease <= 90
          ? w.freshness90d
          : w.freshnessDefault;

  const velocityComponent =
    store === 'app_store'
      ? Math.log1p(Math.max(0, dailyRatingsDelta)) * w.iosRatingsWeight
      : Math.log1p(Math.max(0, dailyDownloads ?? 0)) * w.gpDownloadsWeight +
        Math.log1p(Math.max(0, dailyRatingsDelta)) * w.gpRatingsWeight;

  const rankMomentumComponent =
    rankChange > 0 ? Math.min(rankChange, w.rankMomentumCap) * w.rankMomentumWeight : 0;

  const effectiveFreeRank = topFreeRank ?? (topGrossingRank == null ? bestRank : null);
  const freeChartBonus =
    effectiveFreeRank != null ? Math.max(0, 201 - effectiveFreeRank) * w.freeChartWeight : 0;

  const grossingBonus =
    topGrossingRank != null
      ? w.grossingBaseBonus + Math.max(0, 201 - topGrossingRank) * w.grossingChartWeight
      : 0;

  const crossPlatformBonus = isCrossPlatform ? w.crossPlatformBonus : 0;
  const multiMarketBonus = Math.min(
    Math.max(0, activeCountryCount - 1) * w.multiMarketBonusPerCountry,
    w.multiMarketBonusCap,
  );

  const rawScore =
    (velocityComponent +
      rankMomentumComponent +
      freeChartBonus +
      grossingBonus +
      crossPlatformBonus +
      multiMarketBonus) *
    freshnessWeight;

  return Math.round(rawScore * 100) / 100;
}

function isVersionAboveInitial(version?: string | null): boolean {
  if (!version) return false;
  const match = version.trim().match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!match) return false;
  const major = Number(match[1] ?? 0);
  const minor = Number(match[2] ?? 0);
  const patch = Number(match[3] ?? 0);
  if (major >= 2) return true;
  if (major === 1 && minor >= 1) return true;
  if (major === 1 && minor === 0 && patch >= 2) return true;
  if (major === 0 && minor >= 2) return true;
  if (major === 0 && minor === 1 && patch >= 2) return true;
  if (major === 0 && minor === 0 && patch >= 3) return true;
  return false;
}

function isHeavilyIteratedVersion(version?: string | null): boolean {
  if (!version) return false;
  const match = version.trim().match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!match) return false;
  const major = Number(match[1] ?? 0);
  const minor = Number(match[2] ?? 0);
  if (major >= 2) return true;
  if (major === 1 && minor >= 3) return true;
  if (major === 0 && minor >= 5) return true;
  return false;
}

function buildReleaseFlag(params: {
  store: AnalyzedAppMetric['store'];
  storeReleaseDate: string | null;
  effectiveReleaseDate: string | null;
  releaseSource: string;
  version: string | null;
  realInstalls: number | null;
  snapshotDate: string;
}): string {
  const {
    store,
    storeReleaseDate,
    effectiveReleaseDate,
    releaseSource,
    version,
    realInstalls,
    snapshotDate,
  } = params;

  if (
    storeReleaseDate &&
    effectiveReleaseDate &&
    effectiveReleaseDate < storeReleaseDate
  ) {
    return `⚠️ Ra sớm hơn (${releaseSource}: ${effectiveReleaseDate})`;
  }

  if (store !== 'google_play' || !storeReleaseDate) return '';

  const storeAge = Math.max(0, diffDaysIso(snapshotDate, storeReleaseDate));
  const aboveInitial = isVersionAboveInitial(version);
  const installs = realInstalls ?? 0;

  if (storeAge <= NEW_GAME_7D && (aboveInitial || installs >= 10000)) {
    const reasonParts: string[] = [];
    if (aboveInitial && version) reasonParts.push(`v${version}`);
    if (installs >= 10000) reasonParts.push(`${installs.toLocaleString('en-US')} installs`);
    return `⚠️ Có thể đã test trước (${reasonParts.join(', ')})`;
  }

  if (storeAge <= 14 && (aboveInitial || installs >= 25000)) {
    const reasonParts: string[] = [];
    if (aboveInitial && version) reasonParts.push(`v${version}`);
    if (installs >= 25000) reasonParts.push(`${installs.toLocaleString('en-US')} installs`);
    return `⚠️ Soft-launch (${reasonParts.join(', ')})`;
  }

  if (storeAge <= NEW_GAME_30D && isHeavilyIteratedVersion(version)) {
    return `⚠️ Soft-launch (v${version})`;
  }

  return '';
}

export function analyzeSnapshotDate(
  db: MarketDatabase,
  snapshotDate: string,
  countries?: string[],
): AnalyzedAppMetric[] {
  const appsMap = db.getAllAppsMap();
  const todaySnaps = db.getSnapshotsByDate(snapshotDate, countries);
  const prevSnapsMap = db.getPreviousSnapshotsMap(snapshotDate, countries);

  // Build bidirectional earliest release lookups by normalized title + developer
  const iosEarliestByTitle = new Map<string, { releaseDate: string; devNorm: string }>();
  const gpEarliestByTitle = new Map<string, { releaseDate: string; devNorm: string }>();
  for (const app of appsMap.values()) {
    const hasFabricated = !app.release_date && app.release_date_source === 'first_seen';
    const d = hasFabricated ? null : (app.effective_release_date ?? app.release_date);
    if (!d) continue;
    const key = normalizeTitle(app.title);
    if (!key) continue;
    const targetMap = app.store === 'app_store' ? iosEarliestByTitle : gpEarliestByTitle;
    const existing = targetMap.get(key);
    if (!existing || d < existing.releaseDate) {
      targetMap.set(key, {
        releaseDate: d,
        devNorm: normalizeText(app.developer),
      });
    }
  }

  const analyzed: AnalyzedAppMetric[] = [];

  for (const snap of todaySnaps) {
    const app = appsMap.get(`${snap.store}::${snap.app_id}`);
    if (!app) continue;

    const prev = prevSnapsMap.get(`${snap.store}::${snap.country}::${snap.app_id}`);

    const hasFabricatedFirstSeen =
      !app.release_date && app.release_date_source === 'first_seen';
    let effectiveReleaseDate = hasFabricatedFirstSeen
      ? null
      : (app.effective_release_date ?? app.release_date);
    let releaseDateSource = hasFabricatedFirstSeen
      ? 'unknown'
      : (app.release_date_source ?? (app.release_date ? 'store' : 'unknown'));

    if (snap.store === 'google_play') {
      const gpNormTitle = normalizeTitle(app.title);
      const iosMatch = gpNormTitle ? iosEarliestByTitle.get(gpNormTitle) : undefined;
      if (iosMatch && (!effectiveReleaseDate || iosMatch.releaseDate < effectiveReleaseDate)) {
        const gpDevNorm = normalizeText(app.developer);
        const devSimilarity = tokenJaccard(gpDevNorm, iosMatch.devNorm);
        if (devSimilarity >= 0.3 || gpNormTitle.split(' ').length >= 2) {
          effectiveReleaseDate = iosMatch.releaseDate;
          releaseDateSource = 'ios_cross_platform';
        }
      }
    } else if (snap.store === 'app_store') {
      const iosNormTitle = normalizeTitle(app.title);
      const gpMatch = iosNormTitle ? gpEarliestByTitle.get(iosNormTitle) : undefined;
      if (gpMatch && (!effectiveReleaseDate || gpMatch.releaseDate < effectiveReleaseDate)) {
        const iosDevNorm = normalizeText(app.developer);
        const devSimilarity = tokenJaccard(iosDevNorm, gpMatch.devNorm);
        if (devSimilarity >= 0.3 || iosNormTitle.split(' ').length >= 2) {
          effectiveReleaseDate = gpMatch.releaseDate;
          releaseDateSource = 'gp_cross_platform';
        }
      }
    }

    // Future-date guard: prevent negative ages from invalid future store timestamps
    const isFutureDate = effectiveReleaseDate != null && effectiveReleaseDate > snapshotDate;
    const daysSinceRelease =
      effectiveReleaseDate != null && !isFutureDate
        ? Math.max(0, diffDaysIso(snapshotDate, effectiveReleaseDate))
        : null;

    let releaseFlag = buildReleaseFlag({
      store: snap.store,
      storeReleaseDate: app.release_date,
      effectiveReleaseDate,
      releaseSource: releaseDateSource,
      version: app.version ?? null,
      realInstalls: snap.real_installs,
      snapshotDate,
    });
    if (isFutureDate && !releaseFlag) {
      releaseFlag = `⚠️ Invalid future release date (${effectiveReleaseDate})`;
    }
    const isSoftLaunchSuspect = isSoftLaunchFlagged(releaseFlag);

    let isEstimatedBaseline = false;
    let daysGap = 1;
    let dailyDownloads: number | null = null;
    let dailyRatingsDelta = 0;
    let rankChange = 0;

    if (prev) {
      daysGap = Math.max(1, diffDaysIso(snapshotDate, prev.snapshot_date));

      if (snap.store === 'google_play' && snap.real_installs != null && prev.real_installs != null) {
        dailyDownloads = Math.max(0, (snap.real_installs - prev.real_installs) / daysGap);
      } else if (snap.store === 'google_play' && snap.real_installs != null) {
        dailyDownloads = snap.real_installs / Math.max(daysSinceRelease ?? 1, 1);
        isEstimatedBaseline = true;
      }

      if (snap.ratings_count != null && prev.ratings_count != null) {
        dailyRatingsDelta = Math.max(0, (snap.ratings_count - prev.ratings_count) / daysGap);
      }

      if (prev.best_rank != null && snap.best_rank != null) {
        rankChange = prev.best_rank - snap.best_rank;
      } else if (prev.best_rank == null && snap.best_rank != null) {
        // Newly entered Top 200 chart
        rankChange = 201 - snap.best_rank;
      }
    } else {
      isEstimatedBaseline = true;
      if (snap.store === 'google_play' && snap.real_installs != null) {
        dailyDownloads = snap.real_installs / Math.max(daysSinceRelease ?? 1, 1);
      }
      if (snap.ratings_count != null) {
        dailyRatingsDelta = snap.ratings_count / Math.max(daysSinceRelease ?? 1, 1);
      }
      rankChange = 0;
    }

    if (dailyDownloads != null) {
      dailyDownloads = Math.round(dailyDownloads);
    }
    dailyRatingsDelta = Math.round(dailyRatingsDelta * 100) / 100;

    const risingScore = computeRisingScore({
      store: snap.store,
      dailyDownloads,
      dailyRatingsDelta,
      rankChange,
      bestRank: snap.best_rank,
      topFreeRank: snap.top_free_rank,
      topGrossingRank: snap.top_grossing_rank,
      daysSinceRelease,
      isSoftLaunchSuspect,
      isCrossPlatform: false,
      activeCountryCount: 1,
    });

    const metric: AnalyzedAppMetric = {
      snapshot_date: snapshotDate,
      store: snap.store,
      country: snap.country,
      app_id: snap.app_id,
      title: app.title,
      developer: app.developer,
      release_date: app.release_date,
      effective_release_date: effectiveReleaseDate,
      release_date_source: releaseDateSource,
      release_flag: releaseFlag,
      version: app.version ?? null,
      url: app.url,
      icon_url: app.icon_url,
      bundle_id: app.bundle_id,
      matched_keywords: app.matched_keywords,
      top_free_rank: snap.top_free_rank,
      top_grossing_rank: snap.top_grossing_rank,
      best_rank: snap.best_rank,
      chart_types: snap.chart_types,
      real_installs: snap.real_installs,
      ratings_count: snap.ratings_count,
      score: snap.score,
      days_since_release: daysSinceRelease,
      daily_downloads: dailyDownloads,
      daily_ratings_delta: dailyRatingsDelta,
      rank_change: rankChange,
      rising_score: risingScore,
      is_estimated_baseline: isEstimatedBaseline,
      days_gap: daysGap,
      active_countries: [snap.country],
      is_cross_platform: false,
      is_soft_launch_suspect: isSoftLaunchSuspect,
    };
    metric.monetization_tier = classifyMonetizationTier(metric);
    const sig = classifySignalTier(metric, false);
    metric.signal_tier = sig.tier;
    metric.signal_reason = sig.reason;
    analyzed.push(metric);
  }

  return analyzed;
}

function countryPriorityIdx(country: string): number {
  const idx = COUNTRY_PRIORITY.indexOf(country.toLowerCase());
  return idx === -1 ? 999 : idx;
}

/**
 * Aggregates per-country rows to unique (store, app_id) so report tables don't duplicate
 * the same game across US/GB/VN.
 * - GP installs/downloads are global: take max across measured (!is_estimated_baseline) rows.
 * - iOS ratings are per-storefront: sum ratings_count & daily_ratings_delta across markets.
 */
export function deduplicateByStoreApp(metrics: AnalyzedAppMetric[]): AnalyzedAppMetric[] {
  const grouped = new Map<string, AnalyzedAppMetric[]>();
  for (const m of metrics) {
    const key = `${m.store}::${m.app_id}`;
    const list = grouped.get(key);
    if (list) list.push(m);
    else grouped.set(key, [m]);
  }

  const result: AnalyzedAppMetric[] = [];
  for (const rows of grouped.values()) {
    const sortedPrimary = [...rows].sort((a, b) => {
      if (a.is_estimated_baseline !== b.is_estimated_baseline) {
        return a.is_estimated_baseline ? 1 : -1;
      }
      if (b.rising_score !== a.rising_score) {
        return b.rising_score - a.rising_score;
      }
      return countryPriorityIdx(a.country) - countryPriorityIdx(b.country);
    });
    const primary = sortedPrimary[0];

    const activeCountries = Array.from(
      new Set(rows.map((r) => r.country.toLowerCase())),
    ).sort((a, b) => countryPriorityIdx(a) - countryPriorityIdx(b));

    const minNonNull = (vals: Array<number | null>): number | null => {
      const nums = vals.filter((v): v is number => v != null);
      return nums.length > 0 ? Math.min(...nums) : null;
    };
    const maxNonNull = (vals: Array<number | null>): number | null => {
      const nums = vals.filter((v): v is number => v != null);
      return nums.length > 0 ? Math.max(...nums) : null;
    };

    const topFreeRank = minNonNull(rows.map((r) => r.top_free_rank));
    const topGrossingRank = minNonNull(rows.map((r) => r.top_grossing_rank));
    const bestRank = minNonNull(rows.map((r) => r.best_rank));
    const rankChange = Math.max(...rows.map((r) => r.rank_change));
    const mergedKeywords = Array.from(new Set(rows.flatMap((r) => r.matched_keywords)));
    const mergedChartTypes = Array.from(new Set(rows.flatMap((r) => r.chart_types)));

    const measuredRows = rows.filter((r) => !r.is_estimated_baseline);
    const dlPool = measuredRows.length > 0 ? measuredRows : rows;

    const realInstalls = maxNonNull(rows.map((r) => r.real_installs));
    const dailyDownloads =
      primary.store === 'google_play'
        ? maxNonNull(dlPool.map((r) => r.daily_downloads))
        : null;

    const ratingsCount =
      primary.store === 'app_store'
        ? rows.reduce((sum, r) => sum + (r.ratings_count ?? 0), 0)
        : maxNonNull(rows.map((r) => r.ratings_count));

    const dailyRatingsDelta =
      primary.store === 'app_store'
        ? Math.round(rows.reduce((sum, r) => sum + r.daily_ratings_delta, 0) * 100) / 100
        : Math.max(...rows.map((r) => r.daily_ratings_delta));

    const scoreRows = rows.filter((r) => r.score != null && r.score > 0);
    const bestScore = scoreRows.length > 0 ? scoreRows[0].score : primary.score;

    const earliestEffective = rows
      .map((r) => r.effective_release_date)
      .filter((d): d is string => Boolean(d))
      .sort()[0] ?? primary.effective_release_date;

    const daysCandidates = rows
      .map((r) => r.days_since_release)
      .filter((d): d is number => d != null);
    const daysSinceRelease = daysCandidates.length > 0 ? Math.max(...daysCandidates) : primary.days_since_release;

    const releaseFlag = rows.find((r) => r.release_flag)?.release_flag ?? '';
    const isSoftLaunchSuspect = isSoftLaunchFlagged(releaseFlag);

    const isEstimatedBaseline = rows.every((r) => r.is_estimated_baseline);

    const merged: AnalyzedAppMetric = {
      ...primary,
      active_countries: activeCountries,
      matched_keywords: mergedKeywords,
      chart_types: mergedChartTypes,
      top_free_rank: topFreeRank,
      top_grossing_rank: topGrossingRank,
      best_rank: bestRank,
      rank_change: rankChange,
      real_installs: realInstalls,
      daily_downloads: dailyDownloads,
      ratings_count: ratingsCount,
      daily_ratings_delta: dailyRatingsDelta,
      score: bestScore,
      effective_release_date: earliestEffective,
      days_since_release: daysSinceRelease,
      release_flag: releaseFlag,
      is_soft_launch_suspect: isSoftLaunchSuspect,
      is_estimated_baseline: isEstimatedBaseline,
      is_cross_platform: false,
    };

    merged.rising_score = computeRisingScore({
      store: merged.store,
      dailyDownloads: merged.daily_downloads,
      dailyRatingsDelta: merged.daily_ratings_delta,
      rankChange: merged.rank_change,
      bestRank: merged.best_rank,
      topFreeRank: merged.top_free_rank,
      topGrossingRank: merged.top_grossing_rank,
      daysSinceRelease: merged.days_since_release,
      isSoftLaunchSuspect: merged.is_soft_launch_suspect,
      isCrossPlatform: false,
      activeCountryCount: activeCountries.length,
    });
    merged.monetization_tier = classifyMonetizationTier(merged);
    const sig = classifySignalTier(merged, false);
    merged.signal_tier = sig.tier;
    merged.signal_reason = sig.reason;
    result.push(merged);
  }

  return result;
}

export function matchCrossPlatform(metrics: AnalyzedAppMetric[]): CrossPlatformMatch[] {
  const gp = metrics.filter((m) => m.store === 'google_play');
  const ios = metrics.filter((m) => m.store === 'app_store');
  const matches: CrossPlatformMatch[] = [];
  const usedIos = new Set<string>();

  for (const gpApp of gp) {
    const gpNormFull = normalizeText(gpApp.title);
    const gpNormShort = normalizeTitle(gpApp.title);
    const gpDevNorm = normalizeText(gpApp.developer);
    if (!gpNormShort && !gpNormFull) continue;

    let bestMatch: { iosApp: AnalyzedAppMetric; confidence: number } | null = null;

    for (const iosApp of ios) {
      if (usedIos.has(iosApp.app_id)) continue;

      const iosNormFull = normalizeText(iosApp.title);
      const iosNormShort = normalizeTitle(iosApp.title);
      const iosDevNorm = normalizeText(iosApp.developer);

      let titleScore = 0;
      if (gpNormShort && iosNormShort && gpNormShort === iosNormShort) {
        titleScore = 1.0;
      } else if (gpNormFull && iosNormFull && gpNormFull === iosNormFull) {
        titleScore = 0.96;
      } else {
        titleScore = Math.max(
          tokenJaccard(gpNormShort, iosNormShort),
          tokenJaccard(gpNormFull, iosNormFull),
        );
      }

      if (titleScore < 0.78) continue;

      const devOverlap = tokenJaccard(gpDevNorm, iosDevNorm);
      const exactDev = gpDevNorm && iosDevNorm && gpDevNorm === iosDevNorm;
      const confidence = Math.min(
        1,
        Math.round((titleScore * 0.75 + (exactDev ? 0.25 : devOverlap * 0.25)) * 100) / 100,
      );

      // Require high title match or strong title + developer match
      if (titleScore >= 0.9 || (titleScore >= 0.78 && devOverlap >= 0.4)) {
        if (!bestMatch || confidence > bestMatch.confidence) {
          bestMatch = { iosApp, confidence };
        }
      }
    }

    if (bestMatch) {
      usedIos.add(bestMatch.iosApp.app_id);
      const combinedCountries = Array.from(
        new Set([
          ...(gpApp.active_countries ?? [gpApp.country]),
          ...(bestMatch.iosApp.active_countries ?? [bestMatch.iosApp.country]),
        ]),
      ).sort((a, b) => countryPriorityIdx(a) - countryPriorityIdx(b));

      matches.push({
        country: combinedCountries.map((c) => c.toUpperCase()).join(', '),
        normalized_title: gpNormShort || gpNormFull,
        match_confidence: bestMatch.confidence,
        google_play: gpApp,
        app_store: bestMatch.iosApp,
        combined_rising_score:
          Math.round((gpApp.rising_score + bestMatch.iosApp.rising_score) * 100) / 100,
      });
    }
  }

  matches.sort((a, b) => b.combined_rising_score - a.combined_rising_score);
  return matches;
}

export function buildReportSummary(
  snapshotDate: string,
  metrics: AnalyzedAppMetric[],
): ReportSummary {
  const countries = Array.from(new Set(metrics.map((m) => m.country))).sort();
  const rawSnapshotsAnalyzed = metrics.length;

  // 1. Filter spam / cash-reward apps & non-game solver utilities
  const cleanRaw = metrics.filter((m) => !isFilteredSpamOrUtility(m));
  const filteredSpamCount = rawSnapshotsAnalyzed - cleanRaw.length;

  // 2. Deduplicate across US/GB/VN to unique (store, app_id)
  const deduped = deduplicateByStoreApp(cleanRaw);
  const isBaseline = deduped.length > 0 && deduped.every((m) => m.is_estimated_baseline);

  // 3. Match cross-platform on deduplicated sets and apply validation bonus
  const allMatches = matchCrossPlatform(deduped);
  const crossPlatformKeys = new Set<string>();
  for (const match of allMatches) {
    crossPlatformKeys.add(`${match.google_play.store}::${match.google_play.app_id}`);
    crossPlatformKeys.add(`${match.app_store.store}::${match.app_store.app_id}`);
  }

  for (const m of deduped) {
    const isCp = crossPlatformKeys.has(`${m.store}::${m.app_id}`);
    m.is_cross_platform = isCp;
    m.rising_score = computeRisingScore({
      store: m.store,
      dailyDownloads: m.daily_downloads,
      dailyRatingsDelta: m.daily_ratings_delta,
      rankChange: m.rank_change,
      bestRank: m.best_rank,
      topFreeRank: m.top_free_rank,
      topGrossingRank: m.top_grossing_rank,
      daysSinceRelease: m.days_since_release,
      isSoftLaunchSuspect: m.is_soft_launch_suspect,
      isCrossPlatform: isCp,
      activeCountryCount: m.active_countries?.length ?? 1,
    });
    m.monetization_tier = classifyMonetizationTier(m);
    const sig = classifySignalTier(m, isCp);
    m.signal_tier = sig.tier;
    m.signal_reason = sig.reason;
  }

  // Recompute combined cross-platform scores after validation bonus
  for (const match of allMatches) {
    match.combined_rising_score =
      Math.round((match.google_play.rising_score + match.app_store.rising_score) * 100) / 100;
  }
  allMatches.sort((a, b) => b.combined_rising_score - a.combined_rising_score);
  const crossPlatform = allMatches.slice(0, 30);

  const gpMetrics = deduped.filter((m) => m.store === 'google_play');
  const iosMetrics = deduped.filter((m) => m.store === 'app_store');

  const sortGpByDownloads = (a: AnalyzedAppMetric, b: AnalyzedAppMetric) =>
    (b.daily_downloads ?? 0) - (a.daily_downloads ?? 0) || b.rising_score - a.rising_score;

  const sortIosByGrowth = (a: AnalyzedAppMetric, b: AnalyzedAppMetric) =>
    b.daily_ratings_delta - a.daily_ratings_delta || b.rising_score - a.rising_score;

  const t = HYGIENE_THRESHOLDS;

  const topNew7dGp = gpMetrics
    .filter(
      (m) =>
        m.days_since_release != null &&
        m.days_since_release <= NEW_GAME_7D &&
        ((m.daily_downloads ?? 0) >= t.new7dGp.minDailyDownloads ||
          (m.real_installs ?? 0) >= t.new7dGp.minRealInstalls ||
          m.best_rank != null),
    )
    .sort(sortGpByDownloads)
    .slice(0, 20);

  const topNew7dIos = iosMetrics
    .filter(
      (m) =>
        m.days_since_release != null &&
        m.days_since_release <= NEW_GAME_7D &&
        (m.daily_ratings_delta >= t.new7dIos.minDailyRatingsDelta ||
          (m.ratings_count ?? 0) >= t.new7dIos.minRatingsCount ||
          m.best_rank != null),
    )
    .sort(sortIosByGrowth)
    .slice(0, 20);

  const topNew30dGp = gpMetrics
    .filter(
      (m) =>
        m.days_since_release != null &&
        m.days_since_release <= NEW_GAME_30D &&
        ((m.daily_downloads ?? 0) >= t.new30dGp.minDailyDownloads ||
          (m.real_installs ?? 0) >= t.new30dGp.minRealInstalls ||
          m.best_rank != null),
    )
    .sort(sortGpByDownloads)
    .slice(0, 25);

  const topNew30dIos = iosMetrics
    .filter(
      (m) =>
        m.days_since_release != null &&
        m.days_since_release <= NEW_GAME_30D &&
        (m.daily_ratings_delta >= t.new30dIos.minDailyRatingsDelta ||
          (m.ratings_count ?? 0) >= t.new30dIos.minRatingsCount ||
          m.best_rank != null),
    )
    .sort(sortIosByGrowth)
    .slice(0, 25);

  const topBreakout = deduped
    .filter(
      (m) =>
        m.rising_score >= t.breakout.minRisingScore &&
        (m.rank_change >= t.breakout.minRankChange ||
          (m.days_since_release != null &&
            m.days_since_release <= t.breakout.maxEvergreenAgeDays) ||
          m.top_grossing_rank != null),
    )
    .sort((a, b) => b.rising_score - a.rising_score)
    .slice(0, 30);

  const keywordCountMap = new Map<string, number>();
  for (const m of deduped) {
    for (const kw of m.matched_keywords) {
      keywordCountMap.set(kw, (keywordCountMap.get(kw) ?? 0) + 1);
    }
  }
  const keywordBreakdown = Array.from(keywordCountMap.entries())
    .map(([keyword, count]) => ({ keyword, count }))
    .sort((a, b) => b.count - a.count);

  const new7dCount = deduped.filter(
    (m) => m.days_since_release != null && m.days_since_release <= NEW_GAME_7D,
  ).length;
  const new30dCount = deduped.filter(
    (m) => m.days_since_release != null && m.days_since_release <= NEW_GAME_30D,
  ).length;

  return {
    snapshot_date: snapshotDate,
    countries,
    is_estimated_baseline: isBaseline,
    total_apps_analyzed: deduped.length,
    google_play_count: gpMetrics.length,
    app_store_count: iosMetrics.length,
    new_7d_count: new7dCount,
    new_30d_count: new30dCount,
    cross_platform_count: crossPlatform.length,
    keyword_breakdown: keywordBreakdown,
    top_new_7d_gp: topNew7dGp,
    top_new_7d_ios: topNew7dIos,
    top_new_30d_gp: topNew30dGp,
    top_new_30d_ios: topNew30dIos,
    top_breakout: topBreakout,
    cross_platform_matches: crossPlatform,
    filtered_spam_count: filteredSpamCount,
    raw_snapshots_analyzed: rawSnapshotsAnalyzed,
  };
}
