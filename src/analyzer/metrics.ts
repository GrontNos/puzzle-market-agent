import { NEW_GAME_30D, NEW_GAME_7D, diffDaysIso } from '../config.js';
import type { MarketDatabase } from '../db/database.js';
import type {
  AnalyzedAppMetric,
  CrossPlatformMatch,
  ReportSummary,
} from '../types.js';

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
  dailyDownloads: number | null;
  dailyRatingsDelta: number;
  rankChange: number;
  bestRank: number | null;
  daysSinceRelease: number | null;
}): number {
  const { dailyDownloads, dailyRatingsDelta, rankChange, bestRank, daysSinceRelease } = params;

  const freshnessWeight =
    daysSinceRelease != null && daysSinceRelease <= NEW_GAME_7D
      ? 1.6
      : daysSinceRelease != null && daysSinceRelease <= NEW_GAME_30D
        ? 1.3
        : 1.0;

  const downloadsComponent = dailyDownloads != null ? Math.log1p(Math.max(0, dailyDownloads)) : 0;
  const ratingsComponent = Math.log1p(Math.max(0, dailyRatingsDelta)) * 1.8;
  const rankMomentumComponent = rankChange > 0 ? Math.min(rankChange, 100) * 0.25 : 0;
  const chartPresenceBonus = bestRank != null ? Math.max(0, 201 - bestRank) * 0.05 : 0;

  const rawScore =
    (downloadsComponent + ratingsComponent + rankMomentumComponent + chartPresenceBonus) *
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

  if (storeAge <= 14 && aboveInitial && installs >= 5000) {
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

  // Build iOS earliest release lookup by normalized title + developer to catch GP apps released earlier on iOS
  const iosEarliestByTitle = new Map<string, { releaseDate: string; devNorm: string }>();
  for (const app of appsMap.values()) {
    if (app.store !== 'app_store') continue;
    const iosDate = app.effective_release_date ?? app.release_date;
    if (!iosDate) continue;
    const key = normalizeTitle(app.title);
    if (!key) continue;
    const existing = iosEarliestByTitle.get(key);
    if (!existing || iosDate < existing.releaseDate) {
      iosEarliestByTitle.set(key, {
        releaseDate: iosDate,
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
    }

    const daysSinceRelease =
      effectiveReleaseDate != null
        ? Math.max(0, diffDaysIso(snapshotDate, effectiveReleaseDate))
        : null;

    const releaseFlag = buildReleaseFlag({
      store: snap.store,
      storeReleaseDate: app.release_date,
      effectiveReleaseDate,
      releaseSource: releaseDateSource,
      version: app.version ?? null,
      realInstalls: snap.real_installs,
      snapshotDate,
    });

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
      dailyDownloads,
      dailyRatingsDelta,
      rankChange,
      bestRank: snap.best_rank,
      daysSinceRelease,
    });

    analyzed.push({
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
    });
  }

  return analyzed;
}

export function matchCrossPlatform(metrics: AnalyzedAppMetric[]): CrossPlatformMatch[] {
  const byCountry = new Map<
    string,
    { gp: AnalyzedAppMetric[]; ios: AnalyzedAppMetric[] }
  >();

  for (const m of metrics) {
    let bucket = byCountry.get(m.country);
    if (!bucket) {
      bucket = { gp: [], ios: [] };
      byCountry.set(m.country, bucket);
    }
    if (m.store === 'google_play') bucket.gp.push(m);
    else bucket.ios.push(m);
  }

  const matches: CrossPlatformMatch[] = [];

  for (const [country, { gp, ios }] of byCountry.entries()) {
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
        matches.push({
          country,
          normalized_title: gpNormShort || gpNormFull,
          match_confidence: bestMatch.confidence,
          google_play: gpApp,
          app_store: bestMatch.iosApp,
          combined_rising_score:
            Math.round((gpApp.rising_score + bestMatch.iosApp.rising_score) * 100) / 100,
        });
      }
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
  const isBaseline = metrics.length > 0 && metrics.every((m) => m.is_estimated_baseline);

  const gpMetrics = metrics.filter((m) => m.store === 'google_play');
  const iosMetrics = metrics.filter((m) => m.store === 'app_store');

  const sortGpByDownloads = (a: AnalyzedAppMetric, b: AnalyzedAppMetric) =>
    (b.daily_downloads ?? 0) - (a.daily_downloads ?? 0) || b.rising_score - a.rising_score;

  const sortIosByGrowth = (a: AnalyzedAppMetric, b: AnalyzedAppMetric) =>
    b.daily_ratings_delta - a.daily_ratings_delta || b.rising_score - a.rising_score;

  const topNew7dGp = gpMetrics
    .filter((m) => m.days_since_release != null && m.days_since_release <= NEW_GAME_7D)
    .sort(sortGpByDownloads)
    .slice(0, 20);

  const topNew7dIos = iosMetrics
    .filter((m) => m.days_since_release != null && m.days_since_release <= NEW_GAME_7D)
    .sort(sortIosByGrowth)
    .slice(0, 20);

  const topNew30dGp = gpMetrics
    .filter((m) => m.days_since_release != null && m.days_since_release <= NEW_GAME_30D)
    .sort(sortGpByDownloads)
    .slice(0, 25);

  const topNew30dIos = iosMetrics
    .filter((m) => m.days_since_release != null && m.days_since_release <= NEW_GAME_30D)
    .sort(sortIosByGrowth)
    .slice(0, 25);

  const topBreakout = [...metrics]
    .sort((a, b) => b.rising_score - a.rising_score)
    .slice(0, 30);

  const crossPlatform = matchCrossPlatform(metrics).slice(0, 30);

  const keywordCountMap = new Map<string, number>();
  for (const m of metrics) {
    for (const kw of m.matched_keywords) {
      keywordCountMap.set(kw, (keywordCountMap.get(kw) ?? 0) + 1);
    }
  }
  const keywordBreakdown = Array.from(keywordCountMap.entries())
    .map(([keyword, count]) => ({ keyword, count }))
    .sort((a, b) => b.count - a.count);

  const new7dCount = metrics.filter(
    (m) => m.days_since_release != null && m.days_since_release <= NEW_GAME_7D,
  ).length;
  const new30dCount = metrics.filter(
    (m) => m.days_since_release != null && m.days_since_release <= NEW_GAME_30D,
  ).length;

  return {
    snapshot_date: snapshotDate,
    countries,
    is_estimated_baseline: isBaseline,
    total_apps_analyzed: metrics.length,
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
  };
}
