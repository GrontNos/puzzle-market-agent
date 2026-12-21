export type Store = 'google_play' | 'app_store';

export type ChartType = 'top_free' | 'top_grossing' | 'search' | 'similar';

export interface AppRecord {
  store: Store;
  app_id: string;
  title: string;
  developer: string;
  release_date: string | null; // ISO YYYY-MM-DD (store Production release date)
  effective_release_date?: string | null; // Earliest known release/soft-launch ISO YYYY-MM-DD
  release_date_source?: string | null; // 'store' | 'first_seen' | 'review' | 'aptoide' | 'ios_cross_platform'
  version?: string | null;
  description?: string | null;
  icon_url: string | null;
  url: string;
  bundle_id: string | null;
  matched_keywords: string[];
  first_seen_at?: string;
  updated_at?: string;
}

export interface SnapshotRecord {
  snapshot_date: string; // YYYY-MM-DD
  store: Store;
  country: string;
  app_id: string;
  chart_type: ChartType;
  rank: number | null;
  real_installs: number | null;
  ratings_count: number | null;
  score: number | null;
}

export interface AggregatedDaySnapshot {
  snapshot_date: string;
  store: Store;
  country: string;
  app_id: string;
  top_free_rank: number | null;
  top_grossing_rank: number | null;
  best_rank: number | null;
  chart_types: ChartType[];
  real_installs: number | null;
  ratings_count: number | null;
  score: number | null;
}

export interface AnalyzedAppMetric {
  snapshot_date: string;
  store: Store;
  country: string;
  app_id: string;
  title: string;
  developer: string;
  release_date: string | null;
  effective_release_date: string | null;
  release_date_source: string;
  release_flag: string;
  version: string | null;
  url: string;
  icon_url: string | null;
  bundle_id: string | null;
  matched_keywords: string[];
  top_free_rank: number | null;
  top_grossing_rank: number | null;
  best_rank: number | null;
  chart_types: ChartType[];
  real_installs: number | null;
  ratings_count: number | null;
  score: number | null;
  days_since_release: number | null;
  daily_downloads: number | null;
  daily_ratings_delta: number;
  rank_change: number;
  rising_score: number;
  is_estimated_baseline: boolean;
  days_gap: number;
  active_countries?: string[];
  is_cross_platform?: boolean;
  is_soft_launch_suspect?: boolean;
  monetization_tier?: MonetizationTier;
  signal_tier?: SignalTier;
  signal_reason?: string;
}

export interface CrossPlatformMatch {
  country: string;
  normalized_title: string;
  match_confidence: number;
  google_play: AnalyzedAppMetric;
  app_store: AnalyzedAppMetric;
  combined_rising_score: number;
}

export interface ReportSummary {
  snapshot_date: string;
  countries: string[];
  is_estimated_baseline: boolean;
  total_apps_analyzed: number;
  google_play_count: number;
  app_store_count: number;
  new_7d_count: number;
  new_30d_count: number;
  cross_platform_count: number;
  keyword_breakdown: Array<{ keyword: string; count: number }>;
  top_new_7d_gp: AnalyzedAppMetric[];
  top_new_7d_ios: AnalyzedAppMetric[];
  top_new_30d_gp: AnalyzedAppMetric[];
  top_new_30d_ios: AnalyzedAppMetric[];
  top_breakout: AnalyzedAppMetric[];
  cross_platform_matches: CrossPlatformMatch[];
  filtered_spam_count?: number;
  raw_snapshots_analyzed?: number;
}

export interface ScrapeResult {
  store: Store;
  country: string;
  apps: AppRecord[];
  snapshots: SnapshotRecord[];
  stats: {
    topFreeCount: number;
    topGrossingCount: number;
    searchHitsCount: number;
    similarHitsCount: number;
    new30dSeedsCount: number;
    metadataFetchedCount: number;
    fallbackUsedCount: number;
    errors: string[];
  };
}

export const SUB_GENRE_LABELS = [
  'Screw / Pin',
  'Color / Hexa Sort',
  'Skewer / Food Sort',
  'Block / Wood',
  'Bus / Traffic Jam',
  'Tile / Triple Match',
  'Match-3 / Blast',
  'Thread / Knit / Wool',
  'Arrow / Tap Away',
  'Rope / Ring Untangle',
  'Sand / Physics Clear',
  'Tidy / ASMR Organize',
  'Merge',
  'Solitaire / Card',
  'Word / Trivia',
  'Hidden Object',
  'Other',
] as const;

export type SubGenreLabel = (typeof SUB_GENRE_LABELS)[number];

export type MonetizationTier =
  | 'HYBRID_CASUAL_PROVEN'
  | 'HYBRID_CASUAL_EMERGING'
  | 'PURE_AD_HYPERCASUAL'
  | 'UNPROVEN_EARLY'
  | 'NOISE_CASH_REWARD';

export type SignalTier =
  | '⚠️ Noise/Cash-App'
  | '💎 Hybrid-Casual Hit'
  | '🔥 Hot Signal'
  | '🧪 Soft-Launch Watch'
  | '👀 Watchlist'
  | '➖ Low Signal';

export interface NormalizedReview {
  rating: number;
  title: string;
  text: string;
  date: string;
}

export interface AiPainPoints {
  ads_monetization: string;
  difficulty_paywall: string;
  bugs_performance: string;
  gameplay_ux: string;
}

export interface AiInsightRecord {
  store: Store;
  app_id: string;
  analyzed_date: string;
  sub_genre: SubGenreLabel;
  core_mechanic: string;
  top_praise: string[];
  pain_points: AiPainPoints;
  opportunity: string;
  reviews_sampled: number;
}

