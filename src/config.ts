import path from 'node:path';

export const DEFAULT_COUNTRIES = ['us', 'vn', 'gb'] as const;

export const PUZZLE_KEYWORDS = [
  // Core Evergreen & 2024-2025 Pillars (10)
  'block puzzle',
  'screw puzzle',
  'color sort',
  'hexa sort',
  'bus jam',
  'tile match',
  'match 3',
  'merge puzzle',
  'wool sort',
  'solitaire puzzle',
  // 2026 Breakout Waves (6)
  'tidy puzzle',
  'arrow puzzle',
  'rope puzzle',
  'sand puzzle',
  'grill sort',
  'word puzzle',
] as const;

export const COUNTRY_PRIORITY: readonly string[] = ['us', 'gb', 'vn'];

export const HYGIENE_THRESHOLDS = {
  new7dGp: { minDailyDownloads: 50, minRealInstalls: 200 },
  new7dIos: { minDailyRatingsDelta: 2, minRatingsCount: 5 },
  new30dGp: { minDailyDownloads: 200, minRealInstalls: 1000 },
  new30dIos: { minDailyRatingsDelta: 3, minRatingsCount: 15 },
  breakout: { minRisingScore: 12, minRankChange: 3, maxEvergreenAgeDays: 90 },
} as const;

// Intent-based compound patterns for cash/reward spam & non-game solver utilities
export const SPAM_TITLE_PATTERNS: readonly RegExp[] = [
  /\b(rotate|tap|play|spin|scratch|match|merge|sort)\s*(&|and|to)?\s*(earn|win\s+cash|make\s+money)\b/i,
  /\b(real\s*money|cash\s*out|win\s*real|earn\s*(cash|money|rewards?)|gift\s*cards?|pay\s*out|tap\s*money|cash\s*rewards?|sweepstakes|solitaire\s*cash|bingo\s*cash|make\s*money|play\s*to\s*earn|paypal|lucky\s*cash)\b/i,
  /[💰💵💲]/,
  /\b(cube\s*solver|scan\s*&\s*learn|sudoku\s*solver|crossword\s*solver|word\s*finder\s*cheat)\b/i,
];

export const SPAM_APP_ID_TOKENS: readonly string[] = [
  'earn',
  'cashout',
  'realmoney',
  'winmoney',
  'rewardcash',
  'cubesolver',
  'cube_solver',
];

export const APP_ID_ALLOWLIST = new Set<string>([
  'com.loop.moneysort', // Legitimate coin-sorting puzzle
]);

export const APP_ID_DENYLIST = new Set<string>([]);
export const DEVELOPER_DENYLIST = new Set<string>([]);

export const RISING_SCORE_WEIGHTS = {
  gpDownloadsWeight: 1.0,
  gpRatingsWeight: 1.4,
  iosRatingsWeight: 3.2,
  rankMomentumWeight: 0.25,
  rankMomentumCap: 100,
  freeChartWeight: 0.04,
  grossingBaseBonus: 4.0,
  grossingChartWeight: 0.08,
  crossPlatformBonus: 6.0,
  multiMarketBonusPerCountry: 2.0,
  multiMarketBonusCap: 4.0,
  freshness7d: 1.5,
  freshness7dSoftLaunch: 1.1,
  freshness30d: 1.25,
  freshness90d: 1.1,
  freshnessDefault: 1.0,
} as const;

export const TOP_CHART_LIMIT = 200;
export const SEARCH_LIMIT_GP = 30;
export const SEARCH_LIMIT_IOS = 50;

export const APPLE_PUZZLE_GENRE_ID = '7012';
export const APPLE_LOOKUP_BATCH_SIZE = 120; // 100-150 IDs per request
export const APPLE_MIN_REQUEST_INTERVAL_MS = 3200; // ~18.7 req/min (<20 req/min limit)

export const GP_CONCURRENCY = 4;
export const GP_REQUEST_DELAY_MS = 250;
export const GP_MAX_SIMILAR_SEEDS = 30;

export const NEW_GAME_7D = 7;
export const NEW_GAME_30D = 30;
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const DB_PATH = path.resolve(process.cwd(), 'data', 'market.db');
export const REPORTS_DIR = path.resolve(process.cwd(), 'reports');

const PLACEHOLDER_TOKENS = [
  'PASTE_YOUR',
  'YOUR_',
  'CHANGE_ME',
  'PLACEHOLDER',
  'REPLACE_ME',
];

export function isConfiguredSecret(value?: string | null): value is string {
  const trimmed = value?.trim();
  if (!trimmed) return false;
  const upper = trimmed.toUpperCase();
  return !PLACEHOLDER_TOKENS.some((token) => upper.includes(token));
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function diffDaysIso(laterIso: string, earlierIso: string): number {
  const t1 = Date.parse(`${laterIso}T00:00:00Z`);
  const t2 = Date.parse(`${earlierIso}T00:00:00Z`);
  if (Number.isNaN(t1) || Number.isNaN(t2)) return 0;
  return Math.round((t1 - t2) / (1000 * 60 * 60 * 24));
}
