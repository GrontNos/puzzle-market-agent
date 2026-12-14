import path from 'node:path';

export const DEFAULT_COUNTRIES = ['us', 'vn', 'gb'] as const;

export const PUZZLE_KEYWORDS = [
  'block puzzle',
  'screw puzzle',
  'color sort',
  'hexa sort',
  'bus jam',
  'tile match',
  'match 3',
  'merge puzzle',
  'wool sort',
  'thread puzzle',
  'solitaire puzzle',
] as const;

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
