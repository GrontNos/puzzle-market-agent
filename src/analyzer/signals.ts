import {
  APP_ID_ALLOWLIST,
  APP_ID_DENYLIST,
  DEVELOPER_DENYLIST,
  SPAM_APP_ID_TOKENS,
  SPAM_TITLE_PATTERNS,
} from '../config.js';
import type { AnalyzedAppMetric, MonetizationTier, SignalTier } from '../types.js';

export function isFilteredSpamOrUtility(
  app: Pick<AnalyzedAppMetric, 'app_id' | 'title' | 'developer'>,
): boolean {
  const idLower = app.app_id.toLowerCase();
  if (APP_ID_ALLOWLIST.has(app.app_id) || APP_ID_ALLOWLIST.has(idLower)) {
    return false;
  }
  if (APP_ID_DENYLIST.has(app.app_id) || APP_ID_DENYLIST.has(idLower)) {
    return true;
  }
  if (DEVELOPER_DENYLIST.has(app.developer.toLowerCase())) {
    return true;
  }
  if (SPAM_TITLE_PATTERNS.some((re) => re.test(app.title))) {
    return true;
  }
  if (SPAM_APP_ID_TOKENS.some((token) => idLower.includes(token))) {
    return true;
  }
  return false;
}

export function isSoftLaunchFlagged(releaseFlag?: string | null): boolean {
  if (!releaseFlag) return false;
  return (
    releaseFlag.includes('test trước') ||
    releaseFlag.includes('Soft-launch') ||
    releaseFlag.includes('Ra sớm hơn')
  );
}

export function classifyMonetizationTier(m: AnalyzedAppMetric): MonetizationTier {
  if (isFilteredSpamOrUtility(m)) {
    return 'NOISE_CASH_REWARD';
  }

  if (m.top_grossing_rank != null && m.top_grossing_rank <= 200) {
    return 'HYBRID_CASUAL_PROVEN';
  }

  const age = m.days_since_release;
  const hasGoodScore = m.score == null || m.score >= 4.2;
  const hasMomentum =
    (m.top_free_rank != null && m.top_free_rank <= 150) ||
    (m.daily_downloads ?? 0) >= 2000 ||
    m.daily_ratings_delta >= 20;

  if (age != null && age <= 45 && hasMomentum && hasGoodScore) {
    return 'HYBRID_CASUAL_EMERGING';
  }

  const hasVolume =
    (m.top_free_rank != null && m.top_free_rank <= 200) ||
    (m.daily_downloads ?? 0) >= 2000;

  if (hasVolume && ((age != null && age > 45) || (m.score != null && m.score < 4.2))) {
    return 'PURE_AD_HYPERCASUAL';
  }

  return 'UNPROVEN_EARLY';
}

function hasStrongVelocity(m: AnalyzedAppMetric): boolean {
  return (
    (m.store === 'google_play' && (m.daily_downloads ?? 0) >= 1500) ||
    m.daily_ratings_delta >= 15 ||
    m.rank_change >= 25 ||
    m.rising_score >= 20
  );
}

function hasMinimumTraction(m: AnalyzedAppMetric): boolean {
  return (
    (m.store === 'google_play' &&
      ((m.daily_downloads ?? 0) >= 150 || (m.real_installs ?? 0) >= 5000)) ||
    m.best_rank !== null ||
    m.daily_ratings_delta >= 2 ||
    (m.ratings_count ?? 0) >= 20 ||
    m.rising_score >= 7
  );
}

/**
 * Deterministic 6-tier Signal classification shared by Reports, Sheets, and AI Priority Queue.
 */
export function classifySignalTier(
  m: AnalyzedAppMetric,
  isCrossPlatform = Boolean(m.is_cross_platform),
): { tier: SignalTier; reason: string } {
  if (isFilteredSpamOrUtility(m)) {
    return { tier: '⚠️ Noise/Cash-App', reason: 'Cash/reward or utility pattern' };
  }
  if ((m.ratings_count ?? 0) >= 30 && m.score !== null && m.score < 2.8) {
    return { tier: '⚠️ Noise/Cash-App', reason: `Low rating (${m.score.toFixed(1)}★)` };
  }

  if (
    m.top_grossing_rank !== null &&
    m.top_grossing_rank <= 150 &&
    ((m.days_since_release !== null && m.days_since_release <= 180) ||
      m.rank_change >= 10 ||
      m.rising_score >= 16 ||
      isCrossPlatform)
  ) {
    return { tier: '💎 Hybrid-Casual Hit', reason: `Grossing #${m.top_grossing_rank}` };
  }

  if (
    (m.days_since_release !== null &&
      m.days_since_release <= 30 &&
      (hasStrongVelocity(m) ||
        (m.top_free_rank !== null && m.top_free_rank <= 100) ||
        isCrossPlatform)) ||
    (m.rising_score >= 25 && m.rank_change >= 20)
  ) {
    return { tier: '🔥 Hot Signal', reason: 'High velocity / breakout rank' };
  }

  const softFlag = isSoftLaunchFlagged(m.release_flag);
  if (
    (softFlag && hasMinimumTraction(m)) ||
    (m.days_since_release !== null &&
      m.days_since_release <= 14 &&
      hasMinimumTraction(m) &&
      !hasStrongVelocity(m))
  ) {
    return {
      tier: '🧪 Soft-Launch Watch',
      reason: softFlag ? 'Soft-launch / pre-test signal' : 'Early <=14d traction',
    };
  }

  if (
    hasMinimumTraction(m) &&
    (m.rising_score >= 10 ||
      (m.top_free_rank !== null && m.top_free_rank <= 200) ||
      m.rank_change >= 10 ||
      isCrossPlatform)
  ) {
    return { tier: '👀 Watchlist', reason: 'Steady mid-tier traction' };
  }

  return { tier: '➖ Low Signal', reason: 'Below traction threshold' };
}
